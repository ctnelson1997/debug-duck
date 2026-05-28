import path from 'node:path';
import dotenv from 'dotenv';
import Anthropic from '@anthropic-ai/sdk';
import { createApp } from './app.ts';
import { initDb, migrate } from './db/index.ts';
import { createMailer } from './email/mailer.ts';
import { LocalDiskStorage } from './storage.ts';
import { FakeStripeClient, RealStripeClient, type StripeClient } from './billing/stripeClient.ts';

dotenv.config();

const PORT = Number(process.env.PORT) || 8787;
const HAS_KEY = !!process.env.ANTHROPIC_API_KEY;
const anthropic = HAS_KEY ? new Anthropic() : null;

async function main(): Promise<void> {
  const db = await initDb({ uri: process.env.DATABASE_URL });
  await migrate(db.sequelize);

  const mailer = createMailer({
    RESEND_API_KEY: process.env.RESEND_API_KEY,
    RESEND_FROM: process.env.RESEND_FROM,
  });

  const storageDir = process.env.STORAGE_DIR ?? path.resolve(process.cwd(), 'storage');
  const storage = new LocalDiskStorage(storageDir);

  const stripeKey = process.env.STRIPE_SECRET_KEY;
  const stripePriceId = process.env.STRIPE_PRICE_ID ?? null;
  const stripeWebhookSecret = process.env.STRIPE_WEBHOOK_SECRET ?? '';
  const stripe: StripeClient = stripeKey
    ? new RealStripeClient(stripeKey, stripePriceId, stripeWebhookSecret)
    : new FakeStripeClient({ defaultPriceId: stripePriceId });

  const app = createApp({
    anthropic,
    db,
    mailer,
    magicLink: {
      portalBaseUrl: process.env.PORTAL_BASE_URL ?? 'http://localhost:5173',
    },
    session: {
      cookieName: process.env.SESSION_COOKIE_NAME ?? 'dd_session',
      cookieDomain: process.env.SESSION_COOKIE_DOMAIN || undefined,
      cookieSecure: process.env.SESSION_COOKIE_SECURE === 'true',
    },
    storage,
    stripe,
    portalOrigin: process.env.PORTAL_BASE_URL,
    portalBaseUrl: process.env.PORTAL_BASE_URL ?? 'http://localhost:5173',
  });

  app.listen(PORT, () => {
    console.log(`Debug Duck wrapper on http://localhost:${PORT}`);
    console.log(`Anthropic key: ${HAS_KEY ? 'set' : 'NOT SET — using stub responses'}`);
    console.log(`Database:      ${process.env.DATABASE_URL ?? 'sqlite::memory: (no DATABASE_URL set)'}`);
    console.log(`Mailer:        ${process.env.RESEND_API_KEY ? 'Resend' : 'Console (no RESEND_API_KEY set)'}`);
    console.log(`Storage:       ${storageDir}`);
    console.log(`Stripe:        ${stripe.isReal ? 'real (' + (stripePriceId ?? 'NO PRICE') + ')' : 'fake (no STRIPE_SECRET_KEY)'}`);
  });
}

main().catch((err) => {
  console.error('boot failed:', err);
  process.exit(1);
});
