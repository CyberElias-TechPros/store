# Beyond the storefront — what else Bizz can be

_Written 10 December 2026. A strategy document for the owner to accept, reorder or
strike. Nothing in it is committed work. It complements
[`feature-roadmap.md`](./feature-roadmap.md), which asks what to copy from Jiji,
Jumia and Konga; this one asks a different question — **what else can Bizz sell
its users, so that it stops being "a website for WhatsApp vendors" and becomes
the app a Nigerian vendor opens every day.**_

> **Built.** The eleven sections below are no longer a proposal; they were
> implemented in the repository on 10 December 2026. §12 lists the code, the
> routes and the migration so the document and the product cannot drift apart.
> One decision changed on the way in: buyer **"notify me" runs on persistent
> in-app notifications and email, with no SMS** — see §3.6.

---

## The short answer

1. **Don't add categories of products — add categories of *problems* around the
   sale.** The vendor's day is: find buyers, look legitimate, answer chats, quote,
   get paid, keep records. Bizz solves only the first today.
2. **The biggest missing surface is the conversation, not the catalogue.** A light
   inbox that logs what happened in each WhatsApp chat (won / lost / ghosted, with
   a note) is the only realistic path from a weekly app to a daily one.
3. **A "Trust Passport" is the moat.** Verified ID + CAC registration + tenure +
   response time + dispute record, rendered as a page and a badge the vendor can
   put everywhere. It is what buyers actually want and what lenders will pay to see.
4. **Records are a 2027 tailwind nobody else is catching.** Receipts now, invoices
   next, NRS e-invoicing (emerging taxpayers go live 1 July 2027) as the Business-tier
   hook.
5. **Demand-side utility beats more listings.** A "request board" (buyers post what
   they want, vendors reply) fixes cold-start demand and gives vendors a daily reason
   to open the app.
6. **Stay referral-shaped on money.** Payment links, escrow, working capital,
   insurance: introduce, never hold. 0 % commission stays literally true.

---

## 1. The honest starting point

Today Bizz is one thing done well: a permanent, Google-indexable catalogue for a
vendor who sells in WhatsApp chat, with the sale itself deliberately left in the
chat. That is a real product with a real wedge, and the market numbers say the
wedge is bigger than it looks:

- WhatsApp is used by **96.5 % of Nigerian internet users aged 16+**, the highest
  of any platform in the country (DataReportal, _Digital 2026: Nigeria_).
- **56 % of Nigerian MSMEs rely solely on social media for online sales**, and a
  further 19 % combine social with other channels; social-commerce transaction
  value is put at **$2.04 bn (2025) → $3.96 bn (2030)**, growing faster than
  conventional e-commerce.
- NIBSS data reported in 2026 puts **67 % of Nigerian online purchases starting
  with a chat conversation**, against ~22 % globally.
- Modelling puts **~$6 bn/year of peer-to-peer trade through WhatsApp alone**,
  and 7–10 m Nigerians earning primary income from digital microbusinesses.

So the demand is not the question. The question is **frequency and surface area**.
A storefront is opened when a vendor posts (once or twice a week) and when a
buyer is deciding (a few times a month). Apps in the "multifunctional" category —
WeChat, Grab, Gojek, and locally Moniepoint, OPay, PalmPay — win because one
high-frequency behaviour pulls every other service behind it. Gojek started with
rides because a ride is a several-times-a-week event; WeChat started with chat.
Neither started with a catalogue.

**Bizz already owns a high-frequency behaviour. It just doesn't own the app for
it.** The vendor is in WhatsApp all day, every day. The moment Bizz stops treating
that conversation as something that happens *off-platform* and starts treating it
as the thing it helps manage, the frequency problem disappears — and every other
service in this document becomes an attach to a daily habit instead of a
standalone upsell.

That is the whole thesis:

> **Bizz should not become a marketplace with more things in it. It should become
> the vendor's operating system for demand, trust and records — the app that sits
> around the WhatsApp conversation, never inside it.**

The category to win is therefore not "Nigerian e-commerce" (Jumia, Jiji, Konga
own the vocabulary) and not "super app" (that needs a wallet and a licence). It is
**the merchant operating layer for social commerce** — a category that is
currently occupied by nothing, because Jiji stops at the ad and Moniepoint starts
at the POS terminal. The vendor who sells from her phone, gets paid by transfer,
and delivers by rider falls between the two.

---

## 2. The fences and the five tests

The binding decisions in [`feature-roadmap.md` §5](./feature-roadmap.md) still
hold and are not re-opened here: no custody of buyer funds, no fulfilment, no
commission on sales, no checkout. Anything below is shaped to live inside those
fences. Where an idea looks like it breaks one, it is **referral-shaped**: Bizz
introduces, the licensed third party performs, Bizz may take a referral fee for
the introduction and says so.

Every proposal in §3 was scored against five tests. A feature that fails two or
more is not in the plan.

