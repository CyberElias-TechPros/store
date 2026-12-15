# Production-readiness gaps — what was missing, what shipped, what is next

Written 2026-12-14, in response to the Rich Results report on six live listings and a
request to close every functional gap between the current app and a production-ready
marketplace. It is written to be checked, not trusted: each "shipped" line names the
file and the test, and each "next" line names the user story it serves and the
acceptance check that would prove it.

This is not a claim that the product is finished. It is a claim about a specific
set of gaps, an ordered plan for the rest, and an honest boundary around the two
categories of work that must not be automated: inventing facts, and holding money.

---

## 1. The report that started this

Six listings, five warnings, all optional:

```
Missing field "hasMerchantReturnPolicy" (in "offers")
Missing field "shippingDetails" (in "offers")
Missing field "aggregateRating"
Missing field "review"
No global identifier provided (e.g., gtin, brand)
```

Four of the five were real gaps in the platform, not gaps in the listing. The
distinction matters, because two of them must never be "fixed" by defaulting a
value:

| Warning | Root cause | Fix shipped | What is deliberately still absent |
| --- | --- | --- | --- |
| `aggregateRating`, `review` | The review system existed but only `aggregateRating` was emitted; no review nodes at all | `listing-jsonld.ts` → `reviewNodes()`; product route passes published reviews | Nothing: no review, no markup |
| no global identifier | Brand was only read from a text attribute; no barcode support; no way for an own-brand seller to say so | `product-identity.ts` (validated GTIN-8/12/13/14, own-brand declaration), two new goods fields, wired into JSON-LD | Nothing invented: a shop name is a brand only when the seller says it is |
| `shippingDetails`, `hasMerchantReturnPolicy` | The fields existed in the markup but no seller had declared terms, and nothing told them why it mattered | `merchant-readiness.ts`, `/dashboard/readiness`, `GET /api/v1/merchant/readiness` | The values themselves — a ₦0 rate or an invented return window is a false promise |

The last row is the point of the whole design: a warning that describes an
unanswered question must stay until a human answers it, so the work is to make the
question visible where the seller already is, not to silence the report.

---

## 2. What shipped in this pass

### 2.1 Product identity — real, validated, optional

- `src/modules/seo/product-identity.ts`: GS1 check-digit validation for GTIN-8/12/13/14,
  brand normalisation, and the own-brand rule.
- `src/modules/listings/kinds.ts`: two goods fields — **Barcode number** and
  **Is this your own brand?** — collected from the seller, kept out of the
  buyer-facing detail list (`private: true`), published only as structured data.
- `tests/unit/product-identity.test.ts` — 14 cases, including a mistyped digit and
  a control-character paste.

### 2.2 Published reviews in structured data

- `listing-jsonld.ts` emits up to five `Review` nodes: the buyer's own name, the
  date they wrote it, their stars, their words, and the page URL.
- Reviews with no date, an impossible rating or a blank author are skipped, never
  repaired with today's date.
- `tests/unit/product-structured-data.test.ts` pins presence and absence.

### 2.3 The warning list, where the seller works

- `src/modules/seo/merchant-readiness.ts` turns each warning into a task with a
  severity, a reason and a link. Score 100 means "every question answered", not
  "we filled it in".
- `/dashboard/readiness` (new seller page, in the dashboard nav) shows the
  catalogue score, the three most common gaps, and a per-listing table.
- `GET /api/v1/merchant/readiness` returns the same report as JSON so the Android
  app can show it without a second implementation.
- `src/modules/auth/session.ts` now selects the declared delivery and return
  columns, so the report and the product page read one truth.
- `tests/unit/merchant-readiness.test.ts` — 13 cases, including "pickup only is
  still not a delivery price" and "`0` means free, `null` means unasked".

### 2.4 The skill library and the AI register

- Twelve packs, 120 verified repository citations, a self-audit endpoint, a public
  `/skills.json`, and the listing-draft prompt composed from the pack rather than
  from a template string. See `docs/ai-skills.md`.

