# SEO and AI readiness

The checklist this site is held to, and where each item lives in code. Every row
that says **done** has a test or a live URL behind it; a row that says **needs
you** is an account-level action no commit can perform.

Last verified: 2026-12-03 against `bizz.name.ng`.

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
| `AggregateRating` | **deliberately absent** | no review system exists; inventing one is a manual-action risk |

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

## Deliberately not done

- **`hreflang`** — one market, one language. It would be noise.
- **`aggregateRating`** — no reviews exist. Marking up ratings the product does
  not have is the fastest route to a structured-data manual action.
- **`priceValidUntil`** — prices here have no expiry; a passing date is a
  stale-offer signal that drops the rich result.
- **AMP** — deprecated by Google for this use case.
- **A second sitemap for services/gigs** — services and jobs are
  `products.listingType`, share `/product/:slug`, and are already in
  `sitemap-products.xml`.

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