| Test | The question |
|---|---|
| **Found** | Does it make the vendor or listing easier to discover — on Google, in search, on WhatsApp itself? |
| **Trusted** | Does it give a stranger a reason to believe this seller, and to pay before delivery? |
| **Fast** | Does it shorten the path from "I have stock" to "a buyer is in my chat"? |
| **Paid** | Will a vendor pay for it, or will it make a paid tier obviously worth its price? |
| **Repeat** | Does it bring the vendor back tomorrow, or only when they post? |

Two constraints sit underneath all five: it must work on a ₦40–60k Android phone
over a 3G connection, and it must be cheap enough for a free tier to be genuinely
useful. Anything requiring a laptop, a card reader or a warehouse is out.

---

## 3. Nine surfaces, ranked by leverage

Effort: **S** < 1 week · **M** 2–6 weeks · **L** > 6 weeks, at current team size.

### 3.1 Trust Passport — the identity and legitimacy layer

**What it is.** A verified business identity that follows the seller. Not just an
ID check on one account: a small, checkable record — who they are, since when,
what they sell, how fast they answer, how many disputes were upheld against them,
and a link anyone can open to confirm it.

**Why users care.** Trust is the tax on every WhatsApp sale. A buyer transferring
₦85,000 to a stranger is doing risk maths that the vendor cannot help with. Every
other problem in Nigerian social commerce — advance-fee fraud, fake alerts, "send
location" — is downstream of that. The vendor's own incentive is stronger: a
badge is the cheapest way to charge more and close faster.

**What ships, in order:**

1. **Tenure and activity, today, for free.** "On Bizz since March 2026 · usually
   replies in under an hour · 42 enquiries this month · 4.8 from 17 reviews."
   Costs nothing; the fields already exist (`stores.createdAt`, `enquiries`,
   review summaries). Response time needs one event from the Android app
   (`opened_chat`) — see [`feature-roadmap.md`](./feature-roadmap.md) item 10.
2. **ID verification (the open decision).** The `verifiedBadge` entitlement is
   already sold on Pro/Business and rendered nowhere. Resolve §5.5 of the other
   roadmap — provider (SmileID / Dojah / Prembly), who pays the per-check fee, and
   what is stored. Recommended shape: **one paid check as an add-on or bundled
   into a 12-month Pro**, pass/fail plus provider reference stored, no document
   images held by Bizz.
3. **CAC / business-name check.** Many vendors have a registered business and no
   way to show it. Verify the CAC number (or accept a certificate image for
   human review at first), and render "Registered business · RC 1234567". This
   is the signal that matters for a buyer spending six figures, and it is the
   natural gateway to invoicing (3.3) and supplier credit (3.7).
4. **A public trust page** — `/verify/:handle`, a server-rendered page with the
   checks, the tenure, the review record, and a QR code the vendor can print on a
   receipt or put in a bio. This is the piece that turns trust into distribution:
   every printed QR is an inbound link.
5. **An embeddable badge** — one line of HTML for the vendor's Instagram bio
   link, Linktree, or a poster. Same data, different surface.

**Money.** The badge is the reason to upgrade, exactly as Jiji uses it. Price the
check as a one-off (₦2,000–₦5,000, covering the provider fee) and the *page* as a
Pro/Business entitlement. Do not make verification a condition of posting — the
five-minute store is the product.

**Effort.** M (identity provider integration) + S (tenure, trust page).

**Defensibility.** A verified-seller graph with response times and dispute
history, accumulated over years, cannot be copied by a competitor launching next
quarter. It is also the underwriting input for every money-adjacent product later
(§3.4) — which is why it is first.

---

### 3.2 Inbox — the frequency engine (the single most valuable addition)

**What it is.** A light inbox and customer record built around the enquiries Bizz
already generates. Every tracked WhatsApp link is currently a dead end: the vendor
learns a chat happened, then loses the thread. Inbox closes the loop — the vendor
logs what happened (asked price, bought, ghosted, wants size 42), and Bizz turns
those logs into a customer list, a repeat-sales list, and a response-time score.

**Why it is the highest-leverage thing on this list.** It is the only proposal
that turns a weekly app into a daily one, it uses data Bizz already creates, and
it is the foundation for four other surfaces (notifications, quotes, credit
readiness, service reminders). Without it, everything else is a tool the vendor
visits occasionally. With it, Bizz becomes the place the vendor checks after every
chat.

**What ships, in order:**

1. **Enquiry log with an outcome.** Each enquiry row gains a lightweight state the
   vendor can set in two taps from the dashboard or Android notification:
   `new → replied → negotiating → won → lost → no reply`, plus an optional note
   and amount. One tap, not a form. This alone produces the response-time metric
   and the "chats this month" number the storefront wants.
2. **Customers, derived not entered.** A `customers` table keyed on the vendor's
   own label (phone number or name), built from those logs. No buyer accounts, no
   buyer PII collected by Bizz beyond what the vendor types — which keeps the
   NDPA surface small (see §9).
3. **Labels / segments.** Mirror the labels vendors already use inside WhatsApp
   ("VIP", "owes", "Lagos delivery"). Then make them useful: "message your 14 VIP
   customers about the new stock" generates a **tap-to-send list** — not an
   automated blast, a queue of pre-filled chat links the vendor works through, so
   nothing depends on the Business API.
