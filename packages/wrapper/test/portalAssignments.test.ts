import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import type {
  AuthRedeemResponse,
  PortalAssignmentDetailResponse,
  PortalAssignmentListResponse,
  PortalClassCreateResponse,
  StudentAssignmentListResponse,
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
let storage: MemoryStorage;

before(async () => {
  db = await initDb();
  await syncForTests(db.sequelize);
  mailer = new CapturingMailer();
  storage = new MemoryStorage();
  const app = createApp({
    anthropic: null,
    db,
    mailer,
    magicLink: { portalBaseUrl: 'http://localhost:5173' },
    session: { cookieName: 'dd_session', cookieSecure: false },
    storage,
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

async function createAssignment(
  cookie: string,
  classId: number,
  name = 'HW1',
  description = '',
): Promise<{ id: number; name: string }> {
  const res = await fetch(`${baseUrl}/portal/classes/${classId}/assignments`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({ name, description }),
  });
  const body = (await res.json()) as PortalAssignmentDetailResponse;
  return body.assignment;
}

async function uploadMaterial(
  cookie: string,
  classId: number,
  assignmentId: number,
  filename: string,
  content: string | Buffer,
  mime: string,
): Promise<Response> {
  const form = new FormData();
  const blob = new Blob([content], { type: mime });
  form.append('file', blob, filename);
  return fetch(`${baseUrl}/portal/classes/${classId}/assignments/${assignmentId}/materials`, {
    method: 'POST',
    headers: { cookie },
    body: form,
  });
}

describe('Auth-gating /portal/classes/:id/assignments', () => {
  it('rejects without a cookie', async () => {
    const res = await fetch(`${baseUrl}/portal/classes/1/assignments`);
    assert.equal(res.status, 401);
  });
});

describe('GET /portal/classes/:id/assignments', () => {
  it("returns 404 for another teacher's class", async () => {
    const a = await signInAs('alice@example.edu');
    const klass = await createClass(a.cookie);
    const b = await signInAs('bob@example.edu');
    const res = await fetch(`${baseUrl}/portal/classes/${klass.id}/assignments`, {
      headers: { cookie: b.cookie },
    });
    assert.equal(res.status, 404);
  });

  it('returns an empty list for a new class', async () => {
    const { cookie } = await signInAs('alice@example.edu');
    const klass = await createClass(cookie);
    const res = await fetch(`${baseUrl}/portal/classes/${klass.id}/assignments`, {
      headers: { cookie },
    });
    const body = (await res.json()) as PortalAssignmentListResponse;
    assert.deepEqual(body.assignments, []);
  });
});

describe('POST /portal/classes/:id/assignments', () => {
  it('returns 400 when name is missing', async () => {
    const { cookie } = await signInAs('alice@example.edu');
    const klass = await createClass(cookie);
    const res = await fetch(`${baseUrl}/portal/classes/${klass.id}/assignments`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ description: 'no name' }),
    });
    assert.equal(res.status, 400);
  });

  it('creates an assignment and returns it with zero materials', async () => {
    const { cookie } = await signInAs('alice@example.edu');
    const klass = await createClass(cookie);
    const res = await fetch(`${baseUrl}/portal/classes/${klass.id}/assignments`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ name: 'hw4', description: 'recursion practice' }),
    });
    assert.equal(res.status, 201);
    const body = (await res.json()) as PortalAssignmentDetailResponse;
    assert.equal(body.assignment.name, 'hw4');
    assert.equal(body.assignment.description, 'recursion practice');
    assert.equal(body.assignment.materialCount, 0);
    assert.deepEqual(body.assignment.materials, []);
  });
});

