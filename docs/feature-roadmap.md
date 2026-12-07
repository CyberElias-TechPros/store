# Feature roadmap — what Jumia, Jiji and Konga do that we should (and should not) copy

_Written 4 December 2026 from the three platforms' own help pages and recent trade
press (sources at the end). Everything here is a proposal for the owner to accept,
reorder or strike; nothing in it is committed work._

## 1. Why these three, and the lens

Nigerian vendors who are not yet on Bizz are already on one of these:

| | **Jiji** | **Jumia** | **Konga** |
|---|---|---|---|
| Model | Free classifieds; seller and buyer close the deal themselves | Managed marketplace; Jumia collects the money and delivers | Marketplace + own retail; escrow via KongaPay |
| Seller pays | Nothing to list; revenue is from paid **Premium Services** (Boost / TOP) [[1]](https://jiji.ng/about.html) [[3]](https://jiji.ng/faq/premium-services-types) | 5–20 % commission by category, VAT on fees, storage and shipping contributions, penalties for a low seller score [[6]](https://naijasabi.com.ng/how-to-sell-on-jumia-nigeria-2026-complete-guide/) [[9]](https://theradar.ng/business/jumia-says-higher-commissions-lifted-its-margin-what-selling-on-jumia-nigeria-costs-now) | Commission "as low as 3 %", higher on the free merchant class [[10]](https://shq.konga.com/) [[11]](https://www-konga-com-res.cloudinary.com/image/upload/v1707226589/sellerhq/docs/Updated_Seller_Handbook_2024.pdf) |
| How buyers pay | Cash or transfer at meet-up; **Safe Deal** escrow where offered [[2]](https://www.mypryme.com/blog/how-to-sell-on-jiji-nigeria) | JumiaPay, pay on delivery, instalments via Klump (July 2026) [[8]](https://leadiq.com/c/jumia-nigeria/5a1d8f925400005300755f9a) | KongaPay, pay on delivery is the seller's choice [[10]](https://shq.konga.com/) |
| Delivery | Seller's problem; Jiji Delivery with partner drop-off points for boosted, ID-verified sellers [[13]](https://jiji.co.ke/faq/184) | Drop-off (JDS) or Fulfilment by Jumia with the "Express" badge [[6]](https://naijasabi.com.ng/how-to-sell-on-jumia-nigeria-2026-complete-guide/) | Self-fulfilment, KOS logistics, Fulfilment by Konga, KongaNow same-day [[11]](https://www-konga-com-res.cloudinary.com/image/upload/v1707226589/sellerhq/docs/Updated_Seller_Handbook_2024.pdf) [[12]](https://www.brandiconimage.com/2026/10/konga-set-to-unveil-yakata-2026.html) |
| Trust signals | Verified ID (SmileID KYC), tier badges, "5+ years on Jiji", reviews, report seller [[5]](https://liners.com/jiji) [[14]](https://jiji.co.ke/faq/153) | Seller score 0–5 drives fees and ranking; Official Store badge; buyer-side filters by score and discount [[6]](https://naijasabi.com.ng/how-to-sell-on-jumia-nigeria-2026-complete-guide/) [[7]](https://www.jumia.com.ng/flash-sales/) | Restricted-brand verification, return policy per store, 7-day return window [[11]](https://www-konga-com-res.cloudinary.com/image/upload/v1707226589/sellerhq/docs/Updated_Seller_Handbook_2024.pdf) |
| Scale | 200k+ active sellers, 6M+ live ads (Pryme, citing TechCabal, Nov 2024); 10M+ Android installs [[2]](https://www.mypryme.com/blog/how-to-sell-on-jiji-nigeria) [[5]](https://liners.com/jiji) | Group-wide 8M+ customers in 11 countries; Q3 2026 margin lifted by higher commissions and retail-media ads reaching 28 % of sellers [[8]](https://leadiq.com/c/jumia-nigeria/5a1d8f925400005300755f9a) [[9]](https://theradar.ng/business/jumia-says-higher-commissions-lifted-its-margin-what-selling-on-jumia-nigeria-costs-now) | "50 million buyers" (own claim) [[10]](https://shq.konga.com/) |

The lens is the one in the README: **do not build Jumia**. Bizz is the permanent,
searchable store for a WhatsApp vendor, with the sale closed in the vendor's own
chat. So the question for each incumbent feature is not "can we build it" but
"does it make a WhatsApp vendor more findable, more trusted, or quicker to post
— without us taking custody of money or parcels". Jiji is the closest cousin
(free to list, no cart, trust layered on top); Jumia and Konga show what buyers
have been taught to expect from a *managed* marketplace, which is useful to
know even where we decline to provide it.

## 2. What we already have (do not re-propose)

| Theme | Shipped | Where |
|---|---|---|
| Listing | Five listing kinds (goods, vehicles, property, services, jobs) with per-kind attributes, price types (fixed / from / negotiable), periods, availability states | `src/modules/listings`, `src/modules/categories`, `ProductForm` |
| Discovery | Full-text search with filters, category and group pages, metro-level city pages with areas, canonical places with aliases (Dec 2026) | `src/modules/search`, `src/modules/storefront`, `src/modules/locations` |
| WhatsApp | Tracked chat links per product/store, prefilled messages, "Test my chat", QR + "Copy for Status" | `src/modules/enquiries`, `go.whatsapp.$token` |
| Trust | Reviews tied to a real enquiry, report product/store, moderation queue, appeals, audit log, merchant rules acceptance, safety notices on every page, prohibited-items policy | `src/modules/reviews`, `src/modules/moderation`, `src/modules/content` |
| Seller tools | Dashboard analytics (views, chats, series), drafts, variants, image pipeline, account deletion | `src/modules/analytics`, `src/modules/media`, `src/modules/account` |
| Monetisation | Starter / Pro / Business plans, points packs, two boost kinds (featured 24 h, city pin 7 days) ranked in search, Paystack checkout, referral codes | `src/modules/monetization` |
| Reach | SEO sitemaps + JSON-LD, `llms.txt`, Android app on the mobile API, dropshipping sync | `src/modules/seo`, `src/modules/mobile`, `src/modules/dropshipping` |

Two things are *half* there and show up again below: the Pro/Business plans
promise a **verified badge** that is not rendered anywhere on the storefront and
has no identity check behind it, and **boosts** exist without the renewal /
bump mechanics that make Jiji's version sell.

## 3. Gap analysis, by what the buyer or vendor feels

### 3.1 Trust — the biggest gap, and the cheapest to close

Jiji learnt that a classifieds site lives or dies on whether a stranger believes
the seller. Its answer is layered: a **Verified ID** badge from document + selfie
KYC via SmileID, shown on the profile and every ad [[14]](https://jiji.co.ke/faq/153);
**tenure** ("5+ years on Jiji") and **tier** badges on listings [[5]](https://liners.com/jiji);
a feedback tool; and relentless safety copy — meet in public, inspect first,
never pay in advance, even for delivery [[1]](https://jiji.ng/about.html). Jumia
goes further and makes trust *numeric*: a 0–5 **seller score** from
cancellations, late deliveries, returns and ratings that sets both ranking and
fees [[6]](https://naijasabi.com.ng/how-to-sell-on-jumia-nigeria-2026-complete-guide/),
with buyers able to filter to "seller score 80 % or more" [[7]](https://www.jumia.com.ng/flash-sales/).

We have the safety copy and the reviews. We lack:

- **An identity-verified badge.** Plans already carry `verifiedBadge`; nothing
  checks identity and nothing renders it. Jiji ties the badge to an active paid
  package *and* passed KYC — the badge is the reason to pay. SmileID (which Jiji
  uses) and alternatives (Dojah, Prembly) verify NIN/BVN/driver's licence with a
  selfie from an API; cost is per check, so it belongs to the paid tiers.
- **Tenure and activity signals.** "On Bizz since March 2026 · replies within an
  hour · 42 chats this month" costs nothing: we already have `createdAt` and
  enquiry events. Response time needs one more signal (see 3.3).
- **A seller score we can stand behind.** We do not see deliveries, so Jumia's
  score cannot be copied. What we *can* measure: enquiry-to-review ratio,
  review average, reports upheld against the store, listing freshness, how often
  "Ask about restock" items actually come back. Use it for ranking and for an
  admin watch-list first; show it to buyers only once it is stable.

### 3.2 Money and parcels — mostly "no", with two exceptions

JumiaPay, KongaPay, Fulfilment by Jumia/Konga and KongaNow are the managed
model's centre of gravity and its cost base; the price of them is 5–20 %
commission plus storage, shipping contributions and penalties [[6]](https://naijasabi.com.ng/how-to-sell-on-jumia-nigeria-2026-complete-guide/)
[[9]](https://theradar.ng/business/jumia-says-higher-commissions-lifted-its-margin-what-selling-on-jumia-nigeria-costs-now).
Konga's handbook tells merchants to "prepare for at least 30 % returns" and
auto-cancels orders not shipped in 48 hours [[11]](https://www-konga-com-res.cloudinary.com/image/upload/v1707226589/sellerhq/docs/Updated_Seller_Handbook_2024.pdf).
That operational weight is exactly what the README's thesis avoids, and the 0 %
launch promise depends on avoiding it.

Two things are worth taking from this world without becoming it:

- **A delivery-terms field, structured.** Both buyers and sellers on all three
  platforms are told the same thing: know the delivery price before you
  commit (Jiji Delivery makes it payable upfront [[13]](https://jiji.co.ke/faq/184)).
  Our settings page has free-text "How you deliver". A structured version —
  delivery areas picked from the new canonical places, "pay on delivery:
  yes / no / within Lagos", pickup address — can render on the store page, feed
  a "Pay on delivery" filter, and be prefilled into the WhatsApp message so the
  first question in every chat is already answered.
- **Escrow as a referral, not a product.** Jiji's Safe Deal holds the buyer's
  money and releases it 24 hours after delivery, and even Jiji says refunds are
  not guaranteed [[2]](https://www.mypryme.com/blog/how-to-sell-on-jiji-nigeria)
  [[15]](https://www.mypryme.com/blog/buying-phone-or-car-on-jiji-safely). We
  should not hold funds. If buyers keep asking, the right move is a vetted
  third-party escrow link in the buyer-safety page and the chat template —
  decision for the owner (see §5).

### 3.3 Posting and selling speed — Jiji's lessons for a WhatsApp vendor

Jiji's seller guidance is a checklist we can enforce in the form: own photos in
daylight, front/back/fault shots, title with brand + model + condition, *every
attribute filled* because missing fields keep an ad out of filtered results, and
"set your location accurately — many buyers filter by it" [[2]](https://www.mypryme.com/blog/how-to-sell-on-jiji-nigeria)
[[4]](https://makemoney.ng/sell-on-jiji/). Jiji also sells, as premium add-ons,
things that are notable because they are *about the chat*: a "Contact on
WhatsApp" button on up to N ads, SMS alerts on new messages, an extra phone
number on ads [[3]](https://jiji.ng/faq/premium-services-types). Our whole
product is the WhatsApp button; the rest tells us what sellers will pay for.

Gaps:

- **Listing quality score at publish time.** A small "complete your listing"
  meter (photos ≥ 3, all kind attributes filled, price type set, location
  picked from the list) with the concrete effect stated: complete listings rank
  above incomplete ones. Cheap, and it raises the whole catalogue.
- **Condition for goods and vehicles** (new / used / refurbished — Jiji's
  default filter for phones and cars). We have `attributes_json`; this needs a
  first-class column so it can be a filter.
- **Bump / renew.** Jiji's tiers are, mechanically, "auto-renew your ad position
  every 48 h / 24 h / 2 h" plus TOP placements [[3]](https://jiji.ng/faq/premium-services-types).
  Our boosts are a 24 h feature and a 7-day city pin. Add a cheap "bump" that
  refreshes `published_at` (free once a week, points beyond that) and make the
  featured boost auto-renewable. This is the monetisation lever most proven in
  the Nigerian market, and it needs no new infrastructure.
- **Notifications the vendor actually sees.** Jiji charges for SMS on new
  messages. Our chats already land on WhatsApp, so the gap is different: tell
  the vendor when a listing gets its first 50 views, when a review arrives, when
  a report is filed, when a boost ends. Email exists; a WhatsApp Business API
  template later. Response-time measurement (3.1) needs the Android app to
  report "opened chat", which it can do today.
- **Bulk tools for the 100-product vendor.** Konga and Jumia assume a catalogue.
  CSV import and multi-select publish/pause/price-change are deferred in the
  implementation plan; the dropshipping sync already proves the import path.

### 3.4 Discovery — what buyers have been trained to expect

- **"Near me" and delivery radius.** Now that every store can carry a canonical
  place with coordinates, a buyer in Ajah should see Lekki and Ajah vendors
  before Ikeja ones. Jiji's location filter is state + town; we can do better
  with metro → area and distance ordering, without asking for GPS (the chosen
  area is enough).
- **Filters buyers use on the incumbents** and we lack: condition, pay on
  delivery, verified seller, discount % (Jumia), seller score (Jumia). The first
  three fall out of 3.1–3.3.
- **Similar listings and "others from this seller"** on the product page — Jiji
  monetises the Similar Ads slot [[4]](https://makemoney.ng/sell-on-jiji/); for
  us it is first a retention feature, later a boost placement.
- **Saved searches / price alerts.** A buyer account is out of v1 scope; a
  lighter version is a WhatsApp "tell me when a used iPhone 13 under ₦300k
  appears in Lagos" — one opt-in number per search, sent as a template message.
  Depends on the WhatsApp Business API decision.
- **Campaign moments.** Jumia's Black Friday, Mobile Week and Flash Sales (one
  per customer, countdown, "Express" and "Official Store" filters) [[7]](https://www.jumia.com.ng/flash-sales/);
  Konga's month-long Yakata [[12]](https://www.brandiconimage.com/2026/10/konga-set-to-unveil-yakata-2026.html).
  We cannot subsidise prices, but a **"Deals" group** fed by vendors marking a
  listing as discounted (with the previous price shown and a time limit) gives
  the homepage a reason to be visited weekly, and a seasonal landing page is
  mostly content.

### 3.5 Monetisation — what the market has shown it pays for

Jiji's revenue is mostly sellers paying for visibility, in tiers from "2× more
clients" to "500×", with TOP placements, auto-renewal frequency, a profile
website link, an insights report, a feedback-management tool and a personal
manager stacked on top [[2]](https://www.mypryme.com/blog/how-to-sell-on-jiji-nigeria)
[[3]](https://jiji.ng/faq/premium-services-types). Jumia's growth lever in 2026
is **retail media**: sponsored products reaching 28 % of sellers, basic package
illustrated at ₦15,000 [[9]](https://theradar.ng/business/jumia-says-higher-commissions-lifted-its-margin-what-selling-on-jumia-nigeria-costs-now).
Both say the same thing: vendors pay for *being seen*, not for software.

Our plans sell software limits (products, videos). Re-anchor them on
visibility and trust: the badge (3.1), bump frequency and TOP slots (3.3),
"Sponsored" rows on search and category pages, the insights report we already
have the data for. Keep 0 % commission; it is the one line every Jumia and
Konga seller will understand instantly.

## 4. Proposed order of work

Effort: **S** < 3 days · **M** ≈ 1–2 weeks · **L** > 2 weeks. "Needs" lists the
dependency or decision.

### Now (next 4–6 weeks) — trust and the first paid reasons

| # | Item | Effort | Needs | Done when |
|---|---|---|---|---|
| 1 | Render tenure + activity on store and product pages ("On Bizz since …", chats this month, reviews) | S | — | Visible on `/store/:slug` and product cards; no new tables |
| 2 | Listing completeness meter + ranking nudge | S | — | Score shown in the form; `search` orders complete above incomplete within the same promotion rank |
| 3 | Structured delivery terms (areas from canonical places, pay-on-delivery flag, pickup place) | M | Locations (shipped) | Store page section, "Pay on delivery" filter, prefilled first line in the WhatsApp message |
| 4 | Bump + auto-renew featured boost; weekly free bump | S | — | `published_at` refresh with points ledger entry; boost renews until points run out or vendor stops it |
| 5 | Verified ID badge behind Pro/Business, KYC provider integrated, badge rendered everywhere the store name appears; "Verified" search filter | M | Owner: provider and who pays per check (§5) | Pass/fail stored with provider reference only (no document images on our side); badge drops when the plan lapses, verification survives |
| 6 | Condition (new/used/refurbished) as a column and filter for goods and vehicles | S | — | Form, search filter, JSON-LD `itemCondition` |

### Next — discovery and retention

| # | Item | Effort | Needs | Done when |
|---|---|---|---|---|
| 7 | "Near me": distance ordering from the chosen area; metro → area drill-down on search | M | Locations (shipped) | Search with `?area=` orders by distance; city pages show nearest areas first |
| 8 | Similar listings + more from this seller on product pages | S | — | Two rows, no empty states |
| 9 | Deals group: discounted price with previous price and end date; homepage "Deals" tile; seasonal landing page | M | — | Discount % filter; cards show strike-through; expiry enforced server-side |
| 10 | Vendor notifications (first views, review, report, boost ending) by email; "opened chat" event from Android for response-time | M | — | Response time shown once ≥ 10 chats in 30 days |
| 11 | Internal seller score (reviews, upheld reports, freshness, restock honesty) for ranking and the admin watch-list | M | 1, 10 | Admin sees score and reasons; no buyer-facing number yet |
| 12 | Sponsored rows on search and category pages, sold in points | M | 4 | Clearly labelled; capped at 2 per page; reported in analytics |

### Later — needs a platform decision first

| # | Item | Effort | Needs |
|---|---|---|---|
| 13 | WhatsApp Business API: vendor alerts, buyer price alerts / saved searches | L | Meta approval, template costs, owner decision |
| 14 | CSV import and bulk edit for large catalogues | M | — |
| 15 | Buyer accounts (favourites, chat history, alerts) | L | Decision 3 in the README is still "WhatsApp first" |
| 16 | Delivery partner directory per metro (not fulfilment): vetted riders / logistics with price bands, linked from the chat template | M | Partnerships |
| 17 | Escrow referral (third-party), if demand is proven in reports and reviews | S | Owner decision; legal review |

### Deliberately not

- **Holding money or parcels** (JumiaPay/KongaPay escrow, fulfilment
  warehouses, same-day fleet). Breaks the 0 % commission and the "sale happens in
  your chat" promise, and brings Konga's 30 % returns problem with it.
- **Commission** of any kind on enquiries or sales. The incumbents' fee tables
  are our best advertisement.
- **Subsidised flash sales.** We can host deals; we cannot fund them.
- **Mandatory seller training and document KYC to post.** Jumia requires both
  before a seller can list [[6]](https://naijasabi.com.ng/how-to-sell-on-jumia-nigeria-2026-complete-guide/).
  Our five-minute store is the point; verification is a paid upgrade, not a gate.

## 5. Decisions taken (December 2026)

These were the open questions. They are answered, and the answers are binding on
the code until the owner reverses them. Each one is recorded with the reason, so
the next person does not have to re-litigate it from the beginning.

1. **Payments for buyers — refer, don't hold.** No checkout, no escrow, no
   custody of funds. Where a buyer wants protection, the route is a referral to
   a named third party that holds the money (Jiji's Safe Deal is exactly this
   shape, and it has already trained the Nigerian market to expect it). This is
   the roadmap's item 17 and it stays a referral. Anything that makes the
   platform a payment intermediary — cart, refunds, KYC on buyers, dispute
   adjudication — is a different company with a different risk profile, and it
   would make "0 % commission" false unless it were charged for.
2. **Play Billing — deferred.** The app sells nothing, so there is no
   violation, and there is also no revenue to protect. If plans become
   purchasable in-app that is a Play Billing integration and a 15–30 % cut on
   those transactions. Until the app has volume: earn in the app, buy on the
   web.
3. **Fulfilment — no.** No warehouses, no fleet, no drop-off network. The
   vendor's own delivery terms are now structured (`stores.delivers_to`,
   `delivery_fee_minor`, `delivery_eta_days`) precisely so the platform can
   *describe* delivery without ever performing it.
4. **Buyer accounts — yes, and minimal.** Everybody who signs in has an account,
   and most of them are not vendors: they came to save something, report
   something or write a review. Their dashboard now says what an account is for
   instead of asking them to open a shop. Buyer-side order history remains
   deliberately absent, because there are no orders here — the sale happens in
   a chat the platform cannot see, and a page listing zero orders would be a
   fiction.
5. **KYC provider and cost model** for the Verified ID badge — still open. It
   costs real money per check and the badge is a paid-plan feature, so the
   question is which provider and whether it is included in Pro or charged as a
   one-off. Nothing ships until it is answered.
6. **WhatsApp Business API** — still open, and it is a lead-time question rather
   than a design one: Meta's approval takes weeks, so the decision is when to
   start, not whether the deep links work. They do.
7. **Deals** — vendor-declared discounts only. There is no budget to subsidise
   one, and a curated list implies the platform has vetted the price, which it
   has not.

## 6. Sources

1. Jiji — About / How it works: https://jiji.ng/about.html
2. Pryme, "How to sell on Jiji" (19 Oct 2026): https://www.mypryme.com/blog/how-to-sell-on-jiji-nigeria
3. Jiji FAQ — Premium Services types and tiers: https://jiji.ng/faq/premium-services-types
4. MakeMoney.ng, "How to sell on Jiji" (7 Dec 2025): https://makemoney.ng/sell-on-jiji/
5. Liners — Jiji overview, badges, ratings (May 2026): https://liners.com/jiji
6. NaijaSabi, "How to sell on Jumia Nigeria in 2026" (7 Sep 2026): https://naijasabi.com.ng/how-to-sell-on-jumia-nigeria-2026-complete-guide/
7. Jumia Nigeria — Flash Sales page and filters (Nov 2026): https://www.jumia.com.ng/flash-sales/
8. LeadIQ — Jumia Nigeria overview incl. Klump BNPL partnership (July 2026): https://leadiq.com/c/jumia-nigeria/5a1d8f925400005300755f9a
9. TheRadar, "Jumia says higher commissions lifted its margin" (20 Nov 2026): https://theradar.ng/business/jumia-says-higher-commissions-lifted-its-margin-what-selling-on-jumia-nigeria-costs-now
10. Konga Seller HQ: https://shq.konga.com/
11. Konga Seller Handbook 2024 (PDF): https://www-konga-com-res.cloudinary.com/image/upload/v1707226589/sellerhq/docs/Updated_Seller_Handbook_2024.pdf
12. BrandIconImage, "Konga set to unveil Yakata 2026" (22 Oct 2026): https://www.brandiconimage.com/2026/10/konga-set-to-unveil-yakata-2026.html
13. Jiji FAQ — Jiji Delivery for sellers: https://jiji.co.ke/faq/184
14. Jiji FAQ — Verified ID badge and KYC: https://jiji.co.ke/faq/153
15. Pryme, "Buying a phone or car on Jiji: scams to avoid" (19 Oct 2026): https://www.mypryme.com/blog/buying-phone-or-car-on-jiji-safely
16. Jumia Vendor Hub (Mar 2026): https://vendorhub.jumia.com.ng/

Jiji's Delivery and Verified-ID FAQs are published on the Kenyan site; the Nigerian
FAQ index lists the same features ("Safe Deal for sellers", "Verified badge", "Pro
Sales"). Jumia's two public commission pages disagree with each other (6 % vs 6.5 %
on the same example) [[9]](https://theradar.ng/business/jumia-says-higher-commissions-lifted-its-margin-what-selling-on-jumia-nigeria-costs-now); the ranges above are
from secondary reporting and should be re-checked before being quoted to vendors.
