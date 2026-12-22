# Milestone 5 — Operations: moderation, backups, security, performance

Status: **all three AC items are proven locally by scripts that can be re-run, and
every task in the milestone is closed except one.** The bundle budget was measured,
found to be unreachable without changing the stack, and raised by decision (§6). What
is left needs an account or a domain rather than code: the Cloudflare WAF
rate-limiting rule, a Turnstile sitekey/secret pair, a Sentry DSN, and Google Search
Console verification.
Plan reference: `docs/implementation-plan.md` §11 (M5).

## 1. What shipped

| Piece | Where | Notes |
| --- | --- | --- |
| Admin console | `app/routes/dashboard.reports.tsx`, `dashboard.reports.$id.tsx`, `dashboard.audit.tsx` | Form-action only; no JSON API, so there is no unauthenticated write surface to fuzz |
| Moderation service | `src/modules/moderation/service.ts` | Hides/suspends, never deletes; writes an audit row in the same `db.batch()` |
| Public report intake | `app/routes/report.$slug.tsx` | No sign-in, Turnstile-ready, duplicate reports collapse per (target, reason) |
| Security headers | `src/modules/security/headers.ts` → `workers/app.ts` | Applied in the Worker's `fetch` wrapper, so no route can forget them |
| Rate limiting | `src/modules/security/rate-limit.ts` | Per-isolate backstop; pure core is unit-tested |
| Config audit + bootstrap | `src/lib/config.ts`, `app/routes/healthz.tsx` | `/healthz` reports `ok` / `degraded` / `down` without leaking which secret is missing |
| Backup | `scripts/backup.sh` | Encrypted, checksummed, manifest, pruned to 14 |
| Restore rehearsal | `scripts/restore-rehearsal.sh` | Restores into a scratch DB and verifies it — 15 assertions |
| Nightly automation | `.github/workflows/ops.yml` | Backup + rehearsal nightly, uptime probe when a domain exists |
| Demo corpus | `database/seed/002-storefront.sql` | Idempotent; makes README's canonical URLs resolve |

## 2. AC1 — an admin can hide an abusive product and it disappears from public routes

`bash scripts/smoke-m5.sh` → **76 passed, 0 failed**.

A member of the public (no sign-in) reports a published product. An admin hides it.
Every public surface then 404s or omits it **with no cache purge and no revalidation
call anywhere** — because every public query filters `status = 'published'` on the
product *and* on its store (`src/modules/storefront/service.ts:8`,
`src/modules/search/service.ts:71`, `src/modules/seo/service.ts:51`):

| Surface | After the hide |
| --- | --- |
| `/product/:slug` | 404 |
| `/report/:slug` | 404 |
| `/` (Fresh finds) | gone |
| `/search?q=…` | gone, and the page says "Nothing matched" |
| `/category/:slug` | gone |
| `/store/:slug` | gone |
| `/city/lagos` | gone |
| `sitemap-products.xml` | gone |
| `/healthz` | still 200 — moderation must not take the site down |

The same script proves the rest of the AC: the report flips to `resolved` with a
`resolved_at`; the audit log records `product.hide` with the reason and the product
name; suspending a *store* 404s the store page and everything in it. Public HTML is
served `no-cache, must-revalidate` for exactly this reason — a page that renders in
~20 ms has no business being cached at the edge while a moderator's decision waits
for a TTL. Sitemaps keep `s-maxage=3600` and images keep `immutable`, where staleness
is harmless.

**Superseded 2026-12-22:** HTML is now cached and *deleted* on every public write, so the
moderator still never waits for a TTL (`vercel-usage.md`).

## 3. AC2 — a backup restores into a scratch DB in a rehearsed run

```
BACKUP_PASSPHRASE=… bash scripts/backup.sh
BACKUP_PASSPHRASE=… bash scripts/restore-rehearsal.sh   → 15 passed, 0 failed
```

Artifact: 14 tables, 123 rows, 44,841 bytes of SQL → **7,728 bytes** encrypted
(AES-256-CBC, PBKDF2, 200k iterations, salted), plus a `.sha256` and a
`.manifest.json`. **decrypt 1 s · import 2 s · verify 22 s · total 25 s.**

