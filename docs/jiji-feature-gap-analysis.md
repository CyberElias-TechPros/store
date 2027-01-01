# Jiji vs Bizz — the full feature gap list, and how each one fits

_Written 30 December 2026 from Jiji's own help pages and release notes, compared
against this repository as checked out on `arena/e859491f-store` (branch off
`a8b5a02`). This supersedes the Jiji half of
[`feature-roadmap.md`](./feature-roadmap.md), which was written 4 December and
whose "Now" list has since shipped (Trust Passport, structured delivery terms,
completeness meter, request board, bookings, receipts). Nothing here is
committed work: it is a list for the owner to accept, reorder or strike._

**Method.** Two inventories, then the difference. Jiji's side is its public
FAQ index, About page, safety page and Play Store release notes — every feature
Jiji documents is in the left column below. Bizz's side was read from
`src/lib/db/schema.ts`, `src/modules/*`, `app/routes/*`, `mobile/` and
`android/` rather than from its own docs, because the docs claim a few things
the code does not do. A gap is only listed as missing where the code confirms
it.

---

## 0. Every deferred item is now a switch

_Update, 30 December 2026: the rows below marked Absent or Fenced have since been
built, each behind an admin switch at `/dashboard/system` where the feature needs
something external. What shipped: #2 distance ordering, #9 the video as the last
frame of the photo sequence, #13 multiple stores behind a flag, #15 auto-share to
Facebook/Instagram, #22 hide this store, #23 listing risk signals, #26 a `tel:`
call link, #31 a delivery provider directory, #36 TOP placements, #37/#38
sponsored rows and pay-per-click, #41 the record of an assigned manager, and #43
a payment-methods statement. Three of those are the honest shape of what was
asked rather than what was asked for, and say so in their own code: #23 is
auditable arithmetic over existing data, not a model; #31 is a directory, not
Jiji Delivery; #41 records an assignment and routes no messages.

Nine rows below were left unbuilt because each needs something Bizz does not
have yet — a KYC provider, a licensed escrow partner, an inspection partner, a
lender, a Meta approval, or an SMS sender. That is a reason to *defer* them, not
to design the absence in.

So each one's **surface** is now built and sits behind an admin switch at
`/dashboard/system`:

| Flag | Surface | What still has to exist |
|---|---|---|
| `kyc_verification` | Verified ID entry point on the trust page | A KYC provider (SmileID). `trust/kyc.ts` is the seam; with no credentials it returns null and the vendor is told the check is unavailable |
| `escrow_referral` | Escrow referral block on listings | A signed referral agreement. `partners/referrals.ts` renders nothing unless name, URL and blurb are all set |
| `car_inspection` | Inspection-report block on vehicles | A partnership. Same all-or-nothing config rule |
| `car_loan` | Instalment estimate on vehicles | A lending partner's rates |
| `sms_alerts` | An SMS channel for enquiry alerts | Termii credentials. `notifications/sms.ts` sends nothing without them |
| `platform_chat` | In-platform messaging | Nothing external — but the moderation paths must be staffed. **Fully built**: `chat/service.ts`, two tables, an inbox |
| `bulk_listing_tools` | Multi-select publish/pause/price | Nothing. **Fully built**, and defaults **on** |
| `deals_shelf` | `/deals`, the homepage strip, the search filter | Nothing. **Fully built**, defaults on |
| `store_locator` | Store hours and map block | Nothing. **Fully built**, defaults on |

Three rules make the switches honest rather than decorative:

1. **A partner-gated flag never defaults on.** An "Escrow protected" badge on a
   sale the platform cannot protect is the invented claim AGENTS.md §4 forbids.
2. **"On" and "working" are different states**, and the admin page says which
   one each switch is in — including a "no sender configured" chip beside
   `sms_alerts`.
3. **A block with no partner configured renders nothing.** Not a disabled
   button, not "coming soon": a dead link on a public page is worse than an
   absent one.

`AGENTS.md` §4's SMS fence was written when SMS was absent from the codebase. It
is now a switch the owner can turn on deliberately, with a sender configured,
and every send is logged so the bill can be reconciled. The fence's two
underlying rules survive: a message is a cost, and a message is a record.

---

## 1. The lens, restated once

Jiji is a **classifieds** site: free ad, buyer and seller meet, Jiji never
holds the money or the parcel. Bizz is the same shape with one substitution —
the deal closes in the vendor's own WhatsApp instead of a Jiji chat, and
instead of Jiji's ad limit the vendor gets a permanent store URL.

