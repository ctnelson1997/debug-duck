import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseSseFrame } from '../src/api/sse';

describe('parseSseFrame', () => {
  it('parses a token frame', () => {
    const out = parseSseFrame('event: token\ndata: {"text":"hello"}');
    assert.deepEqual(out, { kind: 'token', text: 'hello' });
  });

  it('parses a done frame', () => {
    const out = parseSseFrame('event: done\ndata: {"conversationId":"conv-42"}');
    assert.deepEqual(out, { kind: 'done', conversationId: 'conv-42' });
  });

  it('falls back to empty conversationId when done frame omits it', () => {
    const out = parseSseFrame('event: done\ndata: {}');
    assert.deepEqual(out, { kind: 'done', conversationId: '' });
  });

  it('parses an error frame', () => {
    const out = parseSseFrame('event: error\ndata: {"message":"boom"}');
    assert.deepEqual(out, { kind: 'error', message: 'boom' });
  });

  it('uses fallback error message when error frame lacks one', () => {
    const out = parseSseFrame('event: error\ndata: {}');
    assert.deepEqual(out, { kind: 'error', message: 'unknown error' });
  });

  it('returns undefined for a frame with no data lines', () => {
    const out = parseSseFrame('event: token\n');
    assert.equal(out, undefined);
  });

  it('returns undefined when data is not valid JSON', () => {
    const out = parseSseFrame('event: token\ndata: not json');
    assert.equal(out, undefined);
  });

  it('returns undefined for unknown event types', () => {
    const out = parseSseFrame('event: heartbeat\ndata: {}');
    assert.equal(out, undefined);
  });

  it('returns undefined when event is missing (defaults to "message")', () => {
    // No "event:" line means the default 'message' name — which isn't one of the
    // known kinds, so the parser drops it.
    const out = parseSseFrame('data: {"text":"hi"}');
    assert.equal(out, undefined);
  });

  it('joins multi-line data fields with newlines', () => {
    const out = parseSseFrame('event: token\ndata: {"text":\ndata: "split"}');
    assert.deepEqual(out, { kind: 'token', text: 'split' });
  });

  it('requires token.text to be a string', () => {
    const out = parseSseFrame('event: token\ndata: {"text":42}');
    assert.equal(out, undefined);
  });

  it('preserves an empty-string token text (valid stream payload)', () => {
    const out = parseSseFrame('event: token\ndata: {"text":""}');
    assert.deepEqual(out, { kind: 'token', text: '' });
  });

  it('preserves whitespace and special characters in token text', () => {
    const out = parseSseFrame(
      'event: token\ndata: {"text":"  let x = 1; // ✓ \\n  done"}',
    );
    assert.deepEqual(out, { kind: 'token', text: '  let x = 1; // ✓ \n  done' });
  });

  it('coerces a non-string conversationId on a done frame to an empty string', () => {
    const out = parseSseFrame('event: done\ndata: {"conversationId":42}');
    assert.deepEqual(out, { kind: 'done', conversationId: '' });
  });

  it('coerces a non-string error message to the fallback', () => {
    const out = parseSseFrame('event: error\ndata: {"message":42}');
    assert.deepEqual(out, { kind: 'error', message: 'unknown error' });
  });

  it('returns undefined for an entirely empty frame', () => {
    assert.equal(parseSseFrame(''), undefined);
  });

  it('returns undefined for a whitespace-only frame', () => {
    assert.equal(parseSseFrame('   \n  \n'), undefined);
  });

  it('uses the last "event:" line when more than one is present', () => {
    const out = parseSseFrame('event: token\nevent: done\ndata: {"conversationId":"x"}');
    assert.deepEqual(out, { kind: 'done', conversationId: 'x' });
  });

  it('ignores unrecognized lines (id, retry, comments)', () => {
    const out = parseSseFrame(
      ': this is a comment\nid: 7\nretry: 1000\nevent: token\ndata: {"text":"ok"}',
    );
    assert.deepEqual(out, { kind: 'token', text: 'ok' });
  });

  it('returns undefined when an unknown event has malformed data', () => {
    const out = parseSseFrame('event: ping\ndata: not-json');
    assert.equal(out, undefined);
  });
});
