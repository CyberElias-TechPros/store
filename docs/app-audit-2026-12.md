# App audit — December 2026

A full read of the codebase against the lenses in the agent-skill collections the
user supplied (vibe-coding review checklists, security and correctness skills),
plus new features shipped from the findings. Everything marked **Fixed** is in
this branch; everything marked **Needs you** is an account-level or policy action
that cannot be done from the repository.

The audit looked at eight areas: money paths, concurrency, authorization,
input/output safety, the storefront's public surface, SEO/AI-readiness,
accessibility and the mobile shell. Findings are ordered by how much they would
have cost if left alone.

---

## Critical — fixed here

### 1. Every product boost threw a database error — boosts have never worked

`boostProduct` joined `stores` on `s.user_id`. There is no such column: store
ownership is `stores.merchant_id → merchants.owner_user_id`. Every call to the
boost endpoint failed with `SQLITE_ERROR: no such column: s.user_id`, which means
the paid boost feature could not have succeeded once since it was built.

Reproduced against a real SQLite database before the fix, and the corrected join
is exercised after it.

**Fixed.** Join now goes through `merchants.owner_user_id`, matching
`listStoresForUser` and every other ownership check in the codebase.

```ts
// before — throws on every call
.innerJoin(stores, eq(products.storeId, stores.id))
.where(and(eq(stores.userId, userId), ...))
```

### 2. Daily check-in paid 10 points per concurrent tap

`claimDailyCheckin` read the ledger, decided the user had not claimed today, then
wrote. Three taps in parallel — or one impatient double-tap on a slow connection
— produced three ledger rows and 30 points against a 10-point reward.

Proven with three concurrent claims against a real database before the fix, and
with four after it: one winner, three blocked, ten points.

**Fixed three ways, because one was not enough:**

1. The award is now gated on the write (`INSERT … WHERE NOT EXISTS`), not on a
   prior read.
2. Migration `0007` adds a partial unique index
   `points_ledger(user_id, ref_id) WHERE reason = 'daily_checkin'`, which is the
   durable guarantee — it holds even if two requests are served by different
   isolates that never see each other's inserts.
3. The insert is `INSERT OR IGNORE`, so losing that race returns "already
   claimed" instead of surfacing a constraint violation as a 500.

### 3. Referral codes could be applied twice

Same shape as the check-in: read `users.referred_by`, decide it was empty, credit
the referrer. A repeated request credited the referrer again. Now a
compare-and-set — `UPDATE … WHERE referred_by IS NULL` — and the credit happens
only when that update reported a changed row.

---

## High — fixed here

### 4. Review suppression was silent (new feature, designed against it)

This surfaced while building reviews: a vendor can hide a published review, and a
vendor who can hide reviews silently can hide every one-star review and display a
clean five. That is precisely the manipulation the review system exists to
prevent.

**Fixed.** `product_rating_summary.hidden_count` is shown on the storefront
beside the average: "4.7 from 3 reviews · 1 hidden by the seller". The ability to
hide stays — a refund, an abusive review and a review of the wrong product all
need it — but it leaves a visible trace. Hiding is also never deletion: the row
and the moderation note stay for a moderator.

### 5. Paystack webhook signature compared with `===`

`hex === signature.toLowerCase()` short-circuits on the first differing
character, which leaks how much of a guess was correct to anyone who can measure
the response time of a forged webhook.

**Fixed.** Uses the existing `timingSafeEqualHex`, and the test now covers a
correct-length nearly-correct signature and case-insensitivity.

---

## Medium — needs you, or accepted

### 6. `/reward-ad` trusts the client — **needs you**

The rewarded-ad endpoint grants points because the app says an ad was watched.
There is no AdMob server-side verification (SSV), so a modified client can mint
points. The only ceiling is a 5-per-day cap.

Two honest options:

- **Switch on AdMob SSV** and verify Google's signed callback before crediting.
  This is the right fix; it needs an AdMob console setting and a public callback
  URL, so it is a **Needs you** item.
- **Accept it.** At 5 points a day and the current reward sizes, the exposure is
  a few naira of boost credit per day per tampered install. Worth stating in the
  terms rather than pretending it does not exist.

Not changed, because either real fix is a product decision rather than a bug fix.

### 7. Rate limiting is per-isolate — **needs you**

`security/rate-limit.ts` keeps counters in a module-level `Map`. On Cloudflare
Workers each isolate has its own, so a client spread across isolates gets N times
the nominal limit. This is documented in the file, and the limiter is a backstop
rather than the only defence.

The fix is a Cloudflare WAF rate-limiting rule on `/api/v1/auth/*` (and the
report form) — account-level configuration, **needs you**.

### 8. `isEmailAllowed` returns `true` unconditionally — accepted

