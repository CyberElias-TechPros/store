# Bizz — web vs Android, and what an online store actually needs

Two questions, answered separately because they have different answers.

**Part 1** is a factual comparison of the two codebases as they stand today.
**Part 2** is what is missing when you stop treating Bizz as a "chat handoff" and
start treating it as a store — with a recommendation about which of those things
you should actually build, given that your 0 % commission promise is the product.

Every claim in Part 1 was checked against the source, not remembered.

---

# Part 1 — Disparities between web and Android

## The shape of the two surfaces

| | Web (`bizz.name.ng`) | Android app |
|---|---|---|
| Routes / screens | 45 routes | 12 destinations |
| Buyer: browse, search, product, store, city | Yes | Yes |
| Buyer: saved items | **No** | **Yes** (offline, DataStore) |
| Buyer: search history | **No** | **Yes** (chips, capped at 10) |
| Buyer: price range filter | **Yes** | **No** (server supports it, no UI) |
| Buyer: variants (size/colour) | **Yes** — picker, per-variant price, stock, image, deep links | **No** |
| Buyer: reviews + ratings | **Yes** — read, write, reply | **No** |
| Buyer: report listing / report store | **Yes** | **No** |
| Buyer: policies (privacy, terms, safety, prohibited) | **Yes** — 6 pages | Links out to web |
| Vendor: create product | Yes | Yes |
| Vendor: **edit** product | Yes | Yes |
| Vendor: **variants** in the form | **Yes** | **No** |
| Vendor: **edit store** | **Yes** (`PATCH /stores/:id`) | **No** — create only |
| Vendor: **buy a plan** (Pro / Business) | **Yes** (Paystack) | **No** |
| Vendor: **buy points** | **Yes** (Paystack) | **No** |
| Vendor: points hub, check-in, reward ads | Yes | Yes |
| Vendor: boost product | Points only | Points only |
| Admin: 10 console pages | **Yes** | n/a (correct) |
| Offline | Browser cache only | Real offline for Saved |

## The disparities that actually hurt

### 1. `PATCH /stores/:id` exists and Android cannot call it

The app can *create* a store and can never *change* it. Business name, WhatsApp
number, city, description — all frozen at creation from the phone. A vendor whose
number changes must go to the web. That is the single most likely first support
ticket in the app's life, because a WhatsApp number is the entire contact
mechanism.

`BizzApi.kt` has `myStores()` and `createStore()` and nothing between them.

### 2. Variants are web-only, in both directions

- **Reading:** `product_variants` rows carry SKU, options, price override, stock
  override and an image. The web product page has a full picker and deep links
  (`?variant=AWD-XL-IND`). The mobile serializer (`toProductDetail`) sends no
  variant data at all, so the app shows the parent price and parent stock. A
  vendor selling a shirt in S/M/L shows "₦5,000 · in stock" to app buyers while
  the web says "XL — out of stock".
- **Writing:** `VariantEditor` exists on the web. The Android product form has
  photos (up to 4), price, stock and publish — no variants. So one channel can
  build a real catalogue and the other cannot.

This is the highest-severity disparity because it produces **wrong prices and
wrong availability**, not merely a missing convenience.

### 3. Reviews exist on one surface

Web: read reviews, a rating summary, a write-a-review flow gated on having opened
the WhatsApp enquiry (that gate is deliberate — you refuse to hold money, so an
enquiry is the strongest proof of a real interaction), and vendor replies.

Android: no reviews whatsoever. `toProductCard` and `toProductDetail` send no
rating fields. The home screen's whole pitch is "Trusted by X vendors" while the
product page cannot show a single star.

### 4. The app cannot take money

`/api/v1/monetization/paystack/initialize` and `/plans` are web-only. The Android
`PointsHubScreen` tells the vendor they can "spend points on boosting" and offers
check-in, reward ads and referrals — every *earn* path — and no *buy* path. Plans
are advertised in content and cannot be purchased from the app.

Google Play also requires Play Billing for in-app purchase of digital goods, so
this is not a one-line fix; it is a decision. See §3 of Part 2.

### 5. Smaller ones, same category

| Missing on Android | Why it matters |
|---|---|
| Price range filter UI | Server accepts `min`/`max`; the app never sends them. Web has the inputs. |
| Report listing / report store | The web has `/report/:slug` and `/report/store/:slug` and a moderation queue behind them. App buyers have no way to flag a scam — on the surface most used by the people most at risk. |
| Share a product | **Web is ahead here.** `ShareSheet.tsx` offers native share *plus* a ready-made WhatsApp Status text, on both the product and the store page. Android's `Links.share` is a bare `ACTION_SEND` with name + price + URL — no Status text. Minor, but worth porting the web copy into the app. |
| Deep link coverage | `DeepLink.kt` handles product/store/city. A shared **search** or **category** URL falls back to web. |
| Search history | Android has it (local, 10 entries). The web has no "recent searches". |

