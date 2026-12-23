# Ops runbook

Written for the person handling a problem at 2am, including a future me who will
not remember any of this. Every command here has been run against this repository;
where a command depends on a production resource that does not exist yet, it says
so rather than pretending.

Conventions: `store-dev` is the D1 database (Cloudflare, WEUR) and
`store-media-dev` the R2 bucket (`wrangler.toml`); local development mirrors
the D1 under `.wrangler/state`. Production equivalents do not exist yet — see
[First deploy](#first-deploy). Nothing in this runbook should be run against
production data as a "quick check".

## 1. Is it healthy?

```bash
curl -s https://$PUBLIC_URL/healthz | jq          # public, booleans only
```

`ok` / `degraded` / `down`. **`degraded` means the storefront still works** — buyers
can still reach vendors — but something is missing. `down` means D1 is unreachable,
and the process returns 503 so an uptime monitor sees it.

Which secret is missing is not the public's business, so `/healthz` only reports
booleans. An administrator gets the detail:

```bash
curl -s -b cookies.txt https://$PUBLIC_URL/api/v1/admin/health | jq
```

That returns each problem with the exact command that fixes it, plus the moderation
queue (`openReports`, `suspendedStores`, `hiddenProducts`, `publishedProducts`,
`vendors`). A vendor asking for it gets a 404, not a 403 — admin surfaces do not
advertise that they exist.

The hourly uptime probe lives in `.github/workflows/ops.yml` and fails on `down`
**and** on `degraded`, because a marketplace silently unable to email sign-in links
is an outage for every vendor trying to log in. It needs `vars.PUBLIC_URL` set or it
skips.

## 2. Respond to an abuse report

The most common operational task. Reports arrive from the public report link on any
product page — no account needed.

```
/dashboard/reports      the queue, filterable by status
/dashboard/audit        who did what, when, and why
```

Enforcement is **form-action only** — there is no JSON write surface, so nothing here
can be scripted by a vendor's browser. Every action posts to
`/dashboard/reports?index` with four fields:

| Field | Values |
| --- | --- |
| `reportId` | Required. A decision with no complaint behind it is not auditable, so the action 400s without one |
| `targetId` | The product or store id |
| `targetType` | `product` \| `store` |
| `intent` | `product.hide` \| `product.publish` \| `store.suspend` \| `store.reinstate` \| `report.dismiss` |

What each does:

* **Hide a product** — sets `status='hidden'`. It disappears from `/product/:slug`,
  search, its category, its city page, the store page and every sitemap
  **immediately**, with no cache purge, because every public query filters
  `status='published'` on the product *and* its store. The row is kept; the owner
  still sees it in their dashboard.
* **Reinstate** — `product.publish` or `store.reinstate`. The same URL comes back, so
  links already printed on packaging or posted in a WhatsApp Status keep working.
* **Suspend a store** — takes the store page and every product in it offline at once.
  The vendor can still sign in and see why; they just cannot sell.
* **Dismiss** — closes the report with no action.

Every decision writes an audit row in the same `db.batch()` as the status change, so
there is no window where the listing is hidden but nobody can say who hid it. A
deleted listing shows as `(deleted listing)` in the queue rather than blanking the
row.

Duplicate open reports for the same (target, reason) collapse into the first one, so
a coordinated report campaign cannot bury the queue.

## 3. Emergency hide without the UI

If the console is unreachable and a listing must come down now:

```bash
npx wrangler d1 execute store-prod --remote \
  --command "UPDATE products SET status='hidden', updated_at=$(date +%s)000 WHERE id='<product-id>'"
```

Then record it in the audit trail by hand — the UI writes that row for you, and a
hide with no reason attached is the kind of decision a merchant appeals successfully.

**Never** delete from the search index directly:

```bash
-- WRONG, and it corrupts the index: SQLITE_CORRUPT_VTAB
-- DELETE FROM products_fts WHERE rowid = …

-- Right: the index is external-content with an AFTER DELETE trigger
INSERT INTO products_fts(products_fts) VALUES('integrity-check');
INSERT INTO products_fts(products_fts) VALUES('rebuild');
```

Search only ever returns published products in published stores, so hiding a product
removes it from results without touching the index. The `rebuild` is for recovery
after something went wrong, not part of normal moderation.

## 4. Restore the database

Nightly at 03:17 UTC, `.github/workflows/ops.yml` exports D1, encrypts it and
uploads it. Artifacts (`*.sql.gz.enc`) are kept 14 days; manifests and checksums 90
days. The workflow then runs a restore rehearsal against the artifact it just made.

To rehearse locally, exactly as CI would:

```bash
BACKUP_PASSPHRASE=… bash scripts/backup.sh
BACKUP_PASSPHRASE=… bash scripts/restore-rehearsal.sh    # 15 assertions, ~25 s
```

The rehearsal proves: the checksum matches, a flipped byte changes it, a truncated
file and a wrong passphrase both fail, the plaintext size matches the manifest, all
14 tables match row for row, the restored schema matches the `ddl_sha256` fingerprint
the backup recorded, the newest product survived with its fields intact, the search
index rebuilt itself consistently, all 20 indexes are present, and a duplicate-slug
insert is still rejected (i.e. constraints survived).

Every one of those compares the restored copy against **what the backup itself
claims** — the manifest and the decrypted dump — never against the live database.
That matters operationally: `launch-bash.sh` takes a backup mid-run, before its
final fixture purge, so the newest backup and the live database routinely disagree
about row counts. A rehearsal that compared the two reported a perfectly good
backup as broken, and its verdict depended on which script had run before it.

A backup written before `ddl_sha256` existed reports **SKIP** for the schema check
rather than guessing. Take a fresh backup to get the full 15.

To actually restore production:

```bash
BACKUP_PASSPHRASE=… bash scripts/restore-rehearsal.sh   # confirm the artifact is good
# then import into the target database:
gunzip -c backups/<newest>.sql.gz | openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass pass:… \
  > /tmp/restore.sql
npx wrangler d1 execute store-prod --remote --file=/tmp/restore.sql
shred -u /tmp/restore.sql                                # plaintext, on disk, briefly
```

Two things the dump does not contain, by design:

* **The search index.** `products_fts` is derived data; the dump ships the rebuild
  recipe (`migrations/0002_products_fts.sql`) instead of the rows. Run the rebuild
  after importing.
* **`daily_stats` / `stats_cursors`.** Also derived — the rollup reconstructs them
  from the counters. Run `POST /api/v1/admin/analytics/rollup` (admin only) after a
  restore to catch up.

`wrangler d1 export <db>` **fails outright on a database containing an FTS5 virtual
table**, which is why `scripts/backup.sh` enumerates real tables from
`sqlite_master`, exports each with `--table`, and appends the FTS DDL by hand. Do not
"fix" that by removing the loop.

Per-table dumps omit indexes, so restoring them in the wrong order loses every UNIQUE
constraint and every query plan. `scripts/lib/d1.sh` and `scripts/lib/index-ddl.py`
topologically sort parents-first because D1 enforces foreign keys and
`PRAGMA foreign_keys=OFF` does not survive between statements.

## 5. Rotate a secret

```bash
npx wrangler secret put TOKEN_SIGNING_KEY
```

What each rotation costs:

| Secret | Consequence of rotating |
| --- | --- |
| `TOKEN_SIGNING_KEY` | **Every tracked WhatsApp link already in the wild stops working** — a signed `/go/whatsapp/:token` from the old key 404s as `INVALID_LINK`. Product pages keep working and fall back to untracked `wa.me` links, so clicks still reach vendors; only attribution is lost. Rotate knowing that, and prefer rotating at a quiet hour |
| `GMAIL_SMTP_USER/PASS/FROM` | Nothing breaks if the new values are right. If they are wrong, **no vendor can sign in at all** — there are no passwords. Test with a real link immediately |
| `TURNSTILE_SITE_KEY/SECRET_KEY` | Nothing breaks: bot protection **fails open** when the secret is missing or the challenge cannot be verified. That is deliberate — a Turnstile outage must not stop abuse reports |
| `BACKUP_PASSPHRASE` | Old artifacts become undecryptable. Keep the previous passphrase until the last artifact made with it expires (14 days), and record both |
| `SUPPORT_EMAIL` | Changes the address printed on the four policy pages. The default in `src/lib/brand.ts` is now a working inbox; `auditConfig` only warns if it is reverted to a reserved-TLD placeholder (`*.test`, `example.*`, `*.invalid`) — a privacy policy that points at a dead inbox is a defect |
| `ADMIN_EMAIL` | **Ignored entirely in production.** It promotes a first sign-in to admin in dev/CI only; an env var may never mint an admin in production |

A missing signing key degrades the storefront rather than killing it, and logs loudly
(`SIGNING_KEY_MISSING`). That decision is why `getSigningKey` stays strict and the
catch lives in `mintTrackedLink`: a missing secret should cost analytics, not pages.

## 6. Rate limits and throttling

Limits are in `src/modules/security/rate-limit.ts`, applied in `workers/app.ts`:

| Limit | Value |
| --- | --- |
| Magic links per email | 3 / hour |
| Magic links per IP | 60 / hour |
| Uploads per user | 60 / minute |
| Reports per IP | 20 / hour |

They are **in-memory per isolate**: a deploy, an isolate eviction or a cold start in
another colo resets them. That is why the Cloudflare WAF rate-limiting rule is the
real edge control and these are the second line — see
[First deploy](#first-deploy).

A rate-limit key must come from an unforgeable source. The limiter uses
`cf-connecting-ip` and **ignores any address that is not public** (`isPublicIp()`),
because local `wrangler dev` and `vite preview` inject `127.0.0.1` into every request;
keying on that put the whole test battery in one bucket and throttled it. It never
reads `x-forwarded-for`, which a client can forge. CGNAT space (`100.64.0.0/10`) is
still treated as public and limited.

Symptom: a report form redirecting to `?error=slow-down`, or a 429 on upload. That is
the limiter working, not a bug. It is not a ban — it expires within the hour.

## 7. A vendor cannot sign in

In order:

1. **Did the email arrive?** In dev the link is printed to the console (`devLink` in
   the response) and is *not* emailed; outside dev `devLink` is omitted entirely and
   `GMAIL_SMTP_*` must be set. Check `/api/v1/admin/health` for the SMTP issue.
2. **Are they throttled?** 3 links per email per hour. A vendor refreshing the login
   page hits this fast. It expires; do not "fix" it by raising the limit.
3. **Did the link expire?** 30 minutes, single use. A second visit to the same link
   does nothing — replaying a consumed link signs nobody in.
4. **Is the address allowlisted?** `isEmailAllowed()` currently returns `true` for
   everyone. If a launch allowlist is ever added, it is in
   `src/modules/auth/guards.ts`.
5. Tokens are stored only as SHA-256 hashes, so **the link cannot be recovered from
   the database**. Send a fresh one.

Sessions last 30 days in a `store_session` cookie (HttpOnly, SameSite=Lax, `Secure`
over HTTPS, no `Domain=`). The server stores the hash and can revoke it; logging out
and deleting an account both do.

## 8. Images look wrong

Uploads go to R2 under `products/<uuidv7>` and are written as three variants —
`-thumb` (320w), `-medium` (800w), `-large` (1400w) — through a four-step quality
ladder (`0.82, 0.7, 0.58, 0.46`) until each fits its budget (medium ≤ 80 KB, large
≤ 400 KB). Upload cap is 2 MB; `scope=logos` is the only other accepted scope.

**The extension is not always `.webp`.** WebP is what the browser-side pipeline asks
`canvas.toBlob()` for, but a browser that cannot encode WebP does not fail — the spec
says it silently returns PNG. Safari, and every browser on iOS because they are all
WebKit, cannot encode WebP. Those uploads are re-encoded as JPEG, so the base key is
`products/<uuid>.jpg` and the three objects are `-thumb.jpg`, `-medium.jpg`,
`-large.jpg`. The extension rides on the base key stored in
`product_images.r2_key`, which is why variant URLs are built with `variantUrl()` from
`src/modules/products/images.ts` and never by appending `.webp` by hand. Keys written
before this existed carry no extension and still resolve to WebP.

If a vendor reports an upload failing with 415: the message names the format the
variant arrived as. HEIC/HEIF (an iPhone camera original that no browser decoded) is
the one case worth a reply — tell them to set Camera → Formats → **Most Compatible**.

Two iPhone rules that are easy to undo by accident:

- **The picker's `accept` is a conversion switch, not just a filter.** WebKit only
  transcodes an iOS photo-library pick when `accept` *restricts* the image types
  (WebKit bug 267277, March 2024); a bare `image/*` hands over the original HEIC.
  So the list is concrete types plus extensions, and it must:
  - **never include `image/heic`/`.heif`** — naming HEIC is read as "original is
    fine" and stops transcoding for *every* pick, including JPEGs; Chrome and
    Firefox on other platforms have no HEVC decoder, so those uploads die;
  - **not be a bare `image/*`** — that is the unrestricted case above.

  `src/ui/components/accept.ts` holds the list and the reasoning; unit tests fail
  if either rule is broken. (iOS transcodes a Photos pick to JPEG natively, and
  camera capture always produces `image.jpg`.)
- **A HEIC that no browser can decode is decoded by our own wasm build.** On
  iOS 16 (no WebKit HEIC decoder) and in any Chromium/Firefox, the pipeline falls
  back to the bundled `libheif` (`src/ui/heic-decoder.ts`) — a separate chunk
  fetched only when needed, and the reason `script-src` carries
  `'wasm-unsafe-eval'`. If HEIC uploads fail while everything else works, check
  that `libheif-bundle-*.js` loads and that the CSP still has that keyword.
  Licence obligations (LGPL-3.0) are in `docs/image-pipeline.md`.
- **Orientation is baked in by the pipeline.** A portrait photo is stored as
  landscape pixels plus an EXIF tag, and a canvas re-encode drops the tag. The
  pipeline reads tag 0x0112 (`src/ui/exif-orientation.ts`), rotates once — and
  skips the rotation when the decoded dimensions show the browser already applied
  it. Symptoms of a regression: portrait photos appear sideways on the storefront,
  or (the double-rotation bug) sideways *and* taller than they should be.

Served through `/media/*`, which sets `immutable` cache headers. A 404 there means the
object is missing, not that the route is broken: check the three variant keys, because
a partial upload leaves a product referencing an object that was never written.

## 9. Search is missing a product

Search is FTS5 over an external-content index with insert/update/delete triggers.
Only product-owned text is indexed — never the store name or category — and only
published products in published stores are returned.

```bash
npx wrangler d1 execute store-dev --local --json \
  --command "SELECT COUNT(*) n FROM products_fts"
npx wrangler d1 execute store-dev --local \
  --command "INSERT INTO products_fts(products_fts) VALUES('integrity-check')"
```

If a published product is missing from results: confirm its store is `published`
(a suspended store hides everything in it), then check the index count against
`SELECT COUNT(*) FROM products`. If they disagree, rebuild (§3).

Never build a `LIKE` pattern from unbounded user text: D1 rejects patterns over ~50
characters (prefix) or ~60 (substring) with "LIKE or GLOB pattern too complex".
`slugPrefixRange()` + `instr()` exist for exactly this.

Performance is measured, not guessed:

```bash
bash scripts/measure-search.sh      # 40 varied queries; AC is p95 < 150 ms
```

Last measured: median 24 ms, **p95 29 ms** over ~533 products.

## 10. Analytics look wrong

The rollup attributes counter movement to a UTC day using a cursor, and is idempotent:
running it twice attributes nothing twice. It is scheduled daily at 00:17 UTC
(`[triggers] crons` in `wrangler.toml`, handled by `scheduled()` in `workers/app.ts`).

The Cloudflare vite plugin **does not dispatch `scheduled` events locally**, so to
test the job, call the endpoint:

```bash
curl -s -X POST -b admin-cookies.txt https://$PUBLIC_URL/api/v1/admin/analytics/rollup | jq
```

A vendor calling it gets a 404; an anonymous caller gets a 401.

Note that views are counted by page render, so **a script that views a page changes
the number it is asserting** — never assert `view_count = 0` in a test that just
loaded the page.

## 11. Delete a vendor's account (data subject request)

The vendor does it themselves at `/dashboard/settings` → "Delete your account", typing
their store slug to confirm. If they ask us to do it, use the same screen while signed
in as them, or write the equivalent by hand — do **not** delete the `users` row:
`merchants.owner_user_id` and `audit_logs.actor_user_id` reference it with no cascade,
so the delete fails on a foreign key, and forcing it would destroy the moderation
history that says who hid what.

`deleteVendorAccount()` (`src/modules/account/service.ts`) is the supported path. It
deletes media first (best-effort, counted, logged), then in one `db.batch()`: product
images → products (cascading `daily_stats`/`stats_cursors`) → stores (enquiries and
reports get their references set NULL) → merchants → sessions → unconsumed magic links
→ and finally anonymises the user row to `deleted-<id>@deleted.invalid` with
`status='suspended'`. It is idempotent, and it refuses administrators — this
deployment bootstraps exactly one admin, and an account that can delete itself leaves
nobody able to action a report.

For a data-export request there is no button yet: produce it by hand from D1 and send
it within 30 days, as the privacy policy promises.

## 12. Test fixtures leaked into a database

Local only. `scripts/lib/d1.sh` provides one purge helper used by every suite:

```bash
source scripts/lib/d1.sh
d1_purge_fixtures store-dev local "m6-%" "m6-%" /tmp/purge.json
```

It deletes in foreign-key order with SET-NULL children first (enquiries → reports →
products → stores → merchants → audit_logs → sessions → magic_links → users), reports
what it left behind (`orphan_merchants`, `orphan_stores`, `dangling_report_targets`),
and ends with an FTS integrity check and rebuild.

Three traps it encodes, all learned the hard way:

* `DELETE FROM users` alone fails on a foreign key — see §11.
* `reports.target_id` has **no** foreign key, so reports must go before products, and
  a "0 dangling targets" assertion can never pass.
* `DELETE … WHERE product_id NOT IN (SELECT …)` can never match when the column is
  NULL, so it silently leaves rows behind.

Suites must prove they left nothing behind, and must **never assign to an exported env
var name**: `smoke-m3.sh` once did `HOME=$(curl …)` and every later `npx` in the run
broke.

The seeded corpus is `admin@store.test` (env-bootstrapped) plus three vendors
(`vendor@example.com`, `chidi@chidielectronics.test`, `bisi@auntybisi.test`), three
published stores (`mary-fashion`, `chidi-electronics`, `aunty-bisi-groceries`) and 33
products (32 published, 1 draft, 2 out of stock). `003-market-sections.sql` adds two
more vendors (`emeka@emekaautos.test`, `tunde@tundefixit.test`), two stores
(`emeka-autos-homes` in Lagos, `tunde-fix-it` in Ibadan) and ten published listings
across the non-goods kinds — vehicles, property, services and jobs — including one
sold vehicle, one taken flat, one filled job and one ₦0 negotiable service, so every
kind-specific label, CTA and JSON-LD shape is exercised. Two consecutive full runs of
every suite leave it byte-identical.

## 13. Running the gates

```bash
npm run typecheck && npm run lint && npm run format:check && npm run build
npx vitest run                                  # unit: 22 files
bash scripts/launch-bash.sh                     # 206 assertions, README's 15 scenarios
for s in smoke-m2 smoke-m3 smoke-m4 smoke-m5 security-pass; do bash scripts/$s.sh; done
bash scripts/measure-bundle.sh                  # < 200 KB gz per public route
bash scripts/measure-search.sh                  # p95 < 150 ms
bash scripts/measure-publish.sh                 # time-to-post
```

The smoke scripts are **not** in CI: they mutate a database, and a CI job that mutates
a database cannot be trusted to clean up after itself. Playwright specs run in CI.

Two habits that make these trustworthy: authenticate against the **dev** server
(magic-link `devLink` only exists outside production MODE) while asserting against the
**production build** — they share the local D1; and restart a preview server after
adding route files, because a server started before they existed does not discover
them.

## 14. Places: cities, states and the vendor who typed "PH"

Store locations are canonical rows, not free text. `countries`, `states`,
`cities` (with `slug`, a normalised `key`, and `metro_id` linking an area such
as Lekki to its city, Lagos) and `city_aliases` ("PH", "Portharcourt",
"Oshogbo"…) are seeded from `database/seed/004-locations.sql`; a store carries
`city_id`/`state_id` next to the text it shows. The data comes from the
[Countries States Cities Database](https://github.com/dr5hn/countries-states-cities-database)
(ODbL 1.0 — the attribution in the site footer is a licence condition, keep it),
pinned to one commit in `scripts/locations/build.mjs`, plus a curated Nigerian
layer in `scripts/locations/aliases.json`: aliases, metro links, and the areas
people actually trade from (Ajah, Gbagada, Wuse 2, Rumuola…) that the dataset
lacks.

**A vendor's city shows the wrong spelling, or two spellings of one place both
have a city page.** Add the spelling under `aliases` (or `extraAliases` for a
curated area) in `aliases.json`, then:

```bash
npm run locations:build                         # regenerates seed 004 + countries.generated.ts
npm run db:seed:locations:local                 # local D1; upserts, re-runnable
npx wrangler d1 execute store-prod --remote --file=database/seed/004-locations.sql
# Turso: run the approved production seed step (or seed-locations
# with an operator-managed config for the verified target).
```

The seed ends with the store backfill, so stores whose text now matches get
their `city_id` on the same run. To re-run only the backfill (after fixing a
row by hand, say): `database/maintenance/backfill-store-locations.sql`.

**Which typed cities are still unmatched?** `listUnresolvedCities` in
`src/modules/locations/service.ts`, or directly:

```sql
SELECT country, city, state, count(*) AS stores FROM stores
WHERE city_id IS NULL AND city IS NOT NULL AND trim(city) <> ''
GROUP BY 1, lower(city), 3 ORDER BY stores DESC;
```

Each row is either a new alias, a new `extra` area (give it the metro it
belongs to and coordinates), or a vendor who typed their street into the city
box — fix the store with `PATCH /api/v1/stores/:id {"cityId": …}` or an UPDATE.

**A market outside Nigeria opens.** The committed seed carries every country
and state but only Nigerian cities. `npm run locations:build -- --world` writes
`database/seed/locations/<CC>.sql` (git-ignored, ~18 MB for all 222 countries that publish cities);
load the countries you need: `wrangler d1 execute … --file=database/seed/locations/GH.sql`
or `scripts/turso.mjs seed-locations GH KE`. Until then vendors there keep free
text with a recognised state, and `/city/<slug>` pages come from whatever they
typed — slugs for non-Nigerian cities end in the country code (`accra-gh`).

**Updating the dataset itself.** Change the pinned `SOURCE_SHA` in
`scripts/locations/build.mjs`, delete `.cache/locations/`, rebuild, and read the
diff of `004-locations.sql`: ids are stable across releases, so a diff should be
additions and renamed rows, never a renumbering. The unit test
`tests/unit/locations.test.ts` checks the key function, the alias layer and the
store backfill against the generated seed.

## First deploy on Cloudflare (optional alternative)

The canonical domain uses [Vercel production](#vercel-production-bizznameng).
`wrangler.toml` now carries the real `store-dev` D1 id, and the Worker is live
as `store-mvp` (D1 `store-dev`, R2 `store-media-dev`,
`store-mvp.ceang.workers.dev`) — a staging target, not production. The legacy
`store` dashboard-template worker and its red "Workers Builds: store" check
were retired: the worker was deleted on 2026-12-17 and its Workers Builds
configuration and GitHub triggers were removed on 2026-12-21 (the D1/R2 are
kept). Do not run the steps below
unless an operator has approved a separate Cloudflare production target and
reviewed its bindings, data, routes and scheduler.

1. `npx wrangler d1 create store-prod` → put the real id in `wrangler.toml`; create
   the R2 bucket (`store-media-prod`) and update its binding.
2. `npx wrangler d1 migrations apply store-prod --remote` — every migration in
   `migrations/` (0000–0010), in order. `migrations/0002_products_fts.sql` is hand-written and absent from
   `meta/`; drizzle-kit cannot model FTS5 virtual tables or triggers, so
   `npm run db:generate` must never be allowed to renumber or regenerate it.
3. Seed the **reference data only**: `database/seed/001-categories.sql` (48 categories
   in six groups) and `database/seed/004-locations.sql` (countries, states, Nigerian
   places and aliases — §14). Both upsert, so re-running them ships new rows.
   `002-storefront.sql` and `003-market-sections.sql` are demo data — five fake
   vendors and 43 listings — and must not reach production.
4. `wrangler secret put` for `TOKEN_SIGNING_KEY` (32+ random characters),
   `GMAIL_SMTP_USER/PASS/FROM`, `TURNSTILE_SITE_KEY/SECRET_KEY`; `wrangler vars put
   SUPPORT_EMAIL` with a real inbox. Do **not** set `ADMIN_EMAIL` in production — it is
   ignored there by design; create the first admin deliberately.
5. Turn on the WAF rate-limiting rule for `/api/v1/auth/magic-link`,
   `/api/v1/media/*` and `/report/*`. The in-process limiter is per isolate (§6) and is
   the second line, not the first.
6. Force HTTPS, enable HSTS (add `preload` only once the domain is committed), and set
   `vars.PUBLIC_URL` so the uptime workflow runs.
7. `npm run deploy`, then `curl -s https://$PUBLIC_URL/healthz | jq` and
   `/api/v1/admin/health` as the new admin. Confirm `status: ok` with no warnings, then
   submit `sitemap.xml` to Search Console.

Then: `docs/launch-checklist.md`.

## Vercel production (bizz.name.ng)

`bizz.name.ng` runs the Vercel build (`npm run build:vercel`) with a Turso
database behind the D1 shim. **The database is Turso, not Cloudflare D1**;
`wrangler d1 … --remote` is never part of this path, and a merge that lands
before its migration takes the site down with a 503 on every page. The full
picture — why `env.DB` looks like D1, which command targets which database, and
the four failure modes — is in [`production-database.md`](./production-database.md).

Checklist, in order:

1. **Database.** Set the intended Turso `libsql://…` URL and auth token in
   the Vercel project's **Production** environment only. Complete the
   [Turso/R2 drill](./turso-recovery.md) first. Before promoting, apply the
   candidate revision's `npm run db:migrate:turso` and `npm run db:seed:turso`
   against the verified target through the approved migration workflow or
   operator secret manager. The production request runtime is read-only for
   bootstrap: a missing migration receipt yields 503 rather than automatic DDL.
   `npm run db:status:turso` gives table/seed status without changing it.
   If using the manual migration workflow, protect the GitHub `production`
   environment and scope its credentials to that environment.
   Production's `categories` predate this repository: ids `…06`–`…09` hold
   `arts-crafts-gifts`, `sports-fitness`, `books-educational` and
   `office-supplies`, four Shop categories the seed does not know and leaves
   alone (the seed's own rows that wanted those ids live under random ids
   there). Merge or retire them by hand if the taxonomy should match the seed
   exactly — re-point their products first (`UPDATE products SET category_id`).
2. **Publish.** In the Vercel project's **Settings → Environments → Production →
   Branch Tracking**, select `main` and enable **Auto-assign Custom Production
   Domains**. Then merge the checked release into `main`. Non-`main` pushes
   do not trigger Vercel Git deployments. Build a fresh production deployment
   from the checked commit rather than promoting any previous staged build.
   Changes to Production env vars take effect on the next deployment.
3. **Verify.** `curl -s https://bizz.name.ng/healthz | jq` — `checks.database`
   must stay `true` — then create a product on the site and reload after a
   minute: it must still be there (that is the whole point of Turso).
4. **Images.** Set all four persistent `R2_*` values before launch. Missing
   credentials make production uploads fail rather than accepting data into an
   ephemeral filesystem. `/healthz` → `checks.mediaPersistent` must be `true`;
   verify a media read on the live storefront and test upload and recovery locally.
5. **Secrets.** `TOKEN_SIGNING_KEY`, `GMAIL_SMTP_*`, `TURNSTILE_*`,
   `SUPPORT_EMAIL` — same names as the Worker. The first admin is made with
   SQL against Turso: `UPDATE users SET role = 'admin' WHERE email = '…'`.
6. **Android app.** The app talks to this deployment over
   `/api/v1/mobile/*`; see `docs/android-app.md`.

## The 12-hour dropshipping sync (GitHub Actions)

**Paused — no dropshipping for now.** The 12-hour schedule is intentionally
switched off (the `schedule:` trigger in `.github/workflows/dropship-sync.yml`
is commented out), so nothing imports from afkit.ng on its own. The code, the
day-window token, the admin on-ramp and the manual run are all still in place;
this is a pause, not a removal. To resume, re-add the schedule trigger and the
next 00:00/12:00 UTC run picks up. A manual run at any time: Actions →
**Dropshipping Sync (Afkit -> Cyber Elias)** → Run workflow.

`.github/workflows/dropship-sync.yml` calls `POST /api/v1/admin/cron/dropship-sync`.

**No Turso credentials go on the GitHub side.** The workflow presents a
day-window HMAC token derived from `TOKEN_SIGNING_KEY` (the value the Vercel
project already has), the deployment verifies it, and the deployment — which
already holds `TURSO_DATABASE_URL`/`TURSO_AUTH_TOKEN` — does the work. A leaked
token expires within a day, and rotating the signing key invalidates every old
one. `npm run build` does not need it; `tests/unit/sync-token.test.ts` pins the
acceptance window.

### One-time setup

1. Vercel → Project → Settings → Environment Variables → copy the value of
   `TOKEN_SIGNING_KEY` (sensitive variables are write-only in the UI, so if you
   no longer have it, set a fresh value in Vercel and redeploy first).
2. GitHub → repo → Settings → Secrets and variables → Actions → **New
   repository secret** → name `TOKEN_SIGNING_KEY`, paste the same value.
3. Optional: add `vars.PUBLIC_URL` (e.g. `https://bizz.name.ng`) to override
   the default base URL the job calls.
4. Run it once by hand: Actions → **Dropshipping Sync (Afkit -> Cyber Elias)** →
   Run workflow. A green run prints `N products synced.`

The job also still understands the older direct path: set
`TURSO_DATABASE_URL` + `TURSO_AUTH_TOKEN` instead and it will talk to libSQL
itself. Prefer the signing-key path — it keeps the database token out of GitHub.

### Why not the Turso CLI?

Every alternative that copies the database URL/token into GitHub needs a human
to paste a production credential into a repository setting, and a workflow
cannot create its own repository secrets, so that paste is unavoidable there.
The signing key is the one secret that already exists on both sides, which is
why it is the one this uses.
