# Milestone 6 — Launch: bug bash, account deletion, and what is still missing

Status: **the bug bash is done, the one real gap it found is closed, and the launch
content exists.** What remains needs something this repository cannot produce: a legal
read of four pages, a deployment target, and ten human vendors. Plan reference:
`docs/implementation-plan.md` §12 (M6); item-by-item sign-off in
`docs/launch-checklist.md`; procedures in `docs/runbook.md`.

## 1. The bug bash: README's 15 critical scenarios

`README.md` §"Critical end-to-end test scenarios" lists fifteen journeys. They are
the launch gate, so `scripts/launch-bash.sh` walks all fifteen in README's order
against the production build:

```
bash scripts/launch-bash.sh     →  206 passed, 0 failed, 1 skipped
```

| # | Scenario | Assertions | Notes |
| --- | --- | --- | --- |
| 1 | New merchant registration | 7 | A fresh address becomes a `vendor` with no store; registration alone writes no merchant row |
| 2 | Merchant account verification | 6 | The magic link *is* the verification. Consumed links and tampered tokens sign nobody in; only the SHA-256 hash is stored |
| 3 | Store creation | 6 | New stores publish immediately; a taken slug is refused with `STORE_EXISTS` |
| 4 | Product publication | 9 | Live on the page, in search, in the sitemap and on the storefront; a draft is on none of them |
| 5 | Product editing | 7 | **A rename keeps the slug** — the URL is already printed on packaging and posted in WhatsApp Status |
| 6 | Product archiving | 7 | Draft → gone from every public surface, still visible to the owner; republishing restores the same URL |
| 7 | Unauthorized product modification | 8 | Cross-tenant read, edit, dashboard view and duplicate all 404; mass assignment cannot mint an admin |
| 8 | Customer product discovery | 11 | Search, category, city, JSON-LD price, canonical, OG, indexability of product vs search pages |
| 9 | WhatsApp enquiry initiation | 10 | 302 to `wa.me` with the vendor's number and the product name; counted once, replay not double-counted, forged token 404s, bots not counted |
| 10 | Merchant dashboard analytics | 9 | Vendor sees their own numbers; the rollup is admin-only (404 for a vendor, not 403); re-running attributes nothing twice |
| 11 | Product moderation | 12 | Public report → admin hide → gone everywhere, row kept, report resolved, audit names the listing, and the hide is reversible |
| 12 | Merchant suspension | 11 | Suspension takes the whole store and its products; the vendor can still sign in to see why; reinstating restores both |
| 13 | Subscription entitlement | 5 + SKIP | See below |
| 14 | Account deletion | 22 | **Did not exist. Built for this milestone** — see §2 |
| 15 | Backup restoration | 2 | Delegates to `scripts/restore-rehearsal.sh`, backing up first |
| 16 | Launch content *(beyond README's list)* | 41 | The four policy pages render, are indexable, footer-linked and sitemapped, and — as shipped at M6 — still say they are drafts. *(Since signed off: all four are `approved`, effective 2026-11-30. The 41 assertions are unchanged, because §16 reads each document's declared status and asserts the rendered page agrees rather than asserting a fixed value.)* |
| 17 | Operational visibility *(beyond README's list)* | 10 | `/healthz` leaks no secret names; the admin route names the problems and their fixes; vendor 404, anonymous 401 |

Two scenarios cannot be automated as written, and both are handled rather than
quietly dropped:

* **13 — subscription entitlement enforcement.** v1 has no billing. The storefront
  says "Free during launch", so there is no entitlement to enforce. The section
  asserts the honest v1 behaviour instead: publishing has no plan gate, there is no
  product-count ceiling, no route anywhere answers `402 Payment Required`, and no
  subscription/plan/invoice table exists to enforce. It then reports **SKIP** for the
  scenario itself, because a check that cannot run is not a check that passed. This
  becomes real the day a paid tier does.
* **15 — backup restoration.** Delegated to `scripts/restore-rehearsal.sh` (15
  assertions, `docs/milestone-5.md` §3). The bash **runs `backup.sh` first**: the
  rehearsal restores the newest artifact and compares it against the live schema, so
  rehearsing a backup taken before this script mutated the database would prove
  nothing about tonight's backup. Without `BACKUP_PASSPHRASE` it reports SKIP rather
  than PASS.

The script is not in CI, for the same reason the other smoke scripts are not: it
mutates a database, and a CI job that mutates a database cannot be trusted to clean
up after itself. It cleans up after itself here through the shared
`d1_purge_fixtures` helper, and two consecutive runs leave the corpus byte-identical
at the seeded baseline (`users=4 stores=3 products=33 reports=0 enquiries=0`).

### What the bash found

Four of the fifteen journeys failed on the first run, and every one of them was a
bug in the harness rather than in the product — which is worth recording, because
"the test failed" and "the product is broken" are different claims:

* `/api/v1/auth/me` answers **200 with `user: null`** for an anonymous caller, not
  401. That is deliberate: it lets a client render "sign in" without treating a
  logged-out visitor as an error. The assertions were wrong, not the API.
* Store creation returns **`STORE_EXISTS`**, and stores have **no `category_id`
  column at all** — the API accepts `categoryId` on store creation and ignores it,
  because a store's category is derived from its products. Asserting
  `CATEGORY_NOT_FOUND` there would have been asserting a column that does not exist.
  The category check belongs on products, where the M5 fix put it, and that is where
  the bash now asserts it.
* Enforcement **requires a `reportId`** and 400s without one. A moderation decision
  with no complaint behind it is not auditable, so suspension is always taken *on a
  report* — a shopper reports one listing and an admin escalates that report into a
  store-wide suspension. The bash now asserts the 400 as well as the happy path.
* **A footer link cost 12 KB on every public route.** Linking the policy pages from
  `SiteFooter` made it import `listPolicies()`, which reaches the four documents — so
  the full text of the privacy policy, terms, merchant rules and prohibited-items list
  shipped to every shopper on every page. `/product/:slug` went to 209 KB and
  `/store/:slug` to 206 KB, both over the 200 KB budget set in M5. The fix was
  architectural rather than another re-budget: `policy-types.ts` and `policy-index.ts`
  hold only what a client may see (four paths, four labels, the review banner) while
  `policy.ts` keeps the documents and the checks that read them. Rollup then
  tree-shakes the corpus out of the client build entirely — no client asset contains
  the prose — and every route is back to ≤197 KB. The budget check earned its keep on
  the first change made after it was raised.
* **`grep -q` in a pipeline under `set -o pipefail` is flaky.** `grep -q` exits the
  instant it matches, the writer gets `SIGPIPE`, and `pipefail` reports the whole
  pipeline as failed — so the check passed or failed on timing alone. It passed on
  the first run and failed on the third with no code change in between. Every
  `grep -q` in the script is gone, replaced by the `contains` helper, which takes
  the page as an argument and pipes nothing.

## 2. Account deletion, which did not exist

Scenario 14 was the one genuine functional gap in the fifteen, and it is the kind
that is easy to miss because nothing fails without it: no route 500s, no test goes
red, and the product works fine right up until a vendor asks to leave. For a
marketplace holding email addresses and WhatsApp numbers, that request is a legal
one, not a favour.

`src/modules/account/service.ts` → `deleteVendorAccount()`, reached from a danger
zone on `/dashboard/settings`.

**What it removes:** the vendor's stores, every product in them, every product
image row *and the R2 objects behind them*, their sessions, and any unconsumed magic
link for their address. Public routes 404 immediately, the sitemaps drop the URLs,
search stops matching — no purge or revalidation call, for the same reason a
moderator's hide needs none.

**What it does not remove, and why that is the right answer:**

* **The user row is anonymised, not dropped.** The email becomes
  `deleted-<id>@deleted.invalid` (RFC 2606 reserves `.invalid`, so it can never
  receive mail) and the account is suspended. `audit_logs.actor_user_id` and
  `merchants.owner_user_id` both reference `users.id` **without** ON DELETE CASCADE,
  so dropping the row would either fail on the foreign key or take the moderation
  history with it. If an admin hid a counterfeit listing and then deleted their
  account, the record that they did it must survive — erasure rights ask for the
  personal data to go, not for the marketplace's own records to be destroyed.
* **`enquiries` keep their rows** with `product_id`/`store_id` set NULL. A click
  happened; the analytics record outlives the listing it points at.
* **`reports` keep their `target_id`** with no foreign key at all, so the moderation
  queue still shows the complaint as "(deleted listing)" (`moderation/service.ts`
  already coalesced that case). Evidence that a listing was removed is more useful
  than a hole where it used to be.

**Guards.** Confirmation is the store slug typed by hand — a destructive action that
removes a public catalogue should not be one stray click from firing. **Admins cannot
self-delete**: this deployment bootstraps exactly one admin from `ADMIN_EMAIL`, and
letting that account remove itself would leave nobody able to action a report. The
refusal is checked *before* the confirmation, so an admin is told "admins cannot
self-delete" instead of being told to type a slug they do not have. Deleting is
idempotent, because the most likely second call is a retry after a network failure.
Media deletion is best-effort and counted: an unreachable bucket must not strand the
account deletion, since the database rows are what makes the listings stop being
public, and orphaned objects are recoverable in a way a half-deleted account is not.

Signing in again with the same address creates a **new** account with no store, which
is what a vendor who changed their mind should get.

Eight unit tests cover the pure decision logic (`authoriseDeletion`,
`anonymisedEmail`, `ownedObjectKeys`); the 22 assertions in scenario 14 cover the
behaviour end to end, including that the old session stops authenticating and that
the login page confirms the deletion instead of leaving the person wondering.

## 3. Launch content, and what M6 still needs

### 3.1 The four policy pages — built, and deliberately marked draft

> **Since M6:** the founder delegated the read, and all four were signed off
> (`status: "approved"`, `effectiveDate: "2026-11-30"`). Doing it properly meant
> checking each factual claim against the code, which found seven the software
> contradicts — most importantly three places telling merchants they could see
> the reports filed against them, when the report queue is admin-only by design
> and bug bash §11 asserts a vendor gets 404. Those were corrected before the
> status was flipped. What follows is the M6 record and still describes why the
> pages shipped as drafts.

`/privacy`, `/terms`, `/merchant-rules` and `/prohibited-items` are live, linked from
the footer of every public page, listed in `sitemap-pages.xml`, indexable, and covered
by 33 assertions in the bug bash plus 22 unit tests.

The copy is stored as **data** (`src/modules/content/policies/*.ts`), not JSX, for one
reason: claims that cannot be checked rot into fiction. `validatePolicy` fails the test
run if a page links to a route that does not exist, ships as `approved` with no
effective date, has an empty section, or has a table row that does not match its
header. `tests/unit/policy.test.ts` also asserts the pages say what the software
actually does — SHA-256 hashed tokens, a 30-minute single-use link, one cookie named
`store_session`, the referrer *host* rather than an IP, a 14-day backup window,
anonymisation to `deleted-<id>@deleted.invalid` — and that the prohibited-items
categories line up with the report reasons a moderator can actually pick. That last
check is the one that makes the list enforceable: a shopper filing a report and an
admin acting on it are reading the same document.

The pages are `status: "draft"` and render a "Draft for review" banner. That is not
hedging. The copy describes implemented behaviour accurately, but a privacy policy
makes legal claims and a prohibited-items list decides what gets removed from
someone's livelihood — those words need the founder, and ideally a lawyer, to own
them.

Signing off is two fields per document, and **it requires no test edits** — which was
worth arranging deliberately, because a gate that has to be edited to be passed is a
gate that gets edited without being read:

```ts
// src/modules/content/policies/privacy.ts
status: "approved",
effectiveDate: "2026-12-15",   // ISO; validatePolicy refuses approved without one
```

What the gates check is *consistency*, not the current value. `validatePolicy` refuses
`approved` without an ISO date; the unit test asserts a draft claims no date and an
approved page states one (and that at least one page is still unsigned, so the suite
cannot quietly stop checking anything); and bug bash §16 reads each document's declared
status from source and asserts the rendered page agrees — an approved page must show
`Effective <date>` and no banner, a draft must show the banner and no date. Verified by
flipping `/privacy` to approved: the bash stayed at 206/0 rather than going red (the
check count is the same either way — three per page, whichever branch applies), and
the page rendered `Effective 2026-12-15` with no banner.

Two related decisions worth recording. A **contact address that cannot receive mail is
a defect, not a placeholder**, so `SUPPORT_EMAIL` is audited: `auditConfig` warns while
it is still `hello@store.test`, and `/api/v1/admin/health` reports it. (Since M6 the
default was replaced with a working inbox and the `launch-bash` §17 check was rewritten
to assert the published address *matches* the source default rather than to expect a
placeholder — so the gate now fails if the address regresses, not if it is fixed.) And
`/api/v1/admin/health` now exists at all — `healthz.tsx` had promised it in a comment
since M5 while returning 404, which is exactly the sort of documentation lie a runbook
would have propagated. It is the private half of `/healthz`: same audit, but naming the
problems and printing the command that fixes each, plus the moderation queue counts.

### 3.2 What still needs something this repository cannot produce
* **Deployment** — `wrangler deploy` to a `*.workers.dev` subdomain would unblock
  four things at once: the Cloudflare WAF rate-limiting rule (the real edge control
  behind `docs/milestone-5.md` §4), Turnstile with a real sitekey, HSTS `preload`,
  and Search Console verification. It needs a Cloudflare account with deploy rights.
* **Ten vendors** — the AC's "10 live vendors with ≥5 products each, ≥1 tracked
  WhatsApp enquiry per active store in week 1, median time-to-post < 30 s". That is
  Track V, and it is human work. What the code can offer is already measured:
  `scripts/measure-publish.sh` puts a repeat vendor from photo to published listing
  in **61 ms**, so the median time-to-post will be decided by how fast a person can
  take a photo and type a price, not by this system.
* **The perf AC is logged, not asserted.** `tests/e2e/whatsapp-journey.spec.ts`
  measures product-page LCP under simulated slow 3G (400 ms latency) and prints it,
  but asserts only that a number was recorded — the AC says < 2.5 s. It runs under
  `E2E_PERF=1` only. Turning the log into an assertion needs a baseline from a real
  run, because guessing a threshold on shared CI runners produces a flaky build, and
  a flaky perf test gets ignored faster than no perf test.

## 4. Reproducing

```bash
npm run db:migrate:local && npm run db:seed:local && npm run build

npm run dev -- --host 0.0.0.0 --port 5173          # terminal 1
TOKEN_SIGNING_KEY=local-preview-signing-key-0123456789 ADMIN_EMAIL=admin@store.test \
  npx vite preview --port 5199 --host 0.0.0.0 --strictPort   # terminal 2

BACKUP_PASSPHRASE=… bash scripts/launch-bash.sh     # 206 passed, 1 skipped
npx vitest run                                      # 21 files, 204 tests
```