## Where the two surfaces disagree in *policy*, not features

**The web's own product page contradicts the web's own variant support.** The
variant picker lets a buyer choose "XL" and the CTA still says "Chat to buy" with
one price — the *selected* variant's price is shown in the picker, but there is
no per-variant availability gate on the CTA. If XL is out of stock and M is in
stock, the page still offers a chat about the item. Worth tightening.

**Store pages cap at 48 products, silently.** `listPublishedProducts(db, {
storeId, limit: 48 })` on both surfaces. A vendor with 60 products has 12 that
cannot be reached from their store page. The homepage got a pager in #42 and a
fix for its deep-link dead end in #44; the store page never got either.

---

# Part 2 — What an online store needs, and what Bizz should build

## First, the tension in the question

You said "let's forget the fact that it connects people to WhatsApp directly."
I want to flag what that costs before answering, because it is not a small
detail — it is the business model.

Your own `docs/feature-roadmap.md` lists as **deliberately not doing**:

- holding money or parcels (no escrow, no fulfilment),
- any commission on enquiries or sales,
- subsidised flash sales,
- mandatory KYC before posting.

Remove the WhatsApp handoff and every one of those reverses. A cart without a
payment rail is not a store; a checkout without escrow puts you in the position
of holding the buyer's money, which is the exact liability the roadmap says you
will not take. So the honest version of your question is:

> **Which store capabilities can Bizz adopt without becoming Jumia?**

The good news: most of them. The research is unambiguous that the three
must-haves are **real-time inventory, secure payment, and a working cart and
checkout** — but that framing assumes a retailer. For a marketplace of
independent sellers, the equivalent is *transactions the seller owns*, and that
is a different and much cheaper feature set.

## The full inventory of what "an online store" means

Cross-referencing the 2026 checklists (emergent.sh, Lucidly, Hostinger,
BigCommerce, Shopify's launch checklist, Vylino's 60-decision guide) collapses to
about 30 capabilities. Here is every one, scored against Bizz today.

Legend: **Have** · **Partial** · **Missing** · **Not applicable / deliberately out**

### Catalogue and product data

| # | Capability | Status | Notes |
|---|---|---|---|
| 1 | Product pages with multiple images | **Have** (max 4) | 4 is low; the research consistently says 5–8 angles plus zoom. No zoom, no video. |
| 2 | Structured descriptions + specifications | **Have** | `attributesJson` per listing kind. Good — most cheap stores lack this. |
| 3 | Variants with own SKU, price, stock, image | **Partial** | Built on web, **absent from Android**, absent from mobile API. |
| 4 | Real stock quantity, not a two-state flag | **Missing** | `in_stock` / `out_of_stock` only. No count, no "3 left", no low-stock alert, no oversell protection. This is the #1 requirement in every checklist. |
| 5 | Draft / published / hidden states | **Have** | Solid. |
| 6 | Bulk import / bulk edit | **Missing** | A 100-product vendor edits one at a time on both surfaces. |
| 7 | Listing quality score at publish | **Missing** | Planned (roadmap item 2). Cheap, high value. |

### Discovery

| # | Capability | Status | Notes |
|---|---|---|---|
| 8 | Site search with partial words, FTS | **Have** | FTS5, prefix matching, typo tolerance absent but decent. |
| 9 | Filters: category, city, price, availability | **Have** (web) / **Partial** (app) | App has no price filter UI. |
| 10 | Sort: relevance, newest, price | **Have** | Four sorts, both surfaces. |
| 11 | Category navigation that matches shopping | **Have** | `CATEGORY_GROUPS` + kinds. |
| 12 | Recently viewed | **Missing** | Both surfaces. |
| 13 | Saved searches / price alerts | **Missing** | Roadmap has it pencilled in. |
| 14 | Recommendations ("more from this seller", "similar") | **Partial** | "More from this store" only. No cross-seller similarity. |
| 15 | Condition filter (new / used / refurbished) | **Missing** | Roadmap item; matters a lot for vehicles and phones. |
| 16 | "Near me" / delivery radius | **Missing** | Locations table shipped; distance ordering not built. |

### Cart and checkout

