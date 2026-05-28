import type { Request, Response } from 'express';
import { Op } from 'sequelize';
import type { Db } from '../db/index.ts';
import { generateSessionId } from './tokens.ts';

const SESSION_TTL_DAYS = 14;

export interface SessionConfig {
  cookieName: string;
  cookieDomain?: string;
  cookieSecure: boolean;
}

export interface SessionTeacher {
  id: number;
  email: string;
  name: string | null;
}

export async function createSession(
  db: Db,
  teacherId: number,
): Promise<{ id: string; expiresAt: Date }> {
  const id = generateSessionId();
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 24 * 60 * 60_000);
  await db.Session.create({ id, teacherId, expiresAt });
  return { id, expiresAt };
}

export function setSessionCookie(
  res: Response,
  config: SessionConfig,
  sessionId: string,
  expiresAt: Date,
): void {
  res.cookie(config.cookieName, sessionId, {
    httpOnly: true,
    secure: config.cookieSecure,
    sameSite: 'lax',
    domain: config.cookieDomain || undefined,
    expires: expiresAt,
    path: '/',
  });
}

export function clearSessionCookie(res: Response, config: SessionConfig): void {
  res.clearCookie(config.cookieName, {
    domain: config.cookieDomain || undefined,
    path: '/',
  });
}

export async function readSessionTeacher(
  db: Db,
  config: SessionConfig,
  req: Request,
): Promise<SessionTeacher | null> {
  const cookies = (req as Request & { cookies?: Record<string, string> }).cookies ?? {};
  const sessionId = cookies[config.cookieName];
  if (!sessionId || typeof sessionId !== 'string') return null;

  const session = await db.Session.findOne({
    where: { id: sessionId, expiresAt: { [Op.gt]: new Date() } },
  });
  if (!session) return null;

  const teacher = await db.Teacher.findByPk(session.teacherId);
  if (!teacher) return null;

  return { id: teacher.id, email: teacher.email, name: teacher.name };
}

export async function destroySession(
  db: Db,
  config: SessionConfig,
  req: Request,
): Promise<void> {
  const cookies = (req as Request & { cookies?: Record<string, string> }).cookies ?? {};
  const sessionId = cookies[config.cookieName];
  if (!sessionId) return;
  await db.Session.destroy({ where: { id: sessionId } });
}