### 2.5 Verification

```bash
npm run typecheck && npm run lint && npm run format:check
npx vitest run                 # 865 tests, 91 files
npm run build && npm run check:bundle   # 148 chunks, 510 KB gzip, budget 565 KB
```

No migration was needed: the new attributes live in the existing
`attributes_json`, and the delivery/return columns already existed. That is
deliberate — a migration for a warning would have been a worse trade than using
the shape the schema already had.

---

## 3. What is still missing, in the order it should be done

Each item is a user story with a business rule and an acceptance check. The free
path is named because the product's launch constraint is that everything below is
implementable at zero recurring cost.

### P0 — close the loop on the warnings (small, high value)

**P0.1 Ask, don't nag.** *As a seller, I see the delivery and returns questions
once, with the buyer benefit, not on every screen.* — **shipped.**
Rule: the card appears only while a published catalogue has an open question, and
a dismissal quiets it for seven days. Check: `readiness-nudge.ts` tests cover
"complete catalogue never asks", "nothing published never asks", "dismissed store
is quiet for this browser and only for that store", and the cookie round-trip.
The dismissal is a cookie, not a column: it is a UI preference, not a fact about
the shop, and it must not follow a seller to a second device.
**P0.2 Publish reviews on the store page too.** *As a buyer, I see the shop's rating
where I decide whether to message.* Rule: store-level `AggregateRating` only from
published product reviews; hidden count visible. Check: `store.$slug` JSON-LD plus a
test that an unpublished review cannot move it. (`storeRatingSummary` exists.)
**P0.3 Review invitations that are honest.** *As a buyer who opened a chat, I can
review without hunting.* — **shipped as `/enquiries`.**
Rule: the invitation exists only where an enquiry row exists, never asks for five
stars, and is one per product per browser. Check: the page rebuilds the trail from
the same signed cookie the review form uses, marks a product "Reviewed" once a
review exists, and drops listings that are no longer published. No email is sent
for this — the buyer's own trail is the invitation.

### P1 — the journeys the app is for

**P1.1 Seller "Improve my listing" parity on Android.** *As a seller on a phone, I can
get the same draft the web gives me.* — **server half shipped.**
Rule: same job contract, review before apply, no provider key in the app, and a
draft written against an older row is refused rather than applied. Check: the draft
response now carries `generatedFor.updatedAt`; `PATCH /api/v1/products/:id` accepts
`expectedUpdatedAt` and answers `409 STALE_PRODUCT` when the row has moved
(`draft-guard.ts` tests). Remaining: the Android screen that shows the diff.
**P1.2 Saved searches and restock alerts.** *As a buyer, I hear when the thing I
wanted returns.* — **restock alerts shipped; saved searches stay out on purpose.**
Rule: email or push only; one alert per listing; unsubscribe in one tap. Check: no SMS
path exists; `watch` module writes and reads one row per subscriber per listing. A
saved *search* alert would need an identity to wake up, and Bizz deliberately has no
buyer accounts — the honest version is a "notify me about this search" link that
re-runs the query daily against a signed cookie, which is a feature with a privacy
cost, not a backlog item to squeeze in.
**P1.3 Request board → seller inbox handoff.** *As a buyer who cannot find something, I
post what I need and a seller answers.* Rule: no contact details exchanged until the
seller replies; requests expire; moderation on the text. Check: `requests` routes'
ownership + expiry tests. (Module exists; the AI drafting of a request is the gap.)
**P1.4 Price and stock truth across surfaces.** *As a buyer, the price in the chat
message equals the price on the page equals the price in the app.* — **covered by
the `pricing-and-promotions` and `mobile-parity` packs plus the existing variant and
enquiry-message suites.**
Rule: one formatter (`formatListingPrice`), one variant resolver, and a null stock
quantity that means "not counted" rather than zero. Check: the app and the page
render the same `priceLabel` from the same fixture; a compare-at price below the
selling price is refused instead of shown as a discount.

