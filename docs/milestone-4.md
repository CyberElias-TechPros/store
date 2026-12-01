# Milestone 4 — Discovery: search, cities, SEO plumbing, first-party analytics

Status: **implemented, measured, and verified locally.** The two AC items that need a
Google account and a deployed domain are still open (see the bottom).
Plan reference: `docs/implementation-plan.md` §10 (M4).

## What shipped

| Route | Renders |
| --- | --- |
| `/search` | FTS5 results with category, city, in-stock and price-range filters, sort, pagination |
| `/city/:slug` | City storefront: sellers in that city, their products, handoff to filtered search |
| `/robots.txt` | Allow-all with `/dashboard`, `/login`, `/go/`, `/api/` disallowed, sitemap declared |
| `/sitemap.xml` | Sitemap **index** over four section sitemaps |
| `/sitemap-{pages,products,stores,cities}.xml` | URL sets with `lastmod` |

Plus a daily Cron (`17 0 * * *` UTC) that rolls counter movement into `daily_stats`, and a
"Last 7 days" card on the vendor dashboard.

## The headline finding: join direction was worth 30–70×

The first working version wrote search the obvious way — one code path, the FTS index joined
in as a derived table:

```sql
FROM products AS p LEFT JOIN (SELECT rowid, bm25(products_fts) AS rank
                              FROM products_fts WHERE products_fts MATCH ?) AS f
       ON f.rowid = p.rowid
WHERE … AND f.rowid IS NOT NULL
```

SQLite kept that join order. `EXPLAIN QUERY PLAN` showed it scanning **every published
product** and probing the FTS virtual table once per row:

```
SEARCH p USING INDEX products_status_published_idx (status=?)
SCAN products_fts VIRTUAL TABLE INDEX 0:=M2 LEFT-JOIN
```

Measured on a 572-product catalogue (raw SQLite, `wrangler d1 execute`):

| Query | products-first | fts-first |
| --- | --- | --- |
| `"ankara"*` (130 matches) | 14 ms | **0 ms** |
| `"zzz"* "no"* "such"*` (0 matches) | 33 ms | **1 ms** |
| `"perf500"*` (500 matches) | 69 ms | **1 ms** |

The no-match case was the *slowest* of the three — every row paid for a probe that found
nothing. End to end that was the difference between **149 ms p95** and **24 ms p95** on the
production build.

So `searchProducts` now writes the two access paths separately: with a query the FTS table
leads (`FROM products_fts INNER JOIN products AS p ON p.rowid = products_fts.rowid`) and
SQLite drives from the index; without one there is nothing to drive from but `products`.
The plan after the fix:

```
SCAN f VIRTUAL TABLE INDEX 0:M2
SEARCH p USING INTEGER PRIMARY KEY (rowid=?)
```

Keeping one code path would have been tidier and 30× slower.

## AC measurement

"Search returns correct results for a 500-product seed set in < 150 ms p95" — `scripts/measure-search.sh`:

```
seeded rows: 500            rows matched in the FTS index: 500 (trigger-maintained)
every seeded product is findable                     PASS
a word that appears only in descriptions matches     PASS
a name+number query matches every prefix-compatible  PASS
in_stock narrows the set                             PASS
a price band narrows the set                         PASS
prefix matching finds all 500 from a partial word    PASS

samples=40  min=15  median=20  p95=24  max=29 ms     AC (<150ms p95): PASS
raw SQLite duration: 1 ms
```

Two honest caveats:

- Measured against the **production build** under local workerd (`vite preview`), not the dev
  server. The dev server roughly doubles these numbers through Vite's on-the-fly SSR
  transform — `/robots.txt` alone costs 13 ms there vs 2 ms built — so measuring dev would
  have reported a FAIL for a reason that has nothing to do with search.
- Local workerd is not Cloudflare's edge. The SQLite figure (1 ms) should hold; the render
  figure will differ. `scripts/measure-search.sh` prints the same breakdown against staging.

## Two platform constraints found the hard way

**`db.transaction()` does not work on D1.** Drizzle's D1 session implements it by issuing
`BEGIN`, which D1 rejects:

> D1_ERROR: To execute a transaction, please use the … transaction() APIs instead of the SQL
> BEGIN TRANSACTION or SAVEPOINT statements.

