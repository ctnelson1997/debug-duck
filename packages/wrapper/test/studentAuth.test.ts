import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { createApp } from '../app.ts';
import { initDb, syncForTests, type Db } from '../db/index.ts';
import { hashToken } from '../auth/tokens.ts';
import type { Mailer } from '../email/mailer.ts';
import { MemoryStorage } from '../storage.ts';
import type { AuthRedeemResponse, PortalClassCreateResponse } from '@debug-duck/contract';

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

async function createClass(cookie: string, name: string): Promise<PortalClassCreateResponse['class']> {
  const res = await fetch(`${baseUrl}/portal/classes`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({ name, codePrefix: 'CS' }),
  });
  const body = (await res.json()) as PortalClassCreateResponse;
  return body.class;
}

describe('POST /v1/auth/redeem (DB-backed)', () => {
  it('returns 400 when classCode is missing', async () => {
    const res = await fetch(`${baseUrl}/v1/auth/redeem`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(res.status, 400);
  });

  it('returns 400 when classCode is only whitespace', async () => {
    const res = await fetch(`${baseUrl}/v1/auth/redeem`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ classCode: '   ' }),
    });
    assert.equal(res.status, 400);
  });

  it('returns 404 for an unknown class code', async () => {
    const res = await fetch(`${baseUrl}/v1/auth/redeem`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ classCode: 'NOPE-1234' }),
    });
    assert.equal(res.status, 404);
  });

  it('matches a roster student by name (case-insensitive), upgrades to active, and stores a token', async () => {
    const { cookie } = await signInAs('alice@example.edu');
    const klass = await createClass(cookie, 'CS101');
    await db.Student.create({
      classId: klass.id,
      name: 'Cole Nelson',
      email: 'cole@example.edu',
      externalId: null,
      status: 'invited',
      lastActiveAt: null,
    });

    const res = await fetch(`${baseUrl}/v1/auth/redeem`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ classCode: klass.code, studentName: 'cole nelson' }),
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as AuthRedeemResponse;
    assert.equal(body.classId, klass.code);
    assert.equal(body.displayName, 'Cole Nelson'); // original capitalization preserved
    assert.match(body.token, /^[a-f0-9]{64}$/);

    const updated = await db.Student.findOne({ where: { classId: klass.id, name: 'Cole Nelson' } });
    assert.equal(updated?.status, 'active');
    assert.ok(updated?.lastActiveAt instanceof Date, 'lastActiveAt should be set');

    const tokens = await db.StudentToken.findAll({ where: { studentId: updated!.id } });
    assert.equal(tokens.length, 1);
    assert.equal(tokens[0].tokenHash, hashToken(body.token));
  });

  it('creates an unrostered student when name does not match the roster', async () => {
    const { cookie } = await signInAs('alice@example.edu');
    const klass = await createClass(cookie, 'CS101');

    const res = await fetch(`${baseUrl}/v1/auth/redeem`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ classCode: klass.code, studentName: 'Stranger Danger' }),
    });
    assert.equal(res.status, 200);

    const created = await db.Student.findOne({
      where: { classId: klass.id, name: 'Stranger Danger' },
    });
    assert.ok(created);
    assert.equal(created!.status, 'unrostered');
  });

  it('defaults displayName to "Student" when none is provided', async () => {
    const { cookie } = await signInAs('alice@example.edu');
    const klass = await createClass(cookie, 'CS101');

    const res = await fetch(`${baseUrl}/v1/auth/redeem`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ classCode: klass.code }),
    });
    const body = (await res.json()) as AuthRedeemResponse;
    assert.equal(body.displayName, 'Student');
  });

  it('issues a fresh token on every redemption, preserving prior tokens', async () => {
    const { cookie } = await signInAs('alice@example.edu');
    const klass = await createClass(cookie, 'CS101');

    const first = (await (await fetch(`${baseUrl}/v1/auth/redeem`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ classCode: klass.code, studentName: 'Cole' }),
    })).json()) as AuthRedeemResponse;

    const second = (await (await fetch(`${baseUrl}/v1/auth/redeem`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ classCode: klass.code, studentName: 'Cole' }),
    })).json()) as AuthRedeemResponse;

    assert.notEqual(first.token, second.token);
    const tokens = await db.StudentToken.findAll();
    assert.equal(tokens.length, 2);
  });
});
