import { Router, type Response } from 'express';
import { Op } from 'sequelize';
import type {
  PortalClassUsageResponse,
  PortalClassUsageRow,
  PortalStudentStatus,
} from '@debug-duck/contract';
import type { Db } from '../db/index.ts';
import { requireTeacher, type RequestWithTeacher } from '../auth/middleware.ts';
import type { SessionConfig } from '../auth/session.ts';

export interface PortalUsageDeps {
  db: Db;
  session: SessionConfig;
}

const DEFAULT_WINDOW_SECONDS = 7 * 24 * 3600;
const MAX_WINDOW_SECONDS = 90 * 24 * 3600;
const MIN_WINDOW_SECONDS = 3600;

export function portalUsageRouter(deps: PortalUsageDeps): Router {
  const router = Router({ mergeParams: true });
  router.use(requireTeacher(deps.db, deps.session));

  router.get('/', async (req: RequestWithTeacher, res: Response) => {
    const classId = parseId(req.params.classId);
    if (!classId) {
      res.status(404).json({ error: { message: 'class not found' } });
      return;
    }
    const klass = await deps.db.Class.findOne({
      where: { id: classId, teacherId: req.teacher!.id },
    });
    if (!klass) {
      res.status(404).json({ error: { message: 'class not found' } });
      return;
    }

    const windowSeconds = clampWindow(req.query.windowSeconds);
    const since = new Date(Date.now() - windowSeconds * 1000);

    const students = await deps.db.Student.findAll({ where: { classId } });

    const turnRows = (await deps.db.ChatTurn.findAll({
      attributes: ['studentId'],
      where: { classId, createdAt: { [Op.gte]: since } },
      raw: true,
    })) as unknown as Array<{ studentId: number }>;
    const turnsByStudent = new Map<number, number>();
    for (const r of turnRows) {
      turnsByStudent.set(r.studentId, (turnsByStudent.get(r.studentId) ?? 0) + 1);
    }

    const usageRows = (await deps.db.UsageRecord.findAll({
      attributes: ['studentId', 'tokensIn', 'tokensOut'],
      where: { classId, createdAt: { [Op.gte]: since } },
      raw: true,
    })) as unknown as Array<{ studentId: number; tokensIn: number; tokensOut: number }>;
    const tokensInByStudent = new Map<number, number>();
    const tokensOutByStudent = new Map<number, number>();
    for (const r of usageRows) {
      tokensInByStudent.set(r.studentId, (tokensInByStudent.get(r.studentId) ?? 0) + r.tokensIn);
      tokensOutByStudent.set(r.studentId, (tokensOutByStudent.get(r.studentId) ?? 0) + r.tokensOut);
    }

    const byStudent: PortalClassUsageRow[] = students.map((s) => ({
      studentId: s.id,
      studentName: s.name,
      studentStatus: s.status as PortalStudentStatus,
      turnsInPeriod: turnsByStudent.get(s.id) ?? 0,
      tokensInInPeriod: tokensInByStudent.get(s.id) ?? 0,
      tokensOutInPeriod: tokensOutByStudent.get(s.id) ?? 0,
      lastActiveAt: s.lastActiveAt ? s.lastActiveAt.toISOString() : null,
    }));
    byStudent.sort((a, b) => b.turnsInPeriod - a.turnsInPeriod);

    const body: PortalClassUsageResponse = {
      windowSeconds,
      totalTurnsInPeriod: turnRows.length,
      totalTokensInInPeriod: sum(tokensInByStudent.values()),
      totalTokensOutInPeriod: sum(tokensOutByStudent.values()),
      byStudent,
    };
    res.json(body);
  });

  return router;
}

function parseId(raw: string | undefined): number | null {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function clampWindow(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_WINDOW_SECONDS;
  return Math.max(MIN_WINDOW_SECONDS, Math.min(MAX_WINDOW_SECONDS, Math.floor(n)));
}

function sum(it: Iterable<number>): number {
  let total = 0;
  for (const n of it) total += n;
  return total;
}
