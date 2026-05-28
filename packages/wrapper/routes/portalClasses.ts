import { Router, type Response } from 'express';
import type {
  PortalClassCreateBody,
  PortalClassCreateResponse,
  PortalClassDetailResponse,
  PortalClassListResponse,
  PortalClassPatchBody,
  PortalClassSummary,
  PortalStudent,
} from '@debug-duck/contract';
import { Op, UniqueConstraintError } from 'sequelize';
import type { Db } from '../db/index.ts';
import { buildClassCode } from '../classCode.ts';
import { requireTeacher, type RequestWithTeacher } from '../auth/middleware.ts';
import type { SessionConfig } from '../auth/session.ts';
import type { ClassModel } from '../db/models/Class.ts';
import type { Student } from '../db/models/Student.ts';
import { defaultSettings } from '../settings.ts';

export interface PortalClassesDeps {
  db: Db;
  session: SessionConfig;
}

const CODE_RETRY_LIMIT = 5;
const MAX_NAME_LEN = 255;

export function portalClassesRouter(deps: PortalClassesDeps): Router {
  const router = Router();
  router.use(requireTeacher(deps.db, deps.session));

  router.get('/', async (req: RequestWithTeacher, res: Response) => {
    const rows = await deps.db.Class.findAll({
      where: { teacherId: req.teacher!.id },
      order: [['createdAt', 'DESC']],
    });
    const studentCounts = await countStudentsByClass(deps.db, rows.map((c) => c.id));
    const body: PortalClassListResponse = {
      classes: rows.map((c) => toSummary(c, studentCounts.get(c.id) ?? 0)),
    };
    res.json(body);
  });

  router.post('/', async (req: RequestWithTeacher, res: Response) => {
    const body = req.body as PortalClassCreateBody | undefined;
    const name = typeof body?.name === 'string' ? body.name.trim() : '';
    if (!name) {
      res.status(400).json({ error: { message: 'name required' } });
      return;
    }
    if (name.length > MAX_NAME_LEN) {
      res.status(400).json({ error: { message: 'name too long' } });
      return;
    }
    const codePrefix = typeof body?.codePrefix === 'string' ? body.codePrefix : undefined;

    let created: ClassModel | null = null;
    let lastErr: unknown;
    for (let attempt = 0; attempt < CODE_RETRY_LIMIT && !created; attempt++) {
      const code = buildClassCode(codePrefix);
      try {
        created = await deps.db.Class.create({
          teacherId: req.teacher!.id,
          name,
          code,
        });
      } catch (err) {
        if (err instanceof UniqueConstraintError) {
          lastErr = err;
          continue;
        }
        throw err;
      }
    }
    if (!created) {
      console.error('Class code generation exhausted retries:', lastErr);
      res.status(500).json({ error: { message: 'could not allocate class code, try again' } });
      return;
    }

    await deps.db.ClassSettings.create(defaultSettings(created.id));

    const response: PortalClassCreateResponse = { class: toSummary(created, 0) };
    res.status(201).json(response);
  });

  router.get('/:id', async (req: RequestWithTeacher, res: Response) => {
    const id = parseId(req.params.id);
    if (!id) {
      res.status(404).json({ error: { message: 'class not found' } });
      return;
    }
    const klass = await deps.db.Class.findOne({
      where: { id, teacherId: req.teacher!.id },
    });
    if (!klass) {
      res.status(404).json({ error: { message: 'class not found' } });
      return;
    }
    const students = await deps.db.Student.findAll({
      where: { classId: klass.id },
      order: [['name', 'ASC']],
    });
    const body: PortalClassDetailResponse = {
      class: toSummary(klass, students.length),
      students: students.map(toStudentDto),
    };
    res.json(body);
  });

  router.patch('/:id', async (req: RequestWithTeacher, res: Response) => {
    const id = parseId(req.params.id);
    if (!id) {
      res.status(404).json({ error: { message: 'class not found' } });
      return;
    }
    const klass = await deps.db.Class.findOne({
      where: { id, teacherId: req.teacher!.id },
    });
    if (!klass) {
      res.status(404).json({ error: { message: 'class not found' } });
      return;
    }
    const body = req.body as PortalClassPatchBody | undefined;
    const name = typeof body?.name === 'string' ? body.name.trim() : undefined;
    if (name !== undefined) {
      if (!name || name.length > MAX_NAME_LEN) {
        res.status(400).json({ error: { message: 'name invalid' } });
        return;
      }
      klass.name = name;
      await klass.save();
    }
    const studentCount = await deps.db.Student.count({ where: { classId: klass.id } });
    const response: PortalClassCreateResponse = { class: toSummary(klass, studentCount) };
    res.json(response);
  });

  return router;
}

function parseId(raw: string | undefined): number | null {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function toSummary(c: ClassModel, studentCount: number): PortalClassSummary {
  return {
    id: c.id,
    name: c.name,
    code: c.code,
    studentCount,
    createdAt: c.createdAt.toISOString(),
  };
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

async function countStudentsByClass(db: Db, classIds: number[]): Promise<Map<number, number>> {
  if (classIds.length === 0) return new Map();
  const rows = await db.Student.findAll({
    attributes: ['classId'],
    where: { classId: { [Op.in]: classIds } },
    raw: true,
  });
  const counts = new Map<number, number>();
  for (const r of rows as unknown as Array<{ classId: number }>) {
    counts.set(r.classId, (counts.get(r.classId) ?? 0) + 1);
  }
  return counts;
}