4. **WhatsApp Business API, utility templates only.** When the platform decision
   is finally taken, use it first for what vendors actually need and what costs
   ~₦9 rather than ~₦75: *"your order is ready"*, *"back in stock"*, *"your
   appointment is tomorrow"*. Meta's Nigerian rates from 1 October 2026 are
   **$0.0516 marketing / $0.0067 utility / $0.0067 authentication / 1,000 free
   service messages per number per month** — so a "notify my customers"
   feature priced as a marketing blast is 8× more expensive than the same feature
   framed as an order/stock update. Design for utility categories and let the
   platform absorb the BSP fee inside the plan. This is the difference between a
   viable add-on and a money-loser.
5. **Follow-up nudges.** "You had 6 enquiries this week and marked none of them.
   Two buyers asked about the same bag — still in stock?" This is where the daily
   habit is manufactured, and it costs Bizz nothing to send (in-app + email).

**Money.** Bundled into Pro. The paid upgrade is capacity (customers, labels,
API messages per month), not access to the inbox.

**Effort.** M for 1–3; L for 4.

**Guardrail.** Bizz must never read the chat. It records what the vendor tells it.
That is both a privacy necessity and a trust promise worth advertising: *"We never
see your messages."*

---

### 3.3 Records — invoices, receipts and the 2027 compliance tailwind

**What it is.** A receipt and invoice generator that lives where the catalogue
already lives, and that is ready for Nigeria's e-invoicing regime before the
regime reaches Bizz's users.

**Why now.** The Nigeria Revenue Service (successor to FIRS) is phasing in
mandatory e-invoicing under the Nigeria Tax Administration Act 2025:

| Band | Annual turnover | Go-live | Enforcement |
|---|---|---|---|
| Large | above ₦5 bn | live | from July 2026 |
| Medium | ₦1 bn – ₦5 bn | 1 July 2026 | Jan–Mar 2027 |
| Emerging | below ₦1 bn | **1 July 2027** | **Jan–Mar 2028** |

A cleared invoice needs an **Invoice Reference Number and QR code**, issued
through an NRS-approved Access Point Provider; invoices without an IRN stop being
recognisable — buyers cannot claim input VAT on them. Bizz's core user is an
*emerging* taxpayer with 15–18 months of runway, and its larger vendors are buying
from medium taxpayers who will soon demand compliant invoices. That is a rare
thing: a regulatory deadline that arrives exactly when a product is ready to serve
it, with a competitor set (Jiji, WhatsApp itself) that has no reason to solve it.

**What ships, in order:**

1. **Receipts from the WhatsApp flow.** "Sold — send receipt." Takes the product,
   price, quantity, delivery fee; produces a clean PDF/PNG with the store's
   verified badge, terms, and a link back to the storefront. Useful on day one
   with zero regulation, and it makes 3.1 visible in the physical world.
2. **Invoices with the fields the NRS standard expects** (seller Tax ID, buyer
   details, line items, VAT where applicable, currency, IRN/QR placeholders).
   Ship the structure now; wire a provider later.
3. **A records export.** Sales recorded by the vendor (not observed by Bizz) can
   be exported as CSV for Zoho Books, QuickBooks or a bookkeeper. Moniepoint has
   already proved vendors will pay for bookkeeping at **₦6,000–₦8,500/month**
   (Moniebook); Bizz should not build a ledger, it should be the *source* of clean
   sales records for whoever does.
4. **E-invoicing via an Access Point Provider** when the 2027 date approaches —
   as a partner integration inside Business, not a compliance product Bizz
   operates itself.

**Money.** Receipts free (they market the store). Invoices on Pro. The
e-invoicing integration is the strongest reason a growing vendor ever has to move
from Pro to Business, and the strongest reason not to leave Bizz when they outgrow
the storefront.

**Effort.** S (receipts) → M (invoices) → L (APP integration).

---

### 3.4 Money-adjacent services — refer, don't hold

The fences forbid custody. They do not forbid **being the place where the vendor
finds the right financial product**, and that is where the margin in this market
actually sits.

| Service | Shape | Who performs | Bizz's revenue |
|---|---|---|---|
| **Payment links** | Vendor connects a Paystack/Flutterwave/Moniepoint payment page; Bizz generates a per-listing link so the buyer pays before pickup | PSP | Optional referral/affiliate share; the real value is fewer fake-transfer disputes |
| **Escrow referral** | "Want protection? Use [provider]." Linked from buyer-safety and the chat template | Licensed escrow | Referral fee |
| **Working-capital referral** | Verified, active stores with a transaction log are exactly the profile a lender wants. Bizz pre-qualifies and introduces | MFB / lender | Lead fee or revenue share |
| **Insurance referral** | Stock or gadget cover for the vendor, device cover for the buyer | Insurer | Commission |
| **BNPL referral** | Buyer wants to pay in 3; the vendor's PSP already offers it | PSP | Affiliate |

