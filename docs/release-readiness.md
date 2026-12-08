# Bizz: launch readiness by user journey

Bizz is currently a marketplace for discovering sellers and making enquiries.
WhatsApp is the conversation and handoff, not a Bizz order, checkout, payment
receipt, inventory reservation, or proof of sale. Paystack collects Bizz plan
and points payments only. Keep that distinction in UI, policies, pricing,
analytics and support, on both web and Android.

## Release order and acceptance criteria

| Priority | User journey and acceptance check | What this change does / remaining work |
| --- | --- | --- |
| 0 — Release and recover | Operator can take a backup, restore it to an isolated database, apply an upgrade without changing existing listings, detect broken deployments, and roll back the application without rolling back customer writes. | Added fresh and prior-revision migration checks, Worker bundle and Vercel builds in CI, and schema-aware `/healthz`. Production Vercel does not silently fall back to scratch data. Production Vercel now also refuses to auto-migrate or accept ephemeral media uploads. Added an offline Turso + media inventory verifier. Still prove recovery on isolated actual infrastructure; the D1 rehearsal is not a Turso backup. |
| 1 — Sign in and recover access | Buyer can browse anonymously; seller opens the direct sign-in link and resumes on the device that opened it. Expired, used and wrong links show a safe recovery path. Admin access is verified separately. | Existing magic-link and Google flows retained. Verify genuine mail through both providers, App Links and Google sign-in on a signed installation. No provider setup was changed in this work. |
| 1 — Set up and publish a store | Seller accepts rules, submits real contact/location information, sees a useful clear error, and can review the page a buyer sees. | Existing onboarding and settings retained. Web and Android store settings publish optional seller-entered weekly hours, a validated time zone and exception notes. Buyers see the supplied information, never an inferred open-now badge. Next: onboarding resume/retry and verification/support states. |
| 1 — Create and recover a listing | A seller can start privately, return after navigation/restart, restore only their own work, and retain their work after an unconfirmed save. The listing and its saved photo references commit together. | Added account-scoped local creation drafts on Android, scoped the old shared-browser web storage to the seller's store. If a response is lost after a write, check the catalogue before submitting again: listing creation does not replay prior requests. Existing browser drafts saved under the unscoped legacy key are not imported because their owner is unknown. This is one unfinished new listing per device/browser scope, not synced offline editing. Existing saved listings still require the network. |
| 1 — Protect buyers and resolve abuse | Hidden listings stay hidden even if an older client tries to publish or duplicate them. Owner can correct copy without republishing and use the appeal flow; admin actions have an audit trail. | Server now rejects seller visibility changes and duplication on moderated rows. Android disables those controls for hidden items. Audit CSV treats seller-entered formula prefixes as text. Store and listing appeals now support native submit/status. Store appeals are also in web settings. Submission and decision writes share their audit transaction; stale overturns cannot undo newer audited enforcement. Assign an operator response target and verify abuse limits across instances. |
| 1 — Charge and credit correctly | Check-in, referral and boost retries do not double count; mid-request failures do not change balance without the matching ledger/activity; points cannot be issued from a device saying that it watched an ad. | Batched atomic point operations with rollback/retry coverage on SQLite and libSQL. Android no longer fabricates balances or outcomes. Client-reported reward endpoint retired; signed provider verification and fraud/consent review are required before ad rewards return. Reconcile legacy ledger discrepancies separately; the code deliberately does not adjust anyone's historical balance. |
| 1 — Deliver what promotions advertise | Featured listings surface in Home/Search; city pins surface in their own city feed without bypassing storefront visibility or search filters. Buyer sees that placement is promoted. | Implemented and tested the separate surfaces; duplicate active same-kind boosts do not charge again. Android and web listing cards label promotions. Still verify expiry and ranking in the hosted environment. |
| 2 — Find, compare and contact | Buyer selects the actual available variant, sees seller terms, and opens the correct WhatsApp enquiry. A click is not an answered chat or a sale. | Existing search, cards, variants and handoff maintained. Web and Android have temporary same-store enquiry lists. Web retains the list in the tab and rechecks seller, variant, price, and stock before composing the WhatsApp handoff. Saved items across devices, richer filtering and opt-in seller outcomes are follow-up work. Do not display response or conversion percentages without reliable evidence. |
| 2 — Run the marketplace | Operator can see queue health and scheduled run results. Multiple schedulers cannot book the same movement twice. | Rollups update daily counts and cursors together; hosted cron route is authenticated and shares the same rollup as the Worker. Added a separate hourly uptime schedule. Needs an actual receiving alert owner and a successful hosted run. |
| 2 — Accessibility and support | A buyer or seller can browse, post, fix validation and contact support using a screen reader, large type, slow data or an older supported device. | Existing UI and shell/browser gates retained. Run TalkBack, keyboard, contrast and slow-network journeys on real devices. Verify moderation SLA, privacy export/deletion, and support handoff before expanding launch traffic. |
| Later — Paid checkout and fulfilment | Buyer can pay, see a real order, track fulfilment, cancel and dispute. Seller can reconcile money and stock. | A separate product decision. Requires merchant verification, order/payment state machines, stock reservations, settlement/refunds, support and policy work. No buyer funds or order records should be accepted before that end-to-end design exists. |

## Publishing to bizz.name.ng

1. **Verify locally.** Run the tests and Vercel build below. Check buyer, seller
   and admin journeys using fixtures. No hosted test deployment is required.
2. **Check the production schema.** Run `npm run db:check-migrations -- <live-sha>`.
   This redesign needs no new migrations on the previous live schema. Do not
   run rollback SQL where the retired migrations were already applied, and do
   not reuse numbers 0017–0020. For a future release with a real schema change,
   verify a backup and follow the [Turso/R2 drill](./turso-recovery.md) before
   publishing changes that need it.
3. **Publish from `main`.** Follow the [production runbook](./runbook.md#vercel-production-bizznameng).
   The Git configuration builds only `main`. Keep Production domain
   auto-assignment enabled for new releases. Do not promote an older staged
   build in place of a fresh build of the checked revision.
4. **Check the live site.** Verify `/healthz`, login, search, a storefront, media,
   and the scheduled jobs. If the release is unhealthy, roll back the app first
   rather than replacing data. Keep secrets and production backups private.
5. **Release Android separately.** Verify a signed build on a real device before
   rollout; do not increase the minimum supported version until the build is live.

## Verification entry points

- `npm run db:check-migrations -- <base-sha>` — in-memory, no remote writes.
- `npm test` — includes injected rollback failures, overlapping point writes and
  analytics runs, tenant isolation, promotion eligibility and moderation checks.
- `npm run test:e2e -- tests/e2e/listing-draft.spec.ts` — uses the browser to switch
  accounts, retain local work and simulate a server response lost after commit.
- `npm run test:e2e -- tests/e2e/enquiry-basket.spec.ts` — keyboard activation, same-store list and live offer validation.
- `E2E_PERF=1 E2E_PERF_PRODUCT_SLUG=<published-fixture> BASE_URL=<isolated-built-preview> npm run test:e2e -- --project=android --grep "under simulated slow 3G"` — synthetic Chromium timing, not a device or field performance gate.
- `npm run recovery:inventory -- verify <snapshot> <media-dir> <manifest>` — offline verification, not a provider restore.
- The Android workflow builds debug and R8 release paths and runs native unit
  tests. Only an explicitly requested, verified signed build is published as a
  release artifact; the workflow does not submit anything to a store.
