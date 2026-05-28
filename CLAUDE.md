# Debug Duck — Agent notes

Repo orientation for future Claude Code sessions. The [README](README.md) is for
humans; this file documents the things that aren't obvious from reading the code.

## Layout

npm workspaces monorepo. All commands run from the repo root.

```
packages/
├── contract/    # types-only, shared by all three
├── extension/   # VS Code extension (esbuild bundles host + webview)
├── wrapper/     # Express + Sequelize backend (the only thing that talks to Anthropic)
└── portal/      # React + Vite SPA for teachers (pure client-side, NO SSR / Server Components)
```

The contract package is **types-only**. Both clients use `import type` so
nothing resolves at runtime — keep it that way.

## Run / test / build cheat sheet

- `npm install` — one hoisted node_modules at the root
- `npm run typecheck` — fans `tsc --noEmit` across all four packages
- `npm test` — wrapper has the bulk (158 tests); extension has the SSE parser unit suite
- `npm run wrapper` — backend on `:8787`
- `npm run wrapper:dev` — same with `tsx watch`
- `npm run portal` — Vite dev server on `:5173` proxying `/portal/*` → `:8787`
- `npm run build` — extension bundle to `packages/extension/dist/`
- `npm run portal:build` — portal production bundle

## How the three packages talk

```
extension ──Bearer token──▶ wrapper /v1/*      (chat, redeem, assignments)
portal    ──cookie session──▶ wrapper /portal/*
                              └── Anthropic SDK + DB
                              └── Stripe + Resend + local-disk storage
```

The extension never sees the LLM provider; the portal never sees Anthropic
keys; only the wrapper holds secrets.

## Wrapper conventions worth knowing

- **Sequelize models use `underscored: true`.** Attributes are camelCase
  (`teacherId`, `lastMessageAt`); DB columns are snake_case (`teacher_id`,
  `last_message_at`). Migrations match.
- **`syncForTests` vs migrations.** Tests build tables from model definitions
  via `sequelize.sync({ force: true })`; production runs umzug migrations under
  `packages/wrapper/db/migrations/`. When you add a column, update *both* the
  model and a new migration file.
- **Test isolation.** Test files run **serially** via `--test-concurrency=1`
  because Node 22+ otherwise spawns workers that race on the in-memory SQLite.
  Each test file builds its own app + DB in `before`, tears down in `after`,
  and clears every table in `beforeEach` in child→parent order.
- **`createApp` is dependency-injected.** No singletons. `createApp({ db, mailer,
  stripe, storage, ... })` returns an Express app. Most portal routes mount only
  when their deps are present, so test fixtures can pass `MemoryStorage` /
  `FakeStripeClient` / a `CapturingMailer`.
- **SSE chat tests must drain the response body.** `persistDuckTurn` runs
  *before* `res.end()`, so if a chat test only checks `res.status` and moves on,
  the next test's cleanup races the lingering persistence and FK-errors. Helper
  pattern: `await res.text()` (or `.body?.getReader()`) before asserting.
- **Stripe webhook.** The webhook router is mounted *before* `express.json()`
  in `app.ts`. Signature verification needs the raw body. The pattern matters
  for any future webhook receiver — put it before the JSON middleware.
- **Fake Stripe vs real Stripe.** Without `STRIPE_SECRET_KEY`, the wrapper uses
  `FakeStripeClient` (in-memory ledger, deterministic IDs). Tests always use the
  fake. The `FakeStripeClient` constructor honors an explicit `null`
  `defaultPriceId` — don't change that to `??` or the "no price → 503" guard
  becomes untestable.

## Extension conventions worth knowing

- **Two esbuild targets in one config:** extension host (CJS, Node 18) and the
  webview (IIFE, browser). Both live under `packages/extension/src/`. Don't
  cross the streams — the host can `require('vscode')`, the webview can't.
- **Messaging is typed via the contract.** Host ↔ webview passes
  `{ type: 'send' | 'duckStart' | 'duckToken' | 'duckEnd' | 'duckError' | 'assignments' | 'hello' | 'clear' | 'selectAssignment' }`.
  Picking a new assignment resets the conversation (new client-side `conversationId`)
  so per-assignment stats don't bleed.
- **The Socratic system prompt lives server-side**, not in the extension.
  Trust boundary: the extension can't override the prompt by injecting messages.

## Portal conventions worth knowing

- **Pure client-side SPA.** No SSR, no React Server Components, no Next.js. The
  user is firm about this; don't introduce server components.
- **Server state via TanStack Query**, local state via `useState` / `useReducer`.
- **API access via [src/api/portalClient.ts](packages/portal/src/api/portalClient.ts)**.
  All requests go through `request<T>()` which sets `credentials: 'include'`
  for cookie auth and throws `PortalApiError` on non-2xx. Routes use it via
  `useQuery` / `useMutation`.
