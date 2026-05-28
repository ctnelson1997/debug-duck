import { Router, type Request, type Response } from 'express';
import type { AuthRedeemRequest, AuthRedeemResponse } from '@debug-duck/contract';
import type { Db } from '../db/index.ts';
import { generateToken, hashToken } from '../auth/tokens.ts';
import { normalizeName } from '../rosterCsv.ts';

export interface StudentAuthDeps {
  db: Db;
}

export function studentAuthRouter(deps: StudentAuthDeps): Router {
  const router = Router();

  router.post('/redeem', async (req: Request, res: Response) => {
    const body = req.body as Partial<AuthRedeemRequest> | undefined;
    const classCode = typeof body?.classCode === 'string' ? body.classCode.trim() : '';
    if (!classCode) {
      res.status(400).json({ error: { message: 'classCode required' } });
      return;
    }
    const studentName =
      typeof body?.studentName === 'string' && body.studentName.trim().length > 0
        ? body.studentName.trim()
        : 'Student';

    const klass = await deps.db.Class.findOne({ where: { code: classCode } });
    if (!klass) {
      res.status(404).json({ error: { message: 'unknown class code' } });
      return;
    }

    const roster = await deps.db.Student.findAll({ where: { classId: klass.id } });
    const target = normalizeName(studentName);
    let student = roster.find((s) => normalizeName(s.name) === target);

    if (student) {
      if (student.status === 'invited') student.status = 'active';
      student.lastActiveAt = new Date();
      if (student.changed()) await student.save();
    } else {
      student = await deps.db.Student.create({
        classId: klass.id,
        name: studentName,
        email: null,
        externalId: null,
        status: 'unrostered',
        lastActiveAt: new Date(),
      });
    }

    const token = generateToken();
    await deps.db.StudentToken.create({
      studentId: student.id,
      tokenHash: hashToken(token),
      revokedAt: null,
    });

    const response: AuthRedeemResponse = {
      token,
      classId: klass.code,
      displayName: student.name,
    };
    res.json(response);
  });

  return router;
}
