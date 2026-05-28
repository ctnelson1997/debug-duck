import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import type { PortalClassCreateResponse, PortalClassSettingsResponse } from '@debug-duck/contract';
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

async function createClass(cookie: string): Promise<PortalClassCreateResponse['class']> {
  const res = await fetch(`${baseUrl}/portal/classes`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({ name: 'CS101' }),
  });
  return ((await res.json()) as PortalClassCreateResponse).class;
}

describe('GET /portal/classes/:id/settings', () => {
  it('requires auth', async () => {
    const res = await fetch(`${baseUrl}/portal/classes/1/settings`);
    assert.equal(res.status, 401);
  });

  it('returns default settings + allowed models for a newly created class', async () => {
    const { cookie } = await signInAs('alice@example.edu');
    const klass = await createClass(cookie);

    const res = await fetch(`${baseUrl}/portal/classes/${klass.id}/settings`, {
      headers: { cookie },
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as PortalClassSettingsResponse;
    assert.equal(body.settings.classId, klass.id);
    assert.equal(body.settings.model, 'claude-sonnet-4-6');
    assert.equal(body.settings.systemPromptAddendum, '');
    assert.equal(body.settings.rateLimitPerPeriod, null);
    assert.equal(body.settings.periodSeconds, 86_400);
    assert.ok(body.allowedModels.some((m) => m.id === 'claude-sonnet-4-6'));
  });

  it("returns 404 for another teacher's class", async () => {
    const a = await signInAs('alice@example.edu');
    const klass = await createClass(a.cookie);
    const b = await signInAs('bob@example.edu');
    const res = await fetch(`${baseUrl}/portal/classes/${klass.id}/settings`, {
      headers: { cookie: b.cookie },
    });
    assert.equal(res.status, 404);
  });
});

describe('PATCH /portal/classes/:id/settings', () => {
  it('updates model and addendum and persists them', async () => {
    const { cookie } = await signInAs('alice@example.edu');
    const klass = await createClass(cookie);
    const res = await fetch(`${baseUrl}/portal/classes/${klass.id}/settings`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({
        model: 'claude-haiku-4-5',
        systemPromptAddendum: 'Constrain examples to Python only.',
      }),
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as PortalClassSettingsResponse;
    assert.equal(body.settings.model, 'claude-haiku-4-5');
    assert.equal(body.settings.systemPromptAddendum, 'Constrain examples to Python only.');

    // Persisted: read it back via GET
    const reread = (await (
      await fetch(`${baseUrl}/portal/classes/${klass.id}/settings`, { headers: { cookie } })
    ).json()) as PortalClassSettingsResponse;
    assert.equal(reread.settings.model, 'claude-haiku-4-5');
  });

  it('rejects a disallowed model with 400', async () => {
    const { cookie } = await signInAs('alice@example.edu');
    const klass = await createClass(cookie);
    const res = await fetch(`${baseUrl}/portal/classes/${klass.id}/settings`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ model: 'gpt-5' }),
    });
    assert.equal(res.status, 400);
  });

  it('accepts a rate limit and period', async () => {
    const { cookie } = await signInAs('alice@example.edu');
    const klass = await createClass(cookie);
    const res = await fetch(`${baseUrl}/portal/classes/${klass.id}/settings`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ rateLimitPerPeriod: 10, periodSeconds: 3600 }),
    });
    const body = (await res.json()) as PortalClassSettingsResponse;
    assert.equal(body.settings.rateLimitPerPeriod, 10);
    assert.equal(body.settings.periodSeconds, 3600);
  });

  it('clearing the limit accepts null', async () => {
    const { cookie } = await signInAs('alice@example.edu');
    const klass = await createClass(cookie);
    await fetch(`${baseUrl}/portal/classes/${klass.id}/settings`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ rateLimitPerPeriod: 5 }),
    });
    const res = await fetch(`${baseUrl}/portal/classes/${klass.id}/settings`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ rateLimitPerPeriod: null }),
    });
    const body = (await res.json()) as PortalClassSettingsResponse;
    assert.equal(body.settings.rateLimitPerPeriod, null);
  });

  it('rejects an over-long addendum', async () => {
    const { cookie } = await signInAs('alice@example.edu');
    const klass = await createClass(cookie);
    const res = await fetch(`${baseUrl}/portal/classes/${klass.id}/settings`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ systemPromptAddendum: 'x'.repeat(10_000) }),
    });
    assert.equal(res.status, 400);
  });
});

