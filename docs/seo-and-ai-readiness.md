# SEO and AI readiness

The checklist this site is held to, and where each item lives in code. Every row
that says **done** has a test or a live URL behind it; a row that says **needs
you** is an account-level action no commit can perform.

Last verified: 2026-12-10 against `bizz.name.ng`.

## Crawlability

| Item | Status | Where |
| --- | --- | --- |
| `robots.txt` at the root, allowing crawl | done | `app/routes/robots[.txt].tsx` |
| `Sitemap:` lines for every section | done | `src/modules/seo/service.ts` → `SITEMAP_PATHS` |
| XML sitemap index + per-section children | done | `app/routes/sitemap*.xml.tsx` |
| Image sitemap with `image:title` / `image:caption` | done | `app/routes/sitemap-images[.xml].tsx` |
| `/go/` and `/api/` excluded (unbounded / non-page) | done | `PRIVATE_PATHS` in `seo/sitemap.ts` |
| No orphan pages: every public URL is linked from a hub | done | homepage grid, category, city, store, search |
| 404s return a real 404 status | done | loaders throw `new Response(..., 404)` |
| Canonical on every indexable page | done | each route's `meta` |
| `noindex,follow` on filtered/search permutations | done | `_index.tsx`, `search.tsx` |
| `lastmod` that actually advances | done | `max(coalesce(published_at, 0), updated_at)` |
| Merchant terms in markup match the page | done | product/store pages render `deliverySummary` + `returnsSummary`; `listing-jsonld.ts` publishes only those |

## Indexability

| Item | Status | Where |
| --- | --- | --- |
| Descriptive `<title>` per page | done | route `meta` |
| Meta description, 150–160 chars | done | route `meta` |
| One `<h1>` per page, matching intent | done | route components |
| Breadcrumb trail, visible + `BreadcrumbList` | done | `breadcrumbJsonLd` |
| Language declared (`lang` + `content-language`) | done | `root.tsx`, `siteMeta` |
| Mobile-first responsive layout | done | every route |
| HTTPS + HSTS | done | `security/headers.ts` |
| Stable, human-readable slugs | done | `lib/domain/slug.ts` |

## Structured data

| Type | Status | Page |
| --- | --- | --- |
| `Organization` | done | homepage |
| `WebSite` + `SearchAction` | done | homepage |
| `ItemList` | done | homepage, store |
| `Product` + `Offer` (price, currency, availability, condition, seller) | done | `/product/:slug` |
| `BreadcrumbList` | done | product, store, category, city |
| `LocalBusiness` (address, contactPoint, priceRange) | done | `/store/:slug` |
| `CollectionPage` | done | `/store/:slug` |
| `WebPage` + `SpeakableSpecification` | done | `/product/:slug` |
| `AggregateRating` | done, from published reviews only | `/product/:slug` — `reviews/service.ts` recomputes, `aggregateRating()` publishes |
| `Review` (author, date, stars, text) | done, from published reviews only | `/product/:slug` — newest five, `reviewNodes()` |
| `brand` / `gtin8/12/13/14` | done, from seller declarations only | `/product/:slug` — `product-identity.ts` |

## Performance / Core Web Vitals

| Item | Status | Where |
| --- | --- | --- |
| LCP image eager + `fetchPriority="high"` | done | product gallery |
| Explicit `width`/`height` on images (no CLS) | done | product gallery, cards |
| Fonts self-hosted, `font-display: swap` | done | `@fontsource-variable/*` |
| WebP variants at three sizes | done | `media/product-images` + `products/images.ts` |
| Immutable caching for content-addressed media | done | `media.$.tsx` |
| No third-party trackers or ad scripts on public pages | done | (AdSense is not mounted on storefronts) |

## AI readiness

| Item | Status | Where |
| --- | --- | --- |
| `/llms.txt` — markdown summary, live stats, explicit limits | done | `app/routes/llms[.txt].tsx` |
| Answer/grounding crawlers allowed (OAI-SearchBot, PerplexityBot, Claude-User, ChatGPT-User, Google-Extended, Applebot-Extended…) | done | `SEARCH_AND_ANSWER_AGENTS` |
| Private paths repeated in each named group | done | `buildRobotsTxt` |
| Training crawlers left to Cloudflare's managed policy | done | `TRAINING_ONLY_AGENTS` (documented, not emitted) |
| Facts stated as facts, no persuasive claims to quote | done | `llms.txt` |
| Platform limits stated, so an assistant cannot promise escrow | done | "What it does not do" |
| Machine-readable price via `Product`/`Offer`, never in prose | done | product JSON-LD |
| Speakable markup for voice surfaces | done | product page |

