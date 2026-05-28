import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { ChatContext, ChatMessage } from '@debug-duck/contract';
import { attachContext, toAnthropicMessages } from '../messageBuilder.ts';

describe('attachContext', () => {
  it('returns text unchanged when context is undefined', () => {
    assert.equal(attachContext('hi', undefined), 'hi');
  });

  it('returns text unchanged when context has no useful fields', () => {
    assert.equal(attachContext('hi', {}), 'hi');
  });

  it('includes a selection section', () => {
    const ctx: ChatContext = {
      selection: { text: 'foo()', startLine: 3, endLine: 3 },
    };
    const out = attachContext('what about this?', ctx);
    assert.match(out, /Student selection, lines 3-3/);
    assert.match(out, /foo\(\)/);
    assert.ok(out.startsWith('what about this?\n\n---\n'));
  });

  it('includes a file section verbatim when under the size cap', () => {
    const ctx: ChatContext = {
      file: { path: 'src/x.ts', languageId: 'typescript', text: 'const a = 1;' },
    };
    const out = attachContext('look', ctx);
    assert.match(out, /Active file: src\/x\.ts \(typescript\)/);
    assert.match(out, /const a = 1;/);
    assert.doesNotMatch(out, /truncated/);
  });

  it('truncates oversize files and marks them', () => {
    const ctx: ChatContext = {
      file: {
        path: 'big.ts',
        languageId: 'typescript',
        text: 'x'.repeat(8000),
      },
    };
    const out = attachContext('hi', ctx);
    assert.match(out, /\.\.\. \(truncated\)/);
    // truncated marker plus the prefix we kept
    assert.ok(out.length < 8000 + 200);
  });

  it('includes diagnostics with severity and line', () => {
    const ctx: ChatContext = {
      diagnostics: [
        { severity: 'error', message: 'undefined name', line: 12 },
        { severity: 'warning', message: 'unused', line: 5 },
      ],
    };
    const out = attachContext('hm', ctx);
    assert.match(out, /\[Diagnostics\]/);
    assert.match(out, /- line 12 \[error\]: undefined name/);
    assert.match(out, /- line 5 \[warning\]: unused/);
  });

  it('caps diagnostics at 50 entries', () => {
    const diagnostics = Array.from({ length: 80 }, (_, i) => ({
      severity: 'error' as const,
      message: `err ${i}`,
      line: i,
    }));
    const out = attachContext('hi', { diagnostics });
    assert.match(out, /err 49/);
    assert.doesNotMatch(out, /err 50/);
  });

  it('combines selection, file, and diagnostics in order', () => {
    const ctx: ChatContext = {
      selection: { text: 'sel', startLine: 1, endLine: 1 },
      file: { path: 'a.ts', languageId: 'typescript', text: 'file' },
      diagnostics: [{ severity: 'error', message: 'msg', line: 1 }],
    };
    const out = attachContext('q', ctx);
    const selIdx = out.indexOf('Student selection');
    const fileIdx = out.indexOf('Active file');
    const diagIdx = out.indexOf('[Diagnostics]');
    assert.ok(selIdx > 0 && fileIdx > selIdx && diagIdx > fileIdx,
      `expected selection < file < diagnostics, got ${selIdx}, ${fileIdx}, ${diagIdx}`);
  });
});

describe('toAnthropicMessages', () => {
  it('maps student → user and duck → assistant', () => {
    const messages: ChatMessage[] = [
      { role: 'student', content: 'hi' },
      { role: 'duck', content: 'quack' },
      { role: 'student', content: 'help' },
    ];
    const out = toAnthropicMessages(messages, undefined);
    assert.deepEqual(out.map((m) => m.role), ['user', 'assistant', 'user']);
  });

  it('attaches context only to the last message when it is a student turn', () => {
    const messages: ChatMessage[] = [
      { role: 'student', content: 'first' },
      { role: 'duck', content: 'middle' },
      { role: 'student', content: 'last' },
    ];
    const ctx: ChatContext = { selection: { text: 's', startLine: 1, endLine: 1 } };
    const out = toAnthropicMessages(messages, ctx);
    assert.equal(out[0].content, 'first');
    assert.equal(out[1].content, 'middle');
    assert.match(out[2].content as string, /^last\n\n---\n/);
  });

  it('leaves duck content untouched when it is somehow last', () => {
    const messages: ChatMessage[] = [
      { role: 'student', content: 'first' },
      { role: 'duck', content: 'last' },
    ];
    const ctx: ChatContext = { selection: { text: 's', startLine: 1, endLine: 1 } };
    const out = toAnthropicMessages(messages, ctx);
    assert.equal(out[1].content, 'last');
  });
});