describe('PATCH /portal/classes/:id/assignments/:aid', () => {
  it('archives and unarchives an assignment', async () => {
    const { cookie } = await signInAs('alice@example.edu');
    const klass = await createClass(cookie);
    const a = await createAssignment(cookie, klass.id, 'hw1');

    let res = await fetch(`${baseUrl}/portal/classes/${klass.id}/assignments/${a.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ archived: true }),
    });
    let body = (await res.json()) as PortalAssignmentDetailResponse;
    assert.ok(body.assignment.archivedAt, 'archivedAt should be set');

    res = await fetch(`${baseUrl}/portal/classes/${klass.id}/assignments/${a.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ archived: false }),
    });
    body = (await res.json()) as PortalAssignmentDetailResponse;
    assert.equal(body.assignment.archivedAt, null);
  });

  it('rejects an empty name', async () => {
    const { cookie } = await signInAs('alice@example.edu');
    const klass = await createClass(cookie);
    const a = await createAssignment(cookie, klass.id, 'hw1');
    const res = await fetch(`${baseUrl}/portal/classes/${klass.id}/assignments/${a.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ name: '   ' }),
    });
    assert.equal(res.status, 400);
  });
});

describe('POST /portal/classes/:id/assignments/:aid/materials', () => {
  it('uploads a text-like material and marks it isTextLike', async () => {
    const { cookie } = await signInAs('alice@example.edu');
    const klass = await createClass(cookie);
    const a = await createAssignment(cookie, klass.id, 'hw1');

    const res = await uploadMaterial(
      cookie,
      klass.id,
      a.id,
      'rubric.md',
      '# Rubric\n- Implement DFS\n',
      'text/markdown',
    );
    assert.equal(res.status, 201);
    const body = (await res.json()) as { material: { filename: string; isTextLike: boolean; sizeBytes: number } };
    assert.equal(body.material.filename, 'rubric.md');
    assert.equal(body.material.isTextLike, true);
    assert.ok(body.material.sizeBytes > 0);
  });

  it('uploads a binary material and marks it !isTextLike', async () => {
    const { cookie } = await signInAs('alice@example.edu');
    const klass = await createClass(cookie);
    const a = await createAssignment(cookie, klass.id, 'hw1');

    const res = await uploadMaterial(
      cookie,
      klass.id,
      a.id,
      'cover.png',
      Buffer.from([0x89, 0x50, 0x4e, 0x47]),
      'image/png',
    );
    assert.equal(res.status, 201);
    const body = (await res.json()) as { material: { isTextLike: boolean } };
    assert.equal(body.material.isTextLike, false);
  });

  it('returns 400 when no file is attached', async () => {
    const { cookie } = await signInAs('alice@example.edu');
    const klass = await createClass(cookie);
    const a = await createAssignment(cookie, klass.id, 'hw1');
    const res = await fetch(`${baseUrl}/portal/classes/${klass.id}/assignments/${a.id}/materials`, {
      method: 'POST',
      headers: { cookie },
      body: new FormData(),
    });
    assert.equal(res.status, 400);
  });

  it("returns 404 for another teacher's assignment", async () => {
    const a1 = await signInAs('alice@example.edu');
    const klass = await createClass(a1.cookie);
    const assignment = await createAssignment(a1.cookie, klass.id, 'hw1');
    const b = await signInAs('bob@example.edu');
    const res = await uploadMaterial(b.cookie, klass.id, assignment.id, 'x.md', 'hello', 'text/markdown');
    assert.equal(res.status, 404);
  });

  it('download returns the bytes verbatim', async () => {
    const { cookie } = await signInAs('alice@example.edu');
    const klass = await createClass(cookie);
    const a = await createAssignment(cookie, klass.id, 'hw1');
    const upload = await uploadMaterial(cookie, klass.id, a.id, 'note.txt', 'hello world', 'text/plain');
    const mid = ((await upload.json()) as { material: { id: number } }).material.id;

    const res = await fetch(
      `${baseUrl}/portal/classes/${klass.id}/assignments/${a.id}/materials/${mid}/download`,
      { headers: { cookie } },
    );
    assert.equal(res.status, 200);
    assert.equal(await res.text(), 'hello world');
  });

  it('delete removes the row and the storage blob', async () => {
    const { cookie } = await signInAs('alice@example.edu');
    const klass = await createClass(cookie);
    const a = await createAssignment(cookie, klass.id, 'hw1');
    const upload = await uploadMaterial(cookie, klass.id, a.id, 'note.txt', 'hello', 'text/plain');
    const mid = ((await upload.json()) as { material: { id: number } }).material.id;
    const before = storage.size();

    const res = await fetch(
      `${baseUrl}/portal/classes/${klass.id}/assignments/${a.id}/materials/${mid}`,
      { method: 'DELETE', headers: { cookie } },
    );
    assert.equal(res.status, 200);
    assert.equal(await db.AssignmentMaterial.count(), 0);
    assert.equal(storage.size(), before - 1);
  });
});

describe('GET /v1/assignments (student-facing)', () => {
  it('returns 401 without a bearer token', async () => {
    const res = await fetch(`${baseUrl}/v1/assignments`);
    assert.equal(res.status, 401);
  });

  it('lists active assignments scoped to the student\'s class only', async () => {
    const { cookie } = await signInAs('alice@example.edu');
    const klassA = await createClass(cookie, 'CS101');
    const klassB = await createClass(cookie, 'CS201');
    await createAssignment(cookie, klassA.id, 'hw1', 'first');
    await createAssignment(cookie, klassA.id, 'hw2', 'second');
    await createAssignment(cookie, klassB.id, 'CS201-hw1');

    const redeem = await fetch(`${baseUrl}/v1/auth/redeem`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ classCode: klassA.code, studentName: 'Alice' }),
    });
    const { token } = (await redeem.json()) as AuthRedeemResponse;

    const res = await fetch(`${baseUrl}/v1/assignments`, {
      headers: { authorization: `Bearer ${token}` },
    });
    const body = (await res.json()) as StudentAssignmentListResponse;
    const names = body.assignments.map((a) => a.name).sort();
    assert.deepEqual(names, ['hw1', 'hw2']);
  });

  it('hides archived assignments', async () => {
    const { cookie } = await signInAs('alice@example.edu');
    const klass = await createClass(cookie);
    const hw1 = await createAssignment(cookie, klass.id, 'hw1');
    await createAssignment(cookie, klass.id, 'hw2');
    await fetch(`${baseUrl}/portal/classes/${klass.id}/assignments/${hw1.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ archived: true }),
    });

    const redeem = await fetch(`${baseUrl}/v1/auth/redeem`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ classCode: klass.code, studentName: 'Alice' }),
    });
    const { token } = (await redeem.json()) as AuthRedeemResponse;

    const res = await fetch(`${baseUrl}/v1/assignments`, {
      headers: { authorization: `Bearer ${token}` },
    });
    const body = (await res.json()) as StudentAssignmentListResponse;
    assert.equal(body.assignments.length, 1);
    assert.equal(body.assignments[0].name, 'hw2');
  });
});

