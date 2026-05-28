import Stripe from 'stripe';

/**
 * Minimal subscription mirror we keep in our DB. Everything downstream
 * (routes, UI, tests) talks in this shape so the fake and the real client
 * are interchangeable.
 */
export interface StripeSubscriptionView {
  id: string;
  customerId: string;
  status: string;
  priceId: string | null;
  quantity: number;
  currentPeriodStart: Date | null;
  currentPeriodEnd: Date | null;
  cancelAtPeriodEnd: boolean;
}

export interface StripeInvoiceView {
  id: string;
  number: string | null;
  amountDue: number;
  amountPaid: number;
  currency: string;
  status: string | null;
  created: Date;
  hostedInvoiceUrl: string | null;
}

export interface CreateCustomerInput {
  email: string;
  name: string | null;
  teacherId: number;
}

export interface CreateCheckoutSessionInput {
  customerId: string;
  priceId: string;
  successUrl: string;
  cancelUrl: string;
}

export interface CreateBillingPortalSessionInput {
  customerId: string;
  returnUrl: string;
}

export interface VerifiedEvent {
  id: string;
  type: string;
  data: { object: unknown };
}

export interface StripeClient {
  /** Whether this client can actually talk to Stripe (false for the fake). */
  readonly isReal: boolean;
  /** The configured per-seat recurring price ID, or null when unset. */
  readonly defaultPriceId: string | null;

  createCustomer(input: CreateCustomerInput): Promise<string>;
  retrieveSubscription(subscriptionId: string): Promise<StripeSubscriptionView | null>;
  createCheckoutSession(input: CreateCheckoutSessionInput): Promise<{ url: string; id: string }>;
  createBillingPortalSession(input: CreateBillingPortalSessionInput): Promise<{ url: string }>;
  listInvoices(customerId: string, limit?: number): Promise<StripeInvoiceView[]>;
  verifyWebhook(payload: string | Buffer, signature: string): VerifiedEvent;
}

export class RealStripeClient implements StripeClient {
  readonly isReal = true;
  private readonly client: Stripe;

  constructor(
    apiKey: string,
    readonly defaultPriceId: string | null,
    private readonly webhookSecret: string,
  ) {
    this.client = new Stripe(apiKey);
  }

  async createCustomer(input: CreateCustomerInput): Promise<string> {
    const customer = await this.client.customers.create({
      email: input.email,
      name: input.name ?? undefined,
      metadata: { teacherId: String(input.teacherId) },
    });
    return customer.id;
  }

  async retrieveSubscription(subscriptionId: string): Promise<StripeSubscriptionView | null> {
    try {
      const sub = await this.client.subscriptions.retrieve(subscriptionId);
      return toSubscriptionView(sub);
    } catch (err) {
      if (isStripeNotFound(err)) return null;
      throw err;
    }
  }

  async createCheckoutSession(input: CreateCheckoutSessionInput): Promise<{ url: string; id: string }> {
    const session = await this.client.checkout.sessions.create({
      mode: 'subscription',
      customer: input.customerId,
      line_items: [{ price: input.priceId, quantity: 1 }],
      success_url: input.successUrl,
      cancel_url: input.cancelUrl,
      allow_promotion_codes: true,
      subscription_data: { metadata: { source: 'debug-duck-portal' } },
    });
    if (!session.url) throw new Error('Stripe did not return a Checkout URL');
    return { url: session.url, id: session.id };
  }

  async createBillingPortalSession(input: CreateBillingPortalSessionInput): Promise<{ url: string }> {
    const session = await this.client.billingPortal.sessions.create({
      customer: input.customerId,
      return_url: input.returnUrl,
    });
    return { url: session.url };
  }

  async listInvoices(customerId: string, limit = 10): Promise<StripeInvoiceView[]> {
    const list = await this.client.invoices.list({ customer: customerId, limit });
    return list.data.map((inv) => ({
      id: inv.id ?? '',
      number: inv.number ?? null,
      amountDue: inv.amount_due,
      amountPaid: inv.amount_paid,
      currency: inv.currency,
      status: inv.status,
      created: new Date(inv.created * 1000),
      hostedInvoiceUrl: inv.hosted_invoice_url ?? null,
    }));
  }