The rollup needs atomicity per product — advance the cursor without writing the day and the
traffic is lost; write the day without advancing and the next run double counts it. D1's own
atomic primitive is `.batch()`, so the work is chunked to 40 products (80 statements, under
D1's 100-statement limit) and each chunk is all-or-nothing. Nothing else in the codebase used
`db.transaction()`; it would have failed the first time it ran in production.

**D1 rejects a single statement over ~100 KB** (`SQLITE_TOOBIG`). The 500-product seed was
one 154 KB `INSERT` and failed silently behind a bad `grep` pattern. It is now chunked into
five statements, and the seeder deletes any corpus a previous run left behind — the ids are
deterministic, so a stale seed turns into a UNIQUE violation and every later assertion
measures the wrong data.

## Search is a security boundary

FTS5 `MATCH` takes a query *language*: `"phrase"`, `NEAR(a b)`, `col:term`, `*`, `^`, `-`.
Raw user input would either throw a syntax error — a 500 from a search box — or widen its own
match. `buildFtsMatch` reduces each token to `\p{L}\p{N}`, lowercases, wraps in double quotes
and appends `*`. Quotes cannot survive the reduction, so injection is impossible by
construction rather than by escaping. Sort orders are a closed whitelist mapped to literal
SQL; nothing typed ever reaches `ORDER BY`.

Empty MATCH is a syntax error, so a punctuation-only query returns `null` and the route
browses the catalogue instead of failing.

Unit-tested: quote breakouts, `NEAR()`, column probes, `^`/`-` operators, diacritic folding,
12-term and 40-character caps, and single characters matched exactly rather than as prefixes
(`"a"*` would match nearly every row).

## Design decisions worth knowing

- **Only product-owned text is indexed.** Store name, city and category are structured
  filters applied as SQL on the real columns. Indexing them would make them impossible to
  filter on exactly and would go stale the moment a store renamed itself or moved city.
- **The index is trigger-maintained, not rebuilt on publish.** Verified end to end: insert →
  searchable; rename → old term gone, new term found; delete → no orphan postings. The
  migration runs one `rebuild` to backfill rows that predate it (72/72).
- **Sitemaps are generated per request, not "regenerated on publish"** as the plan sketched.
  A generated file goes stale the moment a vendor unpublishes, and stale sitemaps are how
  soft-404s get indexed. Reading from D1 cannot drift; the edge cache does the rest.
- **`/search` is `noindex,follow`.** Filter combinations are infinite and would compete with
  the product pages they list.
- **City pages 404 when empty.** A city with nothing published is thin content, and thin
  pages are what get a marketplace deindexed. City slugs are derived (`slugify(city)`) rather
  than stored, and "Lagos" merges with "lagos ".
- **The homepage's `?q=` now runs on the same FTS5 engine as `/search`.** Shipping `/search`
  first left two search boxes that ranked differently for the same words. `/?q=` stays a
  supported, indexed URL; it just no longer means something else.
- **Today's dashboard numbers are computed live.** The Cron runs once a day, so today's row
  is missing until it fires. The movement still sitting between the counters and the cursor is
  added to today, and once the Cron runs that live part becomes zero — so the two never
  double count.
- **Admin rollup endpoint** (`POST /api/v1/admin/analytics/rollup`, 404 for non-admins) covers
  what a Cron cannot: catching up after an outage, and verifying the job locally, where the
  Cloudflare vite plugin does not dispatch cron events to a default-export `scheduled`
  handler. The `scheduled` export is what production uses.

## Verification

| Gate | Result |
| --- | --- |
| `typecheck` (strict) | 0 errors |
| `eslint .` / `format:check` | clean |
| `vitest` | 18 files / **160 passed** |
| `vite build` | ✓ |
| `scripts/smoke-m4.sh` | **83/83 passed**, twice (idempotent) |
| `scripts/smoke-m3.sh` (regression) | **88/88 passed** |
| `scripts/smoke-m2.sh` (regression) | **57/57 passed** |
| `scripts/measure-search.sh` | 6/6 correctness, **24 ms p95** |

Four bugs were found only by running the code, not by types or tests:

- The category sitemap join compiled cleanly and `toSQL()` printed it happily, but generated
  `inner join "products" ON <cond> on 1 = 1` — **two `ON` clauses**, which SQLite rejects.
- A `sql<Date>` projection bypasses drizzle's `timestamp_ms` mapping, so D1 returned epoch
  milliseconds and `sitemapDay` threw `date.getTime is not a function` on three of five
  sitemaps.
- Two smoke assertions were false positives: the search page echoes the query into its `<h1>`
  and search box, so grepping for a product name matched with zero results; and React SSR
  separates adjacent text nodes with `<!-- -->`, so `"0 products"` is really
  `0<!-- --> <!-- -->products`.

- `/search?q=!!!` rendered the heading **"Results for “!!!”" while listing the entire
  catalogue** — a query with nothing tokenisable runs no text match at all, so the list was
  unfiltered. The curl suite could not see it because it asserted on counts, not on whether
  the heading described them; the Playwright spec asserted the heading and caught it. The
  heading and `<title>` are now driven by `results.hasQuery` (did a text match actually run)
  rather than by the raw query string.

The rollup was verified behaviourally, not just by unit test: a baseline run attributed 50
views and 16 clicks across 16 products, an immediate re-run attributed **nothing**, then one
browser view plus one real WhatsApp click through M3's tracked redirect were attributed as
exactly `views=2, wa_clicks=1` on that product's day row — and a further run attributed
neither again.

## Still open

- [ ] **Google Search Console verification + sitemap submission.** Needs a deployed domain.
- [ ] **Rich Results test on a product page.** Needs Google's tool. The `Product` + `Offer`
      JSON-LD shipped in M3 and is asserted structurally by the smoke suite (`@type`,
      `price`, `priceCurrency`, `availability`), but "passes Rich Results" is Google's call.
- [ ] **GA4** — left out deliberately. The plan marks it optional and public-pages-only;
      first-party counters already answer the question that matters to a vendor.
- [ ] **Search ranking beyond relevance.** `bm25` with `wa_clicks` as the tiebreak is honest
      but unpersonalised. Typo tolerance is prefix matching plus porter stemming, not edit
      distance — "ankara go" finds "Ankara Gown", "ankraa" does not.
- [ ] Everything M3 left open still applies: no staging deploy, no Gmail App Password, and
      the marketplace name is still the `Store` placeholder.
