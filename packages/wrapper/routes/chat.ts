import { Router, type Request, type Response } from 'express';
import type Anthropic from '@anthropic-ai/sdk';
import type { ChatMessage, ChatRequest } from '@debug-duck/contract';
import { Op } from 'sequelize';
import type { Db } from '../db/index.ts';
import type { Conversation } from '../db/models/Conversation.ts';
import { SOCRATIC_PROMPT } from '../socraticPrompt.ts';
import { toAnthropicMessages } from '../messageBuilder.ts';
import { hashToken } from '../auth/tokens.ts';
import { buildSystemPrompt, getOrCreateSettings } from '../settings.ts';
import { isTextLikeMime, type Storage } from '../storage.ts';

export interface ChatDeps {
  db: Db;
  anthropic: Anthropic | null;
  storage: Storage;
}

type ChatBody = Omit<ChatRequest, 'conversationId'> & { conversationId?: string };

const MAX_MATERIAL_CHARS = 20_000;

export function chatRouter(deps: ChatDeps): Router {
  const router = Router();

  router.post('/chat', async (req: Request, res: Response) => {
    const auth = req.headers.authorization;
    if (!auth || !auth.startsWith('Bearer ')) {
      res.status(401).json({ error: { message: 'missing bearer token' } });
      return;
    }
    const token = auth.slice(7).trim();
    if (!token) {
      res.status(401).json({ error: { message: 'missing bearer token' } });
      return;
    }

    const tokenRow = await deps.db.StudentToken.findOne({
      where: { tokenHash: hashToken(token), revokedAt: null },
    });
    if (!tokenRow) {
      res.status(401).json({ error: { message: 'invalid token' } });
      return;
    }
    const student = await deps.db.Student.findByPk(tokenRow.studentId);
    if (!student) {
      res.status(401).json({ error: { message: 'invalid token' } });
      return;
    }

    const body = req.body as ChatBody | undefined;
    if (!body || !Array.isArray(body.messages) || body.messages.length === 0) {
      res.status(400).json({ error: { message: 'messages required' } });
      return;
    }

    // Resolve assignmentId (optional). 404 the chat if the student picked one
    // that doesn't exist in their class or is archived — failing loud is better
    // than silently dropping the teacher's per-assignment context.
    let assignmentId: number | null = null;
    let assignmentContext = '';
    let materialChars = 0;
    if (body.assignmentId !== undefined && body.assignmentId !== null) {
      const assignment = await deps.db.Assignment.findOne({
        where: { id: body.assignmentId, classId: student.classId, archivedAt: null },
      });
      if (!assignment) {
        res.status(404).json({ error: { message: 'unknown or archived assignment' } });
        return;
      }
      assignmentId = assignment.id;
      const loaded = await loadAssignmentContext(
        deps,
        assignment.id,
        assignment.name,
        assignment.description,
      );
      assignmentContext = loaded.prompt;
      materialChars = loaded.materialChars;
    }

    const settings = await getOrCreateSettings(deps.db, student.classId);

    if (settings.rateLimitPerPeriod !== null) {
      const since = new Date(Date.now() - settings.periodSeconds * 1000);
      const used = await deps.db.ChatTurn.count({
        where: { studentId: student.id, createdAt: { [Op.gte]: since } },
      });
      if (used >= settings.rateLimitPerPeriod) {
        res.status(429).json({
          error: {
            message: `rate limit reached: ${settings.rateLimitPerPeriod} turns per ${settings.periodSeconds}s`,
          },
        });
        return;
      }
    }
    await deps.db.ChatTurn.create({
      studentId: student.id,
      classId: student.classId,
      assignmentId,
    });

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const clientConversationId =
      body.conversationId ?? 'conv-' + Math.random().toString(36).slice(2, 10);

    const conversation = await getOrCreateConversation(
      deps.db,
      student.id,
      student.classId,
      clientConversationId,
      assignmentId,
    );

    const lastStudentMessage = lastByRole(body.messages, 'student');
    if (lastStudentMessage) {
      await deps.db.Message.create({
        conversationId: conversation.id,
        role: 'student',
        content: lastStudentMessage,
        tokensIn: null,
        tokensOut: null,
        model: null,
      });
    }

    const baseSystem = assignmentContext
      ? `${SOCRATIC_PROMPT}\n\n${assignmentContext}`
      : SOCRATIC_PROMPT;
    const systemPromptText = buildSystemPrompt(baseSystem, settings.systemPromptAddendum);

    if (!deps.anthropic) {
      const stub =
        `Quack — stubbing the LLM (no ANTHROPIC_API_KEY). model=${settings.model}, ` +
        `addendum_len=${settings.systemPromptAddendum.length}, ` +
        `assignment=${assignmentId ?? 'none'}, ` +
        `material_chars=${materialChars}. What were you about to ask?`;
      for (const chunk of stub.match(/.{1,18}/g) ?? []) {
        sse(res, 'token', { text: chunk });
        await new Promise((r) => setTimeout(r, 5));
      }
      await persistDuckTurn(deps.db, {
        conversation,
        studentId: student.id,
        classId: student.classId,
        content: stub,
        tokensIn: 0,
        tokensOut: 0,
        model: settings.model,
      });
      sse(res, 'done', { conversationId: clientConversationId });
      res.end();
      return;
    }

    let assistantText = '';
    try {
      const anthropicMessages = toAnthropicMessages(body.messages, body.context);
      const stream = deps.anthropic.messages.stream({
        model: settings.model,
        max_tokens: 2048,
        system: [
          {
            type: 'text',
            text: systemPromptText,
            cache_control: { type: 'ephemeral' },
          },
        ],
        messages: anthropicMessages,
      });

      stream.on('text', (text) => {
        assistantText += text;
        sse(res, 'token', { text });
      });
      const final = await stream.finalMessage();
      await persistDuckTurn(deps.db, {
        conversation,
        studentId: student.id,
        classId: student.classId,
        content: assistantText,
        tokensIn: final.usage?.input_tokens ?? 0,
        tokensOut: final.usage?.output_tokens ?? 0,
        model: settings.model,
      });
      sse(res, 'done', { conversationId: clientConversationId });
      res.end();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'unknown error';
      console.error('chat error:', err);
      try {
        sse(res, 'error', { message });
      } catch {
        // headers may have already flushed; ignore
      }
      res.end();
    }
  });

  return router;
}

