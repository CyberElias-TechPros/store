# Where environment variables go

There are two deployments and they do **not** share configuration. `bizz.name.ng`
is served by **Vercel**, and its database is **Turso** — not Cloudflare D1.
D1 exists only for local development (and for the optional, currently unused
Cloudflare Worker target), and the app reaches either backend through the same
D1-shaped `env.DB` handle. Media lives on Cloudflare R2 in both cases.
See [`production-database.md`](./production-database.md) before running any
migration command.

Read the first table before setting anything, because putting a value in the
wrong place produces a *silently* different app rather than an error.

## The rule

| Where the value is read | Put it in |
|---|---|
| Anything the running site reads (`env.X` on a request) | **Vercel** → Project → Settings → Environment Variables |
| Local development | `.dev.vars` (git-ignored) |
| If you also deploy the Worker | `wrangler secret put NAME` / `wrangler.toml [vars]` |

**One value, one home — but note the trap:** `server/env.ts` builds the Vercel
deployment's `env` as an **explicit allowlist**. A variable set in the Vercel
dashboard is invisible to the app unless its name is also listed in that file.
That is deliberate (it makes the surface area reviewable), and it is why an
env var can be "set correctly" and still do nothing. When adding a variable:

1. add it in the Vercel dashboard, **and**
2. add `NAME: secret("NAME")` to `server/env.ts`, **and**
3. add `NAME?: string` to `src/types/env.d.ts` (or `wrangler.toml` `[vars]`).

Then **redeploy** — Vercel applies environment changes to the next build, not
the running one.

## Secret or Plain Text?

Vercel asks for a visibility on every variable and rejects two combinations:
`secret` on a `VITE_`-prefixed name (correct — those are public framework vars),
and `config` on a value you expect to stay hidden. Use this:

| Type | Variables | Why |
|---|---|---|
| **Secret** | `TOKEN_SIGNING_KEY`, `RESEND_API_KEY`, `BREVO_API_KEY`, `TURSO_AUTH_TOKEN`, `TURNSTILE_SECRET_KEY`, `FIREBASE_ADMIN_PRIVATE_KEY`, `PAYSTACK_SECRET_KEY`, `GMAIL_SMTP_PASS`, `R2_SECRET_ACCESS_KEY` | Knowing one lets you sign links, send mail as the brand, or read/write the database |
| **Plain Text** (`config`) | `FIREBASE_WEB_API_KEY`, `FIREBASE_WEB_PROJECT_ID`, `FIREBASE_WEB_APP_ID`, `FIREBASE_WEB_AUTH_DOMAIN`, `TURNSTILE_SITE_KEY`, `EMAIL_FROM`, `SUPPORT_EMAIL`, `TURSO_DATABASE_URL`, `FIREBASE_PROJECT_ID`, `FIREBASE_ADMIN_CLIENT_EMAIL` | Public by design: the Firebase config ships in every browser bundle, the Turnstile site key is in the HTML, and the rest are addresses |

`PUBLIC_CDN_CACHE` is optional and normally unset. `off` stops public pages being cached
(`docs/vercel-usage.md`).

`TURSO_DATABASE_URL` is Plain Text on purpose — it names a database, it does not
authorise access to one. The auth token is the secret.

## For the three changes in this branch

### 1. Google sign-in

Set these on **Vercel** (public values — the API key ships inside the browser
bundle, so they are vars, not secrets):

```
FIREBASE_WEB_API_KEY=AIza...
FIREBASE_WEB_PROJECT_ID=bizz-name-ng
FIREBASE_WEB_APP_ID=1:171614619556:web:...
FIREBASE_WEB_AUTH_DOMAIN=bizz-name-ng.firebaseapp.com
```

All four are already named in `server/env.ts`. **Set them as type "Plain Text"
(visibility: `config`), not "Secret".** Vercel rejects `secret` on a
`VITE_`-prefixed name, and these are public client values that ship to every
browser regardless — marking them secret would be a promise Vercel cannot keep.

