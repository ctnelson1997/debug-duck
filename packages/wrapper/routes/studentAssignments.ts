import { Router, type Request, type Response } from 'express';
import type { StudentAssignmentListResponse } from '@debug-duck/contract';
import type { Db } from '../db/index.ts';
import { hashToken } from '../auth/tokens.ts';

export interface StudentAssignmentsDeps {
  db: Db;
}

export function studentAssignmentsRouter(deps: StudentAssignmentsDeps): Router {
  const router = Router();

  router.get('/', async (req: Request, res: Response) => {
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
    const assignments = await deps.db.Assignment.findAll({
      where: { classId: student.classId, archivedAt: null },
      order: [['createdAt', 'DESC']],
    });
    const body: StudentAssignmentListResponse = {
      assignments: assignments.map((a) => ({
        id: a.id,
        name: a.name,
        description: a.description,
      })),
    };
    res.json(body);
  });

  return router;
}