interface LoadedAssignmentContext {
  /** The full system-prompt section, including the header and any material content. */
  prompt: string;
  /** Just the byte-count of the text material that was actually read in. */
  materialChars: number;
}

async function loadAssignmentContext(
  deps: ChatDeps,
  assignmentId: number,
  name: string,
  description: string,
): Promise<LoadedAssignmentContext> {
  const materials = await deps.db.AssignmentMaterial.findAll({
    where: { assignmentId },
    order: [['createdAt', 'ASC']],
  });

  const sections: string[] = [
    `# Assignment context`,
    `The student selected assignment "${name}".`,
  ];
  if (description.trim()) {
    sections.push(`Teacher's description:\n${description.trim()}`);
  }

  let materialChars = 0;
  const truncatedMaterials: string[] = [];
  const binaryFiles: string[] = [];
  for (const m of materials) {
    if (!isTextLikeMime(m.mime)) {
      binaryFiles.push(`- ${m.filename} (${m.mime}, ${m.sizeBytes} bytes)`);
      continue;
    }
    if (materialChars >= MAX_MATERIAL_CHARS) continue;
    try {
      const raw = (await deps.storage.get(m.storageKey)).toString('utf8');
      const budget = MAX_MATERIAL_CHARS - materialChars;
      const slice = raw.length > budget ? raw.slice(0, budget) + '\n... (truncated)' : raw;
      truncatedMaterials.push(`## ${m.filename}\n\`\`\`\n${slice}\n\`\`\``);
      materialChars += slice.length;
    } catch (err) {
      console.warn(`assignment material ${m.id} unreadable:`, err);
    }
  }
  if (truncatedMaterials.length > 0) {
    sections.push('Materials the teacher attached for this assignment:');
    sections.push(truncatedMaterials.join('\n\n'));
  }
  if (binaryFiles.length > 0) {
    sections.push('Non-text attachments (you can reference these by name but not by content):');
    sections.push(binaryFiles.join('\n'));
  }
  return { prompt: sections.join('\n\n'), materialChars };
}

async function getOrCreateConversation(
  db: Db,
  studentId: number,
  classId: number,
  clientId: string,
  assignmentId: number | null,
): Promise<Conversation> {
  const now = new Date();
  const [row, created] = await db.Conversation.findOrCreate({
    where: { studentId, clientId },
    defaults: {
      studentId,
      classId,
      clientId,
      assignmentId,
      startedAt: now,
      lastMessageAt: now,
      messageCount: 0,
    },
  });
  // If a returning conversation was for "no assignment" and the student now
  // picked one (or vice versa), update so future stats reflect the latest scope.
  if (!created && row.assignmentId !== assignmentId) {
    row.assignmentId = assignmentId;
    await row.save();
  }
  return row;
}

interface DuckTurnRecord {
  conversation: Conversation;
  studentId: number;
  classId: number;
  content: string;
  tokensIn: number;
  tokensOut: number;
  model: string;
}

async function persistDuckTurn(db: Db, t: DuckTurnRecord): Promise<void> {
  await db.Message.create({
    conversationId: t.conversation.id,
    role: 'duck',
    content: t.content,
    tokensIn: t.tokensIn,
    tokensOut: t.tokensOut,
    model: t.model,
  });
  await db.UsageRecord.create({
    classId: t.classId,
    studentId: t.studentId,
    conversationId: t.conversation.id,
    tokensIn: t.tokensIn,
    tokensOut: t.tokensOut,
    costCents: null,
    model: t.model,
  });
  const count = await db.Message.count({ where: { conversationId: t.conversation.id } });
  t.conversation.messageCount = count;
  t.conversation.lastMessageAt = new Date();
  await t.conversation.save();
}

function lastByRole(messages: ChatMessage[], role: 'student' | 'duck'): string | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === role) return messages[i].content;
  }
  return null;
}

function sse(res: Response, event: string, data: unknown): void {
  res.write(`event: ${event}\n`);
  res.write(`data: ${JSON.stringify(data)}\n\n`);
}
