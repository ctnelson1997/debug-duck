import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { createApp } from '../app.ts';
import { initDb, syncForTests, type Db } from '../db/index.ts';
import type { Mailer } from '../email/mailer.ts';
import { MemoryStorage } from '../storage.ts';
import type { PortalClassCreateResponse, PortalClassDetailResponse, PortalClassListResponse } from '@debug-duck/contract';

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
  const url = new URL(mailer.last!.url);
  const token = url.searchParams.get('token')!;
  const redeem = await fetch(`${baseUrl}/portal/auth/redeem`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token }),
  });
  const setCookie = redeem.headers.get('set-cookie')!;
  return { cookie: setCookie.split(';')[0].trim() };
}

describe('Auth-gating /portal/classes', () => {
  it('rejects GET /portal/classes without a cookie', async () => {
    const res = await fetch(`${baseUrl}/portal/classes`);
    assert.equal(res.status, 401);
  });

  it('rejects POST /portal/classes without a cookie', async () => {
    const res = await fetch(`${baseUrl}/portal/classes`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'CS101' }),
    });
    assert.equal(res.status, 401);
  });
});

describe('GET /portal/classes', () => {
  it('returns an empty list for a teacher with no classes', async () => {
    const { cookie } = await signInAs('alice@example.edu');
    const res = await fetch(`${baseUrl}/portal/classes`, { headers: { cookie } });
    assert.equal(res.status, 200);
    const body = (await res.json()) as PortalClassListResponse;
    assert.deepEqual(body.classes, []);
  });

  it('returns the signed-in teacher\'s classes only', async () => {
    const a = await signInAs('alice@example.edu');
    await fetch(`${baseUrl}/portal/classes`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: a.cookie },
      body: JSON.stringify({ name: 'CS101' }),
    });

    const b = await signInAs('bob@example.edu');
    const bRes = await fetch(`${baseUrl}/portal/classes`, { headers: { cookie: b.cookie } });
    const bBody = (await bRes.json()) as PortalClassListResponse;
    assert.equal(bBody.classes.length, 0, 'bob should not see alice\'s class');

    const aRes = await fetch(`${baseUrl}/portal/classes`, { headers: { cookie: a.cookie } });
    const aBody = (await aRes.json()) as PortalClassListResponse;
    assert.equal(aBody.classes.length, 1);
    assert.equal(aBody.classes[0].name, 'CS101');
  });
});

describe('POST /portal/classes', () => {
  it('returns 400 when name is missing', async () => {
    const { cookie } = await signInAs('alice@example.edu');
    const res = await fetch(`${baseUrl}/portal/classes`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({}),
    });
    assert.equal(res.status, 400);
  });

  it('creates a class with a generated code using the prefix when supplied', async () => {
    const { cookie } = await signInAs('alice@example.edu');
    const res = await fetch(`${baseUrl}/portal/classes`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ name: 'Intro to Programming', codePrefix: 'cs101' }),
    });
    assert.equal(res.status, 201);
    const body = (await res.json()) as PortalClassCreateResponse;
    assert.equal(body.class.name, 'Intro to Programming');
    assert.match(body.class.code, /^CS101-[A-Z0-9]{4}$/);
    assert.equal(body.class.studentCount, 0);
  });

  it('falls back to a default prefix when none is supplied', async () => {
    const { cookie } = await signInAs('alice@example.edu');
    const res = await fetch(`${baseUrl}/portal/classes`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ name: 'Survey of CS' }),
    });
    assert.equal(res.status, 201);
    const body = (await res.json()) as PortalClassCreateResponse;
    assert.match(body.class.code, /^CLASS-[A-Z0-9]{4}$/);
  });

  it('strips disallowed prefix characters and uppercases', async () => {
    const { cookie } = await signInAs('alice@example.edu');
    const res = await fetch(`${baseUrl}/portal/classes`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ name: 'CS', codePrefix: ' cs!@#101-fa26 ' }),
    });
    const body = (await res.json()) as PortalClassCreateResponse;
    assert.match(body.class.code, /^CS101-FA26-[A-Z0-9]{4}$/);
  });

  it('generates unique codes across many classes', async () => {
    const { cookie } = await signInAs('alice@example.edu');
    const codes = new Set<string>();
    for (let i = 0; i < 20; i++) {
      const res = await fetch(`${baseUrl}/portal/classes`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie },
        body: JSON.stringify({ name: `Section ${i}`, codePrefix: 'X' }),
      });
      const body = (await res.json()) as PortalClassCreateResponse;
      codes.add(body.class.code);
    }
    assert.equal(codes.size, 20);
  });
});

describe('GET /portal/classes/:id', () => {
  it('returns 404 for a non-existent id', async () => {
    const { cookie } = await signInAs('alice@example.edu');
    const res = await fetch(`${baseUrl}/portal/classes/999`, { headers: { cookie } });
    assert.equal(res.status, 404);
  });

  it("returns 404 for another teacher's class", async () => {
    const a = await signInAs('alice@example.edu');
    const createRes = await fetch(`${baseUrl}/portal/classes`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: a.cookie },
      body: JSON.stringify({ name: 'CS101' }),
    });
    const created = (await createRes.json()) as PortalClassCreateResponse;

    const b = await signInAs('bob@example.edu');
    const res = await fetch(`${baseUrl}/portal/classes/${created.class.id}`, {
      headers: { cookie: b.cookie },
    });
    assert.equal(res.status, 404);
  });

  it("returns the class and an empty students array", async () => {
    const { cookie } = await signInAs('alice@example.edu');
    const created = (await (await fetch(`${baseUrl}/portal/classes`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ name: 'CS101' }),
    })).json()) as PortalClassCreateResponse;

    const res = await fetch(`${baseUrl}/portal/classes/${created.class.id}`, { headers: { cookie } });
    assert.equal(res.status, 200);
    const body = (await res.json()) as PortalClassDetailResponse;
    assert.equal(body.class.id, created.class.id);
    assert.equal(body.class.name, 'CS101');
    assert.deepEqual(body.students, []);
  });
});

describe('PATCH /portal/classes/:id', () => {
  it("updates the class name", async () => {
    const { cookie } = await signInAs('alice@example.edu');
    const created = (await (await fetch(`${baseUrl}/portal/classes`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ name: 'CS101' }),
    })).json()) as PortalClassCreateResponse;

    const res = await fetch(`${baseUrl}/portal/classes/${created.class.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ name: 'CS101 — Fall 2026' }),
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as PortalClassCreateResponse;
    assert.equal(body.class.name, 'CS101 — Fall 2026');
    assert.equal(body.class.code, created.class.code, 'code should not change');
  });

  it("rejects an empty name", async () => {
    const { cookie } = await signInAs('alice@example.edu');
    const created = (await (await fetch(`${baseUrl}/portal/classes`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ name: 'CS101' }),
    })).json()) as PortalClassCreateResponse;

    const res = await fetch(`${baseUrl}/portal/classes/${created.class.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ name: '   ' }),
    });
    assert.equal(res.status, 400);
  });
});
