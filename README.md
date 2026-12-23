# Bizz

A marketplace for Nigerian sellers who trade on WhatsApp. A vendor gets one
permanent page — indexed by Google, shareable as a link — and every buyer
conversation still happens in WhatsApp, where the vendor already works.

Bizz never holds the money, never carries the parcel, and takes no commission on
the goods. Money features are referral-shaped: introduce, never hold.

Live at **[bizz.name.ng](https://bizz.name.ng)** · 39 listings, 16 storefronts, 2 cities.

## What runs where

| Piece | Where |
|---|---|
| Storefront and dashboard | React Router SSR. Vercel (`bizz.name.ng`, paused), moving to a free Cloudflare Worker — see `docs/cloudflare-production.md` |
| API (`/api/v1/…`) | Hono, mounted in the same deployment |
| Database | **Turso** (libSQL) behind a D1-shaped shim — see `docs/production-database.md` |
| Media | Cloudflare R2, resized on upload |
| Auth | Email magic link, Firebase account linking |
| Email | Resend, Brevo as the fallback |
| Staging | The `store-mvp` Worker with its own D1 database (`wrangler.toml`). **Not** production. |

## Rules this product does not break

The fences are decisions, not gaps — the reasoning is in `AGENTS.md`.

- No wallet, escrow, cart, checkout or commission on goods. Promotions and boosts
  are the only things anyone pays Bizz for.
- **No SMS anywhere.** Buyers hear back in-app, by push, or by email.
- Structured data (`shippingDetails`, `hasMerchantReturnPolicy`) publishes **only**
  what the seller declared. Nothing is defaulted: a ₦0 rate or an invented return
  window is a promise the platform is not entitled to make.
- Production migrations ship with the build and may only add (`AGENTS.md` §2).

## Layout

```
app/routes/         70 route modules; the storefront and the dashboard live here
src/modules/        30 domain modules — each a service.ts plus its routes.ts
src/modules/skills/ the AI skill library: 15 packs, 150 cited sources, an audit
mobile/            the Expo (React Native) Android app: same API, same rules
src/lib/db/         Drizzle schema (35 tables) over the D1 driver
migrations/         21 append-only .sql files, applied at build time
server/             Vercel + Worker entrypoints, the libSQL shim that mimics D1
workers/            the optional Cloudflare Worker target
tests/unit          93 files; the suite CI runs on every pull request
tests/e2e/          Playwright journeys, run against a real preview
scripts/            migration rehearsal, Turso helper, bundle budget
docs/               operations, product intent, and the 2026-12-11 codebase review
```

## Working on it

```bash
npm install
npm run dev                 # local, against a local D1 in .wrangler/state
npm run db:migrate:local    # apply migrations to that database
npm run db:seed:local       # categories, locations, a demo storefront
```

Before pushing:

```bash
npm run typecheck && npm run lint && npm run format:check
npm test
npm run db:check-migrations   # fresh schema + upgrade from the previous release
npm run build && npm run check:bundle
```

The pre-commit hook runs typecheck, lint and a repository-wide format check, so a
stray unformatted file anywhere blocks the commit.

## Deploying

Merge to `main`; Vercel does the rest. `build:vercel` applies pending migrations
and seeds **before** it compiles — a migration that cannot be applied fails the
build and the previous deployment keeps serving, so the site never runs new code
against an old schema. Boot then verifies the ledger as the belt.

The site can also run on Render's free plan, against the same database and photos:
[`docs/free-hosting.md`](./docs/free-hosting.md).

Cloudflare hosts the `store-mvp` Worker (`store-dev` D1, `store-media-dev` R2,
live at `store-mvp.ceang.workers.dev`) as a staging target; it is not
production and not a gate. The legacy dashboard-template `store` worker and its
"Workers Builds: store" check are retired — the worker was deleted on
2026-12-17 and its Workers Builds configuration and GitHub triggers were
removed on 2026-12-21, keeping the D1 and R2. The gates are GitHub Actions:
`ci`, `e2e`, `gates`.

## Docs

- `AGENTS.md` — the four rules to read before changing deploy or database code.
- `docs/production-database.md` — which database production is, and how a migration ships.
- `docs/runbook.md` — health, abuse, restore, rotation, launch.
- `docs/seo-and-ai-readiness.md` — the SEO checklist and how to read a Rich Results report.
- `docs/ai-skills.md` — every AI skill the product needs, the fifteen that ship as
  operating packs, and the method that sources and audits them.
- `docs/production-readiness-gaps.md` — what the Rich Results warnings exposed, what
  closed them, and the ordered remaining backlog.
- `docs/expansion-blueprint.md` — what the product is becoming.
- `docs/codebase-review.md` — an outside-in review: what is strong, what is ranked for
  correction, and the thirty-day order.
- `docs/product-vision.md` — the original specification. Intent, not description.
