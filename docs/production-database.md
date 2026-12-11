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

Production **verifies its migration ledger on every cold start** and refuses to
serve with a pending migration (`server/shims/d1-libsql.ts` →
`verifyMigrations`). The throw becomes a 503 "Bizz is temporarily unavailable" on
every page, because `server/app.ts` converts a bootstrap failure into a 503.

So the order is not a preference:

1. **Apply the migration to Turso first.** The reliable path is the local
   script, with the production credentials in `.env.local`:

   ```bash
   node --env-file=.env.local scripts/turso.mjs migrate
   node --env-file=.env.local scripts/turso.mjs seed-categories
   node --env-file=.env.local scripts/turso.mjs status
   ```

   `migrate` is idempotent and says either `applied 0022_return_policy.sql` or
   `up to date (N migrations)`. The npm aliases (`db:migrate:turso`,
   `db:seed:turso`, `db:status:turso`) are the same commands without
   `--env-file`, so they need `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN`
   exported in the shell.

   Actions → **Turso DB Migrate** does the same in CI
   (`.github/workflows/turso-migrate.yml`: `workflow_dispatch`, required
   backup/drill reference, `production` environment, migrate → seed → status).
   It works: the two secrets were added on 2026-12-11 and the next dispatch ran
   green in 40 s (run `48725958685`). Every run before that — the whole history
   up to 2026-12-07 — died at the credential guard, and not from neglect: the
   Turso values exist in Vercel as `type: sensitive`, which is write-only
   (`value: null` on read, omitted by `vercel env pull`), so they could never be
   copied out. A secret has to be minted in Turso and pasted in by hand.
2. **Confirm the ledger.** `status` ends with `migrations applied: N`, and `N`
   must equal the number of files in `migrations/` (20 at `0022`). Re-running
   `migrate` is the other half of the check: it prints
   `up to date (20 migrations)` and applies nothing.
3. **Then merge.** Vercel builds `main` on merge; the ledger matches and the site
   stays up.

Merging first is recoverable but is a real outage, not a degraded state: the
deploy completes, then every request 503s until step 1 finishes. Additive
migrations (`ALTER TABLE … ADD COLUMN`, new tables) are safe to apply early
against the currently deployed code, so there is never a reason to gamble on the
order.

### Break glass: let one deploy apply its own migrations

Set `DB_MIGRATE_ON_BOOT=1` in the Vercel **Production** environment and the next
deploy applies everything pending at its first cold start instead of answering
503. It is the recovery for a merge that landed before its migration — the
2026-12-11 outage, where `#58` shipped `0021` and `0022` and took the site down
for 38 minutes until it was rolled back.

It is a one-release switch. While it is on, *any* merge that adds a migration
applies it silently, which is the review gate the default exists to keep, so
turn it off once the ledger is straight. It is ignored outside production, so a
leaked flag cannot touch a preview's throwaway database, and only the exact value
`1` arms it.

Concurrent cold starts are safe: `migrate` tolerates `already exists` and
`duplicate column name`, and the receipt insert ignores a duplicate, so two
instances racing the same file reach the same end state (`tests/unit/d1-libsql.test.ts`).

### Writing a migration that can ship this way

- **Additive first.** New columns nullable or defaulted; new tables; new indexes
  with `IF NOT EXISTS`. A drop or a rename takes two releases: ship the code that
  stops using the column, then the migration that removes it.
- **Never reuse a retired id.** `0017`–`0020` are retired and reserved by
  `scripts/check-migrations.mjs`; the chain resumes at `0021`.
- **Never edit an applied migration.** `migrations/` is append-only; the ledger
  is keyed on the filename. Test changes to an existing migration in a *new* one.
- **Rehearse both paths.** `npm run db:check-migrations [base-sha]` applies the
  chain to a fresh schema *and* upgrades from the previous release, asserting the
  seed catalogue survives. CI runs it on every PR.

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

## The Cloudflare build check

Pull requests show a red **"Workers Builds: store"** check. That is the unused
Cloudflare target building the same repository. `docs/runbook.md` says of the
Cloudflare steps: *"Do not run the steps below to repair the unused build check."*
Ignore it, or disable the build in the Cloudflare dashboard. It is not a gate;
the gate is GitHub Actions (`ci`, `e2e`, `gates`).