- **Cookies in dev:** Vite proxies `/portal/*` to the wrapper on `:8787`. The
  wrapper sends `HttpOnly; SameSite=Lax` cookies that the SPA reads back through
  the proxy as same-origin.

## Default LLM model

`claude-sonnet-4-6` (set in `@debug-duck/contract` as `DEFAULT_MODEL_ID`). The
user has been emphatic that Opus is too expensive as the default — leave
Sonnet unless they say otherwise. Teachers can pick from
`ALLOWED_MODELS` (Haiku 4.5 / Sonnet 4.6 / Opus 4.7) per-class via the
Settings card.

When adding Anthropic SDK calls in the wrapper, follow the patterns from the
`claude-api` skill: `messages.stream()` + `.finalMessage()`, prompt caching on
the system block, no `temperature` / `top_p` (gone on Opus 4.7), `thinking`
defaults to off.

## Data model (current state)

Tables (snake_case in DB, see `packages/wrapper/db/models/` for attribute names):

```
teachers ──┬── magic_links
           ├── sessions
           ├── classes ──┬── class_settings (1:1)
           │             ├── students ──── student_tokens
           │             │              └── conversations ── messages
           │             ├── assignments ── assignment_materials
           │             ├── chat_turns (rate-limit log)
           │             └── usage_records (per-turn token tally)
           └── billing (1:1, Stripe mirror)
```

`chat_turns` and `conversations` carry a nullable `assignment_id` so per-assignment
stats and transcript scoping work without joins. `usage_records` are the
source of truth for billing math.

## Tests

- **Wrapper:** `packages/wrapper/test/*.test.ts` — Node's `node:test` runner via
  `tsx`. Each file spins up an in-memory SQLite + a port-0 Express. 158 tests
  currently passing.
- **Extension:** `packages/extension/test/sse.test.ts` — pure SSE-parser unit
  tests. The vscode API-dependent code (Auth, ContextBuilder, ChatViewProvider)
  doesn't have automated tests yet; that needs `@vscode/test-electron` (a
  follow-up).
- **Portal:** Vitest + jsdom + React Testing Library v15 (v16 needs React 19).
  Tests live in `packages/portal/test/` (parallel to `src/`, not colocated).
  `npm test -w @debug-duck/portal` runs the suite. `test/setup.ts` wires
  `@testing-library/jest-dom` and `cleanup()`; `test/renderWithProviders.tsx`
  wraps in `QueryClientProvider` + `MemoryRouter` for route tests. When stubbing
  `navigator.clipboard`, do it **after** `userEvent.setup()` — user-event v14
  installs its own clipboard during setup and will clobber an earlier stub.

## Local-only files

- `packages/wrapper/.env` — secrets (Anthropic key, MySQL URL, Resend, Stripe). `.gitignore`d.
- `packages/wrapper/storage/` — assignment material uploads when using `LocalDiskStorage`. Configurable via `STORAGE_DIR`.
- `docker-compose.yml` at repo root — local MySQL for when you don't want SQLite. Optional.

## Gotchas

- **npm Arborist crash with `-w`.** `npm install -w @debug-duck/foo bar` sometimes
  errors `Cannot read properties of null (reading 'location')`. Workaround:
  edit the workspace's `package.json` directly and run plain `npm install` at
  the root.
- **Migrations can't be re-applied via sync.** If you've already migrated a
  dev DB and you change a migration file, umzug won't replay it. Drop the
  `SequelizeMeta` row (or the whole DB) and let migrations re-run.
- **VS Code file locks on Windows.** Renaming/deleting subdirectories while
  the editor has them open often fails with EBUSY. Close the relevant editor
  tab or the whole window, then retry.
- **Class code generation uses an unambiguous alphabet** (no 0/O/1/I/L). If
  you tweak `packages/wrapper/classCode.ts`, the existing 20-class-uniqueness
  test still has plenty of room: 32^4 ≈ 1M codes per prefix.
- **Root `overrides` pins React to ^18.3.1 on purpose.** The wrapper's `resend`
  pulls in `@react-email/render`, which lists React 19 as a dep. Without the
  override, npm hoists React 19 to the root and portal's transitive deps
  (`react-router-dom`, `@tanstack/react-query`) resolve to it — even though
  portal itself is on React 18. The result is "two Reacts" in tests, surfacing
  as `Cannot read properties of null (reading 'useRef'/'useEffect')` inside
  `MemoryRouter` / `QueryClientProvider`. If you ever see that, run
  `npm ls react` — there should be exactly one `react@18.3.1` in the tree.

## The plan

[`.claude/plans/i-want-you-to-iridescent-muffin.md`](.claude/plans/i-want-you-to-iridescent-muffin.md)
tracks milestones — read it when picking up a feature. Phase 6 (LMS / LTI
integration) is the only remaining named milestone. v1 + Phases 2-5
(class settings, conversation logging, assignments, billing) are all shipped.