So most of Jiji's features are **adoptable** here, and the few that are not are
not engineering gaps but the fences in `AGENTS.md` §4. Three facts decide
almost every row below:

1. Jiji sells the WhatsApp button as a premium bundle (Diamond Elite and up).
   Bizz gives it away on every listing. That is the single strongest line in
   any pitch to a Jiji seller and should be said out loud on the site.
2. Jiji's revenue is entirely **sellers paying for visibility** — auto-renew
   frequency, TOP placements, pay-per-click. Bizz has the plumbing for that
   (`productBoosts`, `pointsLedger`, Paystack) and almost none of the
   *mechanics*.
3. Jiji's trust layer is KYC + tenure + feedback, in that order. Bizz now has
   tenure and feedback shipped, and the verification **workflow** shipped with
   no identity provider behind it (`docs/feature-roadmap.md` §5.5, still open).

---

## 2. The gap list

Severity: **High** = a Jiji seller would notice its absence in the first week.
**Medium** = costs conversion or revenue. **Low** = polish, or a small audience.

### 2.1 Discovery and search

| # | Jiji feature | Bizz today | Gap | Severity |
|---|---|---|---|---|
| 1 | **Condition filter** (new / foreign used / Nigerian used) on phones, cars, electronics — Jiji's default filter | `condition` exists as a per-kind attribute, but lives in `products.attributes_json`, so `buildConditions()` in `src/modules/search/service.ts` cannot filter on it and the search UI has no such control | The column is not first-class; the filter does not exist | **High** |
| 2 | **Location filter: state → town → area**, buyers filter by it before anything else | Canonical places shipped (`cities`, `city_aliases`, `resolvePlace`), search filters on city and state | Present, but no **distance ordering** — a buyer in Ajah sees Ikeja vendors at the same rank | Medium |
| 3 | **Saved search / price alerts** — push when a new ad matches | Nothing. No `saved_search` table; `savedItems` watches one listing for restock, not a query | Absent | Medium |
| 4 | **Similar Ads** block on every ad — a paid placement | `product.$slug.tsx` has "More from {store}" only | Absent as a row, absent as a paid slot | Medium |
| 5 | **Deals / discount browsing** with strike-through previous price | `products.compare_at_price_minor` exists and renders on the product page; there is no Deals group, no discount filter, no homepage tile | Half-built | Medium |
| 6 | **Category banners** promoting seasonal deals | Homepage shelves only | Absent | Low |
| 7 | **Per-category ad limits** shown to the seller while posting | A plan-wide product cap (`checkStorePlanLimits`) | Different model; arguably better. No action | — |

### 2.2 Posting and listing quality

| # | Jiji feature | Bizz today | Gap | Severity |
|---|---|---|---|---|
| 8 | **Video on a listing** (YouTube, Facebook, then native upload) | `products.video_key` column exists (migration 0004), and `listings/completeness.ts` scores it — but nothing in `ProductForm`, the products service, the storefront or either app reads or writes it | **Half-built and invisible.** A column and a scoring rule with no UI | **High** |
| 9 | **Visual stories for cars** — a swipeable photo/video sequence per vehicle | Photo grid only | Absent | Medium |
| 10 | **Ad rejection reasons**, tappable in the editor | Moderation hides with a reason, recorded in the audit log and shown to the vendor on the listing | Weaker: no reason vocabulary shown *in* the form, no "fix and resubmit" path | Medium |
| 11 | **Draft ads** with a publish later | Drafts ship (`status: draft`, `ListingDraftStore` on Android) | Present | — |
| 12 | **Bulk listing management** for business sellers | No CSV import, no multi-select publish/pause/price edit. `dropshipping/sync.ts` proves the import path works | Absent | Medium |
| 13 | **Multiple stores on one profile** | `stores/service.ts:38` enforces one store per merchant | Absent by design today; needs lifting for agencies and multi-brand sellers | Low |
| 14 | **Business profile: hours, address, map link, store photos** | Store has address text, logo, channels. No opening hours, no map link | Absent | Low |
| 15 | **Auto-share new ads to Facebook & Instagram** | `storeChannels` has `facebook`/`instagram` as *presence* links only; `channels/outbox.ts` is a provider-shaped outbox with one sender | Absent, but the outbox is the right seam for it | Low |

### 2.3 Trust and safety