## Needs you (account-level, not code)

1. **Submit the sitemaps once** in Search Console:
   `sitemap.xml` (the index covers the children) and `sitemap-images.xml`.
2. **Verify the property** as a Domain property so `http`/`https`/`www` collapse.
3. **Rich Results Test** the homepage, one product and one store, after the next
   deploy — the markup is generated per request, so the test must run against
   production, not a static snapshot.
4. **Cloudflare AI Crawl Control** — decide whether training crawlers stay
   blocked. The code assumes they do (see `TRAINING_ONLY_AGENTS`); if that
   changes, add them to a disallowed group in `buildRobotsTxt`.
5. **Bing Webmaster Tools** — optional, but it is the source IndexNow shares
   from, and it picks up the same sitemaps with no extra code.
6. **Google Business Profile** — only if a physical address is ever published.
   The `LocalBusiness` markup on store pages describes vendors, not the platform.

## When only the homepage is indexed

The question this answers: *"Search Console says the login page is blocked by
robots.txt, and after submitting the sitemaps only the homepage is indexed."*

**Checked live on 2026-12-10.** Every shopper-facing URL answers 200 with
server-rendered content, a self-canonical and no `noindex`:

| URL | Result |
| --- | --- |
| `/robots.txt` | 200; allows everything except `/dashboard`, `/go/`, `/api/`, `/healthz` |
| `/sitemap.xml` | 200; five children, valid index |
| `/sitemap-products.xml` | 200; 40 product URLs, `lastmod` to the day |
| `/sitemap-stores.xml` | 200; 15 store URLs |
| `/product/baobab-powder` | 200; `<title>Baobab powder in Port Harcourt — ₦2,000 \| GRACEHUB FOODS</title>`, `Product` JSON-LD |
| `/store/gracehub-foods` | 200; catalogue rendered, `LocalBusiness` markup |
| `/category/food-groceries` | 200; five listings, indexable (no `?q`/`?city` filter) |

So no page that should be indexed is blocked. The `/login` message is not a
symptom of anything: it is the intended state, reported in the least helpful
way possible.

### The distinction that was confusing it

`robots.txt` exists to keep crawlers **out of spaces that should not be fetched**
— an authenticated app, a JSON API, an unbounded URL generator. It is the wrong
tool for keeping a page out of the *index*, because a blocked URL can still be
listed as a bare link if anything points at it, and Search Console can only tell
you "Blocked by robots.txt" — never *why*.

That is now split correctly:

- **Blocked in robots** (`PRIVATE_PATHS`): `/dashboard`, `/go/`, `/api/`,
  `/healthz`. Nothing links to these as content and none of them is a page.
- **Crawlable, excluded by `noindex`**: `/login`, `/reset-password`,
  `/sign-in-email-link`, `/verify-email`, `/auth/verify`, plus every token page
  (`/receipt/:token`, `/booking/:token`, `/requests/:token`) and filtered
  permutations of the homepage, search, category and city pages.

The login page moved from the first list to the second. Search Console will now
report *"Excluded by ‘noindex’ tag"* on it, which is true, actionable and
self-explanatory.

### Why the rest is slow, and what actually fixes it

With ~60 URLs on a domain that is days old, Google indexes the homepage first and
the long tail over the following **days to weeks**. It has no submission API for
ordinary pages: "Request indexing" in URL Inspection is the only manual lever,
and it accepts about ten URLs a day. IndexNow (already wired — see
`scripts/submit-indexnow.mjs`) reaches Bing and Yandex, **not Google**.

The levers that do work, in order of effect:

1. **No orphans.** An indexable page that is in no sitemap and in no navigation
   is discovered last, if at all. Two of ours — `/requests` and `/guides` — were
   exactly that: shipped after the sitemap was written, linked from nowhere. Both
   are now in `sitemap-pages.xml` and in the footer of every page.
