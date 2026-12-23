# Codebase review — 2026-12-11

_A cold read of this repository by someone with no stake in it. Everything below
was measured or counted in the tree on 2026-12-11, not inferred from the docs —
the commands are at the end so the claims can be re-checked instead of believed._

**Verdict in one line:** a well-built marketplace with an inverted ratio — the
engineering of ten thousand listings, the supply of thirty-nine. The craft is
not the problem; the focus is.

---

## 1. What is genuinely strong

Not politeness — these are the things I would protect while changing everything
else.

| Property | Measurement |
|---|---|
| Zero parked work | `0` occurrences of `TODO`/`FIXME`/`HACK` in 50,483 lines |
| Type discipline | `1` occurrence of `any` / `as any` |
| Test surface | 95 files, 12,108 lines, 794 passing unit tests |
| Migration discipline | 20 migrations, append-only, rehearsed both fresh and as an upgrade |
| Legal/product restraint | No wallet, escrow, checkout or commission — enforced in code, not in a doc |

The comments are the part I would copy first: they explain the *decision*, not
the syntax. `src/modules/security/rate-limit.ts` opens by admitting what the
limit is not; `migrations/0022_return_policy.sql` explains why `NULL`, `0` and
`N` must stay distinct. That is documentation with a half-life longer than the
code it describes.

## 2. The gap that explained most of the risk

**Written 2026-12-11, before the fix landed the same day.** Previews get a
throwaway `/tmp` SQLite (`server/runtime-settings.ts` strips the credentials from
anything hosted and non-production), so nothing was exercised against
production-shaped data before production, and a merge that landed ahead of its
migration took every page to 503.

The ordering half of that is now closed **in code, without a second environment**:
`build:vercel` runs `db:migrate:deploy` before compiling, only in a Vercel
production build. A migration that cannot be applied fails the *build*, so the
previous deployment keeps serving; and the build refuses migrations that remove
or rewrite anything, because the old release is still answering requests against
the same schema while it runs. See `docs/production-database.md` §"How a
migration actually ships".

What remains is **fidelity**, not rescue. There is still no place where a query
plan, a page render or a seed change meets production-shaped data first. A
`turso db create staging --from-db <production>` fork plus one CI job would buy
that — worth doing, no longer urgent, and no longer something that needs two sets
of credentials maintained by hand: the same code reads whatever `TURSO_*` it is
given, and previews keep their disposable database either way.

## 3. Corrections, ranked by what they cost

### 3.1 The README documents a repository that does not exist

16,710 words, opening with a monorepo tree containing `pnpm-workspace.yaml`,
`turbo.json`, `packages/*`, `database/`, `infrastructure/`. None of those exist.
It is a product vision wearing a README's clothes, at the front door — the exact
place where a new contributor or an agent forms a mental model. Replace it with
200 words of what is true, move the vision to `docs/`.

### 3.2 Documentation outweighs the product

33 files, 68,004 words, against 50,483 lines of code. Prose written ahead of the
code ages into confident lies; one page already described a deployment topology
the app did not have. Five documents earn their keep:

- `runbook.md` — operations
- `production-database.md` — which database production uses and how a migration ships
- `seo-and-ai-readiness.md` — the checklist and how to read a Rich Results report
- `expansion-blueprint.md` — intent, explicitly not a commitment
- `turso-recovery.md` — backup and drills

Everything else is either a short intent note or should be deleted.

### 3.3 The Cloudflare target is a tax with no payer

`wrangler.toml` carries an all-zero D1 id that cannot deploy; every query in the
codebase is D1-shaped; `Workers Builds` is red on every pull request. A
half-maintained second runtime is how confidently wrong advice gets invented —
it is not a spare tyre, it is a second steering wheel. Either **commit to
Workers** (see §4.1: for Lagos latency it may actually be the right answer) or
delete the target. A permanently red check teaches everyone to ignore red.

**Resolved 2026-12-17, closed 2026-12-21.** `wrangler.toml` now carries the real
`store-dev` D1 id
and the Worker is live as `store-mvp` (`store-mvp.ceang.workers.dev`), staging
only. The legacy dashboard-template `store` worker was deleted on 2026-12-17
and its permanently red "Workers Builds: store" check — its Workers Builds
configuration and GitHub triggers — were removed on 2026-12-21. Production
remains Vercel +
Turso (§1).

### 3.4 `root.tsx` puts a dashboard component library on every public page

`ThemeProvider`, `CssBaseline` and `withEmotionCache` sit in the root layout, so
the storefront ships MUI and Emotion to render pages built from plain HTML and
CSS:

| Chunk | raw | gzipped |
|---|---|---|
| `entry.client` | 213 K | 66 K |
| `components` | 120 K | 39 K |
| `index.esm` (Emotion) | 125 K | 35 K |

≈140 KB gzipped before a single page's own code, on a mobile-first product in a
market where data is metered. Scope MUI to `/dashboard/*`; `src/ui` already
holds the storefront's own components.

### 3.5 The failure mode is invisible from outside

Boot verification fails closed, which is correct — but every cause produces the
same "Bizz is temporarily unavailable" page, and `/healthz` reports
`database: false` whether the cause is a pending migration, a bad token or the
database being down. A short reason code plus the deployed commit in `/healthz`
turns every future incident into a thirty-second diagnosis.

**Done 2026-12-11:** `/healthz` now reports `revision` (the commit Vercel built)
and, when the app cannot open its database, `reason` — `migrations_pending`,
`database_misconfigured`, `database_unreachable` or `unknown`
(`server/bootstrap-failure.ts`, pinned by `tests/unit/bootstrap-failure.test.ts`).