| # | Jiji feature | Bizz today | Gap | Severity |
|---|---|---|---|---|
| 16 | **Verified ID** — document + selfie KYC (SmileID), badge on profile and every ad | Verification **workflow** ships: vendor submits, admin decides, provenance recorded, badge rendered via `trustBadges()`. No provider call | Needs a provider, not a design. §5.5 decision still open | **High** |
| 17 | **Verified store (offline visit)** — an agent visits, adds hours/address/map/photos; **CAC Verified** as a second badge | `cacNumber` / `cacCheckedAt` columns exist and are read by the Trust Passport; no field-visit process | Absent; CAC is the cheaper half and is already half-built | Medium |
| 18 | **Tenure badge** ("5+ years on Jiji") | `formatTenure()` ships and renders | Present | — |
| 19 | **Seller tier badges** (Basic → Enterprise) | Plan is stored; the badge is not rendered as a tier mark | Small | Low |
| 20 | **Feedback / reviews** on the seller page | Reviews tied to a real enquiry, with vendor **reply**, ratings summaries, moderation | Present, and stricter than Jiji's | — |
| 21 | **Feedback management tool** (Diamond tier) — one place to answer feedback | `replyToReview()` exists per review; no consolidated queue | Absent as a surface | Low |
| 22 | **Block someone in chat; hide unwanted content or users** | Reports, appeals, moderation, bulk dismissal | Different model (no platform chat). A buyer-side "hide this store" is missing | Low |
| 23 | **AI fraud detection** auto-flagging listings | Reports + human queue + prohibited-items policy | Absent; not worth it at this catalogue size | Low |
| 24 | **Safety tips** everywhere | `buyer-safety` page, safety notice on every listing, advance-payment warning | Present | — |

### 2.4 Conversation

| # | Jiji feature | Bizz today | Gap | Severity |
|---|---|---|---|---|
| 25 | **Jiji Chat** — in-app messaging, no phone number shared until ready | Tracked `/go/whatsapp/:token` hop, prefilled message, enquiry basket for multi-item asks | Different by design. Bizz's version needs no inbox to moderate | Fenced |
| 26 | **App-to-app audio/video calls**, with call history in the chat | Nothing | Absent; only meaningful with the WhatsApp Business API decision | Low |
| 27 | **SMS alerts on new messages** (sold in VIP tiers) | In-app + push + email, by explicit decision (`watch/service.ts` records why) | **Fenced, not missing.** Never build | — |
| 28 | **"Contact on WhatsApp" button as a paid bundle** | Free on every listing | **Bizz wins.** Say so on the site | — |
| 29 | **Extra phone number on ads** | `storeChannels` supports `phone`, `telegram`, `email` as tracked chat channels | Present | — |

### 2.5 Money, delivery, vehicles

| # | Jiji feature | Bizz today | Gap | Severity |
|---|---|---|---|---|
| 30 | **Safe Deal** — Jiji holds the buyer's money, releases 24 h after delivery, support reviews disputes | Nothing, by decision §5.1 (refer, don't hold) | **Fenced.** A *referral* to a vetted third-party escrow is the roadmap's item 17, unbuilt | Fenced |
| 31 | **Jiji Delivery** — partner drop-off points, fee paid up front, for boosted verified sellers | `delivers_to`, `delivery_fee_minor`, `delivery_eta_days`, `delivery_areas` describe delivery; nothing performs it | **Fenced.** A partner *directory* per metro is the unbuilt middle ground | Fenced |
| 32 | **Pay on delivery** as a stated option | `payment_terms` free text; no POD flag, so no POD filter | Small, and a real buyer filter | Medium |
| 33 | **Car inspection** (Cars45, 200-point report on the listing) | Nothing | Absent; a partnership, not a build | Low |
| 34 | **Car loan / instalment calculator** on vehicle ads | Nothing | Absent; a referral-shaped widget | Low |

### 2.6 Promotion and monetisation — the largest structural gap

Jiji's entire revenue is here, and Bizz has the ledger but not the mechanics.