2. **Substance per page.** Google's usual verdict for a marketplace this size is
   *"Crawled — currently not indexed"*, which is a quality judgement, not a
   technical fault. Eleven listings from one shop titled "Door 2", "Door 3",
   "Elevator 5", each with one photo and a price, are what it is judging. The
   fix is in "First catalog cleanup" below, not in code.
3. **Depth of internal linking.** Home → category → product → store → every
   product in that store is already a complete graph within three clicks.
4. **Request indexing deliberately.** In Search Console, inspect and request: the
   two city pages, the five categories, the three guides, then the best ten
   stores — in that order. Hubs before leaves.
5. **Patience with a signal.** Indexing follows crawl demand; crawl demand
   follows links from outside. One link from a real site beats ten sitemap
   resubmissions.

### Reading the Page indexing report

| GSC status | What it actually means | Do |
| --- | --- | --- |
| *Discovered — currently not indexed* | Known, not yet fetched. Crawl budget, not a fault. | Wait; improve internal links; request indexing on the hub that links to it |
| *Crawled — currently not indexed* | Fetched and judged too thin or too similar to another page | Add description, specs, distinguishing detail; merge near-duplicates |
| *Duplicate, Google chose a different canonical* | Two URLs with the same content | Keep the self-canonical; consolidate the weaker URL |
| *Alternate page with proper canonical tag* | Working as intended | Nothing |
| *Excluded by ‘noindex’ tag* | Deliberate | Nothing — check it is the page you meant |
| *Blocked by robots.txt* | Deliberate for `/dashboard`, `/go/`, `/api/`, `/healthz` | Nothing. **If a product, store, category or city page ever appears here, that is a bug in `PRIVATE_PATHS`** |
| *Soft 404* | 200 for something that does not exist | Loaders already throw real 404s; check the URL |

Two things outside the code that only the account holder can do: verify the
property as a **Domain property** so `http`, `https` and `www` collapse into one,
and submit **`sitemap.xml` only** — it already lists the children, and submitting
each child separately just fragments the report.

### One caveat about Cloudflare

The deployed `/robots.txt` begins with a Cloudflare-managed block (AI Crawl
Control) before ours. It cannot loosen what Cloudflare writes, and it is not the
cause of anything here — Googlebot is not in Cloudflare's disallowed list. If a
product URL ever reports *Blocked by robots.txt*, read the **top** of the live
file first, then this one.

## Deliberately not done

- **`hreflang`** — one market, one language. It would be noise.
- **`aggregateRating` / `review` before a review exists** — marking up ratings a
  product does not have is the fastest route to a structured-data manual action.
  The page emits `aggregateRating` when the summary has one, and `review` nodes
  for the newest five **published** rows, each with the buyer's own name, date,
  stars and text (`listing-jsonld.ts` → `aggregateRating()`, `reviewNodes()`).
  A review with no date or an impossible rating is skipped, not repaired.
  `tests/unit/product-structured-data.test.ts` pins both states.
- **A generated brand or a made-up GTIN** — never. `product-identity.ts` publishes
  a brand the seller typed, or the shop's own name only when the seller answered
  "yes, this is my own brand". A barcode publishes as `gtin8/12/13/14` only when
  its length and GS1 check digit are valid; a mistyped digit is worse than no
  identifier because it points a shopper at a different product.
- **Defaulted `shippingDetails` / `hasMerchantReturnPolicy`** — never. Both are
  published **only from what the seller declared** in Shop settings: the flat
  delivery fee (0 is a real answer and means free), the ETA in days, the scope
  (nationwide or local, with the state when local), and the return policy
  (`null` = never asked, `0` = no returns, `N` = a window). Bizz never ships a
  parcel and never takes a return, so anything the seller has not stated stays
  out of the markup — a defaulted ₦0 rate or an invented return window is both a
  manual-action risk and a false promise to a buyer who would then argue with a
  seller who never made it. `migrations/0022_return_policy.sql`,
  `modules/stores/returns.ts`, `modules/seo/listing-jsonld.ts`.
- **`priceValidUntil`** — prices here have no expiry; a passing date is a
  stale-offer signal that drops the rich result.
