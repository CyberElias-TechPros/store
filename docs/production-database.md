# The production database: Turso, not Cloudflare

_Last verified 2026-12-10 against `bizz.name.ng`, `server/env.ts`, `server/runtime-settings.ts` and `docs/runbook.md` §"Vercel production"._

**`bizz.name.ng` runs on Vercel against a Turso database.** Cloudflare is not in
the production database path. This page exists because the code makes the
opposite look true, and more than one person has run `wrangler d1 migrations
apply --remote` against a database that does not exist.

## Why it looks like Cloudflare

Every loader, action and API route reaches the database through the same handle:

```ts
// src/lib/db/index.ts
export function getDb(env: Pick<CloudflareEnvironment, "DB">) {
  return drizzle(env.DB, { schema }); // drizzle-orm/d1
}
```

`env.DB` is **D1-shaped** and every query is written against the D1 driver. On
Cloudflare that is a real D1 binding. On Vercel there is no D1, so
`server/env.ts` builds an object with the same surface:

| Where the code runs | What `env.DB` actually is |
|---|---|
| Local `npm run dev` (Cloudflare plugin) | Real D1, the `store-dev` binding in `wrangler.toml`, stored in `.wrangler/state` |
| Vercel **production** (`VERCEL_ENV=production`) | **Turso / libSQL** via `server/shims/d1-libsql.ts` |
| Render (`npm run build:node`, `docs/free-hosting.md`) | **The same production Turso**, through the same shim |
| Vercel preview / any non-production hosted build | A throwaway SQLite file in `/tmp` that vanishes on the next cold start |
| Cloudflare Worker (`workers/app.ts`) | Real D1 — but the checked-in binding has the all-zero database id `00000000-0000-0000-0000-000000000000`, which is **not deployable**. See `docs/runbook.md` §"First deploy on Cloudflare (optional alternative)". |

`server/runtime-settings.ts` refuses to boot production without Turso:

```ts
if (production && (!databaseUrl?.startsWith("libsql://") || !databaseToken)) {
  throw new Error("Persistent database configuration is required in production.");
}
```

And non-production hosted builds strip the credentials entirely
(`hostedNonProduction` in the same file), so a preview deployment can never
touch live data even if the project exposes the variables.

## Commands: which one is which

| Command | Target | Notes |
|---|---|---|
| `npm run db:migrate:local` | Local D1 in `.wrangler/state` | `wrangler d1 migrations apply store-dev --local` |
| `npm run db:seed:local` | Local D1 | Categories, demo storefront, market sections, locations |
| **`npm run db:migrate:turso`** | **Production Turso** | `node scripts/turso.mjs migrate` |
| `npm run db:seed:turso` | Production Turso | Reference data only (categories, locations) |
| `npm run db:status:turso` | Production Turso | Read-only: applied migrations and seed state |

`wrangler d1 … --remote` appears nowhere in the production path. If you find
yourself typing it for `bizz.name.ng`, stop: that deployment's database is not
D1.

## How a migration actually ships

**You do not ship it.** The Vercel build command does:

```json
"build:vercel": "npm run db:migrate:deploy && STORE_TARGET=vercel react-router build"
```

`migrate-deploy` applies pending migrations and reference seeds **before the app
is compiled**, which turns the ordering problem into a build problem:

- A migration that cannot be applied **fails the build**, so the previous
  deployment keeps serving. There is no window in which the new code runs
  against the old schema, and therefore no 503 on every page (the failure mode
  of 2026-12-11, when a merge landed ahead of `0021`/`0022`).
- It runs **only** in a Vercel production build (`VERCEL_ENV=production`).
  A preview, a CI build and a laptop print one line and do nothing, so no
  credential has to be shared or duplicated to keep environments apart.
- Boot still verifies the ledger (`server/shims/d1-libsql.ts` →
  `verifyMigrations`) and refuses to serve if it is behind. That is the belt:
  if a build somehow ran without the database credential, the symptom is a
  failed deploy, never a silently mismatched schema.

### What the build will and will not apply

`migrate-deploy` applies migrations that **add** — new tables, new nullable
columns, `IF NOT EXISTS` indexes — because the previous release is still
answering requests against the same schema while the new build runs.

It refuses anything that removes or rewrites: `DROP TABLE`, `DROP COLUMN`,
`RENAME`, `DELETE FROM` (`scripts/migration-safety.mjs`). A refused migration
fails the build with the file and the statement named. Apply one deliberately:

```bash
node --env-file=.env.local scripts/turso.mjs migrate --allow-destructive
```

with a backup reference recorded first (`docs/runbook.md` §4), then re-run the
deploy. Two-release rule for a removal: ship the code that stops using the
column, then the migration that drops it.

The guard is pinned by `tests/unit/migration-safety.test.ts`, which also asserts
that every migration currently in the repository is additive.

### Doing it by hand

Still supported, and still the thing to reach for when a deploy cannot:

