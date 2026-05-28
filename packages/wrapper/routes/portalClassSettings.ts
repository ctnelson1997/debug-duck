import { Router, type Response } from 'express';
import type {
  PortalClassSettingsPatchBody,
  PortalClassSettingsResponse,
} from '@debug-duck/contract';
import { ALLOWED_MODELS } from '@debug-duck/contract';
import type { Db } from '../db/index.ts';
import { requireTeacher, type RequestWithTeacher } from '../auth/middleware.ts';
import type { SessionConfig } from '../auth/session.ts';
import {
  getOrCreateSettings,
  toSettingsDto,
  validateSettingsPatch,
} from '../settings.ts';

export interface PortalClassSettingsDeps {
  db: Db;
  session: SessionConfig;
}

export function portalClassSettingsRouter(deps: PortalClassSettingsDeps): Router {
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
    const row = await getOrCreateSettings(deps.db, classId);
    const body: PortalClassSettingsResponse = {
      settings: toSettingsDto(row),
      allowedModels: [...ALLOWED_MODELS],
    };
    res.json(body);
  });

  router.patch('/', async (req: RequestWithTeacher, res: Response) => {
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

    const body = (req.body ?? {}) as PortalClassSettingsPatchBody;
    const err = validateSettingsPatch(body as Record<string, unknown>);
    if (err) {
      res.status(400).json({ error: { message: `${err.field}: ${err.message}` } });
      return;
    }

    const row = await getOrCreateSettings(deps.db, classId);
    if (typeof body.model === 'string') row.model = body.model;
    if (typeof body.systemPromptAddendum === 'string') row.systemPromptAddendum = body.systemPromptAddendum;
    if ('rateLimitPerPeriod' in body) row.rateLimitPerPeriod = body.rateLimitPerPeriod ?? null;
    if (typeof body.periodSeconds === 'number') row.periodSeconds = body.periodSeconds;
    if (row.changed()) await row.save();

    const response: PortalClassSettingsResponse = {
      settings: toSettingsDto(row),
      allowedModels: [...ALLOWED_MODELS],
    };
    res.json(response);
  });

  return router;
}

function parseId(raw: string | undefined): number | null {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}
