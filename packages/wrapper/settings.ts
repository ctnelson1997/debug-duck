import { ALLOWED_MODELS, DEFAULT_MODEL_ID, type PortalClassSettings } from '@debug-duck/contract';
import type { Db } from './db/index.ts';
import type { ClassSettings } from './db/models/ClassSettings.ts';

const ADDENDUM_MAX_LEN = 8_000;
const PERIOD_MIN_SECONDS = 60;
const PERIOD_MAX_SECONDS = 7 * 24 * 3600;
const RATE_LIMIT_MIN = 1;
const RATE_LIMIT_MAX = 10_000;

export const ALLOWED_MODEL_IDS = new Set(ALLOWED_MODELS.map((m) => m.id));

export function isAllowedModel(id: string): boolean {
  return ALLOWED_MODEL_IDS.has(id);
}

export function defaultSettings(classId: number): {
  classId: number;
  model: string;
  systemPromptAddendum: string;
  rateLimitPerPeriod: number | null;
  periodSeconds: number;
} {
  return {
    classId,
    model: DEFAULT_MODEL_ID,
    systemPromptAddendum: '',
    rateLimitPerPeriod: null,
    periodSeconds: 86_400,
  };
}

export async function getOrCreateSettings(db: Db, classId: number): Promise<ClassSettings> {
  const [row] = await db.ClassSettings.findOrCreate({
    where: { classId },
    defaults: defaultSettings(classId),
  });
  return row;
}

export function toSettingsDto(row: ClassSettings): PortalClassSettings {
  return {
    classId: row.classId,
    model: row.model,
    systemPromptAddendum: row.systemPromptAddendum,
    rateLimitPerPeriod: row.rateLimitPerPeriod,
    periodSeconds: row.periodSeconds,
  };
}

export interface SettingsValidationError {
  field: string;
  message: string;
}

export function validateSettingsPatch(input: Record<string, unknown>): SettingsValidationError | null {
  if ('model' in input) {
    if (typeof input.model !== 'string' || !isAllowedModel(input.model)) {
      return { field: 'model', message: 'model not allowed' };
    }
  }
  if ('systemPromptAddendum' in input) {
    if (typeof input.systemPromptAddendum !== 'string') {
      return { field: 'systemPromptAddendum', message: 'must be a string' };
    }
    if (input.systemPromptAddendum.length > ADDENDUM_MAX_LEN) {
      return { field: 'systemPromptAddendum', message: 'too long' };
    }
  }
  if ('rateLimitPerPeriod' in input) {
    const v = input.rateLimitPerPeriod;
    if (v !== null) {
      if (!Number.isInteger(v) || (v as number) < RATE_LIMIT_MIN || (v as number) > RATE_LIMIT_MAX) {
        return { field: 'rateLimitPerPeriod', message: 'must be null or 1..10000' };
      }
    }
  }
  if ('periodSeconds' in input) {
    const v = input.periodSeconds;
    if (!Number.isInteger(v) || (v as number) < PERIOD_MIN_SECONDS || (v as number) > PERIOD_MAX_SECONDS) {
      return { field: 'periodSeconds', message: 'must be 60..604800' };
    }
  }
  return null;
}

export function buildSystemPrompt(base: string, addendum: string): string {
  const trimmed = addendum.trim();
  if (!trimmed) return base;
  return `${base}\n\n# Per-class instructions from the teacher\n${trimmed}`;
}