| # | Capability | Status | Notes |
|---|---|---|---|
| 17 | Persistent cart with quantities | **Missing by design** | The homepage and policy pages state plainly: "There is no cart, no checkout and no payment integration." |
| 18 | Guest checkout | **N/A** | No checkout. |
| 19 | Payment gateway | **Partial** | Paystack integrated — but only for *vendor* monetisation (plans, points), never for a buyer's purchase. |
| 20 | Shipping cost + ETA before payment | **Missing** | No delivery fields at all: no delivery terms, no zones, no fees, no ETA. |
| 21 | Promo codes / discounts | **Missing** | No coupon table, no sale price. A "was ₦50,000 / now ₦40,000" cannot be expressed. |
| 22 | Order record (the thing a store is built around) | **Missing** | `enquiries` stores a token, a product id, a store id and a referrer host — deliberately anonymous, no buyer, no quantity, no address, no status. It is a click counter, not an order. |

### Post-purchase

| # | Capability | Status | Notes |
|---|---|---|---|
| 23 | Order confirmation + transactional email | **Missing** | The only transactional mail is the sign-in link. Nothing tells a vendor an enquiry arrived except a push token they may not have. |
| 24 | Order status lifecycle | **Missing** | No concept of pending/paid/shipped/delivered. |
| 25 | Order tracking for the buyer | **Missing** | Nothing to track. |
| 26 | Returns / refunds policy and flow | **Missing** | No returns page. Jiji's own refund FAQ is instructive: balance top-ups non-refundable, active boosts non-refundable, failed/duplicate payments reviewed case by case, and *a named support address and a transaction-history screen* to start the request. You have the support address; you have no transaction history screen for vendors. |
| 27 | Buyer account with order history | **Missing** | Accounts are vendor-shaped. A buyer never signs in. |
| 28 | Wishlist | **Have** (app only) | Web has none. |

### Trust, content, ops

| # | Capability | Status | Notes |
|---|---|---|---|
| 29 | Reviews with ratings | **Have** (web) / **Missing** (app) | |
| 30 | Verified-seller badge | **Partial** | `verifiedBadge` exists on plans; nothing awards or displays it as a trust signal on listings. |
| 31 | Policies: privacy, terms, safety, prohibited, rules | **Have** | Better than most. |
| 32 | FAQ / self-serve help | **Partial** | `how-it-works`, `buyer-safety`; no FAQ page, no help centre. Matches Jiji's structure minus the depth. |
| 33 | Support channel | **Partial** | `SUPPORT_EMAIL` + a contact route. No ticket system, no chat. |
| 34 | Analytics: views, conversion, revenue | **Partial** | `daily_stats`, view counts, WA clicks. No funnel (view → enquiry → sale is unknowable, and will stay unknowable while the sale happens in WhatsApp). |
| 35 | SEO: structured data, sitemaps, canonicals | **Have** | Strong — 5 sitemaps, JSON-LD, image sitemaps. |
| 36 | Ad pixels / GA4 ecommerce events | **Missing** | No analytics tag at all. |

## What I think you should actually build, in order

I have ranked this by **user harm prevented per unit of work**, not by how
impressive it looks. The top of this list is not cart and checkout.

### Tier 1 — correctness. Build these first, they are cheap and they are bugs

1. **Real stock quantity.** Replace the two-state flag with a number.
   `stock_status` + `stock_quantity`. Show "Only 3 left" above 0 and under some
   threshold, "Sold out" at 0, and hide the chat CTA when sold out. This is the
   single most-cited store requirement, it is a column and a form field, and it
   fixes the most common trust failure on the platform: chatting about something
   that is gone.

2. **Variants end-to-end, or variants hidden.** Either ship variant read+write to
   Android and into the mobile API, or stop letting web vendors create variants
   that the app will then misrepresent. The current state is the worst option
   because it shows *confidently wrong* prices on a channel.

3. **Store page pagination.** The 48-product cap is silent and both surfaces
   share it. Reuse the homepage pager.

4. **`PATCH /stores/:id` from the app.** One API method, one form. Fixes the
   "my number changed and I'm on my phone" dead end.

5. **Report listing / store from the app.** The moderation queue already exists.

### Tier 2 — the store-shaped things, without becoming Jumia

6. **Sale prices.** `compare_at_price_minor`. Show a struck-through original and a
   percentage. Every checklist says the discount display lifts conversion, and it
   costs one nullable column. This gives vendors a reason to run a promo without
   you funding one.

