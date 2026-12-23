# AGENTS.md

Orientation for anyone — human or model — changing this repository. Read this
before giving deployment or database advice; two of the five rules below are
counter-intuitive and have already caused wrong instructions.

## 1. Production data is Turso, never D1. The host is moving.

- `bizz.name.ng` points at the **Vercel** build (`npm run build:vercel`), which Vercel
  paused on 23 December 2026. Its **Turso** (libSQL) database is unaffected.
- Its replacement is the `bizz-production` Worker on Cloudflare's free plan
  (`npm run build:worker`, `wrangler.production.toml`), on the same database. Whether the
  domain has moved, and how: [`docs/cloudflare-production.md`](./docs/cloudflare-production.md).
  A request there gets **10 ms of CPU**, so read "Fitting the free plan" in that file before
  changing a public loader, and measure with `scripts/bench-worker.mjs`.
- `env.DB` *looks* like Cloudflare D1 everywhere in `src/`, because every query
  is written against the D1 driver — but on Vercel it is Turso behind
  `server/shims/d1-libsql.ts`.
- `wrangler.toml`'s D1 binding is the real `store-dev` id, attached to the
  `store-mvp` staging Worker. `wrangler d1 … --remote` is never the production
  path.
- The same code also builds as a plain Node server (`npm run build:node`,
  `render.yaml`) for Render's free plan, the fallback: [`docs/free-hosting.md`](./docs/free-hosting.md).
- Hosting has to stay **free**. The owner has ruled out paid plans.
- Full detail: [`docs/production-database.md`](./docs/production-database.md).

## 2. Migrations reach production before the code does

Production verifies its migration ledger on every cold start and serves a 503 on
every page if anything in `migrations/` is unapplied
(`server/shims/d1-libsql.ts` → `verifyMigrations`).

**You do not ship migrations; the build does.** `build:vercel` runs
`db:migrate:deploy` before compiling, only in a Vercel production build, so a
migration that cannot be applied fails the build and the previous deployment
keeps serving. Write migrations that **add** — the build refuses `DROP TABLE`,
`DROP COLUMN`, `RENAME` and `DELETE FROM` (`scripts/migration-safety.mjs`);
apply those deliberately with `migrate --allow-destructive` after a backup, in
two small releases. Boot still verifies the ledger as the belt.

Emergencies only: `DB_MIGRATE_ON_BOOT=1` on the Vercel Production environment
lets one deploy migrate at cold start — arm, deploy, remove.

```bash
node --env-file=.env.local scripts/turso.mjs migrate   # production Turso
node --env-file=.env.local scripts/turso.mjs status    # read-only ledger check
gh workflow run turso-migrate.yml -f backup_reference=<drill id>  # or this
npm run db:seed:turso      # reference data only
npm run db:status:turso    # read-only
npm run db:migrate:local   # local D1 only — not production
```

`migrations/` is append-only: never edit an applied file, never reuse a retired
id (`0017`–`0020` are reserved), prefer additive changes.

## 3. The Cloudflare target is staging; its check is not a gate

The Cloudflare target is the `store-mvp` Worker: the `store-dev` D1 and
`store-media-dev` R2 (`wrangler.toml`), live at `store-mvp.ceang.workers.dev`,
deployed with `npx wrangler deploy`. The legacy dashboard-template `store`
worker — whose "Workers Builds: store" check went red on every pull request
("root directory not found") — is retired: the worker was deleted on
2026-12-17 and its Workers Builds configuration and GitHub triggers were
removed on 2026-12-21, **keeping the D1 and R2**. The Cloudflare target is
still not a gate. The real gates are GitHub Actions: `ci` (typecheck, lint,
format, migration rehearsal, unit tests, Worker build, Vercel build), `e2e`
(Playwright) and `gates` (security pass, launch gate).

## 4. The fences are product decisions, not gaps

