import crypto from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import multer from 'multer';
import type {
  PortalAssignmentCreateBody,
  PortalAssignmentDetailResponse,
  PortalAssignmentListResponse,
  PortalAssignmentMaterial,
  PortalAssignmentPatchBody,
  PortalAssignmentSummary,
} from '@debug-duck/contract';
import type { Db } from '../db/index.ts';
import { requireTeacher, type RequestWithTeacher } from '../auth/middleware.ts';
import type { SessionConfig } from '../auth/session.ts';
import { isTextLikeMime, type Storage } from '../storage.ts';
import type { Assignment } from '../db/models/Assignment.ts';
import type { AssignmentMaterial } from '../db/models/AssignmentMaterial.ts';

export interface PortalAssignmentsDeps {
  db: Db;
  session: SessionConfig;
  storage: Storage;
}

const NAME_MAX_LEN = 120;
const DESCRIPTION_MAX_LEN = 4_000;
const MAX_MATERIAL_BYTES = 5 * 1024 * 1024; // 5 MB per file
const MAX_MATERIALS_PER_ASSIGNMENT = 20;

export function portalAssignmentsRouter(deps: PortalAssignmentsDeps): Router {
  const router = Router({ mergeParams: true });
  router.use(requireTeacher(deps.db, deps.session));

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_MATERIAL_BYTES, files: 1 },
  });

  router.get('/', async (req: RequestWithTeacher, res: Response) => {
    const classId = await resolveClass(deps, req);
    if (!classId) {
      res.status(404).json({ error: { message: 'class not found' } });
      return;
    }
    const rows = await deps.db.Assignment.findAll({
      where: { classId },
      order: [['createdAt', 'DESC']],
    });
    const counts = await materialCountsFor(deps, rows.map((r) => r.id));
    const body: PortalAssignmentListResponse = {
      assignments: rows.map((r) => toSummary(r, counts.get(r.id) ?? 0)),
    };
    res.json(body);
  });

  router.post('/', async (req: RequestWithTeacher, res: Response) => {
    const classId = await resolveClass(deps, req);
    if (!classId) {
      res.status(404).json({ error: { message: 'class not found' } });
      return;
    }
    const body = req.body as PortalAssignmentCreateBody | undefined;
    const name = typeof body?.name === 'string' ? body.name.trim() : '';
    const description = typeof body?.description === 'string' ? body.description : '';
    if (!name) {
      res.status(400).json({ error: { message: 'name required' } });
      return;
    }
    if (name.length > NAME_MAX_LEN) {
      res.status(400).json({ error: { message: 'name too long' } });
      return;
    }
    if (description.length > DESCRIPTION_MAX_LEN) {
      res.status(400).json({ error: { message: 'description too long' } });
      return;
    }
    const created = await deps.db.Assignment.create({
      classId,
      name,
      description,
      archivedAt: null,
    });
    res.status(201).json({ assignment: { ...toSummary(created, 0), materials: [] } });
  });

  router.get('/:assignmentId', async (req: RequestWithTeacher, res: Response) => {
    const classId = await resolveClass(deps, req);
    if (!classId) {
      res.status(404).json({ error: { message: 'class not found' } });
      return;
    }
    const assignmentId = parseId(req.params.assignmentId);
    const assignment = assignmentId
      ? await deps.db.Assignment.findOne({ where: { id: assignmentId, classId } })
      : null;
    if (!assignment) {
      res.status(404).json({ error: { message: 'assignment not found' } });
      return;
    }
    const materials = await deps.db.AssignmentMaterial.findAll({
      where: { assignmentId: assignment.id },
      order: [['createdAt', 'ASC']],
    });
    const body: PortalAssignmentDetailResponse = {
      assignment: {
        ...toSummary(assignment, materials.length),
        materials: materials.map(toMaterialDto),
      },
    };
    res.json(body);
  });

  router.patch('/:assignmentId', async (req: RequestWithTeacher, res: Response) => {
    const classId = await resolveClass(deps, req);
    if (!classId) {
      res.status(404).json({ error: { message: 'class not found' } });
      return;
    }
    const assignmentId = parseId(req.params.assignmentId);
    const assignment = assignmentId
      ? await deps.db.Assignment.findOne({ where: { id: assignmentId, classId } })
      : null;
    if (!assignment) {
      res.status(404).json({ error: { message: 'assignment not found' } });
      return;
    }
    const body = req.body as PortalAssignmentPatchBody | undefined;
    if (typeof body?.name === 'string') {
      const trimmed = body.name.trim();
      if (!trimmed || trimmed.length > NAME_MAX_LEN) {
        res.status(400).json({ error: { message: 'name invalid' } });
        return;
      }
      assignment.name = trimmed;
    }
    if (typeof body?.description === 'string') {
      if (body.description.length > DESCRIPTION_MAX_LEN) {
        res.status(400).json({ error: { message: 'description too long' } });
        return;
      }
      assignment.description = body.description;
    }
    if (typeof body?.archived === 'boolean') {
      assignment.archivedAt = body.archived ? new Date() : null;
    }
    if (assignment.changed()) await assignment.save();

    const materialCount = await deps.db.AssignmentMaterial.count({
      where: { assignmentId: assignment.id },
    });
    res.json({
      assignment: {
        ...toSummary(assignment, materialCount),
        materials: (
          await deps.db.AssignmentMaterial.findAll({
            where: { assignmentId: assignment.id },
            order: [['createdAt', 'ASC']],
          })
        ).map(toMaterialDto),
      },
    } satisfies PortalAssignmentDetailResponse);
  });

  router.post(
    '/:assignmentId/materials',
    (req: Request, res: Response, next) => {
      upload.single('file')(req, res, (err) => {
        if (err) {
          res.status(400).json({ error: { message: err.message ?? 'upload failed' } });
          return;
        }
        next();
      });
    },
    async (req: RequestWithTeacher, res: Response) => {
      const classId = await resolveClass(deps, req);
      if (!classId) {
        res.status(404).json({ error: { message: 'class not found' } });
        return;
      }
      const assignmentId = parseId(req.params.assignmentId);
      const assignment = assignmentId
        ? await deps.db.Assignment.findOne({ where: { id: assignmentId, classId } })
        : null;
      if (!assignment) {
        res.status(404).json({ error: { message: 'assignment not found' } });
        return;
      }
      const file = (req as RequestWithTeacher & { file?: Express.Multer.File }).file;
      if (!file) {
        res.status(400).json({ error: { message: 'file field required' } });
        return;
      }
      const existing = await deps.db.AssignmentMaterial.count({
        where: { assignmentId: assignment.id },
      });
      if (existing >= MAX_MATERIALS_PER_ASSIGNMENT) {
        res.status(400).json({
          error: { message: `each assignment is capped at ${MAX_MATERIALS_PER_ASSIGNMENT} materials` },
        });
        return;
      }

      const safeFilename = sanitizeFilename(file.originalname);
      const storageKey = `assignments/${assignment.id}/${crypto.randomBytes(8).toString('hex')}-${safeFilename}`;
      await deps.storage.put(storageKey, file.buffer);

      const row = await deps.db.AssignmentMaterial.create({
        assignmentId: assignment.id,
        filename: safeFilename,
        mime: file.mimetype || 'application/octet-stream',
        sizeBytes: file.size,
        storageKey,
      });
      res.status(201).json({ material: toMaterialDto(row) });
    },
  );

  router.get(
    '/:assignmentId/materials/:materialId/download',
    async (req: RequestWithTeacher, res: Response) => {
      const classId = await resolveClass(deps, req);
      if (!classId) {
        res.status(404).json({ error: { message: 'class not found' } });
        return;
      }
      const assignmentId = parseId(req.params.assignmentId);
      const materialId = parseId(req.params.materialId);
      const assignment = assignmentId
        ? await deps.db.Assignment.findOne({ where: { id: assignmentId, classId } })
        : null;
      if (!assignment || !materialId) {
        res.status(404).json({ error: { message: 'material not found' } });
        return;
      }
      const material = await deps.db.AssignmentMaterial.findOne({
        where: { id: materialId, assignmentId: assignment.id },
      });
      if (!material) {
        res.status(404).json({ error: { message: 'material not found' } });
        return;
      }
      const buf = await deps.storage.get(material.storageKey);
      res.setHeader('Content-Type', material.mime);
      res.setHeader('Content-Length', String(buf.byteLength));
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${encodeURIComponent(material.filename)}"`,
      );
      res.end(buf);
    },
  );

  router.delete(
    '/:assignmentId/materials/:materialId',
    async (req: RequestWithTeacher, res: Response) => {
      const classId = await resolveClass(deps, req);
      if (!classId) {
        res.status(404).json({ error: { message: 'class not found' } });
        return;
      }
      const assignmentId = parseId(req.params.assignmentId);
      const materialId = parseId(req.params.materialId);
      const assignment = assignmentId
        ? await deps.db.Assignment.findOne({ where: { id: assignmentId, classId } })
        : null;
      if (!assignment || !materialId) {
        res.status(404).json({ error: { message: 'material not found' } });
        return;
      }
      const material = await deps.db.AssignmentMaterial.findOne({
        where: { id: materialId, assignmentId: assignment.id },
      });
      if (!material) {
        res.status(404).json({ error: { message: 'material not found' } });
        return;
      }
      await deps.storage.delete(material.storageKey);
      await material.destroy();
      res.json({ ok: true });
    },
  );

  return router;
}