These used to be called `VITE_FIREBASE_*`. That prefix implied Vite inlined them
into the bundle; it never did — nothing reads `import.meta.env` for them, and
they are resolved at request time. The old names are still read as a fallback. Without them the Google button
simply does not render and `/login` falls back to the email link — no error.

**Also**: in the Firebase console → Authentication → Settings → **Authorized
domains**, add `bizz.name.ng`. Miss this and pop-ups fail with
`auth/unauthorized-domain`, which the page reports as "not configured for this
address yet".

### 2. The email sender name

New sign-in emails link directly to `https://bizz.name.ng`. The From address
can be any address authorized by the sending provider. Configure at least one
of Resend or Brevo:

```dotenv
EMAIL_FROM=Bizz <signin@bizz.name.ng>
RESEND_API_KEY=re_...
BREVO_API_KEY=xkeysib-...
```

`EMAIL_FROM` is the shared sender, with `RESEND_FROM` supported as a fallback
for existing deployments. Set `BREVO_FROM` if Brevo needs a different sender.
Disable provider click tracking for sign-in emails if the provider replaces
the original URL. Firebase is not a fallback sender for
new Bizz sign-in links.

`/healthz` checks configuration, not actual delivery. Verify the From address
and direct link in a real test inbox before changing the production mail flow. When a request was
accepted but the email did not arrive, find `[mailer] sign-in email accepted`
in the runtime logs and look up its `messageId` in that provider's delivery
logs for the final status. The app does not log the link or recipient with the
receipt.

### 3. Push notifications (FCM)

```
FIREBASE_ADMIN_PRIVATE_KEY=-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n
FIREBASE_ADMIN_CLIENT_EMAIL=<name>@bizz-name-ng.iam.gserviceaccount.com
```

Both are **secrets**, both go on **Vercel**, and both were missing from the
allowlist until this branch — which meant push failed silently.

The private key is forgiving now: raw PEM, the escaped-`\n` single-line form
that the JSON file uses, that same form wrapped in quotes, or base64 of the
whole thing all work. The simplest reliable method is to copy the value of
`private_key` from the JSON file **including its surrounding quotes** and paste
it in as-is — the leading `"` and trailing `"` are stripped automatically.

`FIREBASE_PROJECT_ID` is a plain var and already in `wrangler.toml [vars]`.

## What does *not* go on both

- **Turso** (`TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`) — Vercel only. Cloudflare
  uses D1.
- **R2 media** — the Worker only; on Vercel media is still ephemeral
  (`docs/runbook.md` → Images). Unrelated to this branch, but it is the largest
  remaining Vercel-side gap.
- **`TOKEN_SIGNING_KEY`** — wherever that deployment signs tracked links. If you
  run both, it must be the **same value** on both, or links minted by one
  deployment fail to verify at the other.

## Checking it worked

```
curl -s https://bizz.name.ng/healthz | jq
```

`checks.database` must be `true`. `checks.emailDelivery` is `false` until a
mailer key is present — that is the fastest signal that `RESEND_API_KEY` (or
`BREVO_API_KEY`) did not reach the running deployment.

### Release readiness

- **`CRON_SECRET` (Vercel production):** a strong independent secret used by
  Vercel's scheduled `GET /api/v1/admin/cron/daily-rollup`. Do not reuse the magic
  link/token signing key or put it in a public build. `vercel.json` schedules the
  job daily; a missing or wrong secret is rejected. Cloudflare's native schedule
  runs the same database operation and does not use this secret.
- **`TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN`:** required on Vercel production
  for persistent storage. Missing credentials return HTTP 503 rather than
  serving a throwaway database. Non-production can still use SQLite fixtures.
- **GitHub Actions variables:** `PUBLIC_URL` enables the hourly `/healthz` probe;
  `D1_BACKUP_DATABASE` enables scheduled remote D1 backups when the scoped token
  and encryption passphrase are present. D1 backups do not cover Turso.

See [release readiness](./release-readiness.md) for the migration, validation and
rollout order.