The rehearsal is the part that matters. It asserts, in order: the checksum matches;
a flipped byte changes it; a truncated file fails to decrypt; the wrong passphrase
fails; the plaintext size matches the manifest; the scratch import succeeds; **every
table's row count matches**; **the restored schema matches the `ddl_sha256`
fingerprint recorded in the manifest**; a known row survived byte-for-byte; **the FTS
index rebuilt itself and returns the same hits a scan of the same columns would**;
the index count matches the manifest; no orphaned rows; no duplicate keys;
FTS5's own `integrity-check` passes; and the restored DB still *rejects* a duplicate
store slug.

Three of those only exist because the first rehearsal failed:

* `wrangler d1 export` **cannot export a database containing an FTS5 virtual table**,
  so `backup.sh` enumerates the real tables from `sqlite_master`, exports each with
  `--table`, skips the virtual table and its five shadow tables, and appends
  `migrations/0002_products_fts.sql` — which ends in `VALUES('rebuild')`. Derived data
  is excluded from the backup; the recipe to rebuild it travels inside the dump.
* `--table X` **omits X's indexes**, so a naive restore loses every query plan *and
  every UNIQUE constraint*. The dump appends the index DDL from `sqlite_master`, and
  the rehearsal compares a hash of it. Row counts alone would not have caught this.
* Per-table dumps are alphabetical and **D1 enforces foreign keys**, so importing them
  dies on `no such table: main.stores`. `PRAGMA foreign_keys=OFF` does not survive
  between statements; `scripts/lib/d1.sh` topologically sorts parents first instead.

Both scripts count rows through the same shared helper, because a backup and a
rehearsal that count differently prove nothing.

## 4. AC3 — no high or critical findings from the security checklist

`bash scripts/security-pass.sh` → **139 passed, 0 failed** (needs the dev server on
:5173 for magic-link auth and the production build on :5199 for rendering; both share
the local D1). It covers headers on six kinds of response, edge-cache policy, secret
and internal-file leakage, IDOR across two vendors, privilege escalation and
mass assignment, tracked-link forging/replay/path traversal, 19 input-fuzz cases
asserting no 5xx, stored XSS across five rendered surfaces plus JSON-LD, search and
query abuse, both rate limits, session cookie flags, and its own cleanup.

Findings, in the order they were found:

| # | Finding | Severity | Fix |
| --- | --- | --- | --- |
| 1 | **No security headers on any response** | High | `securityHeaders()` stamped in `workers/app.ts` around *both* the API and the router response |
| 2 | **No rate limiting anywhere** | High | `rate-limit.ts`: magic link 3/hour per address, 60/hour per IP; uploads 60/min per user; reports 20/hour per IP |
| 3 | Unknown `categoryId` on create/patch → **500** | Medium | `assertCategoryExists()` in the service layer → `400 CATEGORY_NOT_FOUND` |
| 4 | Public HTML cacheable → a hide is delayed by the TTL | Medium | `no-cache, must-revalidate` for HTML; sitemaps and images keep their own policy |
| 5 | IP-scoped limits keyed on a **shared placeholder IP** | Medium | `isPublicIp()`; loopback/private ⇒ skip the limit rather than merge everyone (§5) |
| 6 | `X-Powered-By` blanked, `Server` not removable | Info | Header is set to `""` and deleted; the runtime's own `Server` header is out of reach |

Accepted, documented, not fixed:

* **CSP allows `style-src 'unsafe-inline'`.** Emotion/MUI injects `sx` styles at
  runtime and there is no nonce path for them. No user-supplied CSS exists anywhere:
  every string from the database is rendered as React text, which escapes it. The XSS
  section of the script proves that across five surfaces and the JSON-LD block.
* **HSTS has no `preload`.** Preloading is effectively irreversible and there is no
  domain yet. `max-age=31536000; includeSubDomains` is set, and
  `upgrade-insecure-requests` is added only over HTTPS — over `http://` it breaks the
  dev server.
* **The limiter is per isolate, not global.** It is a backstop that makes abuse
  expensive, not a hard ceiling: Cloudflare can route requests to many isolates. The
  real edge control is a WAF rate-limiting rule, which needs the deployed zone.
* **Turnstile fails open when no secret is configured**, and `isEmailAllowed()` in
  `src/modules/auth/guards.ts` still returns `true`. Both are launch-checklist items:
  the first needs a Cloudflare sitekey/secret pair, the second needs a decision about
  whether launch is open or invite-only. Neither silently changes behaviour once
  configured — `/healthz` reports `botProtection: false` until then.