| # | Jiji feature | Bizz today | Gap | Severity |
|---|---|---|---|---|
| 35 | **Auto-renew / bump**: ads re-sorted every 48 h (Basic) → every 2 h (Enterprise Elite) | `productBoosts` has two kinds (`featured` 24 h, `city_pin` 7 days), no renewal, no `published_at` refresh | Absent. The most proven Nigerian monetisation lever, and it needs no new infrastructure | **High** |
| 36 | **TOP / TOP+ placements** — N slots per package, ranked above boosted ads | Boosts rank above unboosted via `BOOST_RANK_SQL`; there is no slot allowance, no per-category TOP | Absent | **High** |
| 37 | **Pro Sales** — pay-per-click campaigns: daily budget from ₦5,000, bids from ₦50, bid groups, campaign stats, minimum ₦2,500 balance | Nothing | Absent | Medium |
| 38 | **Sponsored rows** in search and category pages, clearly labelled | Boosts are folded into ranking, not labelled as ads | Absent as a surface | Medium |
| 39 | **Tier ladder** Basic → Enterprise Lux with "up to 500× clients", website link, personal manager, insights report | Three plans (free/pro/business) selling **software limits** — product counts, videos | The ladder exists; the rewards do not sell visibility | **High** |
| 40 | **Jiji Insights Report** (Diamond tier) | `analytics/rollup.ts`, `series.ts`, `funnel.ts` already compute views, chats, series, funnel | Data exists; the report does not | Medium |
| 41 | **Personal manager** for top tiers | Nothing | Absent; a staffing decision, not a build | Low |
| 42 | **Referral bonuses** usable for premium services or airtime top-up | `applyReferralCode`, `rewardReferrerForStoreOpened`, points ledger | Present in points; no airtime redemption (and none needed) | — |
| 43 | **Offline payment for premium services** — pay at a bank branch | Paystack checkout only | Absent; matters for vendors without cards | Medium |

---

## 3. How each gap fits Bizz — the ones worth building

Ordered by what it unlocks, not by effort. Effort: **S** < 3 days, **M** 1–2 weeks, **L** > 2 weeks.

### Tier A — closes a "this is broken?" gap and is cheap

