# WhatsApp Webstore — v1 Implementation Plan

**Repo:** `CyberElias-TechPros/store` · **Branch:** `arena/58332509-store`
**Source:** `README.md` product plan and established project decisions
**Appetite:** 6 weeks (Shape Up: fixed time, flexible scope)
**Capital:** ~$0 (domain only, ~$10/yr, optional until launch)
**Status:** Proposed — execute Milestone 0 on approval

---

## 1. How this plan was built

The README contains everything needed — vision, expert board, stack, schema sketches, risks — but it also contains **contradictions** from different planning rounds. An implementation plan must pick one answer per question. Section 2 locks those decisions. Everything else flows from them.

**Guiding principles (from the README's own expert board):**

- **Shape Up:** 6-week appetite, cut scope to fit time — never slip time.
- **Cagan/Torres:** interview real vendors before/while building; hand-onboard the first 10.
- **Doshi:** one metric — *time for a vendor to post an item, target < 30 seconds*. Every scope debate is scored against it.
- **Fowler/Kleppmann:** one modular monolith, one database, relational truth, backups from day one.
- **Osmani:** performance is a feature — cheap phones, expensive data.
- **Singer:** the v1 spine is small; everything else is negotiable.

---

## 2. Locked decisions (decision log)

| # | Question | **Decision** | Rationale | Escape hatch |
|---|----------|--------------|-----------|--------------|
| D1 | Architecture | **Modular monolith**, single deployable | README principle; solo velocity; no microservices | Split by module when load justifies |
| D2 | Framework | **React Router 7 (framework mode) + Vite + TypeScript** | Matches the approved stack (React/Vite/MUI/React Router); SSR via loaders for SEO; fast builds; first-class Cloudflare Workers deploy | Next.js 15 + `@opennextjs/cloudflare` if SSR friction appears |
| D3 | UI kit | **MUI + custom theme + restrained Framer Motion** | Stated preference; fastest path to production-grade CRUD UIs | Do **not** mix Tailwind in v1 — pick one |
| D4 | Hosting | **Cloudflare-first** (Workers SSR + static assets) | Free tier allows commercial use; constitution decision; Vercel Hobby is non-commercial | Vercel Pro (~$20/mo) only if you later want Vercel DX |
| D5 | Database | **Cloudflare D1 + Drizzle ORM + versioned SQL migrations** | Relational data fits; free 500MB; typed schema shared with app | Hyperdrive + managed Postgres when D1 limits are hit |
| D6 | Auth | **Email magic-link + DB-backed sessions; Turnstile on auth forms; no SMS OTP** | Zero cost, low friction for vendors, README guidance | Password + email verify; Google sign-in in Phase 2 |
| D7 | Image pipeline | **Client-side resize/compress → 3 WebP variants → presigned direct upload to R2** | Zero egress fees; keeps pages light; avoids Cloudflare Images 5k/mo cap | Cloudflare Images later if volume justifies |
| D8 | WhatsApp | **`wa.me` click-to-chat only, routed via tracked `/go/whatsapp/:token` redirect** | ToS-safe, no API cost, gives merchants click analytics | Official Business API later (costs money) |
| D9 | Search | **D1 FTS5 + prefix/LIKE fallback** | No new infra for MVP | Meilisearch/Typesense when catalogue size demands it |
| D10 | Money | **Prices as integer minor units + ISO 4217 currency; one currency per store** | Correctness (no float bugs); NGN has 2 decimals but the rule is general | Multi-currency display later |
| D11 | Analytics | **First-party view/click counters in D1 (source of truth for merchants); GA4 optional on public pages** | Merchant stats must be ours and free | Analytics Engine if events volume grows |
| D12 | i18n | **English-only UI in v1; locale-ready data model** (store `language`, `country`, `currency` columns now) | Scope cut; global-ready ≠ global-at-launch | FR/PT/ES in Phase 5 |
| D13 | Repo shape | **Single app, `src/modules/*` domain boundaries** — no `packages/` monorepo yet | Monorepo overhead is unjustified pre-product-fit; module folders keep the seam clean | pnpm + Turborepo when a second app appears |
| D14 | Payments | **None in v1** — discovery + WhatsApp enquiry only | README: plug into WhatsApp, don't compete with it | Paystack/Flutterwave Phase 3 |
| D15 | Tracking | **No cookies-based tracking in v1**; aggregate counters only | Avoids consent-banner complexity early; NDPA-friendly | Consent tooling when needed |

**README contradictions resolved:** Next.js *vs* React Router → **React Router 7** (D2). Monorepo *vs* single app → **single app** (D13). MUI *vs* Tailwind → **MUI** (D3). Vercel *vs* Cloudflare → **Cloudflare** (D4).

---

## 3. v1 scope

### 3.1 The v1 spine (must ship — nothing negotiable)

1. Vendor signup / magic-link login.
2. Store creation → permanent URL `/store/:slug` (logo, bio, city, WhatsApp number).
3. Post an item: photo(s), name, price, category, in-stock toggle — **< 30 seconds**.
4. Product page with **"Order on WhatsApp"** button → prefilled message via tracked redirect.
5. Shareable store link (for WhatsApp bio/Status) + copy-to-clipboard.
6. Marketplace homepage: search, category filter, city filter.
7. Minimal admin: moderation queue (hide/restore product), vendor list, reports.

### 3.2 Explicitly OUT of v1 (deferred, already in README phases)

Payments · delivery integrations · subscriptions/billing · reviews · bulk CSV import · collections · staff accounts · PWA offline · custom domains · visual search · multi-language UI · WhatsApp Business API · customer accounts (favourites/follows) · newsletters/email campaigns · AI anything.

### 3.3 Priority order when time runs short (cut from the bottom)

| Priority | Feature | Cut rule |
|---|---|---|
| P0 | Auth, store page, product CRUD, WhatsApp button, homepage | Never cut |
| P1 | Category/city filter pages, enquiry analytics counters | Cut city pages → filters on homepage |
| P2 | Admin moderation, report button | Cut report button → manual admin review only |
| P3 | Search-as-you-type suggestions | Cut → plain form submit |
| P4 | Sitemap + JSON-LD structured data | Cut → robots + meta only (recover in Week 7) |

---

## 4. Target architecture

```
Browser (vendor / customer)
        │
        ▼
Cloudflare Edge (DNS · CDN · WAF · Turnstile)
        │
        ▼
┌──────────────────────────────────────────────┐
│  Single Cloudflare Worker (modular monolith) │
│                                              │
│  React Router 7 SSR ── loaders (public pages)│
│  Hono REST API  /api/v1/*  (dashboard calls) │
│  Auth middleware (session cookie + Turnstile)│
│  Tenant guard (store_id ownership checks)    │
│                                              │
│  src/modules/: auth · stores · products ·    │
│    media · categories · enquiries · search · │
│    analytics · moderation · admin            │
└──────┬──────────────┬──────────────┬─────────┘
       │              │              │
       ▼              ▼              ▼
      D1             R2             KV
  (SQLite:        (product      (session cache,
   users,          WebP          rate limits,
   stores,         images)       config)
   products,
   enquiries,
   events)
       │
       ▼
  Google Drive (nightly encrypted DB export — backup only)
  GA4 / Search Console (public pages, optional)
```

**Request flows that matter:**

- **Public page** (SEO): Edge → SSR HTML with data from D1 → cached at edge where safe.
- **Vendor write** (fast post): Dashboard SPA call → auth + tenant guard → D1 → event to counters table (synchronously, cheap) — no queues in v1.
- **WhatsApp enquiry**: Product button → `GET /go/whatsapp/:token` → validate token, insert `enquiries` row, bump `products.wa_clicks` → `302` to `https://wa.me/<e164>?text=<prefilled>`.
- **Image upload**: Dashboard requests presigned URL from API → uploads straight to R2 → confirms key → row in `product_images`.

---

## 5. Repository structure (starting shape)

```
store/
├── app/                        # React Router 7 framework app
│   ├── root.tsx
│   ├── routes.ts               # route table
│   └── entry.server.tsx
├── src/
│   ├── modules/                # domain boundaries (D13)
│   │   ├── auth/               # magic link, sessions, guards
│   │   ├── stores/             # store CRUD, slug rules
│   │   ├── products/           # product CRUD, stock, pricing
│   │   ├── media/              # presign, R2 keys, webp pipeline
│   │   ├── categories/         # taxonomy
│   │   ├── enquiries/          # /go redirect, wa.me builder
│   │   ├── search/             # FTS5 queries
│   │   ├── analytics/          # view/click counters
│   │   ├── moderation/         # admin actions, reports
│   │   └── admin/              # admin screens wiring
│   ├── ui/                     # theme, design tokens, shared components
│   │   ├── theme.ts            # MUI theme (light default)
│   │   └── components/         # ChatCard, PriceTag, WhatsAppButton…
│   ├── lib/                    # db (drizzle), r2, validation (zod), errors
│   └── i18n/                   # string table (en only, but wired)
├── migrations/                 # versioned SQL (drizzle-kit)
├── tests/
│   ├── unit/                   # Vitest: pricing, slugs, tenant guards
│   └── e2e/                    # Playwright: 5 critical journeys
├── wrangler.toml
├── drizzle.config.ts
├── .github/workflows/ci.yml
├── package.json
└── docs/
    └── implementation-plan.md  # this file
```

**Design system seeds (for consistency, not debate):**

- Light theme default, Inter/system sans, 8px spacing scale.
- Product card: image-led, price in bold, one meta line (city · store).
- One primary button style; WhatsApp button is the *only* green CTA (brand recognition).
- Motion: ≤150ms fades/heights on sheets and toasts only — nothing that costs data (Kowalski/Comeau restraint, per README).
- Tap targets ≥44px, contrast ≥ WCAG AA (Soueidan baseline).

---

## 6. Data model (v1 MVP)

All tables: `id TEXT PRIMARY KEY` (UUIDv7), `created_at`/`updated_at` UTC. Prices integer minor units (D10).

```
users          id, email UNIQUE, role ('vendor'|'admin'), status, created_at
user_sessions  id, user_id, expires_at, revoked_at, user_agent_hash
magic_links    id, email, token_hash, expires_at, consumed_at

merchants      id, owner_user_id→users, business_name, country, status
stores         id, merchant_id→merchants, slug UNIQUE, title, description,
               city, country, whatsapp_e164, logo_key, currency, status,
               wa_clicks INT, view_count INT
categories     id, slug UNIQUE, name, sort_order

products       id, store_id→stores, name, slug, description,
               price_minor INT, currency, category_id→categories,
               stock_status ('in_stock'|'out_of_stock'),
               status ('draft'|'published'|'hidden'),  -- hidden = moderated
               view_count INT, wa_clicks INT,
               published_at, updated_at
               UNIQUE(store_id, slug)

product_images id, product_id→products, r2_key, sort_order, width, height, bytes

enquiries      id, token UNIQUE, product_id, store_id, created_at,
               referrer_host, clicked  -- one row per WhatsApp button click

reports        id, target_type ('product'|'store'), target_id, reason,
               status ('open'|'resolved'), created_at

audit_logs     id, actor_user_id, action, target, meta_json, created_at
```

**Indexes (minimum):** `products(status, published_at DESC)`, `products(store_id)`, `products(category_id)`, `stores(slug)`, FTS5 virtual table over `products(name, description)`.

**Not in v1:** subscriptions, invoices, reviews, favourites, follows, orders, staff, variants, inventory movements (README phase 3+).

**Tenant rule (non-negotiable):** every vendor-scoped query filters by `store_id` resolved from the session's merchant membership — never from client-supplied IDs alone. Unit-test this guard.

---

## 7. API surface (v1)

Base: `/api/v1` · JSON envelope `{ success, data | error: { code, message }, requestId }` · Zod validation · session cookie auth · Turnstile on auth + report endpoints.

```
AUTH
POST   /auth/magic-link          { email } → sends link (rate-limited)
GET    /auth/verify?token=…      → sets session cookie
POST   /auth/logout

STORES (vendor)
GET    /stores/mine              → my store(s)
POST   /stores                   { title, slug, city, whatsappE164, … }
PATCH  /stores/:id

PRODUCTS (vendor, tenant-guarded)
GET    /products?status=&page=
POST   /products                 { name, priceMinor, categoryId, stockStatus… }
PATCH  /products/:id
POST   /products/:id/publish | /unpublish
POST   /uploads/presign          { contentType, bytes } → { uploadUrl, key }

PUBLIC (also consumed by SSR loaders)
GET    /products/:slug           → product + store (public fields)
GET    /stores/:slug             → store + product list
GET    /search?q=&category=&city=&page=
GET    /home                     → featured categories, recent products, cities

ENGAGEMENT
GET    /go/whatsapp/:token       → 302 wa.me (no auth; bot-filtered)

ADMIN (role=admin)
GET    /admin/products?status=pending|hidden
POST   /admin/products/:id/hide | /restore
GET    /admin/reports · POST /admin/reports/:id/resolve
GET    /admin/stats              → merchants, products, clicks (7d)
```

**WhatsApp message template (v1):**

```
Hello! I found this on <Marketplace brand>:

<Product name>
<Store currency price>
<Product URL>

Is it still available?
```

Token payload binds product + store so the merchant's dashboard attributes the click correctly.

---

## 8. Routes / screens (v1)

| Route | Rendering | Notes |
|---|---|---|
| `/` | SSR | Search box, category chips, city select, recent products |
| `/category/:slug` | SSR | Product grid, SEO title/meta |
| `/city/:slug` | SSR | Same grid, location SEO (P1) |
| `/store/:slug` | SSR | Storefront: logo, bio, WhatsApp, product grid |
| `/product/:slug` | SSR | Gallery, price, stock, **Order on WhatsApp**, related from store |
| `/login` | CSR | Magic-link form + Turnstile |
| `/dashboard` | CSR | Overview: counts, recent clicks |
| `/dashboard/products` | CSR | List + quick stock toggle |
| `/dashboard/products/new` | CSR | **The 30-second form** (name, photo, price, category, stock) |
| `/dashboard/products/:id` | CSR | Edit |
| `/dashboard/store` | CSR | Store profile, WhatsApp number, share link + copy |
| `/admin` | CSR | Moderation queue, reports, stats |
| `/go/whatsapp/:token` | Edge | 302 redirect (D8) |
| `/sitemap.xml`, `/robots.txt` | Edge | P4 |

**The 30-second posting form (the product's core UX):**

- Autofocus name → camera-first photo button (mobile) → price with currency prefix → category (last-used preselected) → stock toggle defaults ON → **Publish** saves and returns with "Copied store link" toast.
- Draft autosave every few seconds; no wizard, no required description (optional fields collapsed).
- Client-side WebP conversion runs while the user fills the rest of the form (perceived zero wait).

---

## 9. Milestones (6 weeks + parallel validation track)

> Each milestone has **acceptance criteria (AC)**. AC = demoable, tested, merged to `main`, deployed to staging. Scope that doesn't fit gets cut per §3.3 — dates never move.
>
> **Progress: M0–M4 implemented and verified locally; M5–M6 not started.** Evidence per milestone in `docs/milestone-2.md`, `docs/milestone-3.md`, `docs/milestone-4.md`. > Nothing is deployed yet — staging is blocked on Cloudflare auth — so "deployed to staging" is unmet for every milestone, and Track V has not started.

### Milestone 0 — Bootstrap (Days 1–2)

**Tasks**
- [x] Scaffold RR7 + Vite + TS app; MUI theme; Prettier/ESLint(strict)/Husky
- [ ] Wrangler project, staging + production environments; secrets layout — **partial**: dev bindings only; the `[env.staging]` / `[env.production]` sections need real D1/R2 ids from a Cloudflare account
- [x] Drizzle + first migration (all §6 tables); seed scripts (categories, plus the demo storefront added in M5 — `database/seed/002-storefront.sql`, idempotent, and what makes README's canonical URLs resolve)
- [x] CI: typecheck → lint → unit tests → build on every PR
- [x] Deploy empty app to `*.workers.dev` (staging) — deployed 2026-12-16 as `store-mvp` (`store-dev` D1 + `store-media-dev` R2, live at `store-mvp.ceang.workers.dev`)
- [ ] Create GitHub branch protection on `main` — **blocked**: the GitHub integration gets `403 Resource not accessible by integration`

**AC:** PR → CI green → auto-deploy → staging URL loads a themed page.

### Milestone 1 — Foundation: auth, tenancy, design system (Week 1)

**Tasks**
- [x] Magic-link auth (Resend free tier) + session cookies + logout; Turnstile on the form — shipped over Gmail SMTP via `cloudflare:sockets` instead of Resend; Turnstile is wired but passes open while the keys are unset
- [x] Role middleware (`vendor`/`admin`); tenant-guard helper + unit tests
- [x] Onboarding wizard: business name → category → city → WhatsApp (E.164) → slug check → store created
- [x] Design system package-in-place: theme tokens, `ChatCard` (was `ProductCard` — the Market OS port made the listing a chat card ending in a bubble CTA), `PriceTag`, `WhatsAppButton`, `EmptyState`, toasts
- [x] R2 bucket + presign endpoint + upload confirm flow (even if used only in tests so far) — Workers cannot presign R2, so uploads POST through the worker (`/api/v1/media/*`) with a 2 MB cap and server-side variant generation

**AC:** New vendor can register via email link, land in an empty dashboard, and has a store row with a unique `/store/:slug`. Guard tests prove cross-store access returns 404.

### Milestone 2 — Merchant core: products + media (Week 2)

**Tasks**
- [x] 30-second product form (§8) with draft autosave
- [x] Client-side WebP pipeline: original → thumb(320) / medium(800) / large(1400) → 3 R2 keys
- [x] Product list: edit, publish/unpublish, quick stock toggle, duplicate-product
- [x] Store settings: logo, bio, city, WhatsApp number, share-link copy + QR code (client-generated)
- [x] Unit tests: pricing minor-units, slug generation/uniqueness, stock toggle

**AC:** On a mid-range Android phone, vendor goes from login → published product with photo in **< 30 seconds** (measure it — this is the one metric). Image payload for medium variant < 80 KB.

### Milestone 3 — Public storefront + WhatsApp engine (Week 3)

**Tasks**
- [x] SSR product page + storefront page (RR loaders → D1), SEO meta, canonical tags, Open Graph
- [x] `wa.me` message builder + `/go/whatsapp/:token` redirect + `enquiries` insert + `wa_clicks` bump
- [x] Homepage SSR: search form, category chips, city select, recent products
- [x] Category SSR grid; store "share sheet" (copy link, copy prefilled Status text, QR)
- [x] Playwright journey: visitor lands on product → clicks WhatsApp → reaches `wa.me` with correct text; vendor sees click counted — passes in the CI `e2e` job on real Chromium (Pixel 7 + desktop); `wa.me` is intercepted so the suite stays hermetic

**AC:** A stranger can find a product via direct link on a slow 3G throttle (LCP < 2.5s), tap WhatsApp, and the vendor's chat opens with product name + price + URL prefilled. Click appears in vendor dashboard.

### Milestone 4 — Discovery: search, cities, SEO basics (Week 4)

**Tasks**
- [x] FTS5 index + `/search` with filters (category, city, in-stock, price range); pagination
- [x] City pages `/city/:slug` (only cities that contain products — no thin pages)
- [x] Sitemap.xml + sitemap index regenerated on publish; robots.txt; JSON-LD `Product` + `Offer` on product pages — sitemaps are generated per request rather than on publish (a generated file goes stale the moment a vendor unpublishes); the Product/Offer JSON-LD shipped in M3
- [ ] Google Search Console verification + sitemap submission — **blocked** on a deployed domain. GA4 skipped deliberately: first-party counters already answer the vendor's question
- [x] First-party analytics: daily rollups job (Cron) into store/product counters; dashboard "last 7 days" cards — Cron at 17:00 UTC, plus an admin endpoint for catch-up after an outage

**AC:** Search returns correct results for a 500-product seed set in < 150ms p95. Sitemap lists all published products. Product page passes Rich Results test.

> **Measured:** `scripts/measure-search.sh` seeds 500 products (533 total, on top of the demo corpus from `database/seed/002-storefront.sql`) and reports **24ms p95** against the production build under local workerd, with 6/6 correctness checks passing — see `docs/milestone-4.md` for the join-direction finding behind that number and for why the dev server would have reported a false FAIL. Sitemap coverage is asserted by `scripts/smoke-m4.sh` (86 checks). The Rich Results test still needs a Google account.

### Milestone 5 — Admin, trust, hardening (Week 5)

**Tasks**
- [x] Admin console: pending/hide/restore products, reports queue, vendor list, 7-day stats — form actions only, no JSON write surface; admin gating 404s rather than 403s so the console is not discoverable
- [x] Report button on product page (Turnstile-protected) — public, no sign-in; Turnstile is wired and **fails open** until a sitekey/secret pair exists, which `/healthz` reports as `botProtection: false`
- [x] Security pass: rate limits (auth, presign, search), security headers (CSP/HSTS), IDOR test suite, input fuzzing on product fields — `scripts/security-pass.sh`, 133 assertions
- [x] Performance pass: bundle budget, image lazy-loading, edge cache rules for public GETs — lazy-loading (`loading="lazy"` + `decoding="async"`, three WebP variants, four-step quality ladder) and cache rules (HTML `no-cache`, sitemaps `s-maxage=3600`, media `immutable`) done. **The 150 KB budget in this document was raised to 200 KB by decision on 2026-11-30**: measurement put React + router at ≈68 KB and MUI at ≈74 KB gzipped, i.e. ≈142 KB of fixed vendor cost against ≈35 KB of application code, so 150 KB was only reachable by dropping MUI from public routes and losing storefront/dashboard consistency. `scripts/measure-bundle.sh` now enforces 200 KB and every public route passes at 178–197 KB — see `docs/milestone-5.md` §6 for why bytes are a proxy and what the real measure is
- [x] Backup automation: nightly D1 export → encrypted → Google Drive (alert on failure) — `.github/workflows/ops.yml` nightly, encrypted + checksummed + manifest, uploaded as a workflow artifact (a genuinely off-machine copy needing no extra credentials); the Drive/rclone step is written and commented out until Drive credentials exist. The job also **rehearses the restore** every night
- [x] Error tracking (Sentry free or Workers Tail) + uptime check — `/healthz` (ok/degraded/down, no secret names leaked) + an hourly probe in `ops.yml` that fails the run on `degraded`, so a missing secret reaches a human. Sentry needs a DSN; the Worker's error path already funnels through one `maybeCaptureError` hook, so adding it later is one function

**AC:** Admin can hide an abusive product and it disappears from public routes within cache TTL. Backup restores into a scratch DB in a rehearsed run. No high/critical findings from the security checklist.

> **Measured:** all three AC items are proven by re-runnable scripts — `smoke-m5.sh` **76/76** (a hide propagates to eight public surfaces with no cache purge, because every public query filters `status='published'`), `restore-rehearsal.sh` **15/15** (restore-to-verified in **25 s**, DDL hash equal, FTS rebuilt, unique constraints still enforced), `security-pass.sh` **133/133**. Six findings, all fixed; four gaps documented and accepted in `docs/milestone-5.md` §4. Running the whole suite together also surfaced four bugs no single suite could see — the smoke scripts were corrupting the FTS index, one assigned the homepage HTML to `$HOME` and poisoned every child process, the rate limiter keyed on the `127.0.0.1` that `wrangler dev` injects and throttled the test battery itself, and the "seed corpus" turned out to be accumulated test debris (`README.md`'s canonical product URL was 404ing). All four are recorded in §5 with the reasoning, and `database/seed/002-storefront.sql` now makes the corpus deliberate and idempotent.

### Milestone 6 — Launch (Week 6)

**Tasks**
- [x] Bug bash against the 15 critical scenarios (README §testing list, trimmed to v1) — `scripts/launch-bash.sh`, **206 assertions, 0 failures, 1 honest skip**. See `docs/milestone-6.md` §1
- [x] Content: category seed (10 launch categories) — `database/seed/001-categories.sql`
- [x] Policy pages (privacy/terms/merchant rules) + prohibited-items list — **built, linked, sitemapped, asserted and signed off**: all four are `status: "approved"`, effective 2026-11-30. Sign-off was a claim-by-claim verification against the implementation, which found and fixed seven statements the code contradicted. A lawyer's read is still outstanding. `src/modules/content/policies/`, `docs/milestone-6.md` §3
- [x] Account deletion (README scenario 14 — the one genuine gap the bash found) — `src/modules/account/service.ts`, `/dashboard/settings`, 22 assertions + 8 unit tests. `docs/milestone-6.md` §2
- [x] Ops runbook (§12 item) — `docs/runbook.md`: hide a product, restore the DB, rotate each secret with what the rotation costs, respond to an abuse report
- [x] `/api/v1/admin/health` — the private half of `/healthz`: names the config problems, prints the fix command for each, reports the moderation queue. `healthz.tsx` had promised this route since M5; it did not exist
- [ ] Production DNS (when domain arrives) or `*.workers.dev` launch; force HTTPS; WAF defaults on — **blocked**: needs a Cloudflare account with deploy rights. Sequence written down in `docs/runbook.md` §"First deploy"
- [ ] **Hand-onboard first 10 vendors** (Track V) — record time-to-first-post and WhatsApp clicks. **Blocked**: requires people. The software's share is measured: 61 ms photo→published
- [ ] Launch checklist (§12) signed off; retrospective; Phase 2 backlog grooming — `docs/launch-checklist.md` written with evidence per item; sign-off needs the four blocked items above

**AC:** 10 live vendors with ≥5 products each; ≥1 tracked WhatsApp enquiry per active store in week 1; median time-to-post < 30s; zero Sev-1 issues open.

> **Status:** every AC item that code can satisfy is proven by a re-runnable script —
> `launch-bash.sh` 206/0, `security-pass.sh` 139/0, `restore-rehearsal.sh` 15/15,
> `measure-search.sh` p95 29 ms, `measure-publish.sh` 61 ms, `measure-bundle.sh` ≤197 KB,
> `vitest` 227 tests. Zero Sev-1 issues are open in code. The remaining AC items
> (10 vendors, real enquiries, the median measured on humans) are deployment and demand,
> and are itemised with owners in `docs/launch-checklist.md`. **Scenario 13 (subscription
> entitlement) is reported as SKIP, not PASS**: v1 has no billing code, no plan/invoice
> table and no paid tier, so the bash asserts the true v1 behaviour (nothing paywalled,
> no route answers 402) and then says the scenario did not run.

### Track V — Validation (runs parallel, starts Day 1)

Per README (Cagan/Torres/Knapp):

| When | Activity | Output |
|---|---|---|
| Days 1–5 | Interview 5–10 WhatsApp vendors (how they post, data costs, catalogue size) | Interview notes → challenge assumptions in §3 |
| Week 1 | Clickable Figma prototype of the post-an-item flow, test with 5 vendors | Go/no-go on form design |
| Week 2–3 | Hand-onboard 3 design partners early (staging) | Real content before launch |
| Week 6 | Onboard 10 vendors; measure the one metric | Baseline for Phase 2 |

If interviews kill an assumption (e.g., vendors won't maintain a store), we stop and re-plan — that is the plan working, not failing.

---

## 10. Testing & quality gates

| Layer | Tool | Gate |
|---|---|---|
| Types | `tsc --noEmit` | Must pass, `strict: true` |
| Lint | ESLint (typescript-eslint, react-hooks) | Zero errors on PR |
| Unit | Vitest | Pricing, slugs, tenant guard, wa.me builder, FTS queries |
| Component | Testing Library | ProductForm, WhatsAppButton, filters |
| E2E | Playwright (staging) | 5 journeys below, run on `main` |
| Perf | Manual budget script | Public route JS < 150 KB gz; LCP < 2.5s on emulated slow 4G |
| a11y | axe on 4 key pages | Zero serious/critical |

**Critical E2E journeys (v1):**

1. Vendor registers → creates store → publishes product (timed).
2. Visitor opens product → WhatsApp button → `wa.me` URL contains name/price/link; click recorded.
3. Visitor searches → filters by category + city → opens result.
4. Vendor A cannot read/edit Vendor B's product (IDOR attempt → 404).
5. Admin hides product → product 404s publicly → restore → visible again.

---

## 11. Environments, CI/CD, cost

**Environments**

| Env | URL | Data | Purpose |
|---|---|---|---|
| Local | `localhost` | `wrangler d1` + local R2 | Development |
| Staging | `<name>.workers.dev` | Seed data, separate D1/R2 | PR verification, vendor pilots |
| Production | domain (or workers.dev at launch) | Live | Real merchants |

Separate secrets and buckets per environment — never share prod credentials with dev (README §deployments).

**CI (GitHub Actions):** PR → typecheck → lint → unit → build → (staging deploy). `main` → staging deploy; tagged release → production deploy (manual approval).

**Cost ledger (monthly)**

| Item | Cost | Status |
|---|---|---|
| Cloudflare Workers/D1/R2/KV/Turnstile | $0 within free tiers | Included |
| Resend email (3,000/mo) | $0 | Included |
| Google Drive 100GB (backups) | already owned | Included |
| Domain | ~$0.83/mo | Optional until launch |
| Vercel Pro | $20/mo | **Not required** (D4) |
| **Total to launch** | **~$0.83/mo** | |

Watch items: Workers 100k req/day, D1 500MB, R2 10GB, Resend 100/day. Set Cloudflare usage alerts at 70% of each.

---

## 12. Launch checklist (Definition of Done for v1)

Tracked item by item, with evidence and an owner, in **`docs/launch-checklist.md`**.
Summary as of M6:

- [x] All §3.1 spine items demoable — `scripts/launch-bash.sh` 206/0 against the production build
- [~] 5 E2E journeys green; security checklist signed off — `security-pass.sh` 139/0 and Playwright in CI are green; the slow-3G LCP spec *logs* rather than asserts 2.5 s (needs a real-run baseline before it can be tightened without going flaky)
- [x] Nightly backup ran and a restore was rehearsed — `ops.yml` → `backup.sh` → `restore-rehearsal.sh` 15/15 in ~25 s
- [~] Sitemap submitted to Search Console; meta/OG on all public pages — meta/OG/canonical/JSON-LD asserted per route; submission needs the deployed origin
- [~] Privacy policy, terms, prohibited-items page live — all four render, are footer-linked, sitemapped and now `status: "approved"` (effective 2026-11-30) after an engineering sign-off; a lawyer's read is still pending
- [ ] 10 real vendors onboarded with ≥5 products each — Track V, blocked on people
- [ ] The one metric measured: median time-to-post < 30s — software side measured at 61 ms; the median needs human onboarding
- [ ] WhatsApp enquiry tracked end-to-end for ≥3 vendors — instrumentation proven; needs three real vendors
- [x] Ops runbook — `docs/runbook.md`
- [ ] Phase 2 backlog prioritized from actual vendor feedback — deliberately not written before vendors exist

---

## 13. Risks → where this plan absorbs them

| Risk (README) | Plan response |
|---|---|
| WhatsApp ToS (bans) | D8: click-to-chat only; no scraping/bots; Business API deferred |
| Free-tier ceilings | §11 usage alerts at 70%; upgrade paths documented (Workers Paid $5, D1 Paid) |
| Trust & fraud | Milestone 5 moderation + report flow; verification badges deliberately absent in v1 (avoid implying guarantees) |
| NDPA / data privacy | D15 no cookie tracking; minimal data retention; policy pages in Milestone 6; backups encrypted |
| Chicken-and-egg | Track V + launch checklist: one niche, one city, 10 hand-onboarded vendors before growth work |
| Vercel licensing | D4 Cloudflare production; Vercel not used for commercial prod |
| Over-building | §3.2 out-of-scope list + §3.3 cut rules; appetite fixed at 6 weeks |
| D1 limits | Single logical DB now; migration path to Hyperdrive/Postgres documented (D5) |
| Image costs / data burden | D7 client-side WebP 3-variant pipeline; perf budgets in §10 |
| Vendor churn | The 30-second form (§8) is milestone-gated and measured |

---

## 14. Immediate next actions (on approval)

1. **Day 1:** Start Track V — line up 5 vendor interviews (script: current posting habits, data spend, catalogue size).
2. **Day 1–2:** Execute Milestone 0 (scaffold → CI → staging deploy).
3. **Day 2:** Configure Resend + Turnstile + Cloudflare accounts; store secrets.
4. **End of Week 1 review:** demo auth + store creation; decide form design from interview notes.

**Decision needed from you before Milestone 0:**

- **(a)** Brand/marketplace name (used in WhatsApp messages, `title` defaults, emails) — can be a codename initially.
- **(b)** Confirm Resend (free) as the email sender — requires a domain eventually; for staging we can use your Gmail via SMTP shim or Resend's test domain.
- **(c)** Confirm Cloudflare account ownership (Workers, D1, R2 enabled) — or I provision via Wrangler login flow.

---

## 15. Storefront redesign (post-M6)

M0–M6 shipped a working marketplace in MUI's default look: correct, accessible,
and plain. The storefront was then rebuilt on a supplied design reference —
paper/ink palette, a display + sans pairing, pill CTAs, textured dark sections —
without changing a single route, loader, API or schema.

> **Measured:** `app/app.css` holds the whole system (Tailwind v4 tokens +
> utilities). Every public route was rewritten: `/`, `/search`, `/product/:slug`,
> `/store/:slug`, `/category/:slug`, `/city/:slug`, `/login`, `/report/:slug` and
> the four policy pages, plus the shared chrome (`SiteHeader`/`SearchForm`/
> `SiteFooter`) and every shared component. A styled 404/500 page replaced the
> framework's plain-text error screen (`app/root.tsx` `ErrorBoundary`).
>
> The bundle got **smaller**, because Tailwind emits CSS at build time where
> MUI + Emotion shipped JS that computes CSS at runtime. Worst public route
> **197 KB → 162 KB** gz (`/product/:slug`), `/login` **194 KB → 150 KB**; all
> seven measured routes now sit under 162 KB against the 200 KB budget. CSS costs
> 8.1 KB gz and the two latin font subsets ~71 KB, self-hosted so no CSP change
> was needed.
>
> The dashboard is still MUI, deliberately: `src/ui/theme.ts` now carries the same
> palette, typefaces and pill buttons, so the two halves do not clash, and porting
> ten form/table screens is separable work. See `docs/design-system.md`.
>
> Gates after the redesign: `launch-bash.sh` **206/0/1**, smoke-m2 **60**, m3
> **91**, m4 **86**, m5 **76**, `security-pass.sh` **139/0**, restore-rehearsal
> **15/15**, vitest **22 files / 227 tests**, `measure-bundle`/`measure-search`
> (p95 19 ms)/`measure-publish` (62 ms photo→published) all exit 0.
>
> One gate was **fixed, not weakened**: `security-pass.sh` asserted a 404 carried
> no stack trace by grepping for the bare string `at `, which is also inside
> ordinary prose ("find th**at** page") — it failed the new designed 404 while
> passing nothing useful. It now checks seven signatures a real leak actually
> carries (indented frame, `at Object.`, `at async `, `file:///`,
> `node:internal`, `ErrorResponse`, `getInternalRouterError`). Proven both ways:
> against a real framework stack trace copied from this app's own log the new set
> fires 6 of 7 checks, and against the designed 404 body all 7 pass. That is why
> the count moved 133 → 139.
>
> A second, older gate defect surfaced while re-running the battery.
> `restore-rehearsal.sh` compared the restored database against the **live** one,
> which silently assumes nothing has changed since the backup was taken. It has:
> `launch-bash.sh` §15 backs up *before* its final fixture purge, so the newest
> backup holds 36 products while the live database holds the seeded 33. Run
> standalone after `launch-bash`, the rehearsal reported a faithful restore as a
> broken one — **13 passed, 2 failed** — and its verdict depended on which script
> ran before it. Every check now compares the restored copy against what the
> backup itself claims (manifest row counts, `index_count`, a new `ddl_sha256`
> fingerprint, and the decrypted dump), which is drift-immune and, for the FTS
> step, the stronger test: internal consistency of the restored database is the
> actual property. Backups written before the fingerprint existed report **SKIP**
> for that one check instead of guessing. Proven on the drifted pair that used to
> fail — backup at 36 products, live at 33 — the rehearsal now returns
> **15 passed, 0 failed, 0 skipped**.

---

*Plan owner: engineering · Review cadence: end-of-week demo per milestone · Scope changes: only via §3.3 cut rules or explicit appetite renegotiation.*
