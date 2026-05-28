import express, { type Express } from 'express';
import cookieParser from 'cookie-parser';
import type Anthropic from '@anthropic-ai/sdk';
import type { Db } from './db/index.ts';
import type { Mailer } from './email/mailer.ts';
import type { MagicLinkConfig } from './auth/magicLink.ts';
import type { SessionConfig } from './auth/session.ts';
import type { Storage } from './storage.ts';
import type { StripeClient } from './billing/stripeClient.ts';
import { portalAuthRouter } from './routes/portalAuth.ts';
import { portalClassesRouter } from './routes/portalClasses.ts';
import { portalStudentsRouter } from './routes/portalStudents.ts';
import { portalClassSettingsRouter } from './routes/portalClassSettings.ts';
import { portalUsageRouter } from './routes/portalUsage.ts';
import {
  portalConversationsRouter,
  portalStudentConversationsRouter,
} from './routes/portalConversations.ts';
import { portalAssignmentsRouter } from './routes/portalAssignments.ts';
import {
  portalBillingRouter,
  portalBillingWebhookRouter,
} from './routes/portalBilling.ts';
import { studentAuthRouter } from './routes/studentAuth.ts';
import { studentAssignmentsRouter } from './routes/studentAssignments.ts';
import { chatRouter } from './routes/chat.ts';

export interface AppDeps {
  anthropic: Anthropic | null;
  db?: Db;
  mailer?: Mailer;
  magicLink?: MagicLinkConfig;
  session?: SessionConfig;
  storage?: Storage;
  stripe?: StripeClient;
  portalOrigin?: string;
  portalBaseUrl?: string;
}

export function createApp(deps: AppDeps): Express {
  const app = express();

  // CORS for the portal SPA in dev (Vite runs on a different origin).
  if (deps.portalOrigin) {
    app.use((req, res, next) => {
      res.setHeader('Access-Control-Allow-Origin', deps.portalOrigin!);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Headers', 'content-type, authorization');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
      next();
    });
  }

  // The Stripe webhook MUST receive its raw body for signature verification, so
  // it has to be mounted *before* express.json() consumes the payload.
  if (deps.db && deps.stripe) {
    app.use(
      '/portal/billing/webhook',
      portalBillingWebhookRouter({
        db: deps.db,
        session: deps.session ?? { cookieName: 'dd_session', cookieSecure: false },
        stripe: deps.stripe,
        portalBaseUrl: deps.portalBaseUrl ?? 'http://localhost:5173',
      }),
    );
  }

  app.use(express.json({ limit: '512kb' }));
  app.use(cookieParser());

  // All HTTP surface area requires the DB now — the v0 "no-DB stub" mode is gone.
  if (deps.db && deps.mailer && deps.magicLink && deps.session && deps.storage) {
    app.use(
      '/portal/auth',
      portalAuthRouter({
        db: deps.db,
        mailer: deps.mailer,
        magicLink: deps.magicLink,
        session: deps.session,
      }),
    );
    app.use(
      '/portal/classes',
      portalClassesRouter({ db: deps.db, session: deps.session }),
    );
    app.use(
      '/portal/classes/:classId/students',
      portalStudentsRouter({ db: deps.db, session: deps.session }),
    );
    app.use(
      '/portal/classes/:classId/settings',
      portalClassSettingsRouter({ db: deps.db, session: deps.session }),
    );
    app.use(
      '/portal/classes/:classId/usage',
      portalUsageRouter({ db: deps.db, session: deps.session }),
    );
    app.use(
      '/portal/classes/:classId/students/:studentId',
      portalStudentConversationsRouter({ db: deps.db, session: deps.session }),
    );
    app.use(
      '/portal/classes/:classId/conversations/:conversationId',
      portalConversationsRouter({ db: deps.db, session: deps.session }),
    );
    app.use(
      '/portal/classes/:classId/assignments',
      portalAssignmentsRouter({ db: deps.db, session: deps.session, storage: deps.storage }),
    );
    if (deps.stripe) {
      app.use(
        '/portal/billing',
        portalBillingRouter({
          db: deps.db,
          session: deps.session,
          stripe: deps.stripe,
          portalBaseUrl: deps.portalBaseUrl ?? 'http://localhost:5173',
        }),
      );
    }
    app.use('/v1/auth', studentAuthRouter({ db: deps.db }));
    app.use('/v1/assignments', studentAssignmentsRouter({ db: deps.db }));
    app.use('/v1', chatRouter({ db: deps.db, anthropic: deps.anthropic, storage: deps.storage }));
  }

  return app;
}
