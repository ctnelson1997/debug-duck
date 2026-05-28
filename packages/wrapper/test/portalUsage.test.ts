import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import type {
  AuthRedeemResponse,
  PortalClassCreateResponse,
  PortalClassUsageResponse,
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

async function redeemStudent(classCode: string, name: string): Promise<string> {
  const res = await fetch(`${baseUrl}/v1/auth/redeem`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ classCode, studentName: name }),
  });
  return ((await res.json()) as AuthRedeemResponse).token;
}

async function chat(studentToken: string, conversationId?: string): Promise<void> {
  const res = await fetch(`${baseUrl}/v1/chat`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${studentToken}` },
    body: JSON.stringify({
      conversationId,
      messages: [{ role: 'student', content: 'hi' }],
    }),
  });
  await res.text(); // drain the SSE so the persistence promises complete
}

describe('GET /portal/classes/:id/usage', () => {
  it('requires auth', async () => {
    const res = await fetch(`${baseUrl}/portal/classes/1/usage`);
    assert.equal(res.status, 401);
  });

  it("returns 404 for another teacher's class", async () => {
    const a = await signInAs('alice@example.edu');
    const klass = await createClass(a.cookie);
    const b = await signInAs('bob@example.edu');
    const res = await fetch(`${baseUrl}/portal/classes/${klass.id}/usage`, {
      headers: { cookie: b.cookie },
    });
    assert.equal(res.status, 404);
  });

  it('returns zero counts for a brand-new class', async () => {
    const { cookie } = await signInAs('alice@example.edu');
    const klass = await createClass(cookie);
    const res = await fetch(`${baseUrl}/portal/classes/${klass.id}/usage`, {
      headers: { cookie },
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as PortalClassUsageResponse;
    assert.equal(body.totalTurnsInPeriod, 0);
    assert.equal(body.totalTokensInInPeriod, 0);
    assert.deepEqual(body.byStudent, []);
  });

  it('aggregates turns per student and orders by busiest', async () => {
    const { cookie } = await signInAs('alice@example.edu');
    const klass = await createClass(cookie);
    const aliceToken = await redeemStudent(klass.code, 'Alice');
    const bobToken = await redeemStudent(klass.code, 'Bob');

    await chat(bobToken);
    await chat(aliceToken);
    await chat(aliceToken);
    await chat(aliceToken);

    const res = await fetch(`${baseUrl}/portal/classes/${klass.id}/usage`, {
      headers: { cookie },
    });
    const body = (await res.json()) as PortalClassUsageResponse;
    assert.equal(body.totalTurnsInPeriod, 4);
    assert.equal(body.byStudent.length, 2);
    assert.equal(body.byStudent[0].studentName, 'Alice');
    assert.equal(body.byStudent[0].turnsInPeriod, 3);
    assert.equal(body.byStudent[1].studentName, 'Bob');
    assert.equal(body.byStudent[1].turnsInPeriod, 1);
  });

  it('ignores turns outside the requested window', async () => {
    const { cookie } = await signInAs('alice@example.edu');
    const klass = await createClass(cookie);
    const aliceToken = await redeemStudent(klass.code, 'Alice');
    await chat(aliceToken);
    await chat(aliceToken);
    // Backdate the first chat_turn outside a 1-hour window
    const all = await db.ChatTurn.findAll({ order: [['createdAt', 'ASC']] });
    await db.ChatTurn.update(
      { createdAt: new Date(Date.now() - 2 * 3600 * 1000) },
      { where: { id: all[0].id } },
    );

    const res = await fetch(`${baseUrl}/portal/classes/${klass.id}/usage?windowSeconds=3600`, {
      headers: { cookie },
    });
    const body = (await res.json()) as PortalClassUsageResponse;
    assert.equal(body.windowSeconds, 3600);
    assert.equal(body.totalTurnsInPeriod, 1);
    assert.equal(body.byStudent[0].turnsInPeriod, 1);
  });

  it('accumulates token totals from usage_records', async () => {
    const { cookie } = await signInAs('alice@example.edu');
    const klass = await createClass(cookie);
    const aliceToken = await redeemStudent(klass.code, 'Alice');
    await chat(aliceToken);
    await chat(aliceToken);

    // Backfill non-zero tokens onto the (stub-mode) usage rows
    await db.UsageRecord.update(
      { tokensIn: 50, tokensOut: 20 },
      { where: {} },
    );

    const res = await fetch(`${baseUrl}/portal/classes/${klass.id}/usage`, {
      headers: { cookie },
    });
    const body = (await res.json()) as PortalClassUsageResponse;
    assert.equal(body.totalTokensInInPeriod, 100);
    assert.equal(body.totalTokensOutInPeriod, 40);
    assert.equal(body.byStudent[0].tokensInInPeriod, 100);
    assert.equal(body.byStudent[0].tokensOutInPeriod, 40);
  });
});
