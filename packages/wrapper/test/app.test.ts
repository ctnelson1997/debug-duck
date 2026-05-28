import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import type { AuthRedeemResponse, PortalClassCreateResponse } from '@debug-duck/contract';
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

async function setupStudent(): Promise<{ studentToken: string; classCode: string }> {
  const { cookie } = await signInAs('alice@example.edu');
  const klassRes = await fetch(`${baseUrl}/portal/classes`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({ name: 'CS101', codePrefix: 'CS' }),
  });
  const { class: klass } = (await klassRes.json()) as PortalClassCreateResponse;
  const redeemRes = await fetch(`${baseUrl}/v1/auth/redeem`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ classCode: klass.code, studentName: 'Cole' }),
  });
  const { token } = (await redeemRes.json()) as AuthRedeemResponse;
  return { studentToken: token, classCode: klass.code };
}

describe('POST /v1/chat', () => {
  it('returns 401 without an Authorization header', async () => {
    const res = await fetch(`${baseUrl}/v1/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ messages: [{ role: 'student', content: 'hi' }] }),
    });
    assert.equal(res.status, 401);
  });

  it('returns 401 when Authorization is not a Bearer token', async () => {
    const res = await fetch(`${baseUrl}/v1/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Basic abc' },
      body: JSON.stringify({ messages: [{ role: 'student', content: 'hi' }] }),
    });
    assert.equal(res.status, 401);
  });

  it('returns 401 for an unrecognized bearer token', async () => {
    const res = await fetch(`${baseUrl}/v1/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer nope' },
      body: JSON.stringify({ messages: [{ role: 'student', content: 'hi' }] }),
    });
    assert.equal(res.status, 401);
  });

  it('returns 400 when messages array is missing', async () => {
    const { studentToken } = await setupStudent();
    const res = await fetch(`${baseUrl}/v1/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${studentToken}` },
      body: JSON.stringify({}),
    });
    assert.equal(res.status, 400);
  });

  it('returns 400 when messages array is empty', async () => {
    const { studentToken } = await setupStudent();
    const res = await fetch(`${baseUrl}/v1/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${studentToken}` },
      body: JSON.stringify({ messages: [] }),
    });
    assert.equal(res.status, 400);
  });

  it('streams stub SSE and emits a done event when no Anthropic key is configured', async () => {
    const { studentToken } = await setupStudent();
    const res = await fetch(`${baseUrl}/v1/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${studentToken}` },
      body: JSON.stringify({
        conversationId: 'conv-test',
        messages: [{ role: 'student', content: 'hi' }],
      }),
    });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'text/event-stream');

    const text = await res.text();
    const tokenFrames = [...text.matchAll(/event: token\ndata: ({.*?})/g)];
    assert.ok(tokenFrames.length > 0, 'expected at least one token frame');
    assert.match(text, /event: done\ndata: {"conversationId":"conv-test"}/);
  });

  it('records a chat_turn row for each successful chat call', async () => {
    const { studentToken } = await setupStudent();
    const before = await db.ChatTurn.count();
    const res = await fetch(`${baseUrl}/v1/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${studentToken}` },
      body: JSON.stringify({ messages: [{ role: 'student', content: 'hi' }] }),
    });
    await res.text(); // drain so persistDuckTurn finishes
    const after_ = await db.ChatTurn.count();
    assert.equal(after_, before + 1);
  });
});