```bash
node --env-file=.env.local scripts/turso.mjs migrate
node --env-file=.env.local scripts/turso.mjs status   # ends with "migrations applied: N"
```

or Actions → **Turso DB Migrate** (`.github/workflows/turso-migrate.yml`,
`workflow_dispatch`, required backup/drill reference, migrate → seed → status).
Its secrets landed on 2026-12-11 and the first green run was `48725958685`; every
earlier run died at the credential guard because the Turso values sit in Vercel
as `type: sensitive` — write-only, so they can never be copied out.

### Writing a migration

`migrations/` is append-only. Never edit an applied file; the ledger is keyed on
the filename. Never reuse a retired id — `0017`–`0020` are reserved by
`scripts/check-migrations.mjs`, and the chain resumes at `0021`. Rehearse both
paths with `npm run db:check-migrations [base-sha]`, which CI runs on every PR:
a fresh schema, and an upgrade from the previous release that asserts the seed
catalogue survives.

### Break glass: let one deploy apply its own migrations

`DB_MIGRATE_ON_BOOT=1` in the Vercel Production environment makes the cold start
migrate instead of verify. It exists for the case where the build step cannot run
— a database credential that is temporarily unavailable, say — and it is a
one-release switch: while it is on, any merge applies its own migrations without
the build ever checking that they only add. Arm it, deploy, remove it.

It is ignored outside production, and only the exact value `1` arms it.
Concurrent cold starts are safe either way: `migrate` tolerates `already exists`
and `duplicate column name`, and the receipt insert ignores a duplicate
(`tests/unit/d1-libsql.test.ts`).

## Failure modes, and what they mean

| Symptom | Cause | Fix |
|---|---|---|
| Every page 503s right after a deploy | A migration in `migrations/` is not applied to Turso | Run the Turso DB Migrate workflow |
| `Persistent database configuration is required in production` | `TURSO_DATABASE_URL` missing or not `libsql://`, or no token | Set both in Vercel **Production** environment, redeploy |
| A preview deployment shows empty data | Expected: previews use `/tmp` SQLite | Nothing to fix — previews are disposable by design |
| Data written locally is not on the live site | Local writes go to the local D1, not Turso | Use the live site, or the Turso CLI/API |
| `wrangler d1 … --remote` fails or hits an empty database | It is a dev-only binding with an all-zero id | Do not use it for production; see above |
| The site is up but the merged feature is missing | The production alias sits on the previous deployment; the merge is inert | Apply the migration, then re-promote the newer deployment (below) |

## When production is serving the wrong build

A merge is not a release: the alias has to be on the deployment built from
`main`. Three ways to see which revision is live, cheapest first:

- `curl -s https://bizz.name.ng/sitemap-pages.xml | grep requests` — the request
  board entered that sitemap in the #58 merge, so no `/requests` means the old
  build is live.
- Vercel → project **bizz** → Deployments → the deployment marked *Current*; its
  commit should be the head of `main`.
- `/healthz` proves configuration and reachability, **not** revision: the
  previous release answers it just as well.

If the alias has been moved back to an older deployment, the code is on `main`
and not serving. Recover in this order — **migrate, then promote** — by opening
the newer deployment in Vercel and choosing *Promote to Production*. Promising
the deploy before the ledger matches is exactly the 503 in the table above.

Observed on 2026-12-11, and confirmed by the maintainer: `b126a10` (the #58
squash merge) was promoted at 03:32Z and served **503 on every page**, because
that merge carried two migrations — `0021_expansion.sql` and
`0022_return_policy.sql` — that had not been applied to Turso. At 04:10Z the
production alias was moved back to `242763f`, the pre-merge build, which is what
the site is on until the ledger is fixed. Recovery is `migrate`, then promote —
in that order, and never the other way round.

The 503 page is generic ("Bizz is temporarily unavailable") and `/healthz` only
says `{"status":"down","checks":{"database":false}}`, so the cause is invisible
from outside. The deciding evidence is the *reason* `previewEnv()` threw, which
is in the deployment's function logs — look for
`Apply the required database migrations before deploying (2 pending).`

## Related

- `docs/runbook.md` §"Vercel production (bizz.name.ng)" — the full launch checklist.
- `docs/runbook.md` §4 "Restore the database" and `docs/turso-recovery.md` — backup and recovery drills.
- `docs/environment-variables.md` — where each variable must be set, and the
  `server/env.ts` allowlist trap.

## The Cloudflare target and build check

Cloudflare hosts the `store-mvp` Worker — the `store-dev` D1 and
`store-media-dev` R2, live at `store-mvp.ceang.workers.dev`, deployed with
`npx wrangler deploy`. It is a staging/alternate target, **not** production
(Vercel + Turso are). The legacy dashboard-template `store` worker was
deleted on 2026-12-17, and its "Workers Builds: store" check — the Workers
Builds configuration and its GitHub triggers — was removed on 2026-12-21,
keeping the D1 and R2. Cloudflare is never a gate; the gate is GitHub Actions
(`ci`, `e2e`, `gates`).
