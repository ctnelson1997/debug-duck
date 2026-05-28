import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSystemPrompt,
  defaultSettings,
  isAllowedModel,
  validateSettingsPatch,
} from '../settings.ts';

describe('settings helpers', () => {
  it('defaultSettings sets sensible v1 defaults', () => {
    const s = defaultSettings(42);
    assert.equal(s.classId, 42);
    assert.equal(s.model, 'claude-sonnet-4-6');
    assert.equal(s.systemPromptAddendum, '');
    assert.equal(s.rateLimitPerPeriod, null);
    assert.equal(s.periodSeconds, 86_400);
  });

  it('isAllowedModel accepts the curated list', () => {
    assert.equal(isAllowedModel('claude-opus-4-7'), true);
    assert.equal(isAllowedModel('claude-sonnet-4-6'), true);
    assert.equal(isAllowedModel('claude-haiku-4-5'), true);
  });

  it('isAllowedModel rejects unknown ids', () => {
    assert.equal(isAllowedModel('gpt-4'), false);
    assert.equal(isAllowedModel(''), false);
    assert.equal(isAllowedModel('claude-3-opus-20240229'), false);
  });
});

describe('validateSettingsPatch', () => {
  it('returns null for an empty patch', () => {
    assert.equal(validateSettingsPatch({}), null);
  });

  it('accepts a full valid patch', () => {
    const out = validateSettingsPatch({
      model: 'claude-haiku-4-5',
      systemPromptAddendum: 'Focus on Python.',
      rateLimitPerPeriod: 20,
      periodSeconds: 3600,
    });
    assert.equal(out, null);
  });

  it('rejects an unknown model', () => {
    const out = validateSettingsPatch({ model: 'gpt-5' });
    assert.deepEqual(out, { field: 'model', message: 'model not allowed' });
  });

  it('allows rateLimitPerPeriod = null (unlimited)', () => {
    assert.equal(validateSettingsPatch({ rateLimitPerPeriod: null }), null);
  });

  it('rejects rateLimitPerPeriod below the minimum', () => {
    const out = validateSettingsPatch({ rateLimitPerPeriod: 0 });
    assert.equal(out?.field, 'rateLimitPerPeriod');
  });

  it('rejects rateLimitPerPeriod above the maximum', () => {
    const out = validateSettingsPatch({ rateLimitPerPeriod: 999_999 });
    assert.equal(out?.field, 'rateLimitPerPeriod');
  });

  it('rejects non-integer rateLimitPerPeriod', () => {
    const out = validateSettingsPatch({ rateLimitPerPeriod: 3.14 });
    assert.equal(out?.field, 'rateLimitPerPeriod');
  });

  it('rejects periodSeconds below 60', () => {
    const out = validateSettingsPatch({ periodSeconds: 30 });
    assert.equal(out?.field, 'periodSeconds');
  });

  it('rejects periodSeconds above one week', () => {
    const out = validateSettingsPatch({ periodSeconds: 700_000 });
    assert.equal(out?.field, 'periodSeconds');
  });

  it('rejects an addendum that exceeds 8000 characters', () => {
    const out = validateSettingsPatch({ systemPromptAddendum: 'x'.repeat(9000) });
    assert.equal(out?.field, 'systemPromptAddendum');
  });

  it('rejects systemPromptAddendum that is not a string', () => {
    const out = validateSettingsPatch({ systemPromptAddendum: 42 });
    assert.equal(out?.field, 'systemPromptAddendum');
  });
});

describe('buildSystemPrompt', () => {
  it('returns the base when the addendum is empty', () => {
    assert.equal(buildSystemPrompt('BASE', ''), 'BASE');
  });

  it('ignores a whitespace-only addendum', () => {
    assert.equal(buildSystemPrompt('BASE', '   \n  '), 'BASE');
  });

  it('appends a sectioned addendum at the end', () => {
    const out = buildSystemPrompt('BASE', 'Only allow Python examples.');
    assert.match(out, /^BASE\n\n# Per-class instructions/);
    assert.match(out, /Only allow Python examples/);
  });

  it('trims the addendum before sectioning', () => {
    const out = buildSystemPrompt('BASE', '  Hello  ');
    assert.ok(out.includes('Hello'));
    assert.ok(!out.includes('  Hello  '));
  });
});