Bizz never holds buyer money: no wallet, no escrow, no cart or checkout, no
commission (0 % stays literally true), no delivery fleet, no Bizz-underwritten
lending. Money features are **referral-shaped**: introduce, never hold.

Two consequences that look like missing markup or missing features and are not:

- Buyer notifications are **in-app + push + email. Never SMS.** No SMS provider,
  no SMS env var, no SMS cost line.
- Merchant-listing `shippingDetails` / `hasMerchantReturnPolicy` are published
  **only from what the seller declared** in Shop settings. Nothing is defaulted —
  a ₦0 rate or an invented return window is a false promise. See
  `src/modules/seo/listing-jsonld.ts` and `tests/unit/product-structured-data.test.ts`.

Two more fields follow the same rule, because a warning is not permission:

- `review` / `aggregateRating` publish from **published** review rows only, and a
  review with no date or an impossible rating is skipped rather than repaired
  (`reviewNodes()` in `listing-jsonld.ts`).
- `brand` / `gtin` publish from a seller declaration — a typed brand, an explicit
  "this is my own brand", or a barcode whose GS1 check digit validates. A store
  name is never promoted to a product brand on the platform's initiative
  (`src/modules/seo/product-identity.ts`).

The warnings those fields describe are surfaced to the seller as tasks at
`/dashboard/readiness`, not silenced in the markup. The reasoning, the gaps that
remain and their order are in `docs/production-readiness-gaps.md`; the AI feature
register is `docs/ai-skills.md` and `GET /api/v1/skills`.

## 5. Public pages are cached and shared

On Vercel, storefront pages are served from the CDN and deleted from it whenever a
write changes something public (`server/public-cache.ts`). So **a public loader must
return the same thing to every visitor**: no session, cookie or random value. What
depends on the visitor goes through `POST /api/v1/visits` or is added in the browser
(`src/ui/page-visit.tsx`). Elsewhere the drawn HTML is reused while the loader's data is
identical (`server/drawn-pages.ts`), so a counter in that data is as bad as a random value.
Details, checks and the off switch:
[`docs/vercel-usage.md`](./docs/vercel-usage.md).

`/api/v1/visits` and `/go/whatsapp/*` can also be answered by a second, small Cloudflare
Worker in front of the live site (`workers/edge/`, not the staging one in section 3). It runs the
same code but **does not deploy with the site**: after changing `storefront/visits.ts`,
`enquiries/open-chat.ts` or what they import, run the *Edge Worker* workflow. See
[`docs/edge-worker.md`](./docs/edge-worker.md).

## Before you push

```bash
npm run typecheck && npm run lint && npm run format:check
npm test                       # unit suite
npm run db:check-migrations    # fresh schema + upgrade from previous release
npm run build                  # react-router build
```

The pre-commit hook runs typecheck, lint and `prettier --check` over the whole
repository, so a stray unformatted file anywhere will block the commit.

## Where the thinking lives

- `docs/expansion-blueprint.md` — what the product is becoming, and what it
  deliberately will not become.
- `docs/feature-roadmap.md` — what to copy from Jiji/Jumia/Konga.
- `docs/seo-and-ai-readiness.md` — the SEO checklist, and how to read a Rich
  Results report for this site (which warnings are temporary, which are policy).
- `docs/runbook.md` — operations: health, abuse, restore, rotation, launch.
- `docs/ai-skills.md` — every professional angle the app needs, which fifteen are
  shipped as operating packs, and how a pack is sourced and verified.
- `docs/production-readiness-gaps.md` — the Rich Results gaps, what closed them,
  and the ordered backlog with acceptance checks.
- `docs/product-coverage-framework.md` — how to check a feature or the whole product
  for gaps, with three modes: build, audit, improve. Use it before calling a feature
  done. The scored result is `docs/product-coverage-audit.md`.
- `docs/production-database.md` — rules 1 and 2 above, in full.
- `docs/codebase-review.md` — a 2026-12-11 outside-in review: what is strong,
  what is ranked for correction, and the thirty-day plan. Read it before
  proposing new features.