An allowlist placeholder that never rejects. Sign-in is still gated by the magic
link itself; this hook exists so an allowlist can be added without touching the
call sites. Harmless today, but worth deleting or implementing rather than
leaving a function whose name promises a check it does not perform.

### 9. `db.transaction()` does not work on D1 — convention to keep

D1 rejects `BEGIN TRANSACTION` and routes it to Durable Object storage. Anything
that needs multi-statement atomicity must use `db.batch()`, which is what
`account/service.ts`, `moderation/*` and `analytics/rollup.ts` already do.

The variation save in this branch hit this the hard way: written with
`db.transaction()`, it 500'd on the first live call and was rewritten to a
batch. The note is recorded here so the next multi-write does not repeat it.

---

## What shipped alongside the audit

### Product variations

A product can vary on up to three options (Size, Colour, Length), each
combination carrying its own SKU, price and stock. **A variation is a row under
one product, not a product of its own** — forty near-duplicate product pages for
forty (colour, length) combinations is exactly the thin-content problem the
sitemap work already guards against, and forty links for a vendor to keep in
sync.

- `price_minor` NULL means "the product's price", so a colour-only variation does
  not require retyping the price.
- The storefront renders option rows rather than `<select>`s, swaps the price and
  the photo when a combination with an image is chosen, and dims only values with
  no in-stock combination.
- Google's documented `hasVariant` markup exposes per-variation prices on the one
  canonical page.
- A product with no variation rows behaves exactly as before — the migration is
  additive and the picker renders nothing.

### Ratings and reviews

- Only a buyer who opened the WhatsApp chat for the product can review it. The
  `/go/whatsapp/:token` redirect, which is where an enquiry row is created, drops
  a signed cookie naming the products this browser enquired about.
- Every review starts `pending`. Only `published` rows feed the rating, so an
  unpublished review can never move a number a crawler reads.
- `aggregateRating` in structured data is emitted **only** when at least one
  review is published — this is the one piece of markup where inventing a number
  is both a Google manual-action risk and a lie to the shopper.
- Vendors moderate from `/dashboard/reviews`; hiding is reversible and leaves a
  trace.
- One review per buyer per product, enforced by a unique index on
  `coalesce(user_id, enquiry_id)` — SQLite treats NULLs as distinct, so
  `(product_id, user_id)` alone would not stop an anonymous reviewer posting
  repeatedly.

**The honest limit, stated plainly:** this is not a proof of purchase. The money
never passes through the platform, so an enquiry is the strongest evidence
available. A vendor can open their own chat link and review their own product.
Moderation, and the visibility of the moderation, is what keeps that honest.

---

## Suggested improvements and features — next

Ordered by value against effort, not by how interesting they are.

**Money and growth**

1. **AdMob SSV for rewarded points** — closes finding 6.
2. **Cloudflare WAF rate limit** on auth and the report form — closes finding 7.
3. **Pin a boost for a specific search term**, not just the category: the search
   index already ranks boosts, and "top for *ankara*" is a product a vendor will
   pay more for than "top for *fabric*".
4. **Points as a listing discount** rather than only as boost credit — one
   redeem path, a visible reward, and it makes the daily check-in feel like money.

**Trust**

5. ~~**Reviews on the store page**, aggregated across its products.~~ **Shipped**
   in `0008`: `store_rating_summary` rolls up every published review the store has
   received, and `/store/:slug` now shows the shop's average plus its six most
   recent reviews, each linking back to the item it is about. The denominator is
   the whole shop, so a vendor cannot dilute a bad average by adding unreviewed
   listings, and `hidden_count` is carried into the rollup so the suppression
   disclosure is never lost in aggregation.
6. ~~**A vendor reply to a review**~~ **Shipped** in `0008`: `vendor_reply` lives
   on the review row (one reply, rendered with its review, no join needed) and is
   editable and clearable from `/dashboard/reviews`. Only a published review can
   be answered — replying to a pending one is answering a question nobody asked.
7. **"Enquiry answered"** signal: the platform sees the hand-off but not the
   reply. A storefront note that the seller usually replies within a day would be
   the single most useful thing to show a cautious buyer, and the data is
   approximable from enquiry-to-listing-activity timing.

**Operations**

8. **Structured logs** (`console.log` of a JSON object) so a Worker log query can
   answer "how many boosts failed in the last hour" without a redeploy. Finding 1
   would have been caught on day one by one dashboard tile.
9. **A smoke test that hits every authenticated write path once** against a
   scratch database. Both critical findings here were write paths that had never
   executed successfully — a ten-line smoke test would have caught both.
10. **Migration dry-run in CI**: apply the chain to an empty database and to a
    database at the previous revision. The duplicate `0004` migration numbers in
    this repo are a live demonstration of why the filename is load-bearing.