### P2 — operations and trust at scale

**P2.1 A moderation queue with volume controls.** *As an admin, I can clear a day's
reports in one pass with reasons.* — **shipped, deliberately narrow.**
Rule: every action writes an audit row and an appeal route. Check: `moderation/bulk.ts`
tests — only dismissal can be bulk (hiding a listing or suspending a shop stays one at
a time), a reason of at least ten characters is required and copied to every audit row,
already-closed reports are skipped and counted rather than re-stamped, duplicate
checkbox submissions are deduped, and a batch over fifty is refused instead of
truncated. The console shows a checkbox per row attached to one page-level form by
`form=`, so it still works with JavaScript off.
**P2.2 Duplicate and placeholder sweep.** *As an operator, I get a weekly batch of
catalogue problems.* — **shipped as `GET /api/v1/admin/catalogue-sweep`.**
Rule: propose only, never bulk-write. Check: `catalogue-sweep.ts` tests — every entry
carries evidence, every entry requires confirmation, a clean listing is absent from
the batch, two listings sharing a photo are proposed for merge, and a placeholder
title ("Available in different sizes") is asked about rather than rewritten.
**P2.3 Data-subject request runbook automation.** *As the operator, an access or
deletion request has a checklist and a deadline.* — **access shipped as
`GET /api/v1/account/export`; deletion already automated.**
Rule: the export is self-service, signed-in, and contains every table the policy
names; live links (chat, receipt, booking tokens) are removed because they unlock a
page rather than describe a person. Check: `export.ts` manifest test plus a redaction
test; the response states what it *cannot* include (cookie trail, aggregate counters)
instead of implying completeness.
**P2.4 Search-zero report.** *As the operator, I know what buyers typed and did not
find.* — **shipped.**
Rule: aggregate only, no identity, 30-day retention. Check: migration `0023` creates
`search_queries` with a term, a UTC day and a result count — no user, session, IP,
cookie or filter — and `tests/unit/search-log.test.ts` asserts the column list and the
statement text cannot acquire one. Only first-page searches of two characters or more
are written, through `waitUntil` so logging can never slow or break the results page,
and the daily scheduled job deletes anything older than thirty days. Operators read it
at `/dashboard/search-gaps` (7- or 30-day window) or `GET /api/v1/admin/search-zero`.

### Not doing, on purpose

Cart, checkout, escrow, wallet, commission, delivery fleet, Bizz-underwritten
credit, SMS, and any fabricating of ratings, shipping rates, return windows,
brands or GTINs. These are product fences in `AGENTS.md` §4, not backlog items.

---

## 4. Why "everything" cannot be one pull request

The request behind this page was to implement every missing process across every
user story and business rule. That is not a bounded change; it is the rest of the
product's life. What *can* be done in one pass, and was, is the part where the
platform was actively losing something measurable: search rich results were
reporting five gaps, two of which were platform bugs, and the AI surface had no
written limits or register. Both are now closed with code, tests and documentation.

What remains is enumerated above with an owner-shaped story, a rule, a check and a
free path, so the next pass is a plan rather than a discovery exercise. The
sequencing rule is the one in `docs/codebase-review.md`: fix what loses money or
trust today, then what converts, then what scales.

---

## 5. Where to look

| Concern | File |
| --- | --- |
| Structured data | `src/modules/seo/listing-jsonld.ts` |
| Brand / GTIN rules | `src/modules/seo/product-identity.ts` |
| Warnings as tasks | `src/modules/seo/merchant-readiness.ts`, `app/routes/dashboard.readiness.tsx` |
| Skill packs | `src/modules/skills/packs/*.md` |
| Citations and method | `src/modules/skills/sources/*.json`, `scripts/skills/sync-sources.mjs` |
| AI register API | `src/modules/skills/routes.ts`, `app/routes/skills[.json].tsx` |
| Inventory of every angle | `docs/ai-skills.md` |
| SEO policy and how to read a report | `docs/seo-and-ai-readiness.md` |