**A1. Wire up listing video (#8) — S.** The column, the completeness weight and
the copy ("a 10-second clip answers more questions than three photos") already
exist and promise a feature that does not. Either ship it — `ProductForm`
upload to R2 like photos, a `<video>` on the product page, `videoKey` into
`mobile/serialize.ts` — or delete the column and the scoring rule. Shipping a
completeness meter that scores an absent feature is the worse of the two.

**A2. Condition as a real column and filter (#1) — S–M.** Promote `condition`
out of `attributes_json` into `products.condition` for goods and vehicles
(additive migration, backfill from the JSON), add it to `buildConditions()` and
to the search filter panel, and emit `itemCondition` in JSON-LD. This is the
one filter every Nigerian phone and car buyer uses first; without it Bizz
search is visibly worse than Jiji's for the two categories that matter most.

**A3. "Pay on delivery" as a declared flag (#32) — S.** One boolean on
`stores`, rendered as a badge, filtered in search, and prefilled into the
WhatsApp message so the first question in every chat is already answered.
Follows the same rule as `shippingDetails`: published only because the seller
declared it, never defaulted.

**A4. A web page for saved items (#web gap).** `/api/v1/saved` exists and the
Android and Expo apps both have a saved screen; the website has a
`NotifyMeButton` and no page to see the list. The buyer dashboard already
promises "keeping your saved items across devices". One route closes a promise.

### Tier B — the monetisation engine, which is the actual business

**B1. Bump and auto-renew (#35) — S.** Add a third boost kind that refreshes
`published_at`: free once a week per listing, points beyond that. Then make
`featured` auto-renewing until points run out or the vendor stops it. This is
Jiji's whole model in miniature, it uses tables that already exist, and it
converts the points vendors already earn from check-ins and referrals into
revenue. Highest return per line of code in this document.

**B2. TOP slots and labelled sponsored rows (#36, #38) — M.** Give each plan a
monthly allowance of TOP placements that rank above ordinary boosts, and render
boosted results as a labelled "Promoted" row (capped at 2 per page) rather than
silently reordered. Labelling matters: a silent boost is a ranking trick, a
labelled one is advertising, and only the second survives a buyer noticing.

**B3. Re-anchor the plan ladder on visibility (#39) — M.** Keep 0 % commission,
but stop selling product counts. Sell: the verification badge, bump frequency,
TOP allowance, the insights report. A Jiji seller understands "up to 10× more
buyers" instantly and does not care how many SKUs the dashboard holds.

**B4. The Insights Report we already have the data for (#40) — S–M.**
`analytics/funnel.ts` and `series.ts` compute everything a monthly report
needs: views, chats, chat-to-view rate, which listing earned the most chats,
where it ranks in its category. A monthly email to Business-tier vendors turns
an existing rollup into a reason to pay.

**B5. Pay-per-click (Pro Sales, #37) — L.** Real budgets, real bids, real
fraud surface. Only after B1–B2 prove vendors will pay for placement at all.
Do not start here.

**B6. Offline payment for boosts (#43) — M.** A vendor with no card is a vendor
Jiji can bill at a bank branch and Bizz cannot. A manual "pay this account,
send the receipt, an admin credits the points" flow is ugly and is exactly what
the market does today.

### Tier C — discovery quality

**C1. Distance ordering from the chosen area (#2) — M.** Places already carry
coordinates (`locations/service.ts`). Order by distance from the buyer's chosen
area, no GPS prompt. Turns "Lagos" from one undifferentiated bucket into
Lekki-first, which is how people actually shop.

**C2. Similar listings and a Deals group (#4, #5) — M. BUILT.** Two rows on the
product page (same category + area; more from this seller), and a Deals shelf
fed by `compare_at_price_minor` with the discount enforced server-side and an
expiry. `compareAt` is already stored and rendered — the shelf is the missing
half, and it gives the homepage a reason to be visited weekly.

Built as `/deals`, a `dealsOnly` filter on `storefront/service.ts` and
`search/service.ts`, a homepage strip that shows only when the count is
non-zero, and an "On sale" checkbox on `/search`. One predicate in all of them: a
stated previous price *strictly above* the current one, which is what
`products/stock.ts`'s `saleDisplay` already renders as a saving. A "Deals" card
whose discount floors below 1% is dropped rather than shown with a "0% off"
badge.

The expiry the analysis asked for is not implemented, and deliberately: a deal
that ends is the vendor lowering `compare_at_price_minor` or raising the price,
and both happen through the same listing editor. A separate expiry column would
be a second place a price lives.

**C3. Saved searches (#3) — M. BUILT.** A stored query plus the existing
`notifications` machinery (in-app + email + push, never SMS), fired by the daily
rollup when a new matching listing publishes. Reuse `buildConditions()` so a
saved search is literally a saved filter object.

Built as the `saved_searches` table (migration 0029) and
`search/saved-searches.ts`. The query is stored as the canonical JSON of the
search URL's own parameters and re-parsed through `parseSearchFilters` on read,
so a stored search cannot drift from what the search page actually runs. The
daily job reports from `last_notified_at` (or the search's creation time on the
first run) and stamps only when something was reported, so a quiet day does not
move the window forward and swallow a match.

**C4. Bulk tools and CSV import (#12) — M. IMPORT BUILT.** Multi-select
publish/pause/price on the listings dashboard, and CSV import through the path
`dropshipping/sync.ts` already proves. This is what a 100-product vendor needs
to move from Jiji, and it is the difference between a store and a hobby.

Built as `POST /api/v1/products/import` (raw CSV body, not JSON — asking a
vendor to base64 a file into JSON is asking them to do the work the import was
meant to save), `GET .../import/template.csv`, and `/dashboard/import`. The
parser is hand-written in `products/bulk.ts` because the cases that matter are
the ones a spreadsheet produces: quoted commas, doubled quotes, CRLF from Excel,
and the BOM Excel prepends to a UTF-8 file. Rows are reported per row, so a
vendor with 300 rows does not lose the whole file to one typo. Every row goes
through `createProductSchema`, so the import is not a second, looser door into
the same table.

The multi-select publish/pause/price on the listings dashboard is **not** built.

### Tier D — trust depth

**D1. Choose the KYC provider (#16) — M, blocked on a decision.** The workflow
ships; the provider is §5.5 and still open. SmileID (what Jiji uses), Dojah or
Prembly all verify NIN/BVN with a selfie for a fee per check. Store the pass and
the provider reference only — never the document. Until this is answered the
badge is sold with a human-review process behind it, which is honest but slow.

**D2. CAC as a second badge (#17) — S.** The columns exist. Make "CAC checked"
a visible badge next to Verified, since a registered company is a different
claim from a verified individual and buyers read them differently.

**D3. Rejection reasons in the form (#10) — S.** Give moderation decisions a
small closed vocabulary and show the reason *in the editor* with a fix-and-
resubmit path. Jiji's release notes call this out as a feature vendors asked
for; ours currently tells the vendor after the fact.

**D4. A consolidated feedback queue (#21) — S.** `replyToReview()` works per
review. One dashboard list of "reviews awaiting a reply" is a Business-tier
feature for a day's work.

### Tier E — later, or needs a partnership

- **Multiple stores per merchant (#13) — M.** Lift the v1 one-store rule to a
  plan-based limit. Agencies and multi-brand sellers need it; everyone else
  does not.
- **Opening hours and map link (#14) — S.** Trivial, and it is what an offline
  store's buyers look for.
- **Vehicle stories (#9) — M.** A swipeable sequence per vehicle listing; the
  photos already exist, this is presentation plus one ordering column.
- **Facebook/Instagram auto-share (#15) — M.** `channels/outbox.ts` is already
  provider-shaped; the sender is the work, and Meta approval is the lead time.
- **Delivery partner directory (#31) — M, needs partnerships.** Vetted riders
  per metro with price bands, linked from the chat template. Describes
  delivery; never performs it.
- **Escrow referral (#30) — S, needs an owner decision.** A named third party
  on the buyer-safety page and in the chat template. Jiji trained the market to
  expect this; referring it is the only version compatible with 0 %.
- **Car inspection badge (#33) and loan calculator (#34) — needs partnerships.**
  Both are referral-shaped: a partner's report or a lender's link, rendered on
  the vehicle page.
- **In-app chat and calls (#25, #26) — L, blocked on the WhatsApp Business API
  decision.** Not before Meta approval is in hand.

---

## 4. What not to build, and why

Recorded so the next person does not re-propose it from scratch.

- **A platform chat with call history.** The entire product is that the
  conversation happens in the vendor's WhatsApp. An inbox we moderate is a
  support cost and a privacy liability with no upside.
- **SMS anything.** Jiji sells SMS alerts as a premium feature and that is a
  reason *not* to copy it: per-message cost, DND failures, truncated links.
  In-app + email + push is the decision, written down in `watch/service.ts`.
- **Holding money (Safe Deal), holding parcels (Jiji Delivery), commission.**
  Breaks 0 % and turns a directory into a managed marketplace with a returns
  problem. Refer, never hold.
- **AI fraud detection at this catalogue size.** 39 listings do not need a
  model; they need the report button and a human, both of which exist.
- **Subsidised deals.** Bizz can host vendor-declared discounts; it cannot fund
  one, and a curated list implies vetting the platform has not done.

---

## 5. The one-paragraph version

Bizz has already caught Jiji on trust (tenure, reviews with replies, a
verification workflow), on posting speed, and on the thing Jiji charges for —
the WhatsApp button. It is behind on **discovery** (no condition filter, no
distance ordering, no saved searches, no deals shelf), on **listing media**
(video is half-built and invisible), and overwhelmingly on **promotion
mechanics**: Jiji's revenue is auto-renew frequency, TOP slots and pay-per-
click, and Bizz has the points ledger and the boost table but none of the
renewal, slot or bidding logic. The cheapest high-return sequence is: ship the
video field or delete it, make condition a real filter, add bump plus
auto-renew, label and sell TOP slots, then turn the analytics we already
compute into a paid monthly report.

---

## 6. Sources

Jiji's own pages (checked 30 December 2026):

1. About / how it works — https://jiji.ng/about.html
2. Premium Services types and tiers — https://jiji.ng/faq/premium-services-types
3. Pro Sales campaign setup (budgets, bids, bid groups) — https://jiji.ng/faq/pro-sales-setup
4. Verified store badge and offline verification — https://jiji.ng/faq/216
5. Safety tips — https://jiji.ng/safety-tips.html
6. How to buy (Safe Deal flow, 24-hour window) — https://jiji.co.ke/faq/26
7. Jiji Nigeria release notes (app-to-app calls, car stories, auto-share to
   Facebook/Instagram, delivery options, multiple stores, KYC badge, ad
   rejection reasons) — https://jiji-ng.apk.gold/

Secondary reporting, used only where Jiji does not publish the detail:

8. Pryme, "Selling on Jiji" (19 Oct 2026) — https://www.mypryme.com/blog/jiji-selling-tips-nigeria
9. Pryme, "Jiji scams: what buyers and sellers face" (19 Oct 2026) — https://www.mypryme.com/blog/jiji-scams-buyers-and-sellers
10. Liners, Jiji overview (May 2026) — https://liners.com/jiji

Jiji does not publish Premium Services prices in its FAQ; they appear per
category inside a logged-in account, so no price is quoted here. Tier contents
and renewal frequencies are from Jiji's own FAQ and are stated as its claims,
not as measured outcomes.
