# Running the live site on Cloudflare, for $0

The whole app (pages, API, nightly job) can run as one Cloudflare Worker,
`bizz-production`, on the **free** plan. It uses the **same** Turso database and the **same**
R2 bucket as Vercel, so nothing is copied and both hosts show the same listings, accounts and
photos. A paused Vercel account cannot take it down.

| | Vercel | Cloudflare |
| --- | --- | --- |
| Config | `vercel.json`, `server/` | `wrangler.production.toml`, `workers/app.ts` |
| Database | Turso, `server/shims/d1-libsql.ts` | Turso, `workers/turso.ts` |
| Photos | R2 with access keys | R2 binding |
| Deploy | Merge to `main` | *Production Worker* workflow |

[Render](./free-hosting.md) is the other free host, kept as the fallback.

## Fitting the free plan

The free plan allows 100,000 requests a day and **10 ms of CPU for each**. Waiting for the
database is not CPU. Going over now and then is tolerated; going over constantly shows visitors
Error 1102. `npm run build:worker && node scripts/bench-worker.mjs` measures it on demo data:

| Page | Before | Same data as last time | New or changed | First after a quiet spell |
| --- | --- | --- | --- | --- |
| Home | 20.5 ms | 5.0 ms | 18 ms | 38 ms (was 90) |
| Product | 16.8 ms | 4.2 ms | 13 ms | 30 ms (was 85) |
| Store | 21.4 ms | 5.1 ms | 16 ms | 42 ms (was 100) |
| Category | 13.6 ms | 3.7 ms | 12 ms | 32 ms (was 75) |
| Dashboard | not measured | 10 to 15 ms | | |

What keeps it there, and is easy to undo by accident:

- **Queries are built once** (`src/lib/db/prepared.ts`) and those asked together travel together
  (`sharingRoundTrips` in `workers/turso.ts`). Put a page's queries in one `Promise.all`.
- **A drawn page is reused while its data is identical** (`server/drawn-pages.ts`). The data is
  read on every visit, so a hidden listing still disappears at once and nothing needs purging. A
  public loader that returns a counter or a random value makes every visit draw again.
- **Practice pages are drawn while the Worker starts** (`workers/warm-up.ts`), which has its own
  one-second allowance. About half of it is used.
- **MUI is only in the dashboard**, which draws itself in the browser.

These are one computer's numbers. Cloudflare's own are under Workers & Pages → `bizz-production`
→ Metrics → CPU time; *Exceeded CPU limit* there is the one to watch.

## Set-up

`bizz.name.ng` and the production R2 bucket must both be in the Cloudflare account the Worker
is deployed to.

1. **GitHub** → Settings → Secrets and variables → Actions. Needed for the site to run:

   | Secret | Value |
   | --- | --- |
   | `CLOUDFLARE_API_TOKEN` | A token made from the *Edit Cloudflare Workers* template |
   | `CLOUDFLARE_ACCOUNT_ID` | The account that has `bizz.name.ng` |
   | `R2_BUCKET_NAME` | The bucket behind `media.bizz.name.ng` (Cloudflare → R2) |
   | `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` | The production database |
   | `TOKEN_SIGNING_KEY` | The same value Vercel has, or chat links already shared stop working |

   Needed for a feature. Vercel cannot show a saved secret again, so copy each one from the
   service that issued it:

   | Secret | Without it |
   | --- | --- |
   | `RESEND_API_KEY` or `BREVO_API_KEY`, and `EMAIL_FROM` | Nobody can sign in by email |
   | `FIREBASE_WEB_API_KEY`, `FIREBASE_WEB_APP_ID` | No Google sign-in or password reset |
   | `FIREBASE_ADMIN_PRIVATE_KEY`, `FIREBASE_ADMIN_CLIENT_EMAIL` | No push alerts in the Android app |
   | `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` | Forms have no bot check |
   | `PAYSTACK_SECRET_KEY` | Points and plans cannot be paid for |
   | `SUPPORT_EMAIL` | Policy pages show the default address |

   The full list, including the listing-AI settings, is in `scripts/production-secrets.mjs`.
2. **GitHub** → Actions → **Production Worker** → Run workflow, on `main`. It applies pending
   migrations, deploys, and checks the Worker on its own `workers.dev` address, which it prints.
   A warning names each feature whose secret is missing.
3. **Check that address**: open a listing, sign in, open the dashboard. This is the live database,
   so changes made here are real. Google sign-in and Turnstile only work on the real domain.
   Then look at the CPU metrics above. Move the domain only if *Exceeded CPU limit* stays at zero.
4. **Move the domain.** Cloudflare → `bizz.name.ng` → Workers Routes. Delete any route to
   `bizz-edge`; the Worker does that job itself now. Add route `bizz.name.ng/*` → Worker
   `bizz-production`. Leave DNS alone. It takes effect within a minute.
5. **Check** `https://bizz.name.ng/healthz`: `status` is `ok` and `revision` is the commit
   deployed. On Cloudflare the response has no `x-vercel-id` header.
6. **GitHub** → Settings → Secrets and variables → Actions → *Variables* → add
   `PRODUCTION_ON_CLOUDFLARE` = `true`. Every merge to `main` then deploys, as on Vercel.
7. **Vercel**, once it is not paused → project → Settings → Cron Jobs → disable, or the nightly job
   runs twice. Then set `workers_dev = false` in `wrangler.production.toml`, so the site has one
   address, and update section 1 of `AGENTS.md`. The workflow's check needs the `workers.dev`
   address; without it, it only warns.

## Going back

Delete the `bizz.name.ng/*` route. Traffic returns to whatever DNS points at: Vercel, if it is not paused. Data is
unaffected, because both use the same database.

To undo one bad release instead: Workers & Pages → `bizz-production` → Deployments → Rollback.

## What differs from Vercel

- **Pages are not cached whole.** Each visit reads the database. Do not add a "Cache Everything"
  rule: a hidden listing would stay visible, and view counts would stop.
- **The nightly job has 10 ms too.** It uses 10 to 20 ms on demo data. A day it does not finish is
  picked up the next night.
- **Migrations are applied by the workflow**, not verified on start. A migration that fails stops
  the deployment, and the previous version keeps serving.
- **The nightly job also deletes search-log rows older than 30 days**, which the Vercel job does not.
  Dropshipping stays paused.
- **`workers/turso.ts` has no blob support.** The schema has no blob columns.
