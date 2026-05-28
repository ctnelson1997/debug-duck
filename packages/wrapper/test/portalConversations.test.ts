import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import type {
  AuthRedeemResponse,
  PortalClassCreateResponse,
  PortalConversationDetailResponse,
  PortalConversationListResponse,
} from '@debug-duck/contract';
import { createApp } from '../app.ts';
import { initDb, syncForTests, type Db } from '../db/index.ts';
import type { Mailer } from '../email/mailer.ts';
import { MemoryStorage } from '../storage.ts';

class CapturingMailer implements Mailer {
  public last: { to: string; url: string } | undefined;
  async sendMagicLink(to: string, url: string): Promise<void> {
    this.last = { to, url };
  }
}

let server: Server;
let baseUrl: string;
let db: Db;
let mailer: CapturingMailer;

before(async () => {
  db = await initDb();
  await syncForTests(db.sequelize);
  mailer = new CapturingMailer();
  const app = createApp({
    anthropic: null,
    db,
    mailer,
    magicLink: { portalBaseUrl: 'http://localhost:5173' },
    session: { cookieName: 'dd_session', cookieSecure: false },
    storage: new MemoryStorage(),
  });
  server = app.listen(0);
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  await db.sequelize.close();
});

beforeEach(async () => {
  await db.Message.destroy({ where: {}, truncate: true });
  await db.UsageRecord.destroy({ where: {}, truncate: true });
  await db.Conversation.destroy({ where: {}, truncate: true });
  await db.AssignmentMaterial.destroy({ where: {}, truncate: true });
  await db.Assignment.destroy({ where: {}, truncate: true });
  await db.ChatTurn.destroy({ where: {}, truncate: true });
  await db.ClassSettings.destroy({ where: {}, truncate: true });
  await db.StudentToken.destroy({ where: {}, truncate: true });
  await db.Student.destroy({ where: {}, truncate: true });
  await db.Class.destroy({ where: {}, truncate: true });
  await db.Session.destroy({ where: {}, truncate: true });
  await db.MagicLink.destroy({ where: {}, truncate: true });
  await db.Billing.destroy({ where: {}, truncate: true });
  await db.Teacher.destroy({ where: {}, truncate: true });
  mailer.last = undefined;
});

async function signInAs(email: string): Promise<{ cookie: string }> {
  await fetch(`${baseUrl}/portal/auth/request`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email }),
  });
  const token = new URL(mailer.last!.url).searchParams.get('token')!;
  const redeem = await fetch(`${baseUrl}/portal/auth/redeem`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token }),
  });
  return { cookie: redeem.headers.get('set-cookie')!.split(';')[0].trim() };
}

async function createClass(cookie: string, name = 'CS101'): Promise<PortalClassCreateResponse['class']> {
  const res = await fetch(`${baseUrl}/portal/classes`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({ name }),
  });
  return ((await res.json()) as PortalClassCreateResponse).class;
}