**Variations, continued**

12. ~~**`?variant=` deep links**~~ **Shipped.** Three forms resolve server-side:
    the vendor's SKU (`?variant=AWD-XL-IND`), the generated slug
    (`?variant=l-indigo`), and explicit options (`?opt_Size=L&opt_Colour=Indigo`).
    Resolved in the *loader*, not in an effect after hydration — a deep link is
    the case where the wrong price would otherwise render first and swap, on the
    page most likely opened from a shared link. An unknown handle falls back to
    the product rather than 404ing.
13. ~~**The chat message should name the combination**~~ **Shipped.** The tracked
    redirect accepts `?variant=` and re-validates it against the product's real
    rows, so the vendor receives "Ankara Wrap Dress (XL, Indigo) / ₦42,000"
    instead of a vague ₦35,000. The handle is deliberately *outside* the HMAC:
    the token's job is to prove which product and that this server minted the
    link; the client appends the variation as a shopper changes size.
14. **Per-variation photos on the storefront.** The column (`image_id`) and the
    swap logic exist and are wired, but the vendor editor has no image picker
    yet — the storefront falls back to the product's first photo.

**Accessibility and mobile**

11. **Audit the star controls with a screen reader** — they are built from radios
    and labelled, but "labelled in the source" and "usable in VoiceOver" are
    different claims.
12. **A native variation picker in the Android shell**, matching the web rows, so
    a shopper who arrives from the app sees the same combinations and prices.

---

## Critical — fixed after a launch report (mobile uploads)

### "It says my product photo must be WebP" — on a phone, from a phone

Vendors on mobile were told their photo had to be WebP. Nothing was wrong with
the photo, and nothing had changed in the upload format: the client pipeline had
always *asked* the canvas for WebP. What changed is who was uploading.

`canvas.toBlob(callback, "image/webp")` is a request, not a guarantee. The HTML
spec says a browser that cannot encode the requested type **falls back to PNG
without throwing**, and WebKit cannot encode WebP at all — so on Safari, and on
every browser on iOS because they are all WebKit underneath, the pipeline was
producing PNG bytes, posting them under the filenames `thumb.webp`,
`medium.webp`, `large.webp`, and the server was rejecting them with
`${variant} must be WebP.` Two failures stacked into one message that blamed the
vendor's picture:

1. **The client trusted the type it asked for instead of the type it got.** The
   blob's own `type` was never read.
2. **The server hard-rejected anything that was not `image/webp`**, so the one
   format the client had actually produced could never be stored — even though
   the logo endpoint next to it accepted JPEG, PNG, WebP and AVIF.

The picker made it worse: `accept` was `image/*` on the product form (which on
iOS excludes HEIC, so a vendor with High Efficiency camera settings could not
pick an existing photo at all) and four explicit MIME types on the logo inputs
(which greys out HEIC too).

**Fixed in four places:**

1. **The pipeline reports what it produced.** It probes the encoder once per
   photo, falls back to JPEG where WebP is unavailable, and returns
   `{ mimeType, extension }`. The uploaded parts are named from that. WebP is
   still used wherever it works — Chrome, Edge, Firefox, and Chrome on Android.
2. **The server accepts JPEG, PNG and WebP for product variants** and stores the
   extension the bytes actually are. The extension rides on the base key
   (`products/<uuid>.jpg`), and `variantUrl()` reads it back from there, so the
   serving route, the sitemaps, the mobile API and account-deletion cleanup all
   agree. Older extension-less keys keep resolving to WebP.
3. **The pickers accept what a phone library holds** — `image/*` plus real
   extensions including `.heic/.heif`, in one shared constant
   (`src/ui/components/accept.ts`).
4. **The error messages name the action, not the MIME type.** An undecodable
   HEIC says "iPhone saves these as HEIC — set Camera → Formats → Most
   Compatible", instead of a 415 the vendor cannot act on.

Verified against a running server, not just in unit tests: a JPEG variant set
uploads to `products/<uuid>.jpg` (201) and `/media/<key>-{thumb,medium,large}.jpg`
serves all three with `Content-Type: image/jpeg`; a GIF set is rejected with a
message naming the format; and the pipeline is unit-tested against a simulated
WebKit canvas that silently returns PNG.

---

## Method

- Every finding above was reproduced before being fixed, against a real SQLite
  database rather than by reading the code alone. The two critical ones were
  reproduced *concurrently*, which is how the check-in race showed itself.
- The new features were exercised end to end on a running server: submit a review
  → confirm it is pending → confirm the rating does not move → publish it →
  confirm the rating and the JSON-LD move → hide it → confirm the average rises
  *and* the hidden count is disclosed.
- Migrations were applied to a local D1 to prove the SQL runs, not just that it
  parses.