7. **Delivery terms as structured data, not prose.** Per store: delivers to
   (cities/states), typical time ("1–2 days in Port Harcourt"), fee. Shown on the
   product page and in the chat template. Your roadmap already flags this. It is
   the highest-value *text* on the page — "48 % of abandonment is surprise cost".

8. **Enquiry becomes an optional structured request.** Not a cart. A form on the
   product page: "Ask about this — quantity, delivery address, note." That writes
   a row to `enquiries` with content, and the vendor gets a push. The chat still
   happens; it just starts with the facts already collected. This is Jiji's
   model and it is compatible with 0 % commission.

9. **Vendor order inbox.** A list of those enquiries, grouped by product, with a
   one-tap "reply on WhatsApp". Now "14 chats started" on the homepage becomes a
   thing a vendor can act on rather than a vanity number.

### Tier 3 — the ones that need a decision from you

10. **Buyer accounts.** Needed for order history, saved searches, price alerts.
    Also the only way to make a buyer's enquiry history exist. Medium effort,
    unlocks a lot.

11. **Payments for buyers.** This is where you must decide. Three options:

    - **Stay out.** Keep "no checkout, no money held." Add the structured enquiry
      and delivery terms from Tier 2. This is Jiji's position, it is coherent
      with everything you've promised, and it requires nothing from you legally.
    - **Refer, don't hold.** Deep-link to a third-party escrow (Jiji's Safe Deal
      is exactly this: a partner holds the money, the seller ships, release on
      confirmation). You take a referral fee or nothing. No balance sheet risk.
      Your roadmap already has this as item 17.
    - **Become a payment intermediary.** Cart, checkout, escrow, refunds, KYC,
      disputes. This is a different company with a different risk profile, and it
      makes "0 % commission" false unless you charge for it — which is what the
      commission *is*.

    I would take the second. It is the only one that gives a buyer protection
    without giving you custody of funds, and Jiji has already trained the
    Nigerian market to expect exactly that flow.

12. **Play Billing for vendor monetisation.** Google requires Play Billing for
    in-app purchase of digital goods. Right now the app sells nothing, so there
    is no violation — and also no revenue. If you want plans purchasable in-app,
    that is a Play Billing integration and a 15–30 % cut on those transactions.
    The alternative is what the app does today: earn-only in the app, buy on the
    web. That is legal and simple, and I would keep it until the app has volume.

13. **Fulfilment.** Do not. Your roadmap is right. No warehouses, no fleet.

## The one metric you are missing

Every store checklist ends at "can I measure view → cart → purchase?" You cannot,
and you never will while the sale completes in WhatsApp — that is the price of
the model, and it is a fair price. But you can measure the funnel up to the chat:
**product view → enquiry minted → WhatsApp opened → vendor marked it sold.**
`products.view_count` and `products.wa_clicks` exist and nothing rolls them into
a conversion rate a vendor can see. Add "this listing got 40 views and 3 chats
this week" to the vendor's product row. It is one query and it is the only
feedback loop a vendor has for improving a listing.

---

# Appendix — exact file references

Disparities, for whoever implements them:

| Finding | Where |
|---|---|
| No store edit in app | `android/.../data/api/BizzApi.kt:221` (`myStores`), no `patchStore`; server side `src/modules/stores/routes.ts:71` |
| Variants absent from mobile API | `src/modules/mobile/serialize.ts:157` `toProductCard`, `:212` `toProductDetail` |
| Variants web-only in the form | `app/routes/dashboard.products.$id.tsx:16` imports `VariantEditor`; no equivalent in `ProductFormScreen.kt` |
| Reviews absent from mobile API | `src/modules/mobile/serialize.ts` — no rating fields |
| No Paystack/plans in app | absent from `BizzApi.kt`; server `src/modules/monetization/routes.ts:53,157` |
| No price filter UI in app | `SearchScreen.kt` has category/city/in-stock/sort chips only |
| No report flow in app | web routes `app/routes/report.$slug.tsx`, `report.store.$slug.tsx` |
| Store page 48 cap | `app/routes/store.$slug.tsx:53`; mobile `src/modules/mobile/routes.ts:190` |
| No stock quantity | `src/lib/db/schema.ts:310` `products` — `stock_status` enum only |
| No sale price | same table — `price_minor` only, no `compare_at` |
| Enquiry is a token, not an order | `src/lib/db/schema.ts:411` |
| No delivery fields | `stores` table, `schema.ts:197` |
| Reviews gate on enquiry | `src/modules/reviews/routes.ts:43` `eligibility` |
| Cart/checkout stated as absent | `src/modules/content/platform.ts:78,86,136` |
