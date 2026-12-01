# Production readiness — what this app is, and what it still needs

Written 2026-12-01 after the Market OS port, the explanation page, the console
screens and the identity/disclaimer work landed. This is an inventory, not a
celebration: every line says where the claim is enforced (a gate, a test, a
script) or what is missing and what unblocks it. Things that need a human
decision, a credential or a registrar are listed as such — they are not code
gaps and pretending otherwise is how launch checklists rot.

## 1. Identity and legal exposure — closed this turn

- **The mark is ours.** The header tile, sign-in tile, favicon set, manifest
  icons and og card used to carry a WhatsApp glyph; WhatsApp is Meta's
  trademark. The mark is now the brand's own lockup — master raster in
  `brand/bizz-logo-master.png`, every served asset derived from it by
  `scripts/make-logo.py` (two lockup variants, five tiles, the ico, the og
  card). `design-tokens.py assets` decodes every identity raster with the
  stdlib and §22 fails if one pixel of the chat hue returns.
- **Nominative use is stated, not assumed.** The WhatsApp name and glyph remain
  next to chat actions only, and `TRADEMARK_NOTICE`
  (`src/modules/content/safety.ts`) renders in every footer.
- **The money disclaimers travel.** `PAYMENT_ROLE_LINE`,
  `ADVANCE_PAYMENT_WARNING` and `PLATFORM_NOT_A_PARTY` render under every chat
  CTA (product + store), on `/how-it-works`, in every footer, and in full on
  `/buyer-safety` — the fifth policy page, in the same validated data-module
  machinery as the other four. §22 reads the strings from the module and
  requires them in the rendered HTML.
- **The reserved hue lost its last exception.** The wordmark tile no longer
  wears chat-green, so §20's "every solid wa surface is a bubble or a pill" is
  now absolute; the `brandmark` class is a gate failure anywhere.

## 2. Trust and safety — closed this turn, one item open

- Abuse intake was product-only although the moderation backend always accepted
  store targets. `/report/store/:slug` now exists (same unauthenticated form,
  same rate-limit bucket, published stores only), linked quietly from every
  store page; §11 files one and asserts the row lands `target_type='store'`.
- Enforcement transparency: a hidden listing shows as *hidden* in the vendor's
  catalogue with both ways out named (republish, or appeal to support), because
  the merchant rules promise exactly that.
- **Open:** enforcement sends no mail. The merchant's appeal path is the
  published one (write to support). Automating a notification mail means a
  template, a suppression list and a bounce path; until then the UI says no mail
  is sent rather than implying one.

## 3. Payments — deliberately absent, and now loudly so

There is no checkout, no escrow, no refund path and no dispute form, by design
(free during launch, no commission, no held money). What "production ready"
means here is that nobody can *believe* otherwise: the buyer-safety page states
the four enforcement outcomes and no others, promises no refund the backend
cannot give (§22 asserts the absence of "we will refund"), and names the real
recourse (bank recall, police cybercrime unit / EFCC, support email).
**Open, by decision:** if the product ever takes money, every claim on
`/buyer-safety`, `/terms` and the footer notices must be re-signed-off first —
the copy is the contract.

## 4. Operations — scripts exist; credentials and a schedule do not

| Area | State | What unblocks it |
| --- | --- | --- |
| Nightly analytics rollup | cron `17 0 * * *` in `wrangler.toml`, cursor-based, idempotent (§10 asserts re-runs attribute nothing twice) | nothing |
| Backups | `scripts/backup.sh` exists; `restore-rehearsal.sh` skips without `BACKUP_PASSPHRASE` | set the passphrase in CI or an ops secret store; make the rehearsal a scheduled job, not a human memory |
| Transactional mail | `src/modules/auth/smtp.ts` (Gmail SMTP over cloudflare:sockets) | production SMTP credentials + a sending address with SPF/DKIM; today dev links are the fallback |
| Bot control on auth + reports | Turnstile module + per-IP buckets (`src/modules/security/rate-limit.ts`) | Turnstile site/secret keys in production env |
| Error visibility | none | an error tracker (Sentry/GlitchTip) wired to the Worker; the 500 page is honest but silent |
| Cache/CDN | security headers set per response in `workers/app.ts` | decide cache policy for sitemaps/og/assets at the edge; measure first |
| UGC storage | R2 with scoped upload keys, size caps, variant pipeline | nothing code-side; bucket lifecycle rules are an ops choice |

## 5. Data and privacy — closed, with one honest limit

- NDPA 2023 rights, retention and the NDPC complaint path are on `/privacy`,
  signed off with an effective date; §16 compares each rendered policy page
  against the status its own document declares.
- Shoppers are never identified: no account, no IP logging, analytics count
  events not people. There is exactly one cookie (the session) and the privacy
  page says so — which is also why there is no consent banner: strictly
  necessary cookies do not require one, and adding a banner would imply
  trackers we do not run.
- **Open:** a data-subject request today is an email to support handled by hand.
  That is lawful and slow; a self-serve export for merchants exists only as
  account deletion (`/dashboard/settings`, §14).

## 6. Product gaps — queued, then closed

Closed since this document was first written (migration `0004`, gate §23):

1. **Merchant terms clickwrap at store creation.** `stores.rules_accepted_at`
   records the assent; `createStoreSchema` takes `rulesAccepted: z.literal(true)`
   so absent, false and stringly-true all fail; onboarding carries the checkbox
   and settings shows the receipt date.
2. **Per-store delivery and payment terms.** Two optional 400-character fields,
   editable in onboarding and settings, rendered on the store page above the
   chat CTA under "How this store trades", and referenced by `/buyer-safety`.
3. **Enquiry movement per listing.** A 14-day sparkline on
   `/dashboard/products`, read from the nightly rollup — the shape of a
   fortnight without storing a single shopper visit, which is the whole point
   of counting events instead of people.
4. **An in-product appeal path.** `appeals` table, an Appeal dialog on the
   catalogue row, an admin queue at `/dashboard/appeals` whose overturn button
   republishes in the same transaction that writes the audit row. The support
   email remains for people who prefer it; the queue is for everyone else.
5. **A dead-man's switch for the nightly rollup.** Once the cron has run at
   least once, a missing yesterday raises a warning on `/dashboard/audit`
   instead of ageing silently. An email alert still needs SMTP (§4).

Still queued, deliberately:

1. **Search relevance tuning** — the measure-search gate proves recall and
   empty-state behaviour; ranking is naive `LIKE`. Fine at launch corpus size,
   wrong at ten thousand listings. Tuning it before there is traffic to tune
   against would be tuning blind.
2. **Offer-level structured data on store pages** — product pages carry
   Product/Offer JSON-LD; store pages carry Organization-level markup only.

The browser-level journey tests run in CI (`.github/workflows/ci.yml`, job
`e2e`), alongside a `gates` job that runs both shell suites on every push.

## 7. What "done" means for the code today

- `scripts/launch-bash.sh` — 22 sections, 320+ assertions, exit 0: the README's
  fifteen critical scenarios plus SEO head, isolation, design tokens, the
  explanation page and the brand/disclaimer section.
- `scripts/security-pass.sh` — 139 assertions: auth, authorisation, mass
  assignment, token replay, rate limits, moderation privileges.
- `npm run test` — 227 unit tests including policy validation (every internal
  link resolves, every approved page has a date, no unresolved token).
- `measure-bundle.sh` — every public route inside a 200 KB gzip budget; the
  footer ships policy *paths*, never policy prose, for exactly this reason.
- typecheck, eslint, prettier clean; pre-commit runs all three.

If a future change makes any line above untrue, the gate is the place to say
so — not this document.
