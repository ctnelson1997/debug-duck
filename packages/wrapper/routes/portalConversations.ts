import { Router, type Response } from 'express';
import type {
  PortalConversationDetailResponse,
  PortalConversationListResponse,
  PortalConversationMessage,
  PortalConversationSummary,
  PortalStudent,
} from '@debug-duck/contract';
import type { Db } from '../db/index.ts';
import { requireTeacher, type RequestWithTeacher } from '../auth/middleware.ts';
import type { SessionConfig } from '../auth/session.ts';
import type { Conversation } from '../db/models/Conversation.ts';
import type { Student } from '../db/models/Student.ts';
import type { Message } from '../db/models/Message.ts';

export interface PortalConversationsDeps {
  db: Db;
  session: SessionConfig;
}

// Router mounted at /portal/classes/:classId/students/:studentId
export function portalStudentConversationsRouter(deps: PortalConversationsDeps): Router {
  const router = Router({ mergeParams: true });
  router.use(requireTeacher(deps.db, deps.session));

  router.get('/conversations', async (req: RequestWithTeacher, res: Response) => {
    const classId = parseId(req.params.classId);
    const studentId = parseId(req.params.studentId);
    if (!classId || !studentId) {
      res.status(404).json({ error: { message: 'student not found' } });
      return;
    }
    const klass = await deps.db.Class.findOne({
      where: { id: classId, teacherId: req.teacher!.id },
    });
    if (!klass) {
      res.status(404).json({ error: { message: 'class not found' } });
      return;
    }
    const student = await deps.db.Student.findOne({ where: { id: studentId, classId } });
    if (!student) {
      res.status(404).json({ error: { message: 'student not found' } });
      return;
    }
    const conversations = await deps.db.Conversation.findAll({
      where: { studentId },
      order: [['lastMessageAt', 'DESC']],
      limit: 100,
    });
    const body: PortalConversationListResponse = {
      student: toStudentDto(student),
      conversations: conversations.map(toConversationSummary),
    };
    res.json(body);
  });

  return router;
}

// Router mounted at /portal/classes/:classId/conversations/:conversationId
export function portalConversationsRouter(deps: PortalConversationsDeps): Router {
  const router = Router({ mergeParams: true });
  router.use(requireTeacher(deps.db, deps.session));

  router.get('/', async (req: RequestWithTeacher, res: Response) => {
    const classId = parseId(req.params.classId);
    const conversationId = parseId(req.params.conversationId);
    if (!classId || !conversationId) {
      res.status(404).json({ error: { message: 'conversation not found' } });
      return;
    }
    const klass = await deps.db.Class.findOne({
      where: { id: classId, teacherId: req.teacher!.id },
    });
    if (!klass) {
      res.status(404).json({ error: { message: 'conversation not found' } });
      return;
    }
    const conversation = await deps.db.Conversation.findOne({
      where: { id: conversationId, classId },
    });
    if (!conversation) {
      res.status(404).json({ error: { message: 'conversation not found' } });
      return;
    }
    const student = await deps.db.Student.findByPk(conversation.studentId);
    const messages = await deps.db.Message.findAll({
      where: { conversationId },
      order: [['createdAt', 'ASC']],
    });
    const body: PortalConversationDetailResponse = {
      conversation: {
        ...toConversationSummary(conversation),
        studentId: conversation.studentId,
        studentName: student?.name ?? '(unknown)',
      },
      messages: messages.map(toMessageDto),
    };
    res.json(body);
  });

  return router;
}

function parseId(raw: string | undefined): number | null {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function toStudentDto(s: Student): PortalStudent {
  return {
    id: s.id,
    name: s.name,
    email: s.email,
    status: s.status,
    lastActiveAt: s.lastActiveAt ? s.lastActiveAt.toISOString() : null,
  };
}

function toConversationSummary(c: Conversation): PortalConversationSummary {
  return {
    id: c.id,
    clientId: c.clientId,
    startedAt: c.startedAt.toISOString(),
    lastMessageAt: c.lastMessageAt.toISOString(),
    messageCount: c.messageCount,
  };
}

function toMessageDto(m: Message): PortalConversationMessage {
  return {
    id: m.id,
    role: m.role,
    content: m.content,
    tokensIn: m.tokensIn,
    tokensOut: m.tokensOut,
    model: m.model,
    createdAt: m.createdAt.toISOString(),
  };
}
