import { Router, type Response } from 'express';
import multer from 'multer';
import type { PortalRosterUploadResult } from '@debug-duck/contract';
import type { Db } from '../db/index.ts';
import { requireTeacher, type RequestWithTeacher } from '../auth/middleware.ts';
import type { SessionConfig } from '../auth/session.ts';
import { normalizeName, parseRosterCsv } from '../rosterCsv.ts';

export interface PortalStudentsDeps {
  db: Db;
  session: SessionConfig;
}

const MAX_ROSTER_BYTES = 1 * 1024 * 1024; // 1 MB

export function portalStudentsRouter(deps: PortalStudentsDeps): Router {
  const router = Router({ mergeParams: true });
  router.use(requireTeacher(deps.db, deps.session));

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_ROSTER_BYTES, files: 1 },
  });

  router.post(
    '/roster',
    (req, res, next) => {
      upload.single('file')(req, res, (err) => {
        if (err) {
          res.status(400).json({ error: { message: err.message ?? 'upload failed' } });
          return;
        }
        next();
      });
    },
    async (req: RequestWithTeacher, res: Response) => {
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

      const file = (req as RequestWithTeacher & { file?: Express.Multer.File }).file;
      if (!file) {
        res.status(400).json({ error: { message: 'file field required' } });
        return;
      }

      const { rows, errors } = parseRosterCsv(file.buffer);

      const existing = await deps.db.Student.findAll({ where: { classId } });
      const byName = new Map(existing.map((s) => [normalizeName(s.name), s]));

      let added = 0;
      let matched = 0;
      for (const row of rows) {
        const key = normalizeName(row.name);
        const found = byName.get(key);
        if (found) {
          matched++;
          if (row.email && !found.email) found.email = row.email;
          if (row.externalId && !found.externalId) found.externalId = row.externalId;
          if (found.changed()) await found.save();
          continue;
        }
        await deps.db.Student.create({
          classId,
          name: row.name,
          email: row.email,
          externalId: row.externalId,
          status: 'invited',
          lastActiveAt: null,
        });
        added++;
      }

      const result: PortalRosterUploadResult = {
        added,
        matched,
        skipped: errors.length,
        errors,
      };
      res.json(result);
    },
  );

  router.delete('/:studentId', async (req: RequestWithTeacher, res: Response) => {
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
    const student = await deps.db.Student.findOne({
      where: { id: studentId, classId },
    });
    if (!student) {
      res.status(404).json({ error: { message: 'student not found' } });
      return;
    }
    await student.destroy();
    res.json({ ok: true });
  });

  return router;
}

function parseId(raw: string | undefined): number | null {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}
