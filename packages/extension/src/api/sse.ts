export type SseFrame =
  | { kind: 'token'; text: string }
  | { kind: 'done'; conversationId: string }
  | { kind: 'error'; message: string };

export function parseSseFrame(frame: string): SseFrame | undefined {
  let event = 'message';
  const dataLines: string[] = [];
  for (const line of frame.split('\n')) {
    if (line.startsWith('event:')) event = line.slice(6).trim();
    else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
  }
  if (dataLines.length === 0) return undefined;

  let parsed: { text?: unknown; message?: unknown; conversationId?: unknown };
  try {
    parsed = JSON.parse(dataLines.join('\n'));
  } catch {
    return undefined;
  }

  if (event === 'token' && typeof parsed.text === 'string') {
    return { kind: 'token', text: parsed.text };
  }
  if (event === 'done') {
    return { kind: 'done', conversationId: typeof parsed.conversationId === 'string' ? parsed.conversationId : '' };
  }
  if (event === 'error') {
    return { kind: 'error', message: typeof parsed.message === 'string' ? parsed.message : 'unknown error' };
  }
  return undefined;
}
