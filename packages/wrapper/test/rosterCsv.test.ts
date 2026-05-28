import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeName, parseRosterCsv } from '../rosterCsv.ts';

describe('parseRosterCsv', () => {
  it('returns empty for empty input', () => {
    const out = parseRosterCsv('');
    assert.deepEqual(out, { rows: [], errors: [] });
  });

  it('returns empty for whitespace-only input', () => {
    const out = parseRosterCsv('   \n\n');
    assert.deepEqual(out, { rows: [], errors: [] });
  });

  it('parses a basic CSV with name/email/external_id', () => {
    const out = parseRosterCsv('name,email,external_id\nAlice,a@x.edu,A1\nBob,b@x.edu,B2\n');
    assert.deepEqual(out.errors, []);
    assert.equal(out.rows.length, 2);
    assert.deepEqual(out.rows[0], { rowNum: 1, name: 'Alice', email: 'a@x.edu', externalId: 'A1' });
    assert.deepEqual(out.rows[1], { rowNum: 2, name: 'Bob', email: 'b@x.edu', externalId: 'B2' });
  });

  it('accepts variant header forms (case + whitespace)', () => {
    const out = parseRosterCsv(' Name , Email Address ,External Id\nAlice,a@x.edu,A1\n');
    assert.deepEqual(out.errors, []);
    assert.equal(out.rows[0].email, 'a@x.edu');
    assert.equal(out.rows[0].externalId, 'A1');
  });

  it('treats blank email and external_id fields as null', () => {
    const out = parseRosterCsv('name,email,external_id\nAlice,,\n');
    assert.equal(out.rows[0].email, null);
    assert.equal(out.rows[0].externalId, null);
  });

  it('reports an error for a row with a missing name and continues parsing', () => {
    const out = parseRosterCsv('name,email\nAlice,a@x.edu\n,b@x.edu\nCarol,c@x.edu\n');
    assert.equal(out.rows.length, 2);
    assert.deepEqual(
      out.rows.map((r) => r.name),
      ['Alice', 'Carol'],
    );
    assert.equal(out.errors.length, 1);
    assert.equal(out.errors[0].row, 2);
    assert.match(out.errors[0].message, /missing name/);
  });

  it('rejects a CSV without a name column', () => {
    const out = parseRosterCsv('foo,bar\n1,2\n');
    assert.equal(out.rows.length, 0);
    assert.equal(out.errors.length, 1);
    assert.match(out.errors[0].message, /name/);
  });

  it('caps name length', () => {
    const longName = 'x'.repeat(300);
    const out = parseRosterCsv(`name\n${longName}\n`);
    assert.equal(out.rows.length, 0);
    assert.equal(out.errors.length, 1);
    assert.match(out.errors[0].message, /too long/);
  });

  it('handles quoted fields with commas', () => {
    const out = parseRosterCsv('name,email\n"Smith, Alice",alice@x.edu\n');
    assert.equal(out.rows.length, 1);
    assert.equal(out.rows[0].name, 'Smith, Alice');
  });
});

describe('normalizeName', () => {
  it('lowercases and trims', () => {
    assert.equal(normalizeName('  Alice Smith  '), 'alice smith');
  });

  it('collapses internal whitespace', () => {
    assert.equal(normalizeName('Alice    Smith'), 'alice smith');
  });

  it('is idempotent', () => {
    const n = normalizeName('Alice Smith');
    assert.equal(normalizeName(n), n);
  });
});