describe('chat with assignmentId', () => {
  async function setupStudent(): Promise<{
    cookie: string;
    classId: number;
    studentToken: string;
    klassCode: string;
  }> {
    const { cookie } = await signInAs('alice@example.edu');
    const klass = await createClass(cookie);
    const redeem = await fetch(`${baseUrl}/v1/auth/redeem`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ classCode: klass.code, studentName: 'Alice' }),
    });
    const { token } = (await redeem.json()) as AuthRedeemResponse;
    return { cookie, classId: klass.id, studentToken: token, klassCode: klass.code };
  }

  it('returns 404 when assignmentId does not exist for the student\'s class', async () => {
    const { studentToken } = await setupStudent();
    const res = await fetch(`${baseUrl}/v1/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${studentToken}` },
      body: JSON.stringify({ messages: [{ role: 'student', content: 'hi' }], assignmentId: 999 }),
    });
    assert.equal(res.status, 404);
  });

  it('refuses an archived assignment', async () => {
    const { cookie, classId, studentToken } = await setupStudent();
    const a = await createAssignment(cookie, classId, 'hw1');
    await fetch(`${baseUrl}/portal/classes/${classId}/assignments/${a.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ archived: true }),
    });
    const res = await fetch(`${baseUrl}/v1/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${studentToken}` },
      body: JSON.stringify({ messages: [{ role: 'student', content: 'hi' }], assignmentId: a.id }),
    });
    assert.equal(res.status, 404);
  });

  it('records assignmentId on chat_turn and conversation when supplied', async () => {
    const { cookie, classId, studentToken } = await setupStudent();
    const a = await createAssignment(cookie, classId, 'hw1', 'recursion');
    const res = await fetch(`${baseUrl}/v1/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${studentToken}` },
      body: JSON.stringify({
        conversationId: 'conv-1',
        messages: [{ role: 'student', content: 'help me' }],
        assignmentId: a.id,
      }),
    });
    await res.text();

    const conv = await db.Conversation.findOne({ where: { clientId: 'conv-1' } });
    assert.equal(conv?.assignmentId, a.id);
    const turns = await db.ChatTurn.findAll();
    assert.equal(turns.length, 1);
    assert.equal(turns[0].assignmentId, a.id);
  });

  it('injects text-like material content into the system prompt (visible via stub leak)', async () => {
    const { cookie, classId, studentToken } = await setupStudent();
    const a = await createAssignment(cookie, classId, 'hw1');
    await uploadMaterial(cookie, classId, a.id, 'rubric.md', 'Rubric body', 'text/markdown');

    const res = await fetch(`${baseUrl}/v1/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${studentToken}` },
      body: JSON.stringify({
        messages: [{ role: 'student', content: 'help me' }],
        assignmentId: a.id,
      }),
    });
    const text = await res.text();
    const reassembled = [...text.matchAll(/event: token\ndata: ({.*?})/g)]
      .map((m) => (JSON.parse(m[1]) as { text: string }).text)
      .join('');
    assert.match(reassembled, new RegExp(`assignment=${a.id}`));
    // "Rubric body" is 11 chars; that count appears in the stub's material_chars leak (plus formatting).
    assert.match(reassembled, /material_chars=[1-9]\d+/);
  });

  it('omits material content for binary uploads', async () => {
    const { cookie, classId, studentToken } = await setupStudent();
    const a = await createAssignment(cookie, classId, 'hw1');
    await uploadMaterial(cookie, classId, a.id, 'spec.pdf', Buffer.from([0x25, 0x50, 0x44, 0x46]), 'application/pdf');

    const res = await fetch(`${baseUrl}/v1/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${studentToken}` },
      body: JSON.stringify({
        messages: [{ role: 'student', content: 'help me' }],
        assignmentId: a.id,
      }),
    });
    const text = await res.text();
    const reassembled = [...text.matchAll(/event: token\ndata: ({.*?})/g)]
      .map((m) => (JSON.parse(m[1]) as { text: string }).text)
      .join('');
    assert.match(reassembled, /material_chars=0/);
  });
});