Two rules keep this clean: **Bizz never touches the money and never adjudicates a
dispute**, and **every referral is labelled as a paid introduction**. Lenders will
pay for pre-qualified leads in a market where underwriting informal sellers is the
bottleneck; the Trust Passport (§3.1) plus the enquiry log (§3.2) is precisely the
data that makes a lead worth paying for. Start with one PSP and one lender, signed
per-partner, not as a platform-wide promise.

**Effort.** S per integration (a link, a tracking token, a disclosure), M for the
lender data-sharing contract.

---

### 3.5 Services, bookings and quotes

Bizz already carries services and jobs as listing kinds, and the sellers in those
kinds have a different, more valuable problem than goods sellers: **their inventory
is time**. A tailor, caterer, photographer, makeup artist or repairer needs a
calendar, a deposit and a reminder, and is currently running all three in WhatsApp
DMs.

- **Availability slots** on the service listing ("Saturdays, 10:00–16:00, 3 slots").
- **Booking request** → creates an enquiry of kind `booking`, with date/time, and
  a prefilled WhatsApp message containing the slot so the vendor only confirms.
- **Deposit via the vendor's own payment link** — Bizz does not hold it.
- **Reminder** via a utility template (₦9) the day before, which measurably cuts
  no-shows and is the sort of small operational win vendors tell other vendors
  about.
- **Quote request (RFQ)** for jobs and custom work: buyer states budget and
  deadline, vendor responds with a structured quote that becomes an invoice
  (§3.3) if accepted.

**Why it matters strategically.** Service providers are higher-frequency, higher
ticket and more loyal than goods sellers, and no Nigerian marketplace serves them
well — Jiji is ads, Jumia doesn't do services. A booking calendar is also the
second daily-use surface after Inbox.

**Effort.** M.

---

### 3.6 Buyer-side utility — small features, compounding habit

Everything above serves the vendor. A marketplace also needs reasons for buyers to
come back without being sent a link. All of these are cheap and none require a
buyer account to be useful.

- **Saved items and "notify me".** Save locally (no account); "tell me when this
  is back" asks for nothing but a tap, because the buyer already has an account
  with Bizz. The alert is **persistent and free to send**: a row in the
  notification centre, a web-push/FCM notification to the Android app, and an
  email through the same `mailer.ts` that carries magic links (Resend, with the
  Brevo fallback). **No SMS, and no SMS line in the cost model** — SMS in Nigeria
  is the one channel that charges per message *and* charges for delivery failure,
  on a notification that is by definition low urgency. WhatsApp utility templates
  (~₦9/message) stay the later upgrade once volume justifies the Business API;
  until then the email is what makes "tell me when this is back" a promise the
  platform can keep for ₦0.
- **Request board ("I'm looking for…").** The reverse marketplace: a buyer posts
  what they want (size, budget, area, deadline), matching vendors see it and
  reply. This solves the discovery problem from the demand side, gives vendors a
  reason to check Bizz daily, and produces the best content on the site for SEO
  ("where to buy X in Y"). It is also the most natural way to reach buyers who
  don't yet know any vendor — the cold-start problem a catalogue alone never
  solves.
- **Price and availability context.** "12 sellers list this in Lagos, ₦18k–₦26k."
  No transactions needed; just catalogue data. This is the single strongest
  argument for a buyer to check Bizz before messaging, and it feeds the deals
  group already proposed.
