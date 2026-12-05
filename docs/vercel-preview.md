# Vercel preview deployment

The production target is the Cloudflare Worker (`npm run deploy`, see
`docs/runbook.md` → "First deploy"). This document is about the **preview**
that runs on Vercel: the same application, deployed with Vercel's React Router
preset, for looking at the product on a public URL without a Cloudflare account.

It is a preview, not a second production environment. The two reasons are
below; read them before pointing anyone at a Vercel URL.

## What is different from the Cloudflare deployment

| | Cloudflare (production) | Vercel (preview) |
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

The preview's `/tmp` database vanishes on every cold start. For the real
deployment on `bizz.name.ng`, set two more variables and the server opens a
Turso (libSQL) database instead — same `migrations/`, same D1-shaped contract,
implemented in `server/shims/d1-libsql.ts`:

| Variable | Effect |
| --- | --- |
| `TURSO_DATABASE_URL` (`libsql://…`) | Persistent database; migrations and the reference seeds (categories, places) are applied on first connect, and again whenever a seed file changes (`d1_seeds` tracks each by content hash) |
| `TURSO_AUTH_TOKEN` | Turso auth token paired with the URL |

The runbook has the step-by-step (`docs/runbook.md` → "Vercel production").
Media is still the `/tmp` preview bucket on Vercel: uploads survive only while
the function instance is warm. Persistent images need an object store the
function can reach over the network — R2's S3-compatible API is the natural
one, and `server/shims/r2-fs.ts` is the seam to replace. Until then, the
Cloudflare deployment is the one that keeps images.
