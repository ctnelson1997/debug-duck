import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { createApp } from '../app.ts';
import { initDb, syncForTests, type Db } from '../db/index.ts';
import type { Mailer } from '../email/mailer.ts';
import { MemoryStorage } from '../storage.ts';
import type {
  PortalClassCreateResponse,
  PortalClassDetailResponse,
  PortalRosterUploadResult,
} from '@debug-duck/contract';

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
  const body = (await res.json()) as PortalClassCreateResponse;
  return body.class;
}

async function uploadCsv(
  cookie: string,
  classId: number,
  csv: string,
): Promise<{ status: number; body: PortalRosterUploadResult }> {
  const form = new FormData();
  form.append('file', new Blob([csv], { type: 'text/csv' }), 'roster.csv');
  const res = await fetch(`${baseUrl}/portal/classes/${classId}/students/roster`, {
    method: 'POST',
    headers: { cookie },
    body: form,
  });
  return { status: res.status, body: (await res.json()) as PortalRosterUploadResult };
}

describe('Auth-gating /portal/classes/:id/students/roster', () => {
  it('rejects without a cookie', async () => {
    const form = new FormData();
    form.append('file', new Blob(['name\nAlice\n']), 'r.csv');
    const res = await fetch(`${baseUrl}/portal/classes/1/students/roster`, {
      method: 'POST',
      body: form,
    });
    assert.equal(res.status, 401);
  });
});

describe('POST /portal/classes/:id/students/roster', () => {
  it('returns 404 for an unknown class', async () => {
    const { cookie } = await signInAs('alice@example.edu');
    const form = new FormData();
    form.append('file', new Blob(['name\nAlice\n']), 'r.csv');
    const res = await fetch(`${baseUrl}/portal/classes/999/students/roster`, {
      method: 'POST',
      headers: { cookie },
      body: form,
    });
    assert.equal(res.status, 404);
  });

  it("returns 404 for another teacher's class", async () => {
    const a = await signInAs('alice@example.edu');
    const klass = await createClass(a.cookie);
    const b = await signInAs('bob@example.edu');
    const form = new FormData();
    form.append('file', new Blob(['name\nAlice\n']), 'r.csv');
    const res = await fetch(`${baseUrl}/portal/classes/${klass.id}/students/roster`, {
      method: 'POST',
      headers: { cookie: b.cookie },
      body: form,
    });
    assert.equal(res.status, 404);
  });

  it('returns 400 when no file is attached', async () => {
    const { cookie } = await signInAs('alice@example.edu');
    const klass = await createClass(cookie);
    const res = await fetch(`${baseUrl}/portal/classes/${klass.id}/students/roster`, {
      method: 'POST',
      headers: { cookie },
      body: new FormData(),
    });
    assert.equal(res.status, 400);
  });

  it('parses a clean CSV and creates students with status invited', async () => {
    const { cookie } = await signInAs('alice@example.edu');
    const klass = await createClass(cookie);
    const csv =
      'name,email,external_id\n' +
      'Alice Smith,alice@example.edu,A1\n' +
      'Bob Jones,bob@example.edu,B2\n' +
      'Carol Stone,,\n';
    const { status, body } = await uploadCsv(cookie, klass.id, csv);
    assert.equal(status, 200);
    assert.equal(body.added, 3);
    assert.equal(body.matched, 0);
    assert.equal(body.skipped, 0);
    assert.deepEqual(body.errors, []);

    const students = await db.Student.findAll({ where: { classId: klass.id }, order: [['name', 'ASC']] });
    assert.equal(students.length, 3);
    assert.equal(students[0].name, 'Alice Smith');
    assert.equal(students[0].email, 'alice@example.edu');
    assert.equal(students[0].externalId, 'A1');
    assert.equal(students[0].status, 'invited');
    assert.equal(students[2].email, null);
  });

  it('is idempotent: re-uploading the same CSV does not duplicate rows', async () => {
    const { cookie } = await signInAs('alice@example.edu');
    const klass = await createClass(cookie);
    const csv = 'name\nAlice\nBob\n';

    const first = await uploadCsv(cookie, klass.id, csv);
    assert.equal(first.body.added, 2);
    assert.equal(first.body.matched, 0);

    const second = await uploadCsv(cookie, klass.id, csv);
    assert.equal(second.body.added, 0);
    assert.equal(second.body.matched, 2);

    const count = await db.Student.count({ where: { classId: klass.id } });
    assert.equal(count, 2);
  });

  it('matches case-insensitively and back-fills missing email/external_id on re-upload', async () => {
    const { cookie } = await signInAs('alice@example.edu');
    const klass = await createClass(cookie);
    await uploadCsv(cookie, klass.id, 'name\nAlice Smith\n');

    const second = await uploadCsv(
      cookie,
      klass.id,
      'name,email,external_id\nalice smith,alice@x.edu,A1\n',
    );
    assert.equal(second.body.added, 0);
    assert.equal(second.body.matched, 1);

    const student = await db.Student.findOne({ where: { classId: klass.id, name: 'Alice Smith' } });
    assert.equal(student?.email, 'alice@x.edu');
    assert.equal(student?.externalId, 'A1');
  });

  it('reports row-level errors without aborting the whole upload', async () => {
    const { cookie } = await signInAs('alice@example.edu');
    const klass = await createClass(cookie);
    const csv = 'name,email\nAlice,alice@x.edu\n,bob@x.edu\nCarol,\n';
    const { body } = await uploadCsv(cookie, klass.id, csv);
    assert.equal(body.added, 2); // Alice + Carol
    assert.equal(body.skipped, 1); // the blank-name row
    assert.equal(body.errors.length, 1);
    assert.equal(body.errors[0].row, 2);
    assert.match(body.errors[0].message, /missing name/);
  });

  it('rejects a CSV missing the name column', async () => {
    const { cookie } = await signInAs('alice@example.edu');
    const klass = await createClass(cookie);
    const csv = 'foo,bar\n1,2\n';
    const { body } = await uploadCsv(cookie, klass.id, csv);
    assert.equal(body.added, 0);
    assert.equal(body.skipped, 1);
    assert.match(body.errors[0].message, /name/);
  });

  it('handles an empty CSV gracefully', async () => {
    const { cookie } = await signInAs('alice@example.edu');
    const klass = await createClass(cookie);
    const { status, body } = await uploadCsv(cookie, klass.id, '');
    assert.equal(status, 200);
    assert.deepEqual(body, { added: 0, matched: 0, skipped: 0, errors: [] });
  });

  it("appears on the class detail's students list after upload", async () => {
    const { cookie } = await signInAs('alice@example.edu');
    const klass = await createClass(cookie);
    await uploadCsv(cookie, klass.id, 'name,email\nAlice,alice@x.edu\nBob,bob@x.edu\n');

    const detailRes = await fetch(`${baseUrl}/portal/classes/${klass.id}`, { headers: { cookie } });
    const detail = (await detailRes.json()) as PortalClassDetailResponse;
    assert.equal(detail.students.length, 2);
    const names = detail.students.map((s) => s.name).sort();
    assert.deepEqual(names, ['Alice', 'Bob']);
  });
});

