import type { NextFunction, Request, Response } from 'express';
import type { Db } from '../db/index.ts';
import { readSessionTeacher, type SessionConfig, type SessionTeacher } from './session.ts';

export interface RequestWithTeacher extends Request {
  teacher?: SessionTeacher;
}

export function requireTeacher(db: Db, sessionConfig: SessionConfig) {
  return async (req: RequestWithTeacher, res: Response, next: NextFunction): Promise<void> => {
    const teacher = await readSessionTeacher(db, sessionConfig, req);
    if (!teacher) {
      res.status(401).json({ error: { message: 'not signed in' } });
      return;
    }
    req.teacher = teacher;
    next();
  };
}