async function resolveClass(
  deps: PortalAssignmentsDeps,
  req: RequestWithTeacher,
): Promise<number | null> {
  const classId = parseId(req.params.classId);
  if (!classId) return null;
  const klass = await deps.db.Class.findOne({
    where: { id: classId, teacherId: req.teacher!.id },
  });
  return klass ? klass.id : null;
}

async function materialCountsFor(
  deps: PortalAssignmentsDeps,
  assignmentIds: number[],
): Promise<Map<number, number>> {
  if (assignmentIds.length === 0) return new Map();
  const rows = (await deps.db.AssignmentMaterial.findAll({
    attributes: ['assignmentId'],
    where: { assignmentId: assignmentIds },
    raw: true,
  })) as unknown as Array<{ assignmentId: number }>;
  const counts = new Map<number, number>();
  for (const r of rows) counts.set(r.assignmentId, (counts.get(r.assignmentId) ?? 0) + 1);
  return counts;
}

function toSummary(a: Assignment, materialCount: number): PortalAssignmentSummary {
  return {
    id: a.id,
    classId: a.classId,
    name: a.name,
    description: a.description,
    archivedAt: a.archivedAt ? a.archivedAt.toISOString() : null,
    materialCount,
    createdAt: a.createdAt.toISOString(),
  };
}

function toMaterialDto(m: AssignmentMaterial): PortalAssignmentMaterial {
  return {
    id: m.id,
    filename: m.filename,
    mime: m.mime,
    sizeBytes: m.sizeBytes,
    createdAt: m.createdAt.toISOString(),
    isTextLike: isTextLikeMime(m.mime),
  };
}

function parseId(raw: string | undefined): number | null {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function sanitizeFilename(name: string): string {
  // Strip any path components; replace anything we wouldn't want on disk.
  const base = name.replace(/.*[\\/]/, '').replace(/[\x00-\x1f]/g, '');
  const trimmed = base.trim().slice(0, 200);
  return trimmed || 'upload.bin';
}