describe('DELETE /portal/classes/:id/students/:studentId', () => {
  it('removes a student row', async () => {
    const { cookie } = await signInAs('alice@example.edu');
    const klass = await createClass(cookie);
    await uploadCsv(cookie, klass.id, 'name\nAlice\nBob\n');
    const students = await db.Student.findAll({ where: { classId: klass.id }, order: [['name', 'ASC']] });
    const target = students[0].id;

    const res = await fetch(`${baseUrl}/portal/classes/${klass.id}/students/${target}`, {
      method: 'DELETE',
      headers: { cookie },
    });
    assert.equal(res.status, 200);
    const remaining = await db.Student.findAll({ where: { classId: klass.id } });
    assert.equal(remaining.length, 1);
    assert.equal(remaining[0].name, 'Bob');
  });

  it('returns 404 for a student in a different class', async () => {
    const a = await signInAs('alice@example.edu');
    const klassA = await createClass(a.cookie, 'A');
    const klassB = await createClass(a.cookie, 'B');
    await uploadCsv(a.cookie, klassA.id, 'name\nAlice\n');
    const studentA = (await db.Student.findOne({ where: { classId: klassA.id } }))!;

    const res = await fetch(
      `${baseUrl}/portal/classes/${klassB.id}/students/${studentA.id}`,
      { method: 'DELETE', headers: { cookie: a.cookie } },
    );
    assert.equal(res.status, 404);
  });
});