- **A "check a seller" tool** — paste a store link or phone number, see the trust
  record. Useful even for sellers not on Bizz ("we have no record of this
  number"), which makes it the kind of page people share in group chats.

**Effort.** S each.

---

### 3.7 Bizz Supply — the second side of the market

A wholesale layer for the vendors themselves. A boutique in Surulere buying from
a wholesaler in Balogun, or a gadget seller sourcing from Computer Village, is
doing exactly what Bizz already does — browsing a catalogue, then negotiating in
WhatsApp — just with a different buyer.

- Wholesale listings: MOQ, tiered price, "carton of 12", lead time, terms.
- Verified wholesalers only (reuse 3.1), because the fraud risk is larger per
  transaction.
- **Trade credit is the eventual product** (referral-shaped, per §3.4): retailers
  buying repeatedly from the same verified wholesaler are the cleanest credit
  book in the market.

**Why it is strategically interesting.** It gives Bizz a second user type with
much higher order values, it makes the platform useful to the vendor *as a buyer*
(one more daily reason to open it), and it turns the catalogue into a supply
chain rather than a shop window. It also compounds the trust graph in both
directions.

**Risk.** Wholesale listings invite haggling and off-platform leakage, and
verifying suppliers properly is real work. Start with one corridor (one market,
one category) as a curated pilot, not a new top-level section.

**Effort.** M (listings + MOQ fields) + L (credit, later).

---

### 3.8 Knowledge and community

Vendors' most common questions are not about software: how to price, how to
photograph a product, how to write a listing that ranks, how to handle a
difficult buyer, when to raise prices. Bizz can answer these better than anyone
because it can see what actually gets clicked and what actually sells.

- **Bizz Academy**: 3–5 minute lessons in the dashboard, each tied to an action
  ("add 3 photos" → the lesson then the button). Not a course library; a nudge
  engine with a curriculum.
- **Benchmarks**: "Stores like yours get 38 % of enquiries from Google. You get
  12 %." This is the single most persuasive upgrade prompt in any SaaS, and Bizz
  has the data to produce it honestly.
- **Market signals**: "Search demand for 'wedding guest dress' in Lagos is up
  40 % this month." Sourced from Bizz's own search logs, aggregate only.
- **Community**: a moderated WhatsApp community or group per city/category. Low
  cost, high retention, and it gives vendors a reason to bring other vendors
  (which is already how the referral codes work).

**Effort.** S–M, mostly content. **Money.** Indirect: it raises plan conversion
and lowers churn more reliably than any feature.

---

### 3.9 Open platform — let partners add the services Bizz shouldn't build

The final surface, and the one that makes "multifunctional" true without Bizz
building everything: a **partner directory and a small public API**.

- Directory: vetted riders and logistics (per metro, with price bands — already
  proposed as item 16 in the other roadmap), photographers, packers, printers,
  bookkeepers, CAC/tax agents, insurance brokers. Each listing is a referral,
  each referral can be paid.
- API: read-only product/store data for the vendor's own site, a Zapier-style
  webhook for new enquiries, and a feed other tools can consume. This is how the
  "app for other apps" role is played without a mini-program runtime.
- Only later, if ever: a genuinely open mini-app layer. The super-app literature
  is blunt about the preconditions — SDK, review process, revenue share, developer
  support — and Bizz is years from that. An API plus a curated directory gets 80 %
  of the value for 5 % of the work.

**Effort.** M for the directory, L for a stable public API.

---

## 4. If only four things get built

Everything above is ranked; this is the shortlist that actually changes Bizz's
category position. Each is chosen because it compounds the others.

| # | Bet | Why it is the one | What it unlocks |
|---|---|---|---|
| **1** | **Inbox + customer log** (§3.2) | The only path from a weekly app to a daily one, using data Bizz already creates | Response time, repeat sales, credit-readiness, every notification feature |
| **2** | **Trust Passport** (§3.1) | Turns a commodity storefront into a credential; the moat that survives a competitor copying the catalogue | Verified filter, referral revenue, lender partnerships, the badge everywhere |
| **3** | **Records: receipts → invoices** (§3.3) | A regulatory deadline in 2027 that nobody else in this category is preparing for, starting with a receipt that is useful today | Business-tier justification, bookkeeping exports, e-invoicing as a moat |
| **4** | **Request board** (§3.6) | Solves the cold-start demand problem and gives vendors a daily reason to check in | Buyer-side habit, SEO content, an answer to "why not just Google?" |

Order matters: **1 → 2 → 3 → 4**, because Inbox produces the signals Trust
Passport publishes, and Trust Passport is what makes Records and referrals worth
anything.

---

## 5. What this looks like as an app

"Multifunctional" has to be legible in the navigation, or it is just a features
list. A five-surface structure, each with one job:

```
Home        →  what needs me today (new enquiries, unanswered, boost ending,
               stock low, benchmark vs similar stores)
My shop     →  catalogue, storefront, listing quality, boost/bump
Inbox       →  enquiries → outcomes, customers, labels, follow-ups
Money       →  receipts, invoices, records export, plan, points, referrals
Learn       →  academy, benchmarks, market signals, community
```

The rule: **Home is a to-do list, not a dashboard.** Every card on it is an action
that takes under ten seconds. That is what separates a daily app from a reporting
app, and it is what Moniepoint, OPay and PalmPay all get right — the notification
is the product.

---

## 6. Pricing architecture

Current ladder is Free / Pro ₦3,500 / Business ₦10,000 with points packs at
₦500–₦5,000. The expansion makes the ladder sell *outcomes* instead of product
limits.

| Tier | Price | Sells | Add-ons |
|---|---|---|---|
| **Starter** (free) | ₦0 | Permanent store, 15 listings, 2 photos each, tracked WhatsApp links, receipts, tenure | — |
| **Pro** | ₦3,500/mo | 100 listings, Inbox + customers, response-time badge, invoices, 1 verified check/year, saved-search alerts | Extra verified checks, notify packs |
| **Business** | ₦10,000/mo | Unlimited listings, staff accounts, multi-store, e-invoicing integration, API/webhooks, priority support, 4 verified checks | Supply listings, sponsored placements, lender introductions |
| **Points** | ₦500–₦5,000 | Boosts, bumps, extra AI listings, sponsored rows | — |

Anchors worth respecting: Moniebook is ₦6,000–8,500/month for far heavier
bookkeeping software; a WhatsApp marketing message costs the vendor ~₦70 in Meta
fees alone; Jiji's premium tiers are the market's proof that vendors pay for
visibility. Business at ₦10,000 only holds if it includes something operational
(Inbox capacity, e-invoicing, staff, API) — otherwise the honest price is lower.

**Revenue mix this implies**, at a hypothetical 1,000 active stores with 12 %
paid conversion:

- 120 paid stores, blended ₦5,000/mo → **~₦600k/month recurring**
- points/boosts, assuming a third of paid stores spend ₦1,500/mo → **~₦60k/month**
- referral fees (payments, lending, insurance, logistics) — the upside line, and
  the only one that scales with vendor revenue rather than vendor count
- no commission on sales, ever — that is the marketing promise and should stay
  literally true

Whatever the conversion, the structural point stands: **subscriptions pay for the
product, referrals pay for growth, and 0 % commission is the story that gets
vendors in the door.**

---

## 7. Sequencing

Three horizons, each with an exit gate. No horizon starts before the previous
gate is met — this is the discipline that stops a multifunctional app from
becoming five half-products.

### Horizon 1 — 0–90 days: frequency and trust, no new platform dependencies

Tenure/activity on store pages · enquiry outcomes + response time · receipts ·
listing completeness · labels and tap-to-send follow-ups · request board (v1) ·
benchmarks in the dashboard.

**Gate:** ≥ 25 % of active vendors set an outcome on an enquiry in a week, and
median time-to-first-reply falls. If vendors won't tap two buttons after a chat,
Inbox is wrong and the Business API dependency should not be bought.

### Horizon 2 — 3–9 months: the paid reasons

ID verification (decision §5.5 resolved) · trust page + embeddable badge ·
invoices · **buyer "notify me" on in-app + email (shipped in Horizon 1 instead,
because it needed no new vendor)** · WhatsApp Business API for utility templates
(optional, only once message volume pays for it) · service bookings · partner
directory v1 · Supply pilot in one corridor.

**Gate:** paid conversion ≥ 8 % and a measurable lift in repeat enquiries per
store. If the API messages don't earn their cost, keep the tap-to-send queue and
drop the automation.

### Horizon 3 — 9–18 months: the moat and the second side

E-invoicing via Access Point Provider ahead of the July 2027 date · lender and
insurance referrals with signed partners · public API/webhooks · Supply beyond the
pilot · multi-store and staff permissions for Business.

**Gate:** at least one referral line contributes > 10 % of revenue, and Business
tier retention beats Pro.

---

## 8. What not to build

The category's graveyard is full of apps that added a service instead of adding
value. These are excluded on purpose, with reasons:

- **A wallet or stored balance.** Requires a licence, invites fraud, and makes
  "0 % commission" negotiable. Payment links and referrals give the vendor the
  same outcome.
- **Escrow, refunds, dispute adjudication.** A different company with a different
  risk profile; refer it out.
- **A cart and checkout.** The fence that makes Bizz cheap to run. A basket that
  hands off to WhatsApp already exists and is the right ceiling.
- **Commission on sales.** The one line every Jumia/Konga seller understands
  instantly. Losing it for a few percent of GMV is a bad trade.
- **Delivery fleet, riders, drop-off points.** Operations-heavy, margin-thin, and
  the fastest way to inherit Konga's 30 % returns problem.
- **A social feed.** Vendors already have WhatsApp Status, Instagram and TikTok.
  Bizz will not win attention from those, and a feed without a follow graph is a
  dead page.
- **Lending Bizz underwrites.** Referral only, until there is a licensed partner
  and a proven data set. Do not become a lender by accident.
- **A buyer subscription.** Buyers are not the paying side in this market; they
  are the reason vendors pay.
- **Crypto / "web3 receipts".** No user problem, all of the regulatory risk.

---

## 9. Compliance and platform guardrails (which are also product opportunities)

| Obligation | What it means | What Bizz ships so it stops being the vendor's problem |
|---|---|---|
| **NDPA 2023 + GAID 2025** | Applies to every controller with no size exemption; processing data of >200 people in six months makes you "of major importance" and requires NDPC registration (₦10,000 at the ordinary tier). Breach notice within 72 hours. | A generated privacy notice per store, a data-processing agreement Bizz signs with vendors, minimal buyer data by design, retention rules, and a one-click data-subject request path. Sell it as "compliance included." |
| **WhatsApp Business terms** | Opt-in required; template categories determine price; marketing is ~8× utility. | Opt-in captured at the point of chat; utility-by-default templates; per-store message ledger so the vendor can see spend. |
| **NRS e-invoicing** | Phased: emerging taxpayers July 2027, enforcement 2028; invoices need an IRN/QR through an approved Access Point Provider. | Invoice structure built now; APP partnership wired before the deadline. |
| **SMS / bulk messaging** | Nigeria charges per message sent *and* per message failed, with sender-ID registration per network and a documented history of DND filtering. | No SMS anywhere in the product: alerts are in-app, push and email. The only paid messaging channel is WhatsApp utility templates, which the vendor buys for their own customers. |
| **Play Store billing** | Selling digital plans inside the Android app triggers Play Billing (15–30 %). | Keep plan purchase on web; the app links out, sells nothing in-app. Current position stands. |
| **FCCPA / consumer protection** | Misleading prices, fake discounts, prohibited goods. | Already covered by moderation, appeals and merchant rules; the deals group must enforce the previous-price rule server-side. |

One more guardrail worth writing into the product: **Bizz never reads the chat.**
Every feature here works from what the vendor tells the platform. That keeps the
privacy surface small, keeps the WhatsApp relationship intact, and is a
differentiator a competitor using API webhooks cannot claim as credibly.

---

## 10. Metrics that prove it worked

The current north star — time for a vendor to post an item — is an activation
metric, not a retention one. It got Bizz built; it will not get Bizz to the top.
Proposed replacement set:

| Layer | Metric | Why |
|---|---|---|
| **North star** | **Weekly active sellers who either posted, replied to an enquiry, or sent a receipt** | Captures the whole loop, not just the catalogue |
| Activation | Median time from signup to first live listing (< 10 min) | Unchanged in spirit, tightened |
| Frequency | Sessions per active vendor per week; share of vendors active ≥ 4 days/week | The daily-habit test |
| Trust | % of stores with a verified badge; % of enquiries where buyer asked "are you legit" (from report/review text) | Proxy for the tax trust puts on sales |
| Demand | Enquiries per 100 store views; share of enquiries from Google vs Bizz search vs direct | Whether the catalogue is doing its job |
| Repeat | Share of buyers with ≥ 2 enquiries to the same store | The Inbox thesis, measured |
| Money | Paid conversion; ARPU; referral revenue per active store; churn by tier | Whether the expansion pays |
| Quality | % listings with a complete listing score; % enquiries with an outcome recorded | Whether the tools are actually used |

Report them monthly, publicly to the team, privately to nobody else. A
multifunctional app with eight half-used features looks identical to a focused one
on a revenue chart — the quality row is what tells them apart.

---

## 11. The one-paragraph version

Bizz's next category is not "another marketplace" and not "a Nigerian super app".
It is **the operating layer for social commerce**: the app that owns the vendor's
demand (discovery, notifications, request board), their trust (verified business,
response time, dispute record), and their records (receipts, invoices, exports,
compliance) — while WhatsApp keeps the conversation and someone else keeps the
money and the parcels. Four bets get there: Inbox, Trust Passport, Records, and
the request board. Everything else on this list is either an attach to those four
or a distraction.

---

## 12. What shipped (10 December 2026)

This is the implementation map, so a reader can go from a paragraph above to the
code that does it. Everything here typechecks, the unit suite passes, and
`scripts/check-migrations.mjs` rehearses the migration chain from both a fresh
database and an existing one.

### Schema — `migrations/0021_expansion.sql`

| Table | Carries |
|---|---|
| `notifications` | The persistent centre. `dedupe_key` makes delivery idempotent; `emailed_at` / `read_at` record what actually happened. |
| `users.notify_email` / `users.notify_push` | Two columns, not a preferences table: the channels are a property of the account. Both default on, both switchable from `/dashboard/notifications`. |
| `customers` | Derived from enquiries, not typed in by hand. Unique per (store, phone). |
| `receipts` | Number, total, currency, note, `public_token`, void state. **Not a tax invoice** and labelled as such. |
| `requests` + `request_responses` | The request board, with a unique index on (request, store) so a shop answers once. |
| `saved_items` | Saved products plus `notify_on_restock` — the "notify me" flag. |
| `bookings` | A time request on a service listing, with a `public_token` for the buyer's own page. |
| `products.moq` / `products.wholesale_price_minor` | First slice of Bizz Supply, both-or-neither. |
| `stores.verification_*` | Trust Passport state: status, method, reference, `verified_at`, `cac_checked_at`. |

### Services — `src/modules/*/service.ts`

| Module | Responsibility |
|---|---|
| `notifications` | `notify()` writes the in-app row, then emails through `auth/mailer.ts` (Resend, Brevo fallback) and pushes through `enquiries/fcm.ts`. Never throws: a failed email is logged, the in-app row still stands. |
| `watch` | Saved items and the restock fan-out. On a stock transition to in-stock, every watcher with `notify_on_restock` gets one notification and one email, deduped per product/user/day. **No SMS path exists in this module.** |
| `inbox` | Enquiry outcomes (`new → replied → negotiating → won → lost → no reply`), derived customers, labels, tap-to-send follow-ups, response-time stats, platform benchmarks. |
| `trust` | Tenure + activity + verification + dispute record, rendered as `StoreTrust`; `trustBadges()` for the chips; `requestVerification` / `decideVerification` with an audit row per decision. |
| `records` | Receipts, voiding, CSV export, and the buyer's public receipt lookup by token — structured so NRS fields (IRN, QR) can be added without reshaping the table. |
| `requests` | The board: post, match against a store's categories and city, respond, close with the poster's email. Public reads never expose the requester's address. |
| `bookings` | Request a slot, confirm/decline/complete, email the buyer (never SMS), remind before the slot. |
| `listings/completeness` | Advisory listing score (weights 25/20/15/15/15/5/5). Advisory only: the publish gate is still `assertPublishable`. |

### REST — `src/api/app.ts`

Six routers under `/api/v1`: `/notifications*`, `/saved*`, `/inbox/*`,
`/receipts*`, `/requests*`, `/bookings*`, `/trust/*`, plus the admin
`/admin/trust/queue` and `/admin/trust/:storeId/decide`. All sit behind the
existing bearer/session guards; nothing here touches money, so nothing here needs
a payment path.

### Pages — `app/routes/`

| Route | What a person does there |
|---|---|
| `product.$slug` | Save / "notify me" when out of stock; ask for a booking on a service listing; see MOQ and wholesale price above the share sheet. |
| `store.$slug` | Trust badges, response time, "Trust record →". |
| `verify.$slug` | The public trust page, with tenure, verified state and review count. |
| `receipt.$token` | The buyer's copy: printable, noindex, void-aware, and explicit about not being a tax invoice. |
| `requests._index` / `requests.new` / `requests.$token` | The board, posting, and one request with its answers. |
| `booking.$token` | The buyer's booking: what they asked for, when, what happens next, and that the deposit (if any) is with the shop. |
| `dashboard` | Rebuilt "needs you" sidebar: unread notifications, pending bookings. |
| `dashboard.requests` (`Inbox` in the nav) | Today's enquiries, the two-tap outcome row, the follow-up list, and the request board. |
| `dashboard.customers` / `.records` / `.bookings` / `.notifications` / `.verify` | Repeat buyers and labels; receipts and CSV; confirm or decline a slot; per-channel preferences and the centre itself; the vendor's own Trust record and verification request. |
| `dashboard.console` | The admin verification queue: approve or reject an identity check, with a reference and an audit row. |

### Tests — `tests/unit/expansion.test.ts`

Covers the notification spine (dedupe, prefs, href safety), inbox outcomes and
customer upsert, trust tenure and badge thresholds, receipt numbering and void,
booking slot parsing and transitions, request matching, and the completeness
score. `tests/unit/mobile-api.test.ts` and `firebase-account-linking.test.ts`
were updated for the new product-summary and user columns.

### Deliberately not done here

The fences in §8 hold: no wallet, no escrow, no cart or checkout, no commission,
no delivery, no Bizz-underwritten lending. The one place this document and the
code could drift is the notification channel, and §3.6 is the single source of
truth for it: **in-app, push and email. No SMS.**

---

## Sources

1. DataReportal / Kepios, _Digital 2026: Nigeria_ (Nov 2025) — WhatsApp used by
   96.5 % of internet users 16+. https://datareportal.com/reports/digital-2026-nigeria
2. Mordor Intelligence, _Nigeria E-commerce Market 2026–2031_ — social commerce
   $2.04 bn (2025) → $3.96 bn (2030); 56 % of MSMEs sell only via social.
3. Matog Consulting, "Evolution of Shopping Habits in Nigeria" (Jul 2026) —
   NIBSS: 67 % of online purchases start in chat. https://www.matogconsulting.com/evolution-of-shopping-habits-nigeria/
4. BusinessDay, "The silent revolution of digital micro-entrepreneurs"
   (Dec 2025) — ~$6 bn/year WhatsApp P2P trade; 7–10 m digital micro-businesses.
5. Wazy, "WhatsApp Business API Pricing in Nigeria (2026)" — marketing $0.0516,
   utility/auth $0.0067, 1,000 free service messages/number/month from
   1 Oct 2026. https://wazy.africa/pricing/nigeria/
6. OmniChannels, "WhatsApp API Pricing in Nigeria (2026)" — rate card and
   volume tiers. https://omnichannels.ai/whatsapp-pricing/nigeria/
7. Pryme, "E-invoicing in Nigeria: NRS rules explained" (Oct 2026) — IRN/QR,
   phased timetable. https://www.mypryme.com/blog/e-invoicing-nigeria
8. EnatDigital, "Nigeria E-Invoicing 2027: NRS MBS Rules for SMEs" (Nov 2026) —
   emerging-taxpayer dates and penalties. https://www.enatdigital.com.ng/2026/11/nigeria-e-invoicing-2027-nrs-mbs-guide.html
9. NDPA Toolkit, "NDPC Registration: Who Must Register and How (2026)" —
   200-data-subject threshold, ₦10,000 ordinary tier, annual renewal.
   https://ndprtoolkit.com.ng/blog/ndpc-registration-guide-2026/
10. Izini, "Nigeria Data Protection Act 2023: complete guide" (Oct 2026) — no
    size exemption; 72-hour breach notice. https://www.izini.ng/nigeria-data-protection-act
11. Moniepoint, _Moniebook_ launch (Dec 2025) — ₦6,000/₦8,500 per month for
    unified payments + bookkeeping, 4,000 businesses in beta.
    https://moniepoint.com/blog/moniepoint-mfb-redefines-msmes-operations-with-moniebook
12. Master Web, "What Is a Super App? Examples & Architecture" (Oct 2026) — the
    high-frequency-core condition and the internal-modules-first path.
    https://mastertasarim.com/en/blog/what-is-a-super-app
13. MarsDevs, "Super Apps in 2026" (May 2026) — mini-program costs and the
    "validate one service first" failure mode.
    https://www.marsdevs.com/guides/super-apps-is-a-boon-or-ban-examine-the-benefits-and-drawbacks

Figures for Meta message pricing and NRS dates move; re-check the official rate
card and the NRS portal before putting either in front of vendors.
