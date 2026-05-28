import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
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
  db = await initDb(); // defaults to sqlite::memory:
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
  await db.Session.destroy({ where: {}, truncate: true });
  await db.MagicLink.destroy({ where: {}, truncate: true });
  await db.Teacher.destroy({ where: {}, truncate: true });
  mailer.last = undefined;
});

function extractToken(url: string): string {
  const u = new URL(url);
  const t = u.searchParams.get('token');
  if (!t) throw new Error('no token in URL');
  return t;
}

function extractSessionCookie(res: Response): string {
  const setCookie = res.headers.get('set-cookie');
  if (!setCookie) throw new Error('no set-cookie header');
  const [pair] = setCookie.split(';');
  return pair.trim();
}

describe('POST /portal/auth/request', () => {
  it('returns 200 even for an empty email and does not call the mailer', async () => {
    const res = await fetch(`${baseUrl}/portal/auth/request`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: '' }),
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as { ok: boolean };
    assert.equal(body.ok, true);
    assert.equal(mailer.last, undefined);
  });

  it('returns 200 for a malformed email and does not call the mailer', async () => {
    const res = await fetch(`${baseUrl}/portal/auth/request`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'not-an-email' }),
    });
    assert.equal(res.status, 200);
    assert.equal(mailer.last, undefined);
  });

  it('sends a magic link for a well-formed email and creates a teacher row', async () => {
    const res = await fetch(`${baseUrl}/portal/auth/request`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'teacher@example.edu' }),
    });
    assert.equal(res.status, 200);
    assert.ok(mailer.last, 'mailer should have been called');
    assert.equal(mailer.last!.to, 'teacher@example.edu');
    assert.match(mailer.last!.url, /\/auth\/redeem\?token=[a-f0-9]+/);

    const teacher = await db.Teacher.findOne({ where: { email: 'teacher@example.edu' } });
    assert.ok(teacher, 'teacher row should exist');
  });

  it('normalizes email to lowercase and trims', async () => {
    await fetch(`${baseUrl}/portal/auth/request`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: '  Teacher@Example.EDU ' }),
    });
    const teacher = await db.Teacher.findOne({ where: { email: 'teacher@example.edu' } });
    assert.ok(teacher);
  });
});

describe('POST /portal/auth/redeem', () => {
  it('returns 400 when token is missing', async () => {
    const res = await fetch(`${baseUrl}/portal/auth/redeem`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(res.status, 400);
  });

  it('returns 401 for an invalid token', async () => {
    const res = await fetch(`${baseUrl}/portal/auth/redeem`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: 'nonsense' }),
    });
    assert.equal(res.status, 401);
  });

  it('returns the teacher and sets a session cookie on a valid token', async () => {
    await fetch(`${baseUrl}/portal/auth/request`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'teacher@example.edu' }),
    });
    const token = extractToken(mailer.last!.url);

    const res = await fetch(`${baseUrl}/portal/auth/redeem`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token }),
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as { teacher: { email: string } };
    assert.equal(body.teacher.email, 'teacher@example.edu');

    const cookie = res.headers.get('set-cookie');
    assert.ok(cookie?.startsWith('dd_session='), `expected dd_session cookie, got: ${cookie}`);
    assert.match(cookie!, /HttpOnly/i);
    assert.match(cookie!, /SameSite=Lax/i);
  });

  it('refuses to redeem the same token twice', async () => {
    await fetch(`${baseUrl}/portal/auth/request`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'teacher@example.edu' }),
    });
    const token = extractToken(mailer.last!.url);

    const first = await fetch(`${baseUrl}/portal/auth/redeem`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token }),
    });
    assert.equal(first.status, 200);

    const second = await fetch(`${baseUrl}/portal/auth/redeem`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token }),
    });
    assert.equal(second.status, 401);
  });
});

describe('GET /portal/auth/me', () => {
  it('returns 401 without a cookie', async () => {
    const res = await fetch(`${baseUrl}/portal/auth/me`);
    assert.equal(res.status, 401);
  });

  it('returns the teacher with a valid session cookie', async () => {
    await fetch(`${baseUrl}/portal/auth/request`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'teacher@example.edu' }),
    });
    const token = extractToken(mailer.last!.url);
    const redeem = await fetch(`${baseUrl}/portal/auth/redeem`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token }),
    });
    const cookie = extractSessionCookie(redeem);

    const me = await fetch(`${baseUrl}/portal/auth/me`, {
      headers: { cookie },
    });
    assert.equal(me.status, 200);
    const body = (await me.json()) as { teacher: { email: string } };
    assert.equal(body.teacher.email, 'teacher@example.edu');
  });
});

describe('POST /portal/auth/signout', () => {
  it('destroys the session so /me returns 401 after', async () => {
    await fetch(`${baseUrl}/portal/auth/request`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'teacher@example.edu' }),
    });
    const token = extractToken(mailer.last!.url);
    const redeem = await fetch(`${baseUrl}/portal/auth/redeem`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token }),
    });
    const cookie = extractSessionCookie(redeem);

    const signout = await fetch(`${baseUrl}/portal/auth/signout`, {
      method: 'POST',
      headers: { cookie },
    });
    assert.equal(signout.status, 200);

    const me = await fetch(`${baseUrl}/portal/auth/me`, {
      headers: { cookie },
    });
    assert.equal(me.status, 401);
  });
});
