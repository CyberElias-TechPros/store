# Vercel preview deployment

The canonical `bizz.name.ng` deployment uses Vercel production with Turso and
R2. See [the production runbook](./runbook.md#vercel-production-bizznameng).
This document covers **Vercel previews**. The Cloudflare Worker remains a separate
build target; its checked-in D1 binding is for local development, not a remote
deployment. A preview is not a second production environment.

## What is different from the Worker build target

| | Cloudflare Worker | Vercel (preview) |
| --- | --- | --- |
| Server entry | `workers/app.ts` | `server/app.ts` — same request flow: Hono API on `/api/*`, React Router everywhere else, security headers on everything |
| `env.DB` | D1 binding | SQLite file in the function's `/tmp` (`server/shims/d1-sqlite.ts`), migrated and seeded on first use |
| `env.MEDIA` | R2 binding | Files under `/tmp` (`server/shims/r2-fs.ts`) |
| Gmail SMTP socket | `cloudflare:sockets` | `node:tls` (`server/shims/cloudflare-sockets.node.ts`, aliased in by `vite.config.ts`) |
| Daily analytics rollup | Cron trigger in `wrangler.toml` | Not scheduled — `daily_stats` is not updated |
| Client IP for rate limits | `cf-connecting-ip` | None — IP-scoped limits are skipped, per-user limits still apply |

1. **The database is ephemeral.** Vercel's filesystem is read-only except
   `/tmp`, which belongs to one function instance and is discarded on its next
   cold start. The preview migrates and seeds a fresh database (`migrations/`
   plus the demo storefront from `database/seed/`) the first time an instance
   handles a request. Anything created after that — a vendor account, a product,
   an upload — lives exactly as long as that instance. That is fine for a demo
   and wrong for real data.
2. **No secrets, by default.** A temporary deployment has no environment
   variables. `/healthz` reports `degraded`, WhatsApp links are untracked and
   magic links are written to the function log instead of emailed. All of that is
   the application degrading the way it was designed to, not a bug.

## How the build picks a target

`vite.config.ts` and `react-router.config.ts` both switch on the same thing:

- `STORE_TARGET=vercel` — set by `npm run build:vercel`.
- `VERCEL` — set by Vercel's own build environment, so a Git-triggered build
  needs nothing extra.

Either one drops the Cloudflare Vite plugin, points the server bundle at
`server/app.ts` and adds the Vercel preset (`@vercel/react-router`, which turns
each route group into a Vercel Function). `npm run build`, `npm run dev` and CI
are untouched and still produce the Worker.

`vercel.json` pins the framework (`react-router`) and the build command so the
dashboard's project settings do not have to be filled in by hand.

## Deploying

**One-off, no account** (from a checkout; the CLI builds locally and prints a
claim URL — the deployment expires unless it is claimed):

```sh
npx vercel deploy --temporary
```

**Connected to GitHub** (deploys on every push, previews on every pull request):

1. Import the repository at <https://vercel.com/new>. Framework preset
   *React Router*, build command `npm run build:vercel` — both are read from
   `vercel.json`, so the defaults are right.
2. Leave the output directory empty; the server build is a set of functions,
   not a static folder.
3. Deploy.

## After claiming or importing: environment variables

Set these in the project's settings to turn the preview's degradations off.
They are the same names the Worker uses, so `wrangler secret put` and the
Vercel dashboard stay in lockstep.

| Variable | Effect |
| --- | --- |
| `TOKEN_SIGNING_KEY` (32+ chars) | Tracked WhatsApp links (`/go/whatsapp/:token`) |
| `GMAIL_SMTP_USER`, `GMAIL_SMTP_PASS`, `GMAIL_SMTP_FROM` | Magic links are emailed over Gmail's SMTP (app password) |
| `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` | Bot check on public forms |
| `SUPPORT_EMAIL` | Contact address printed on the policy pages |

`ADMIN_EMAIL` is ignored on Vercel for the same reason it is ignored in
production: the build runs in production mode. Promote the first admin with a
SQL statement against the database instead.

## Verifying a deployment

```sh
curl -s https://<deployment>/healthz | jq     # status: degraded (no secrets) — checks.database must be true
curl -sI https://<deployment>/ | grep -i content-security-policy
```

Then open `/`, `/search?q=handbag`, `/store/mary-fashion` and `/api/v1/categories`.
All of them read the seeded database; a 500 on any of them means the SQLite
shim failed to migrate.

## Persisting: the Turso database

The preview's `/tmp` database vanishes on a cold start. For production on
`bizz.name.ng`, configure `TURSO_DATABASE_URL` (`libsql://…`) and
`TURSO_AUTH_TOKEN`, scoped to **Production**. Apply migrations and reference
seeds before promoting; production verifies the migration ledger without
writing it. The [runbook](./runbook.md#vercel-production-bizznameng) has the order.

To create durable staging, set `STAGING_TURSO_DATABASE_URL` and
`STAGING_TURSO_AUTH_TOKEN` in the staging preview environment for a **separate**
database. The app initializes reference data for that isolated target, not a
demo storefront. Unprefixed DB, signing, mail, admin bootstrap, Firebase and
payments settings are ignored in hosted previews. Use dedicated `STAGING_`
settings for integrations you actually need to exercise, including a
`STAGING_PAYSTACK_SECRET_KEY` starting `sk_test_` for test-mode payments.
Keep production variables out of Preview/Development settings in Vercel itself:
application checks do not stop other code on a preview branch from reading them.

## Persisting: uploaded images

Production requires `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`
and `R2_BUCKET_NAME`. New uploads fail instead of going to temporary disk when
these are missing. Production storefronts can still serve text. Grant Object
Read & Write to the token on **one bucket**, not the whole account.

Hosted previews default to temporary disk and never read the unprefixed R2
settings. Set all four `STAGING_R2_*` settings for a separate staging bucket
if testing persistent media. Use `STAGING_R2_PUBLIC_URL` only for the staging
bucket. A partial staging configuration fails rather than silently dropping uploads.

Confirm with:

```sh
curl -s https://bizz.name.ng/healthz | jq '.checks.mediaPersistent'   # true
```

Upload a product photo, wait for a cold start (or redeploy), and reload — the
photo must still be there. That reload, after a redeploy, is the only test that
actually proves it.

### Google sign-in and Arena's Live Preview

Arena's preview runs the local Vite Worker, not the Vercel deployment. Only this
serving mode allows its `*.e2b.app` proxy page to be framed by Arena. Production
and hosted preview responses still reject embedding. Use the development
sign-in link on the Arena login screen and complete it in a separate tab if the
iframe cannot keep the session cookie. The local seed does not contain product
photos; use the normal upload flow to review images in an isolated preview.

Google sign-in appears only when a Firebase Web API key and project ID are
available to the running server and Google is enabled in that Firebase project.
Use a separate test Firebase project for development or staging. Set
`FIREBASE_WEB_API_KEY` and `FIREBASE_PROJECT_ID` (the project whose tokens the
server verifies) in the local `.dev.vars`, or set `STAGING_FIREBASE_WEB_API_KEY`
and `STAGING_FIREBASE_PROJECT_ID` in the Vercel Preview environment. If an
explicit `FIREBASE_WEB_PROJECT_ID` is supplied, it must match the verifier's
project; otherwise the web config uses the configured verifier project.
Authorize the exact test hostname in Firebase Authentication. Do not reuse
production Firebase secrets to make a disposable preview show the button.
