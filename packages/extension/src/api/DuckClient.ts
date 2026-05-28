import * as vscode from 'vscode';
import type { Auth } from './auth';
import type {
  ChatContext,
  ChatMessage,
  ChatRequest,
  StudentAssignment,
  StudentAssignmentListResponse,
} from '@debug-duck/contract';
import { parseSseFrame } from './sse';

export const NOT_SIGNED_IN = 'NOT_SIGNED_IN';

export interface DuckStreamHandlers {
  onToken(text: string): void;
  onDone(conversationId: string): void;
  onError(message: string): void;
}

export class DuckClient {
  constructor(private readonly auth: Auth) {}

  async listAssignments(): Promise<StudentAssignment[] | { error: typeof NOT_SIGNED_IN }> {
    const apiUrl = vscode.workspace.getConfiguration('debugDuck').get<string>('apiUrl') ?? '';
    if (!apiUrl) return [];
    const token = await this.auth.getToken();
    if (!token) return { error: NOT_SIGNED_IN };
    try {
      const res = await fetch(`${apiUrl.replace(/\/+$/, '')}/v1/assignments`, {
        headers: { authorization: `Bearer ${token}` },
      });
      if (res.status === 401) return { error: NOT_SIGNED_IN };
      if (!res.ok) return [];
      const body = (await res.json()) as StudentAssignmentListResponse;
      return body.assignments;
    } catch {
      return [];
    }
  }

  async streamChat(
    request: {
      conversationId: string;
      messages: ChatMessage[];
      context?: ChatContext;
      assignmentId?: number | null;
    },
    handlers: DuckStreamHandlers,
    signal?: AbortSignal,
  ): Promise<void> {
    const apiUrl = vscode.workspace.getConfiguration('debugDuck').get<string>('apiUrl') ?? '';
    if (!apiUrl) {
      handlers.onError('Debug Duck: apiUrl is not configured.');
      return;
    }

    const token = await this.auth.getToken();
    if (!token) {
      handlers.onError(NOT_SIGNED_IN);
      return;
    }

    const body: ChatRequest = request;
    let res: Response;
    try {
      res = await fetch(`${apiUrl.replace(/\/+$/, '')}/v1/chat`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'authorization': `Bearer ${token}`,
          'accept': 'text/event-stream',
        },
        body: JSON.stringify(body),
        signal,
      });
    } catch (err) {
      if ((err as { name?: string }).name === 'AbortError') return;
      handlers.onError(err instanceof Error ? err.message : String(err));
      return;
    }

    if (res.status === 401) {
      handlers.onError(NOT_SIGNED_IN);
      return;
    }
    if (!res.ok || !res.body) {
      const text = await safeText(res);
      handlers.onError(`Wrapper returned ${res.status}: ${text || res.statusText}`);
      return;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let idx: number;
        while ((idx = buffer.indexOf('\n\n')) >= 0) {
          const frame = buffer.slice(0, idx);
          buffer = buffer.slice(idx + 2);
          dispatch(frame, handlers);
        }
      }
      if (buffer.trim().length > 0) dispatch(buffer, handlers);
    } catch (err) {
      if ((err as { name?: string }).name === 'AbortError') return;
      handlers.onError(err instanceof Error ? err.message : String(err));
    }
  }
}

function dispatch(frame: string, handlers: DuckStreamHandlers): void {
  const parsed = parseSseFrame(frame);
  if (!parsed) return;
  if (parsed.kind === 'token') handlers.onToken(parsed.text);
  else if (parsed.kind === 'done') handlers.onDone(parsed.conversationId);
  else if (parsed.kind === 'error') handlers.onError(parsed.message);
}

async function safeText(res: Response): Promise<string> {
  try {
    return await res.text();
  } catch {
    return '';
  }
}
