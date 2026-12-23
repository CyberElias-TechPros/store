# Running the live site on Cloudflare

The whole app (pages, API, nightly job) can run as one Cloudflare Worker,
`bizz-production`, instead of on Vercel. It uses the **same** Turso database and the
**same** R2 bucket, so nothing is copied and both hosts show the same listings, accounts and
photos.

| | Vercel | Cloudflare |
| --- | --- | --- |
| Config | `vercel.json`, `server/` | `wrangler.production.toml`, `workers/app.ts` |
| Database | Turso, `server/shims/d1-libsql.ts` | Turso, `workers/turso.ts` |
| Photos | R2 with access keys | R2 binding |
| Deploy | Merge to `main` | *Production Worker* workflow |

**Why not keep pages on Vercel and move only the API?** Rendering pages is what uses Vercel's
CPU allowance, and a paused Vercel account would still take the pages down.

**Cost.** Workers Paid, $5 a month for the account, with 10 million requests and 30 million ms
of CPU included. A page takes roughly 20 ms, so that is about 1.5 million pages. Beyond it,
Cloudflare charges $0.30 per million requests and $0.02 per million ms instead of stopping
the site. The free plan allows 10 ms per request, which pages exceed.

## Set-up

`bizz.name.ng` and the production R2 bucket must both be in the Cloudflare account the Worker
is deployed to.

1. **Cloudflare** → Workers & Pages → Plans → **Workers Paid**. Leave the spending limit off: it
   stops the site when it is reached. An email alert does not.
2. **GitHub** → Settings → Secrets and variables → Actions. Needed for the site to run:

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
3. **GitHub** → Actions → **Production Worker** → Run workflow, on `main`. It applies pending
   migrations, deploys, and checks the Worker on its own `workers.dev` address, which it prints.
   A warning names each feature whose secret is missing.
4. **Check that address**: open a listing, sign in, open the dashboard. This is the live database,
   so changes made here are real. Google sign-in and Turnstile only work on the real domain.
5. **Move the domain.** Cloudflare → `bizz.name.ng` → Workers Routes. Delete any route to
   `bizz-edge`; the Worker does that job itself now. Add route `bizz.name.ng/*` → Worker
   `bizz-production`. Leave DNS alone. It takes effect within a minute.
6. **Check** `https://bizz.name.ng/healthz`: `status` is `ok` and `revision` is the commit
   deployed. On Cloudflare the response has no `x-vercel-id` header.
7. **GitHub** → Settings → Secrets and variables → Actions → *Variables* → add
   `PRODUCTION_ON_CLOUDFLARE` = `true`. Every merge to `main` then deploys, as on Vercel.
8. **Vercel**, once it is not paused → project → Settings → Cron Jobs → disable, or the nightly job
   runs twice. Then set `workers_dev = false` in `wrangler.production.toml`, so the site has one
   address, and update section 1 of `AGENTS.md`. The workflow's check needs the `workers.dev`
   address; without it, it only warns.

## Going back

Delete the `bizz.name.ng/*` route. Traffic returns to Vercel, if it is not paused. Data is
unaffected, because both use the same database.

To undo one bad release instead: Workers & Pages → `bizz-production` → Deployments → Rollback.

## What differs from Vercel

- **Pages are not cached at the edge.** Each visit renders. Cloudflare's cache for Workers can be
  emptied by tag only 5 times a minute (after a burst of 25), so a busy moment could leave a
  hidden listing visible, and the CPU it would save is already paid for. Do not add a "Cache
  Everything" rule for the same reason.
- **Migrations are applied by the workflow**, not verified on start. A migration that fails stops
  the deployment, and the previous version keeps serving.
- **The nightly job also deletes search-log rows older than 30 days**, which the Vercel job does not.
  Dropshipping stays paused.
- **`workers/turso.ts` has no blob support.** The schema has no blob columns.