  verifyWebhook(payload: string | Buffer, signature: string): VerifiedEvent {
    const event = this.client.webhooks.constructEvent(payload, signature, this.webhookSecret);
    return { id: event.id, type: event.type, data: { object: event.data.object } };
  }
}

function toSubscriptionView(sub: Stripe.Subscription): StripeSubscriptionView {
  const first = sub.items.data[0];
  // Stripe's TS types moved `current_period_*` around between API versions
  // (top-level on older releases, on the item on newer ones). Probe both via
  // a loose cast so we work regardless of the connected account's version.
  const loose = sub as unknown as { current_period_start?: number; current_period_end?: number };
  const looseItem =
    first as unknown as { current_period_start?: number; current_period_end?: number } | undefined;
  const periodStart = loose.current_period_start ?? looseItem?.current_period_start ?? null;
  const periodEnd = loose.current_period_end ?? looseItem?.current_period_end ?? null;
  return {
    id: sub.id,
    customerId: typeof sub.customer === 'string' ? sub.customer : sub.customer.id,
    status: sub.status,
    priceId: first?.price.id ?? null,
    quantity: first?.quantity ?? 0,
    currentPeriodStart: periodStart ? new Date(periodStart * 1000) : null,
    currentPeriodEnd: periodEnd ? new Date(periodEnd * 1000) : null,
    cancelAtPeriodEnd: sub.cancel_at_period_end,
  };
}

function isStripeNotFound(err: unknown): boolean {
  return Boolean(err) && typeof err === 'object' && (err as { type?: string }).type === 'StripeInvalidRequestError';
}

/**
 * Test/dev fake — no network, deterministic IDs, in-memory ledger.
 * Mirrors the real surface so callers don't care which they got.
 */
export class FakeStripeClient implements StripeClient {
  readonly isReal = false;
  readonly defaultPriceId: string | null;

  public readonly customers: Array<{ id: string; email: string; teacherId: number }> = [];
  public readonly subscriptions = new Map<string, StripeSubscriptionView>();
  public readonly checkoutSessions: Array<{ id: string; url: string; input: CreateCheckoutSessionInput }> = [];
  public readonly portalSessions: Array<{ url: string; input: CreateBillingPortalSessionInput }> = [];
  public readonly invoices = new Map<string, StripeInvoiceView[]>();

  private counter = 0;

  constructor(opts: { defaultPriceId?: string | null } = {}) {
    // honor explicit `null` from callers; only fall back when the key is absent
    this.defaultPriceId = 'defaultPriceId' in opts ? opts.defaultPriceId ?? null : 'price_test_fake';
  }

  private nextId(prefix: string): string {
    this.counter++;
    return `${prefix}_fake_${this.counter}`;
  }

  async createCustomer(input: CreateCustomerInput): Promise<string> {
    const id = this.nextId('cus');
    this.customers.push({ id, email: input.email, teacherId: input.teacherId });
    return id;
  }

  async retrieveSubscription(subscriptionId: string): Promise<StripeSubscriptionView | null> {
    return this.subscriptions.get(subscriptionId) ?? null;
  }

  async createCheckoutSession(input: CreateCheckoutSessionInput): Promise<{ url: string; id: string }> {
    const id = this.nextId('cs');
    const url = `https://checkout.stripe.test/sessions/${id}`;
    this.checkoutSessions.push({ id, url, input });
    return { id, url };
  }

  async createBillingPortalSession(input: CreateBillingPortalSessionInput): Promise<{ url: string }> {
    const url = `https://billing.stripe.test/portal/${input.customerId}`;
    this.portalSessions.push({ url, input });
    return { url };
  }

  async listInvoices(customerId: string): Promise<StripeInvoiceView[]> {
    return this.invoices.get(customerId) ?? [];
  }

  verifyWebhook(payload: string | Buffer, _signature: string): VerifiedEvent {
    const parsed = JSON.parse(typeof payload === 'string' ? payload : payload.toString('utf8')) as {
      id?: string;
      type?: string;
      data?: { object?: unknown };
    };
    return {
      id: parsed.id ?? this.nextId('evt'),
      type: parsed.type ?? 'unknown',
      data: { object: parsed.data?.object ?? {} },
    };
  }

  /** Helper for tests: register a subscription record. */
  setSubscription(sub: StripeSubscriptionView): void {
    this.subscriptions.set(sub.id, sub);
  }
}
