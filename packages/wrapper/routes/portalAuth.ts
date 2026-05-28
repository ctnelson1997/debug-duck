import { Router, type Request, type Response } from 'express';
import type {
  PortalAuthMeResponse,
  PortalAuthRedeemBody,
  PortalAuthRedeemResponse,
  PortalAuthRequestBody,
  PortalAuthRequestResponse,
} from '@debug-duck/contract';
import type { Db } from '../db/index.ts';
import type { Mailer } from '../email/mailer.ts';
import { redeemMagicLink, sendMagicLink, type MagicLinkConfig } from '../auth/magicLink.ts';
import {
  clearSessionCookie,
  createSession,
  destroySession,
  setSessionCookie,
  type SessionConfig,
} from '../auth/session.ts';
import { requireTeacher, type RequestWithTeacher } from '../auth/middleware.ts';

export interface PortalAuthDeps {
  db: Db;
  mailer: Mailer;
  magicLink: MagicLinkConfig;
  session: SessionConfig;
}

export function portalAuthRouter(deps: PortalAuthDeps): Router {
  const router = Router();

  router.post('/request', async (req: Request, res: Response) => {
    const body = req.body as PortalAuthRequestBody | undefined;
    const email = typeof body?.email === 'string' ? body.email : '';
    // Always 200 — don't leak whether the email exists or is well-formed.
    await sendMagicLink(deps.db, deps.mailer, deps.magicLink, email).catch((err) => {
      console.error('sendMagicLink error:', err);
    });
    res.json({ ok: true } satisfies PortalAuthRequestResponse);
  });

  router.post('/redeem', async (req: Request, res: Response) => {
    const body = req.body as PortalAuthRedeemBody | undefined;
    const token = typeof body?.token === 'string' ? body.token : '';
    if (!token) {
      res.status(400).json({ error: { message: 'token required' } });
      return;
    }
    const teacher = await redeemMagicLink(deps.db, token);
    if (!teacher) {
      res.status(401).json({ error: { message: 'invalid or expired token' } });
      return;
    }
    const { id: sessionId, expiresAt } = await createSession(deps.db, teacher.teacherId);
    setSessionCookie(res, deps.session, sessionId, expiresAt);
    const body_: PortalAuthRedeemResponse = {
      teacher: { id: teacher.teacherId, email: teacher.email, name: teacher.name },
    };
    res.json(body_);
  });

  router.get('/me', requireTeacher(deps.db, deps.session), (req: RequestWithTeacher, res: Response) => {
    const body: PortalAuthMeResponse = { teacher: req.teacher! };
    res.json(body);
  });

  router.post('/signout', async (req: Request, res: Response) => {
    await destroySession(deps.db, deps.session, req);
    clearSessionCookie(res, deps.session);
    res.json({ ok: true });
  });

  return router;
}