describe('chat behavior driven by settings', () => {
  async function setup(): Promise<{ studentToken: string; klassId: number; cookie: string }> {
    const { cookie } = await signInAs('alice@example.edu');
    const klass = await createClass(cookie);
    const redeemRes = await fetch(`${baseUrl}/v1/auth/redeem`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ classCode: klass.code, studentName: 'Cole' }),
    });
    const { token } = (await redeemRes.json()) as { token: string };
    return { studentToken: token, klassId: klass.id, cookie };
  }

  function reassemble(sse: string): string {
    return [...sse.matchAll(/event: token\ndata: ({.*?})/g)]
      .map((m) => (JSON.parse(m[1]) as { text: string }).text)
      .join('');
  }

  it('honors the selected model in the stub response', async () => {
    const { studentToken, klassId, cookie } = await setup();
    await fetch(`${baseUrl}/portal/classes/${klassId}/settings`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ model: 'claude-haiku-4-5' }),
    });

    const res = await fetch(`${baseUrl}/v1/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${studentToken}` },
      body: JSON.stringify({ messages: [{ role: 'student', content: 'hi' }] }),
    });
    const body = reassemble(await res.text());
    assert.match(body, /model=claude-haiku-4-5/);
  });

  it('honors a system-prompt addendum (the stub leaks its length)', async () => {
    const { studentToken, klassId, cookie } = await setup();
    await fetch(`${baseUrl}/portal/classes/${klassId}/settings`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ systemPromptAddendum: 'Focus on Python only.' }),
    });

    const res = await fetch(`${baseUrl}/v1/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${studentToken}` },
      body: JSON.stringify({ messages: [{ role: 'student', content: 'hi' }] }),
    });
    const body = reassemble(await res.text());
    assert.match(body, /addendum_len=21/);
  });

  it('enforces the rate limit with 429 once the per-period budget is spent', async () => {
    const { studentToken, klassId, cookie } = await setup();
    await fetch(`${baseUrl}/portal/classes/${klassId}/settings`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ rateLimitPerPeriod: 2, periodSeconds: 3600 }),
    });

    // Drain the SSE body so persistDuckTurn finishes before the next request.
    const send = async () => {
      const res = await fetch(`${baseUrl}/v1/chat`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${studentToken}` },
        body: JSON.stringify({ messages: [{ role: 'student', content: 'hi' }] }),
      });
      const body = await res.text();
      return { status: res.status, body };
    };

    assert.equal((await send()).status, 200);
    assert.equal((await send()).status, 200);
    const third = await send();
    assert.equal(third.status, 429);
    const errorBody = JSON.parse(third.body) as { error: { message: string } };
    assert.match(errorBody.error.message, /rate limit/i);
  });

  it('rate limit resets when old chat_turns roll out of the window', async () => {
    const { studentToken, klassId, cookie } = await setup();
    await fetch(`${baseUrl}/portal/classes/${klassId}/settings`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ rateLimitPerPeriod: 1, periodSeconds: 3600 }),
    });

    const send = async () => {
      const res = await fetch(`${baseUrl}/v1/chat`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${studentToken}` },
        body: JSON.stringify({ messages: [{ role: 'student', content: 'hi' }] }),
      });
      await res.text();
      return res.status;
    };

    assert.equal(await send(), 200);
    assert.equal(await send(), 429);

    // Backdate the existing turn so it falls out of the 3600s window.
    await db.ChatTurn.update(
      { createdAt: new Date(Date.now() - 4000 * 1000) },
      { where: {} },
    );

    assert.equal(await send(), 200);
  });
});
