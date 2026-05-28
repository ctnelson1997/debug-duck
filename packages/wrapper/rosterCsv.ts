import { parse } from 'csv-parse/sync';

export interface ParsedRosterRow {
  rowNum: number;
  name: string;
  email: string | null;
  externalId: string | null;
}

export interface ParseRosterResult {
  rows: ParsedRosterRow[];
  errors: Array<{ row: number; message: string }>;
}

const NAME_MAX = 255;
const EMAIL_MAX = 255;
const EXTERNAL_ID_MAX = 255;

export function parseRosterCsv(input: Buffer | string): ParseRosterResult {
  const text = typeof input === 'string' ? input : input.toString('utf8');
  if (text.trim().length === 0) {
    return { rows: [], errors: [] };
  }

  let records: Record<string, string>[];
  try {
    records = parse(text, {
      columns: (header: string[]) => header.map((h) => h.trim().toLowerCase().replace(/\s+/g, '_')),
      trim: true,
      skip_empty_lines: true,
      relax_quotes: true,
    }) as Record<string, string>[];
  } catch (err) {
    const message = err instanceof Error ? err.message : 'failed to parse CSV';
    return { rows: [], errors: [{ row: 0, message }] };
  }

  if (records.length === 0) return { rows: [], errors: [] };

  const headerKeys = Object.keys(records[0]);
  if (!headerKeys.includes('name')) {
    return {
      rows: [],
      errors: [{ row: 0, message: 'CSV must have a "name" column' }],
    };
  }

  const rows: ParsedRosterRow[] = [];
  const errors: Array<{ row: number; message: string }> = [];

  records.forEach((rec, i) => {
    const rowNum = i + 1; // 1-based, post-header
    const name = (rec.name ?? '').trim();
    const email = ((rec.email ?? rec.email_address ?? '') || '').trim();
    const externalId = ((rec.external_id ?? rec.id ?? '') || '').trim();

    if (!name) {
      errors.push({ row: rowNum, message: 'missing name' });
      return;
    }
    if (name.length > NAME_MAX) {
      errors.push({ row: rowNum, message: 'name too long' });
      return;
    }
    if (email && email.length > EMAIL_MAX) {
      errors.push({ row: rowNum, message: 'email too long' });
      return;
    }
    if (externalId && externalId.length > EXTERNAL_ID_MAX) {
      errors.push({ row: rowNum, message: 'external_id too long' });
      return;
    }

    rows.push({
      rowNum,
      name,
      email: email || null,
      externalId: externalId || null,
    });
  });

  return { rows, errors };
}

export function normalizeName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}
