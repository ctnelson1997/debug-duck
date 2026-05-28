import { Op } from 'sequelize';
import type { Db } from '../db/index.ts';
import type { Mailer } from '../email/mailer.ts';
import { generateToken, hashToken } from './tokens.ts';

const LINK_TTL_MINUTES = 15;

export interface MagicLinkConfig {
  portalBaseUrl: string;
}

export async function sendMagicLink(
  db: Db,
  mailer: Mailer,
  config: MagicLinkConfig,
  email: string,
): Promise<void> {
  const trimmed = email.trim().toLowerCase();
  if (!isPlausibleEmail(trimmed)) {
    // Silent — we never reveal whether an email is valid or known.
    return;
  }

  const [teacher] = await db.Teacher.findOrCreate({
    where: { email: trimmed },
    defaults: { email: trimmed, name: null },
  });

  const token = generateToken();
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + LINK_TTL_MINUTES * 60_000);

  await db.MagicLink.create({
    teacherId: teacher.id,
    tokenHash,
    expiresAt,
    usedAt: null,
  });

  const url = `${config.portalBaseUrl.replace(/\/+$/, '')}/auth/redeem?token=${encodeURIComponent(token)}`;
  await mailer.sendMagicLink(trimmed, url);
}

export interface RedeemResult {
  teacherId: number;
  email: string;
  name: string | null;
}

export async function redeemMagicLink(db: Db, token: string): Promise<RedeemResult | null> {
  const tokenHash = hashToken(token);
  const link = await db.MagicLink.findOne({
    where: {
      tokenHash,
      usedAt: null,
      expiresAt: { [Op.gt]: new Date() },
    },
  });
  if (!link) return null;

  link.usedAt = new Date();
  await link.save();

  const teacher = await db.Teacher.findByPk(link.teacherId);
  if (!teacher) return null;

  return { teacherId: teacher.id, email: teacher.email, name: teacher.name };
}

function isPlausibleEmail(s: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
}