Cookie flags verified live: `HttpOnly`, `SameSite=Lax`, `Path=/`, no `Domain=`
(so it is host-only), `Secure` iff the request came over HTTPS.

## 5. The four bugs that only appeared when everything was run together

Each of these passed its own tests and broke something else. They are recorded here
because they are the argument for running the whole suite rather than the unit you
just wrote.

**a) The smoke scripts were corrupting the search index.**
`products_fts` is an external-content FTS5 table, and migration 0002 attaches an
`AFTER DELETE` trigger that issues the required `'delete'` command with the OLD
values. The cleanup code in three scripts *also* ran
`DELETE FROM products_fts WHERE rowid IN (…)`, which removes the same postings a
second time. The shadow index then fails with `SQLITE_CORRUPT_VTAB` — and because
every wrangler call in those scripts was `2>/dev/null`, the failure was invisible
until an unrelated query died. Manual deletes from the virtual table are gone;
`scripts/lib/d1.sh` now runs FTS5's own `integrity-check` after any purge and
rebuilds (loudly) if it fails, because derived data can always be rebuilt from
`products`.

**b) `smoke-m3.sh` assigned the homepage HTML to `$HOME`.**
`HOME=$(curl -s "$BASE/")` — and `HOME` is exported, so every child process
afterwards inherited a home directory made of HTML. npm resolves its cache and log
directory against `$HOME` and died with
`Log files were not written due to an error writing to the directory: /repo/<!DOCTYPE html>…`.
Every assertion above that line still passed; only the cleanup step, which was the
first thing to shell out to `npx` afterwards, failed. Renamed to `HOME_PAGE`.

**c) Rate limits keyed on a placeholder IP throttled the test battery itself.**
`wrangler dev` and `vite preview` inject `cf-connecting-ip: 127.0.0.1` into *every*
request. Keying a per-IP limit on that puts the whole machine in one bucket, so after
a few suite runs every magic-link request 429'd — and because the suites authenticated
through the same endpoint, they cascaded into ~30 unrelated failures that looked like
broken fixtures. The fix is not a bigger limit: `clientIp()` now returns `null` for
loopback, RFC1918, link-local, unique-local, multicast and unparseable addresses, and
`checkIpLimit()` **skips** the limit rather than sharing a bucket. On a real edge
`cf-connecting-ip` is always the client's public address, so a private one means we
are not behind the edge. Carrier-grade NAT (`100.64.0.0/10`) is deliberately *not*
skipped — it is shared but genuinely public-facing, and a large share of Nigerian
mobile traffic arrives behind it, which is why the limits are sized generously.
`x-forwarded-for` is never trusted: with no proxy in front, a client can forge it to
dodge a limit or to burn a victim's bucket.

**d) The local corpus was test debris, not a seed.**
Purging the fixtures took the database from 100 products to 5 — the "572-product
corpus" earlier search measurements ran against was mostly accumulated smoke-test
rows, and `README.md`'s canonical `/product/leather-handbag-123` had been 404ing.
`database/seed/002-storefront.sql` now creates three vendors, three published stores
in three cities and 33 products (32 published, 1 draft, 2 out of stock) with fixed
all-zero-prefixed ids that a UUIDv7 can never produce, so seeding is idempotent and
can never collide with runtime rows. It seeds no admin: admins come from the
`ADMIN_EMAIL` bootstrap only, so a seed file applied by mistake cannot mint one.

After that, every script cleans up after itself through one shared helper
(`d1_purge_fixtures`, which deletes in foreign-key order — `merchants.owner_user_id`
and `audit_logs.actor_user_id` reference `users` **without** cascade, so a plain user
delete fails and `2>/dev/null` hides it). Two full battery runs now leave the corpus
byte-identical: `users=4 stores=3 products=33 merch=3 fts=33 reports=0 enq=0`.

## 6. Performance