async function chat(studentToken: string, prompt: string, conversationId?: string): Promise<void> {
  const res = await fetch(`${baseUrl}/v1/chat`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${studentToken}` },
    body: JSON.stringify({
      conversationId,
      messages: [{ role: 'student', content: prompt }],
    }),
  });
  await res.text();
}

describe('chat logging instrumentation', () => {
  it('persists a conversation + student message + duck message + usage record per chat call', async () => {
    const { cookie } = await signInAs('alice@example.edu');
    const klass = await createClass(cookie);
    const redeem = await fetch(`${baseUrl}/v1/auth/redeem`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ classCode: klass.code, studentName: 'Alice' }),
    });
    const { token } = (await redeem.json()) as AuthRedeemResponse;

    await chat(token, 'help me with my recursion bug please', 'conv-A');

    const conversations = await db.Conversation.findAll();
    assert.equal(conversations.length, 1);
    assert.equal(conversations[0].clientId, 'conv-A');
    assert.equal(conversations[0].messageCount, 2);

    const messages = await db.Message.findAll({ order: [['createdAt', 'ASC']] });
    assert.equal(messages.length, 2);
    assert.equal(messages[0].role, 'student');
    assert.equal(messages[0].content, 'help me with my recursion bug please');
    assert.equal(messages[1].role, 'duck');
    assert.match(messages[1].content, /stubbing the LLM/);

    const usage = await db.UsageRecord.findAll();
    assert.equal(usage.length, 1);
    assert.equal(usage[0].model, 'claude-sonnet-4-6');
  });

  it('reuses the same conversation row when the same clientId is sent twice', async () => {
    const { cookie } = await signInAs('alice@example.edu');
    const klass = await createClass(cookie);
    const redeem = await fetch(`${baseUrl}/v1/auth/redeem`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ classCode: klass.code, studentName: 'Alice' }),
    });
    const { token } = (await redeem.json()) as AuthRedeemResponse;

    await chat(token, 'first message', 'conv-A');
    await chat(token, 'follow-up question', 'conv-A');

    const conversations = await db.Conversation.findAll();
    assert.equal(conversations.length, 1);
    assert.equal(conversations[0].messageCount, 4);
  });

  it('creates a new conversation row when the clientId changes', async () => {
    const { cookie } = await signInAs('alice@example.edu');
    const klass = await createClass(cookie);
    const redeem = await fetch(`${baseUrl}/v1/auth/redeem`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ classCode: klass.code, studentName: 'Alice' }),
    });
    const { token } = (await redeem.json()) as AuthRedeemResponse;

    await chat(token, 'first', 'conv-A');
    await chat(token, 'different topic', 'conv-B');

    const conversations = await db.Conversation.findAll();
    assert.equal(conversations.length, 2);
  });
});

describe('GET /portal/classes/:id/students/:sid/conversations', () => {
  it('requires auth', async () => {
    const res = await fetch(`${baseUrl}/portal/classes/1/students/1/conversations`);
    assert.equal(res.status, 401);
  });

  it("returns 404 for another teacher's class", async () => {
    const a = await signInAs('alice@example.edu');
    const klass = await createClass(a.cookie);
    const redeem = await fetch(`${baseUrl}/v1/auth/redeem`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ classCode: klass.code, studentName: 'Alice' }),
    });
    const { token } = (await redeem.json()) as AuthRedeemResponse;
    await chat(token, 'hi', 'conv-A');
    const student = (await db.Student.findOne())!;

    const b = await signInAs('bob@example.edu');
    const res = await fetch(
      `${baseUrl}/portal/classes/${klass.id}/students/${student.id}/conversations`,
      { headers: { cookie: b.cookie } },
    );
    assert.equal(res.status, 404);
  });

  it('returns the student conversations ordered by most-recent activity', async () => {
    const { cookie } = await signInAs('alice@example.edu');
    const klass = await createClass(cookie);
    const redeem = await fetch(`${baseUrl}/v1/auth/redeem`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ classCode: klass.code, studentName: 'Alice' }),
    });
    const { token } = (await redeem.json()) as AuthRedeemResponse;

    await chat(token, 'old one', 'conv-old');
    // Backdate so it's reliably older
    await db.Conversation.update(
      { lastMessageAt: new Date(Date.now() - 60 * 60 * 1000) },
      { where: { clientId: 'conv-old' } },
    );
    await chat(token, 'newer', 'conv-new');

    const student = (await db.Student.findOne())!;
    const res = await fetch(
      `${baseUrl}/portal/classes/${klass.id}/students/${student.id}/conversations`,
      { headers: { cookie } },
    );
    assert.equal(res.status, 200);
    const body = (await res.json()) as PortalConversationListResponse;
    assert.equal(body.student.name, 'Alice');
    assert.equal(body.conversations.length, 2);
    assert.equal(body.conversations[0].clientId, 'conv-new');
    assert.equal(body.conversations[1].clientId, 'conv-old');
  });
});

describe('GET /portal/classes/:id/conversations/:cid', () => {
  it('returns the full transcript in chronological order', async () => {
    const { cookie } = await signInAs('alice@example.edu');
    const klass = await createClass(cookie);
    const redeem = await fetch(`${baseUrl}/v1/auth/redeem`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ classCode: klass.code, studentName: 'Alice' }),
    });
    const { token } = (await redeem.json()) as AuthRedeemResponse;
    await chat(token, 'first prompt', 'conv-A');
    await chat(token, 'second prompt', 'conv-A');

    const conversation = (await db.Conversation.findOne({ where: { clientId: 'conv-A' } }))!;
    const res = await fetch(`${baseUrl}/portal/classes/${klass.id}/conversations/${conversation.id}`, {
      headers: { cookie },
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as PortalConversationDetailResponse;
    assert.equal(body.conversation.studentName, 'Alice');
    assert.equal(body.conversation.messageCount, 4);
    assert.equal(body.messages.length, 4);
    assert.deepEqual(
      body.messages.map((m) => m.role),
      ['student', 'duck', 'student', 'duck'],
    );
    assert.equal(body.messages[0].content, 'first prompt');
    assert.equal(body.messages[2].content, 'second prompt');
  });

  it("returns 404 for another teacher's conversation", async () => {
    const a = await signInAs('alice@example.edu');
    const klass = await createClass(a.cookie);
    const redeem = await fetch(`${baseUrl}/v1/auth/redeem`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ classCode: klass.code, studentName: 'Alice' }),
    });
    const { token } = (await redeem.json()) as AuthRedeemResponse;
    await chat(token, 'hi', 'conv-X');
    const conversation = (await db.Conversation.findOne())!;

    const b = await signInAs('bob@example.edu');
    const res = await fetch(
      `${baseUrl}/portal/classes/${klass.id}/conversations/${conversation.id}`,
      { headers: { cookie: b.cookie } },
    );
    assert.equal(res.status, 404);
  });
});
