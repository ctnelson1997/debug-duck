import type Anthropic from '@anthropic-ai/sdk';
import type { ChatContext, ChatMessage } from '@debug-duck/contract';

const MAX_FILE_CHARS = 6000;
const MAX_DIAGNOSTICS = 50;

export function toAnthropicMessages(
  messages: ChatMessage[],
  context: ChatContext | undefined,
): Anthropic.MessageParam[] {
  const out: Anthropic.MessageParam[] = [];
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i];
    const role: 'user' | 'assistant' = m.role === 'student' ? 'user' : 'assistant';
    const isLast = i === messages.length - 1;
    const content = isLast && role === 'user' ? attachContext(m.content, context) : m.content;
    out.push({ role, content });
  }
  return out;
}

export function attachContext(text: string, context: ChatContext | undefined): string {
  if (!context) return text;
  const sections: string[] = [];

  if (context.selection) {
    sections.push(
      `[Student selection, lines ${context.selection.startLine}-${context.selection.endLine}]\n` +
      '```\n' + context.selection.text + '\n```',
    );
  }

  if (context.file) {
    const fileText = context.file.text.length > MAX_FILE_CHARS
      ? context.file.text.slice(0, MAX_FILE_CHARS) + '\n... (truncated)'
      : context.file.text;
    sections.push(
      `[Active file: ${context.file.path} (${context.file.languageId})]\n` +
      '```\n' + fileText + '\n```',
    );
  }

  if (context.diagnostics && context.diagnostics.length > 0) {
    const lines = context.diagnostics
      .slice(0, MAX_DIAGNOSTICS)
      .map((d) => `- line ${d.line} [${d.severity}]: ${d.message}`)
      .join('\n');
    sections.push(`[Diagnostics]\n${lines}`);
  }

  if (sections.length === 0) return text;
  return `${text}\n\n---\nContext from the student's editor:\n\n${sections.join('\n\n')}`;
}
