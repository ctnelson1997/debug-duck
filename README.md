# Debug Duck

A Socratic coding tutor for VS Code. Same level of IDE access as Copilot,
opposite pedagogical stance: it asks probing questions and offers analogous
examples — never writes the student's code for them.

## What's in here

This is an npm workspaces monorepo with four packages:

| Package | What it is |
| --- | --- |
| [`packages/extension`](packages/extension) | The VS Code extension students install. Chat panel in the sidebar + right-click "Ask the duck about this" on a selection + assignment dropdown. |
| [`packages/wrapper`](packages/wrapper) | The Express + Sequelize backend. Serves `/v1/*` for the extension and `/portal/*` for the teacher portal. Owns the Socratic system prompt, talks to the Anthropic API. |
| [`packages/portal`](packages/portal) | A pure client-side React + Vite SPA. Teachers sign in with a magic link to create classes, upload rosters, configure model/prompt/rate-limit, define assignments, browse conversations, and manage billing. |
| [`packages/contract`](packages/contract) | Types-only package shared between extension, wrapper, and portal. Holds the wire format so all three agree on shape. |

The wrapper is the only thing that talks to Anthropic. Students never hold a
provider API key. Teachers configure model selection and per-class behavior
through the portal.

## Quick start

```bash
# 1. Install everything (one lockfile at the root, hoisted across workspaces)
npm install

# 2. Boot the backend
#    With no DATABASE_URL set, it falls back to in-memory SQLite so you can
#    iterate without Docker.
cp packages/wrapper/.env.example packages/wrapper/.env
# (optional) paste ANTHROPIC_API_KEY into the .env

npm run wrapper          # http://localhost:8787

# 3. In a second terminal, boot the teacher portal
npm run portal           # http://localhost:5173

# 4. In VS Code, hit F5 with this folder open to launch an Extension Development
#    Host. The duck icon appears in the activity bar; sign in via the
#    "Debug Duck: Sign In with Class Code" command palette entry once you've
#    created a class in the portal.
```

For real MySQL locally (optional):

```bash
docker compose up -d mysql
# then in packages/wrapper/.env:
DATABASE_URL=mysql://debugduck:debugduck@localhost:3306/debugduck
```

For email magic links via Resend instead of the console mailer:

```bash
# in packages/wrapper/.env:
RESEND_API_KEY=re_…
RESEND_FROM='Debug Duck <no-reply@yourdomain>'
```

For real Stripe billing:

```bash
# in packages/wrapper/.env:
STRIPE_SECRET_KEY=sk_test_…
STRIPE_PRICE_ID=price_…
# In a separate terminal, run:
#   stripe listen --forward-to localhost:8787/portal/billing/webhook
# Paste the whsec_… it prints into STRIPE_WEBHOOK_SECRET.
```

## Commands

All commands run from the repo root.

| Command | What it does |
| --- | --- |
| `npm install` | Installs every workspace's deps into one hoisted `node_modules/`. |
| `npm run typecheck` | Fans `tsc --noEmit` across every workspace. |
| `npm test` | Runs every workspace's test script. Wrapper has the bulk (158 tests); extension has a small SSE-parser unit suite. |
| `npm run build` | Builds the extension (esbuild → `dist/`). |
| `npm run watch` | Watch-build the extension. |
| `npm run wrapper` | Starts the backend on `:8787`. |
| `npm run wrapper:dev` | Same, but watch-restart on file changes (`tsx watch`). |
| `npm run portal` | Starts the Vite dev server on `:5173` (with a proxy that forwards `/portal/*` to the wrapper). |
| `npm run portal:build` | Produces the production SPA bundle in `packages/portal/dist/`. |

## How a student session works

1. Teacher creates a class in the portal → gets a code like `CS101-A7K2`.
2. Teacher uploads a CSV roster + optionally creates assignments with material
   files attached.
3. Student installs the extension and runs **Debug Duck: Sign In with Class Code**.
   They type the class code and their name. The wrapper finds-or-creates a
   student row and returns a bearer token (stored in VS Code SecretStorage).
4. Student opens the duck panel, optionally picks an assignment from the
   dropdown, asks a question. The wrapper validates the bearer token, looks up
   the student → class → per-class settings, enforces the per-period rate
   limit, builds a system prompt (base Socratic + teacher's addendum + the
   assignment's text materials), calls Anthropic, streams the reply back as
   SSE, and logs the turn for the teacher's analytics.

## How a teacher's data flows

Each chat turn writes:

- a `chat_turn` row (cheap, for rate-limit math + activity stats)
- a student `message` row with the prompt
- a `duck` message row with the streamed reply, token counts, and model used
- a `usage_record` row mirroring the token counts for future billing math

The teacher portal's per-class **Activity** card aggregates `chat_turn` rows.
Drilling into a student shows their `conversations` (grouped by extension-side
`conversationId`); each conversation expands into the full `messages`
transcript.

## Tech stack

- TypeScript everywhere
- Wrapper: Express, Sequelize (MySQL in prod, SQLite in dev/tests via the same models), umzug for migrations, multer for uploads, csv-parse for rosters, Stripe for billing, Resend for transactional email
- Portal: React 18 + Vite + React Router v6 + TanStack Query + Tailwind
- Extension: VS Code Webview API + esbuild (two bundles — extension host CJS + webview IIFE)
- LLM access via `@anthropic-ai/sdk` using `claude-sonnet-4-6` as the default model
- Tests: Node's built-in `node:test` runner via `tsx`, plus Vitest for the
  portal once frontend tests land

## Project status

The plan in [`.claude/plans/i-want-you-to-iridescent-muffin.md`](.claude/plans/i-want-you-to-iridescent-muffin.md)
tracks milestones. As of now: v1 (auth, classes, roster) and Phases 2–5
(class settings + rate limits, conversation logging + usage, assignments +
materials, Stripe billing) are all shipped. Phase 6 (LMS / LTI integration)
remains.

## License

Private — not yet licensed for distribution.
