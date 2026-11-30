# Milestone 3 — Public storefront + WhatsApp engine

Status: **implemented and verified locally**; the performance half of the AC still needs real hardware.
Plan reference: `docs/implementation-plan.md` §9 (M3).

## What shipped

**Public SSR routes** (README's canonical URLs):

| Route | Renders |
| --- | --- |
| `/` | Search form, category chips with live counts, city filter, fresh finds |
| `/product/:slug` | Gallery, price, stock, **Order on WhatsApp**, store card, related products |
| `/store/:slug` | Storefront: logo, bio, city, WhatsApp CTA, product grid, share sheet |
| `/category/:slug` | Category grid, scoped search + city filter |
| `/go/whatsapp/:token` | 302 → `wa.me` (edge, no auth, bot-filtered) |

Everything is server-rendered from D1 in the route loader, so a stranger on a slow connection gets
HTML with the price and the CTA already in it — no client round trip before the page means
something.

**SEO.** Per page: title, description, Open Graph, twitter card, canonical link, and `Product` /
`Store` JSON-LD (name, image, brand, offer price, currency, availability). RR8's `links()` export
takes **no arguments**, so data-dependent tags are emitted through `meta` with `tagName: "link"`.
Filtered searches (`/?q=`, `/?city=`) canonicalise to `/` and are marked `noindex,follow` — those
combinations are infinite and should not compete with the homepage.

**Tracked deep links (plan D8).** The token is stateless: `<productId>.<nonce>.<hmac-sha256>`.

- Nothing is written to the database until somebody actually clicks, so a page view is never
  mistaken for an enquiry.
- The nonce makes each rendered page mint a distinct token, and `enquiries.token` is `UNIQUE`, so a
  replayed link still redirects (a visitor who taps back is not stranded) but can only ever be
  counted **once**. That is what keeps `wa_clicks` honest.
- Forged, tampered and stale tokens fail closed with **404**, never 500.
- Signing key: `TOKEN_SIGNING_KEY` (min 16 chars). Dev falls back to a fixed key; production
  refuses rather than minting guessable links.

**Counting is bot-safe.** Crawlers, chat-app link previews (`WhatsApp/`, `facebookexternalhit`) and
HTTP clients are still redirected but never counted. `Sec-Fetch-Dest: empty` — React Router's own
data loads and prefetches — does not inflate `view_count`. Both filters are pure functions with
unit tests.

**Vendor dashboard.** Real counters (views, clicks, published/total) plus the latest clicks with
product name, referrer host and relative time. That is the AC's "click appears in vendor
dashboard".

## Verification

| Gate | Result |
| --- | --- |
| `typecheck` (strict) | 0 errors |
| `eslint .` | clean |
| `vitest` | 14 files / **97 passed** |
| `vite build` | ✓ |
| `scripts/smoke-m3.sh` (end-to-end) | **88/88 passed** |
| `scripts/smoke-m2.sh` (regression) | **57/57 passed** |
| `e2e` CI job (real Chromium, Pixel 7 + desktop) | **6 passed, 2 skipped** in 16.5s |

The M3 smoke suite walks the AC literally: render the product page as a mobile browser → extract
the token from the HTML → hit `/go/whatsapp/:token` → assert `302` to
`https://wa.me/2348012345678` → URL-decode the `text` param → assert it contains the product name,
`₦18,500`, and the product URL. Then: one click counts once, a replay does not double-count, a
fresh render mints a new token that does count, forged tokens 404, bots are redirected but not
counted, prefetches do not inflate views, and the vendor dashboard shows the click with its
referrer host.

`tests/e2e/whatsapp-journey.spec.ts` runs the same journey in real Chromium via the CI `e2e` job
(Pixel 7 emulation plus desktop), intercepting `wa.me` so it stays hermetic and offline-safe. The
two skips are the guarded slow-3G LCP tests.

The first CI run failed: the `wa.me` interception never fired even though the page rendered and the
CTA was clicked. Two changes fixed it, and the test now names which half broke instead of timing out
opaquely:

- the route pattern is a **regex**, not the glob `**://wa.me/**`, and it *fulfils* with a stub
  instead of aborting;
- a context-wide `request` listener backs it up, because the CTA opens in a new tab
  (`target="_blank"`);
- the server half is asserted separately — `GET` the CTA's href with `maxRedirects: 0` and check the
  `302` + prefilled text — so a server-side regression can't masquerade as a click problem.

## Design decisions worth knowing

- **Product slugs are now deduped globally, not per store.** The DB constraint remains
  `UNIQUE(store_id, slug)`, but `/product/:slug` is a global URL — with per-store dedupe two
  vendors could both claim `/product/ankara-gown`. The lookup is bounded to slugs that could
  actually collide (`slug = base OR slug LIKE 'base-%'`). This changed M2 behaviour, so
  `scripts/smoke-m2.sh` was updated to name products per run instead of assuming a clean database.
- **No `<h1>` on any public page** — MUI `Typography variant="h4"` renders an `<h4>`. Fixed with
  `component="h1"`; each public page now has exactly one.
- **LCP preload comes from React, not from me.** React 19 hoists `<link rel="preload" as="image">`
  from the `<img fetchPriority="high">` in the gallery. Adding one manually produced a duplicate.
- **Store-level WhatsApp CTA is untracked.** `enquiries` tokens bind a product, so the storefront's
  "Chat with <store>" button builds a direct `wa.me` URL. Product clicks — the metric that matters
  — are tracked; store-level clicks are not attributed yet.

## Still open

- **LCP < 2.5s on a mid-range Android is not measured.** A throttled desktop Chromium run is only a
  proxy, so the perf test is guarded behind `E2E_PERF=1` and prints the number instead of asserting
  a threshold. Run `npm run test:e2e:perf` against staging. The engineering side is done: medium
  variant (~20 KB typical) as the LCP image with `fetchPriority="high"`, thumbs (~2–4 KB) for grids,
  reserved `aspect-ratio` on every image box to avoid CLS, and `loading="lazy"` below the fold.
- **Gmail App Password** not provided → magic links still log to the console.
- **Staging deploy** blocked on Cloudflare auth → no public URL for a stranger to actually visit.
- `/city/:slug` pages (plan §8, marked P1) are not built; the city filter currently runs through
  `/?city=`. M4 owns city SEO.
- Marketplace name is still the `Store` placeholder (`src/lib/brand.ts` is the single place to
  change it, including inside the WhatsApp message).