## 4. Performance

### 4.1 Latency geography is inverted

`vercel.json` sets no region, so functions run in Vercel's default `iad1`
(Washington DC). The database is in `aws-us-west-2` (Oregon). The users are in
Lagos. Each page does an intercontinental hop to the function, which then does a
continental hop to the database.

Pin the function region and move the Turso primary to whichever region is
closest to West Africa — Europe is materially nearer than Oregon. Log per-query
timing for a day so the next step is measured. If latency turns out to dominate
conversion, the honest conclusion may be that the D1-shaped code was right all
along and the Workers target deserves to win, not be deleted.

### 4.2 Public HTML is not cached

**Done 2026-12-22:** cached until something public is written. See `vercel-usage.md`.

The only `Cache-Control` on a read path is the 503's own. A product page that
changes twice a month is recomputed per request. `s-maxage=60,
stale-while-revalidate=600` on catalogue reads, purged on write, cuts both
latency and database load — and it hands you a degraded mode: when the database
is unavailable, serve the last good copy instead of a 503.

### 4.3 Two latent megabytes in the browser bundle

The client build is 26 MB, including `tesseract-core-lstm.wasm.js` (3.8 MB) and
`libheif-bundle` (2 MB). Confirm these are reachable *only* from the dashboard
upload path; if any public route can pull them, a buyer pays for OCR to look at a
bag of rice. Server-side OCR removes the question.

### 4.4 The performance test is not a performance test

`test:e2e:perf` runs `playwright test --grep "slow 3G"`, which matches one spec
(`whatsapp-journey`). That is a tag, not a budget.

**Partly done 2026-12-11:** `npm run check:bundle` now runs in CI after the Vercel
build, gzipping every chunk that is not a lazily-loaded dashboard payload (the OCR
model, its wasm core, the HEIF decoder) and failing over 565 KB. It measures 501 KB
today, so it is a ratchet against regression rather than a ceiling that has already
been broken. Real performance budgets still belong on the three money pages. Put Lighthouse CI budgets on
the three money pages — home, product, store — asserting LCP and transferred JS,
and let it fail pull requests.

## 5. What to stop doing

29 modules, 70 routes, 34 tables for **39 live items across 16 storefronts**.

The inbox, Trust Passport, records, request board, bookings and watch list all
assume merchants who open Bizz daily. Sixteen vendors do not open anything daily
yet. That ratio is the largest single risk in the repository and no amount of
code fixes it.

The next month's product work should be: reach 200 listings; instrument WhatsApp
click-through per listing, reply rate, listing freshness, search→click and buyer
return; then let those numbers decide which of the 29 modules earns its keep.
Delete empty-state shipping while you are there — a request board reading "No
open requests right now" announces a dead marketplace to exactly the visitors it
was built to impress.

## 6. Hygiene, in one list

- **Corrected after reading `src/modules/monetization`:** Paystack is live and
  load-bearing. Vendors pay for boosts, plans and point packs — the marketplace
  takes no cut of the *goods*, but it does take money. The webhook path verifies
  an HMAC-SHA512 signature in constant time and is covered by
  `tests/unit/paystack-settlement.test.ts`, which is better than most of this
  category. The risk is not a dead credential; it is that a settled payment whose
  webhook never lands must leave the vendor's boost recoverable, and that is worth
  a deliberate test rather than a happy-path one.
- The Turso token in use is read-write with no expiry. Prefer a scoped,
  expiring, migrations-only token.
- Rate limiting is a module-scoped `Map` — per instance, as its own comment
  says — and the edge WAF rule it points to does not exist yet. Either add the
  rule or stop noting it as covered.
- Deployments expire after one day on the current plan, so the instant-rollback
  window is 24 hours. On a marketplace with vendors depending on it, that is a
  business risk, not a billing preference.
- Recovery drills are documented but, as far as this read can tell, never
  rehearsed end to end.

## 7. Thirty days, in order

1. [x] Migration ordering closed at build time (2026-12-11). Staging fork stays
   on the list for query and performance fidelity, no longer for rescue.
2. [ ] `/healthz` gains a reason code and the deployed commit; 503 page distinguishes causes.
3. [ ] Pin regions; cache public reads; measure before and after.
4. [ ] MUI out of the root layout; Lighthouse budget that fails PRs.
5. [x] README rewritten 2026-12-11 to describe the repository that exists; the
   original specification now lives in `docs/product-vision.md` with a note saying
   it is intent, not description. Still open: pruning the remaining docs, and
   deleting or committing to the Cloudflare target.
6. [ ] Supply campaign and the five metrics — in parallel, because that is the real risk.

## 8. How to re-check any number here

```bash
find src server app -name '*.ts*' -exec cat {} + | wc -l      # 50,483
find tests -name '*.ts' -exec cat {} + | wc -l                # 12,108
cat docs/*.md | wc -w                                         # 68,004
wc -w README.md                                               # 16,710
grep -c "sqliteTable(" src/lib/db/schema.ts                   # 34
ls app/routes/*.tsx | wc -l                                   # 70
npm run build && du -sh build/client                          # 26M
find build/client -name '*.js' -exec du -k {} + | sort -rn | head
grep -rln "TODO\|FIXME\|HACK" src server app | wc -l          # 0
```

## 9. Closing

The uncomfortable summary: this codebase is better engineered than its traction
justifies, and that is a compliment with a barb in it. The best thing that could
happen to it is not another module — it is a second environment, a cache, a
region, a smaller client bundle, and two hundred vendors. Everything in §7 is
under a week of work except the last item, which is the only one that decides
whether the rest matters.
