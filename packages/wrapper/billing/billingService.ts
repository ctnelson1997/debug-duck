import { Op } from 'sequelize';
import type { Db } from '../db/index.ts';
import type { Billing, SubscriptionStatus } from '../db/models/Billing.ts';
import type { StripeClient, StripeSubscriptionView, VerifiedEvent } from './stripeClient.ts';

/**
 * Counts distinct students in the given teacher's classes who had at least
 * one chat_turn within the time window. This is what we report as "seats used"
 * on the billing page.
 */
export async function countActiveStudents(
  db: Db,
  teacherId: number,
  since: Date,
  until: Date = new Date(),
): Promise<number> {
  const classes = await db.Class.findAll({ where: { teacherId }, attributes: ['id'] });
  if (classes.length === 0) return 0;
  const classIds = classes.map((c) => c.id);
  const rows = (await db.ChatTurn.findAll({
    attributes: ['studentId'],
    where: {
      classId: { [Op.in]: classIds },
      createdAt: { [Op.gte]: since, [Op.lte]: until },
    },
    raw: true,
  })) as unknown as Array<{ studentId: number }>;
  const set = new Set<number>();
  for (const r of rows) set.add(r.studentId);
  return set.size;
}

/** Looks up or lazily creates a billing row for a teacher. */
export async function getOrCreateBilling(db: Db, teacherId: number): Promise<Billing> {
  const [row] = await db.Billing.findOrCreate({
    where: { teacherId },
    defaults: {
      teacherId,
      stripeCustomerId: null,
      stripeSubscriptionId: null,
      status: 'none',
      planLabel: null,
      seatsPurchased: 0,
      currentPeriodStart: null,
      currentPeriodEnd: null,
      cancelAtPeriodEnd: false,
    },
  });
  return row;
}

/**
 * Mirrors a Stripe Subscription object into our local Billing row. Called by
 * the webhook handler on any `customer.subscription.*` or `invoice.*` event
 * that carries enough info. Idempotent.
 */
export async function applySubscriptionView(
  db: Db,
  teacherId: number,
  view: StripeSubscriptionView,
  planLabel?: string | null,
): Promise<Billing> {
  const billing = await getOrCreateBilling(db, teacherId);
  billing.stripeCustomerId = view.customerId;
  billing.stripeSubscriptionId = view.id;
  billing.status = normalizeStatus(view.status);
  billing.seatsPurchased = view.quantity;
  billing.currentPeriodStart = view.currentPeriodStart;
  billing.currentPeriodEnd = view.currentPeriodEnd;
  billing.cancelAtPeriodEnd = view.cancelAtPeriodEnd;
  if (planLabel !== undefined) billing.planLabel = planLabel;
  await billing.save();
  return billing;
}

function normalizeStatus(raw: string): SubscriptionStatus {
  const known: SubscriptionStatus[] = [
    'none',
    'trialing',
    'active',
    'past_due',
    'canceled',
    'incomplete',
    'incomplete_expired',
    'unpaid',
    'paused',
  ];
  return (known as string[]).includes(raw) ? (raw as SubscriptionStatus) : 'none';
}

/**
 * Map a Stripe subscription's metadata.teacherId back to our internal ID, then
 * sync the row. Pulled out so tests can hit it directly.
 */
export async function handleStripeEvent(
  db: Db,
  event: VerifiedEvent,
  stripe: StripeClient,
): Promise<void> {
  switch (event.type) {
    case 'customer.subscription.created':
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted': {
      const sub = event.data.object as { id?: string; metadata?: Record<string, string> } | undefined;
      if (!sub?.id) return;
      const view = await stripe.retrieveSubscription(sub.id);
      if (!view) return;
      const teacherId = await resolveTeacherId(db, view, sub.metadata ?? {});
      if (!teacherId) return;
      await applySubscriptionView(db, teacherId, view);
      return;
    }
    case 'invoice.paid':
    case 'invoice.payment_failed': {
      const inv = event.data.object as
        | { customer?: string; subscription?: string }
        | undefined;
      if (!inv?.subscription) return;
      const view = await stripe.retrieveSubscription(inv.subscription);
      if (!view) return;
      const teacherId = await resolveTeacherId(db, view, {});
      if (!teacherId) return;
      await applySubscriptionView(db, teacherId, view);
      return;
    }
    default:
      // Ignore unknown events. Stripe sends a lot we don't care about.
      return;
  }
}

async function resolveTeacherId(
  db: Db,
  view: StripeSubscriptionView,
  metadata: Record<string, string>,
): Promise<number | null> {
  const fromMeta = Number(metadata.teacherId);
  if (Number.isInteger(fromMeta) && fromMeta > 0) return fromMeta;
  const existing = await db.Billing.findOne({ where: { stripeCustomerId: view.customerId } });
  if (existing) return existing.teacherId;
  return null;
}