- **AMP** — deprecated by Google for this use case.
- **A second sitemap for services/gigs** — services and jobs are
  `products.listingType`, share `/product/:slug`, and are already in
  `sitemap-products.xml`.

## Reading the Rich Results Test for this site

A clean product report looks like this, and it is not a to-do list:

```
Product              ✓ 1 valid item detected          (eligible for rich results)
  Missing field "review" (optional)                   ← no published review yet
  Missing field "aggregateRating" (optional)          ← no published review yet
Merchant listings    ✓ 1 valid item detected
  No global identifier (gtin, brand) (optional)       ← seller declared neither
  Missing field "shippingDetails" (optional)          ← seller has not said
  Missing field "hasMerchantReturnPolicy" (optional)  ← seller has not said
```

The last two appear on a shop that has not filled in its delivery and returns.
They disappear on the shops that have: `shippingDetails` comes from the store's
declared scope, fee and ETA, and `hasMerchantReturnPolicy` from its return
policy. Nothing is defaulted — a shop that has said nothing publishes nothing,
because a ₦0 rate or a "no returns" it never chose is a promise the platform is
not entitled to make on the seller's behalf.

*Valid* means Google accepts the markup and can show the price, availability and
seller. Every line under it is an **optional** field, and each one is now closed
by a declaration rather than a code change: a published review fills the first
two, the seller's brand (or an explicit "this is my own brand" / a valid barcode)
fills the third, and delivery plus returns are filled in
*dashboard → Shop settings*. `/dashboard/readiness` lists every published listing
with the same warnings, counted and linked to the field that answers them
(`modules/seo/merchant-readiness.ts`, `GET /api/v1/merchant/readiness`).

What *would* be worth acting on: an **error** (not a warning), a missing
`name`/`image`/`offers`, or `availability` that disagrees with the page. None of
those appear here. The `sku` Google shows is the platform's product id — a stable,
true identifier for a catalogue whose goods (loose baobab powder, a door) have no
GTIN to publish.

## First catalog cleanup

- After deploying migration `0014_canonical_port_harcourt.sql`, check that
  `/city/porthacourt-rivers-state` redirects permanently to `/city/port-harcourt`,
  that the canonical page includes the affected storefront and listings, and
  that only the canonical URL appears in `sitemap-cities.xml`.
- Start editorial review with `/product/handbag`, `/product/available-in-different-sizes`,
  and the numbered door and elevator listings. Ask sellers for the distinguishing
  features (size, material, model, condition, what's included and delivery if offered).
  Update the visible title and description in the listing editor, keeping the
  existing URLs. Use the Brand field only when the seller confirms the actual
  product brand. Don't infer product specifications from a photo or use the
  shop name as a brand unless it really makes or brands the product.
- In Search Console, submit the sitemap index and inspect the canonical city,
  a populated category, a storefront and a listing. Track indexed URLs and
  impressions before expanding the number of location or category pages.

## Draft better copy for current and new listings

- **New or existing listing:** open the web listing editor, fill in the known
  facts, and choose **Draft better listing copy with AI**. Copy the prompt to
  your assistant and attach the seller-approved photos. Paste back the JSON,
  preview it, verify every claim, and use the reviewed copy in the form. Save
  or publish separately. A null field leaves any existing copy in place.
- **Current catalogue:** with Node 22.18+ and network access to Bizz, run
  `node scripts/catalog-seo-review.mjs https://bizz.name.ng > catalog-review.jsonl`.
  It reads the public product sitemap and listing API, prioritizes simple
  problems, and outputs one evidence packet and pasteable prompt per listed
  product. It calls no AI service, sends no photos to search engines and makes
  no writes. Rerun it as inventory changes. The report covers the listings in
  the product sitemap, not drafts, hidden listings or pages beyond its cap.
- Similar product results can suggest the terms people use. They don't prove
  the listed item has the same brand, measurements, condition or parts. Use
  photo search only with permission. If details are missing, ask the seller
  before saving. Add real product photos where missing and keep existing URLs.
- After deployment and copy updates, inspect the existing product URLs in
  Search Console and sample structured data. Compare indexing, impressions
  and clicks over time; neither a prompt nor paid placement in Bizz can
  guarantee a top Google result.