| Measure | Result | AC |
| --- | --- | --- |
| Search, production build, 40 varied queries over ~533 products (the 500-row perf seed plus the demo corpus) | min 15 · median 24 · **p95 29** · max 30 ms | < 150 ms p95 — **met, 5× margin** |
| Raw D1 query behind it | 0–1 ms | — |
| Publish: photo → live, repeat vendor | **64 ms** | — |
| Publish: cold, login → live | **239 ms** | — |
| Public route JS, gzipped | **178–197 KB** | < 200 KB — **met** (budget raised from 150 KB by decision, see below) |
| Images | `loading="lazy"` + `decoding="async"`, three WebP variants, 4-step quality ladder | met |
| Fonts | none — no external font requests at all (`app/root.tsx` `links = () => []`) | met |
| Edge cache | HTML `no-cache`, sitemaps/robots `s-maxage=3600`, media `immutable` | met |

### The bundle budget was raised, and here is the honest reasoning

`bash scripts/measure-bundle.sh` measures what a phone actually downloads per public
route — every `<script src>` and `<link rel="modulepreload">` the SSR HTML references,
gzipped, from the production build:

| Route | Scripts | JS (gz) |
| --- | --- | --- |
| `/` | 29 | 180 KB |
| `/login` | 26 | 194 KB |
| `/search?q=tote` | 31 | 183 KB |
| `/product/:slug` | 35 | 197 KB |
| `/store/:slug` | 33 | 193 KB |
| `/category/:slug` | 28 | 178 KB |
| `/city/:slug` | 29 | 179 KB |

The planned budget was 150 KB. Attribution on `/` says why that was never reachable
without changing the stack: **React + router ≈ 68 KB, MUI ≈ 74 KB, application code
≈ 35 KB.** Roughly 142 KB is fixed vendor cost before this project ships a single
component, so the only route under 150 KB is to stop sending MUI to public routes —
which buys ~60 KB at the price of visual consistency between the storefront and the
dashboard. The product owner chose to keep MUI and raise the budget to **200 KB**
(decision recorded 2026-11-30). The script enforces the new number and exits
non-zero above it, so it is still a regression alarm: the heaviest route has 3 KB of
headroom, which means an accidental dependency still fails the build.

Two things worth saying plainly, because a byte budget invites self-congratulation:

* **Bytes are a proxy.** The audience is mid-range Android on a Nigerian mobile
  network, and what matters to them is how long the page takes to become useful, not
  how large the payload is. That is what `npm run test:e2e:perf` measures — a product
  page under simulated slow 3G (400 ms latency, throttled throughput) with LCP
  recorded from a `PerformanceObserver`.
* **That perf test currently logs its LCP instead of asserting the AC's 2.5 s.** It
  runs only under `E2E_PERF=1`, and there is no CI-measured baseline to set a
  threshold against without risking a flaky build on shared runners. Tightening it is
  an M6 task, and it should be tightened with a number from a real run, not a guess.

## 7. Reproducing all of it

```bash
npm run db:migrate:local && npm run db:seed:local
npm run build

# terminal 1 — dev server (magic-link devLink; production MODE hides it)
npm run dev -- --host 0.0.0.0 --port 5173

# terminal 2 — production build, real secrets from build/server/.dev.vars
TOKEN_SIGNING_KEY=local-preview-signing-key-0123456789 ADMIN_EMAIL=admin@store.test \
  npx vite preview --port 5199 --host 0.0.0.0 --strictPort

bash scripts/smoke-m2.sh            #  60 passed
bash scripts/smoke-m3.sh            #  91 passed
bash scripts/smoke-m4.sh            #  86 passed
bash scripts/smoke-m5.sh            #  76 passed   ← AC1
bash scripts/security-pass.sh       # 139 passed   ← AC3
bash scripts/measure-search.sh      # p95 29 ms
bash scripts/measure-publish.sh     # 64 ms / 239 ms
bash scripts/measure-bundle.sh      # exits 1 — see §6

BACKUP_PASSPHRASE=… bash scripts/backup.sh
BACKUP_PASSPHRASE=… bash scripts/restore-rehearsal.sh   # 15 passed ← AC2

npx vitest run                      # 20 files, 196 tests
npm run typecheck && npm run lint && npm run format:check
```

None of the smoke, security or measurement scripts run in CI: they need two live
servers sharing one local D1, and a CI job that mutates a database cannot be trusted
to clean up after itself. `.github/workflows/ops.yml` does run the backup and the
restore rehearsal nightly, which is the one script in that list that must work
unattended — a backup nobody has restored is a hypothesis.
