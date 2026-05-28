import express, { Router, type Request, type Response } from 'express';
import type {
  PortalBillingCheckoutResponse,
  PortalBillingPortalResponse,
  PortalBillingResponse,
  PortalBillingStatus,
  PortalInvoiceSummary,
  PortalSubscriptionStatus,
} from '@debug-duck/contract';
import type { Db } from '../db/index.ts';
import { requireTeacher, type RequestWithTeacher } from '../auth/middleware.ts';
import type { SessionConfig } from '../auth/session.ts';
import type { StripeClient } from '../billing/stripeClient.ts';
import {
  applySubscriptionView,
  countActiveStudents,
  getOrCreateBilling,
  handleStripeEvent,
} from '../billing/billingService.ts';

export interface PortalBillingDeps {
  db: Db;
  session: SessionConfig;
  stripe: StripeClient;
  portalBaseUrl: string;
}

export function portalBillingRouter(deps: PortalBillingDeps): Router {
  const router = Router();
  router.use(requireTeacher(deps.db, deps.session));

  router.get('/', async (req: RequestWithTeacher, res: Response) => {
    const teacherId = req.teacher!.id;
    const billing = await getOrCreateBilling(deps.db, teacherId);

    // If we have a subscription, refresh from Stripe so the view is current.
    if (billing.stripeSubscriptionId && deps.stripe.isReal) {
      const fresh = await deps.stripe.retrieveSubscription(billing.stripeSubscriptionId);
      if (fresh) await applySubscriptionView(deps.db, teacherId, fresh);
      else billing.status = 'none';
    }
    await billing.reload();

    const since = billing.currentPeriodStart ?? startOfCalendarMonth();
    const until = billing.currentPeriodEnd ?? new Date();
    const seatsUsed = await countActiveStudents(deps.db, teacherId, since, until);

    const invoices = billing.stripeCustomerId
      ? (await deps.stripe.listInvoices(billing.stripeCustomerId, 10)).map(toInvoiceDto)
      : [];

    const status: PortalBillingStatus = {
      status: billing.status as PortalSubscriptionStatus,
      planLabel: billing.planLabel,
      seatsPurchased: billing.seatsPurchased,
      seatsUsed,
      currentPeriodStart: billing.currentPeriodStart ? billing.currentPeriodStart.toISOString() : null,
      currentPeriodEnd: billing.currentPeriodEnd ? billing.currentPeriodEnd.toISOString() : null,
      cancelAtPeriodEnd: billing.cancelAtPeriodEnd,
      stripeConfigured: Boolean(deps.stripe.isReal && deps.stripe.defaultPriceId),
      hasCustomer: billing.stripeCustomerId !== null,
    };
    const body: PortalBillingResponse = { billing: status, invoices };
    res.json(body);
  });

  router.post('/checkout', async (req: RequestWithTeacher, res: Response) => {
    const teacherId = req.teacher!.id;
    if (!deps.stripe.defaultPriceId) {
      res.status(503).json({ error: { message: 'billing is not configured (no STRIPE_PRICE_ID)' } });
      return;
    }
    const billing = await getOrCreateBilling(deps.db, teacherId);
    if (!billing.stripeCustomerId) {
      const customerId = await deps.stripe.createCustomer({
        email: req.teacher!.email,
        name: req.teacher!.name,
        teacherId,
      });
      billing.stripeCustomerId = customerId;
      await billing.save();
    }
    const session = await deps.stripe.createCheckoutSession({
      customerId: billing.stripeCustomerId,
      priceId: deps.stripe.defaultPriceId,
      successUrl: `${deps.portalBaseUrl}/billing?checkout=success`,
      cancelUrl: `${deps.portalBaseUrl}/billing?checkout=cancel`,
    });
    const body: PortalBillingCheckoutResponse = { url: session.url };
    res.json(body);
  });

  router.post('/portal', async (req: RequestWithTeacher, res: Response) => {
    const teacherId = req.teacher!.id;
    const billing = await getOrCreateBilling(deps.db, teacherId);
    if (!billing.stripeCustomerId) {
      res.status(400).json({ error: { message: 'no Stripe customer — subscribe first' } });
      return;
    }
    const session = await deps.stripe.createBillingPortalSession({
      customerId: billing.stripeCustomerId,
      returnUrl: `${deps.portalBaseUrl}/billing`,
    });
    const body: PortalBillingPortalResponse = { url: session.url };
    res.json(body);
  });

  return router;
}

/**
 * Webhook receiver. Mounted separately with `express.raw()` so the body is the
 * exact bytes Stripe sent (signature verification needs that).
 */
export function portalBillingWebhookRouter(deps: PortalBillingDeps): Router {
  const router = Router();
  router.post(
    '/',
    express.raw({ type: 'application/json', limit: '1mb' }),
    async (req: Request, res: Response) => {
      const sig = req.headers['stripe-signature'];
      if (typeof sig !== 'string') {
        res.status(400).send('missing signature');
        return;
      }
      let event;
      try {
        event = deps.stripe.verifyWebhook(req.body as Buffer, sig);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'invalid signature';
        res.status(400).send(`signature verification failed: ${message}`);
        return;
      }
      try {
        await handleStripeEvent(deps.db, event, deps.stripe);
      } catch (err) {
        console.error('webhook handler error:', err);
        res.status(500).send('handler error');
        return;
      }
      res.json({ received: true });
    },
  );
  return router;
}

function toInvoiceDto(inv: {
  id: string;
  number: string | null;
  amountDue: number;
  amountPaid: number;
  currency: string;
  status: string | null;
  created: Date;
  hostedInvoiceUrl: string | null;
}): PortalInvoiceSummary {
  return {
    id: inv.id,
    number: inv.number,
    amountDue: inv.amountDue,
    amountPaid: inv.amountPaid,
    currency: inv.currency,
    status: inv.status,
    createdAt: inv.created.toISOString(),
    hostedInvoiceUrl: inv.hostedInvoiceUrl,
  };
}

function startOfCalendarMonth(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}
