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
| 1 — Create and recover a listing | A seller can start privately, return after navigation/restart, restore only their own work, and retry a lost create response without a second item. The listing and its saved photo references commit together. | Added account-scoped local creation drafts on Android, scoped the old shared-browser web storage to the seller's store and added one idempotency key per draft. Retrying unchanged content returns the previous save; retrying different content with that key leaves the local draft intact and points the seller to the saved listing. Existing browser drafts saved under the unscoped legacy key are not imported because their owner is unknown. This is one unfinished new listing per device/browser scope, not synced offline editing. Existing saved listings still require the network. |
| 1 — Protect buyers and resolve abuse | Hidden listings stay hidden even if an older client tries to publish or duplicate them. Owner can correct copy without republishing and use the appeal flow; admin actions have an audit trail. | Server now rejects seller visibility changes and duplication on moderated rows. Android disables those controls for hidden items. Audit CSV treats seller-entered formula prefixes as text. Store and listing appeals now support native submit/status. Store appeals are also in web settings. Submission and decision writes share their audit transaction; stale overturns cannot undo newer audited enforcement. Assign an operator response target and verify abuse limits across instances. |
| 1 — Charge and credit correctly | Check-in, referral and boost retries do not double count; mid-request failures do not change balance without the matching ledger/activity; points cannot be issued from a device saying that it watched an ad. | Batched atomic point operations with rollback/retry coverage on SQLite and libSQL. Android no longer fabricates balances or outcomes. Client-reported reward endpoint retired; signed provider verification and fraud/consent review are required before ad rewards return. Reconcile legacy ledger discrepancies separately; the code deliberately does not adjust anyone's historical balance. |
| 1 — Deliver what promotions advertise | Featured listings surface in Home/Search; city pins surface in their own city feed without bypassing storefront visibility or search filters. Buyer sees that placement is promoted. | Implemented and tested the separate surfaces; duplicate active same-kind boosts do not charge again. Android and web listing cards label promotions. Still verify expiry and ranking in the hosted environment. |
| 2 — Find, compare and contact | Buyer selects the actual available variant, sees seller terms, and opens the correct WhatsApp enquiry. A click is not an answered chat or a sale. | Existing search, cards, variants and handoff maintained. Web and Android have temporary same-store enquiry lists. Web retains the list in the tab and rechecks seller, variant, price, and stock before composing the WhatsApp handoff. Saved items across devices, richer filtering and opt-in seller outcomes are follow-up work. Do not display response or conversion percentages without reliable evidence. |
| 2 — Run the marketplace | Operator can see queue health and stale analytics. Quiet days do not page on-call. Multiple schedulers cannot book the same movement twice. | Rollups and heartbeat now commit together; hosted cron route is authenticated and shares the same rollup as the Worker. Added a separate hourly uptime schedule. Needs an actual receiving alert owner and a successful hosted run. |
| 2 — Accessibility and support | A buyer or seller can browse, post, fix validation and contact support using a screen reader, large type, slow data or an older supported device. | Existing UI and shell/browser gates retained. Run TalkBack, keyboard, contrast and slow-network journeys on real devices. Verify moderation SLA, privacy export/deletion, and support handoff before expanding launch traffic. |
| Later — Paid checkout and fulfilment | Buyer can pay, see a real order, track fulfilment, cancel and dispute. Seller can reconcile money and stock. | A separate product decision. Requires merchant verification, order/payment state machines, stock reservations, settlement/refunds, support and policy work. No buyer funds or order records should be accepted before that end-to-end design exists. |

## Operator checklist before promoting this release

1. **Choose the source of truth.** Identify the serving project, persistent DB,
   media bucket and scheduler. Current Vercel code requires remote Turso and its
   auth token in `VERCEL_ENV=production`; preview can still use seeded SQLite.
   Give staging its own DB and bucket. Do not point a preview at production.
2. **Rehearse recovery.** Verify a recent production DB and media backup and a
   restore into an isolated environment using the [Turso/R2 drill](./turso-recovery.md). For a real Cloudflare D1 deployment,
   set the Actions variable `D1_BACKUP_DATABASE` and scoped backup credentials.
   Set `PUBLIC_URL` to the canonical HTTPS URL for the hourly probe and route its
   failures to a human. Never treat a green local backup as production coverage.
3. **Apply database migrations before serving new code.** Rehearse with
   `npm run db:check-migrations -- <base-sha>`, then run the intended backend's
   migration workflow with the right target. Verify `0017_product_creation_key`, `0018_analytics_rollup_health`, `0019_product_creation_fingerprint` and `0020_store_opening_hours`.
   These are additive; preserve them when
   rolling the app back. A missing schema makes `/healthz` fail even if the
   connection itself works. The Cloudflare Workers Builds log shows that
   compilation and asset upload passed, but Worker version creation failed with
   D1 error `10181`: `DB` still points at the all-zero local placeholder ID.
   Cloudflare overrode `store-mvp` with `store`; that warning and the Node
   engine warning were not the deploy failure. The canonical domain is assigned
   to the promoted Vercel production deployment. Check Cloudflare Worker routes,
   custom domains, and triggers before deciding whether `store` has another role.
   If unused, disconnect **only** the `store` Worker’s Git build integration;
   leave Cloudflare DNS, proxying, and R2 intact. If intentionally retained,
   configure a separate remote target with an approved D1 database and R2 bucket,
   rehearse migrations there, and align the Worker name and build Node version
   with the intended deployment. Do not replace the placeholder with a production
   binding merely to clear the check. A dry run does not validate remote bindings.
4. **Deploy to staging and walk each journey.** Use disposable buyer/seller/admin
   accounts and payments in test mode. Verify listing restore after force-stop,
   ambiguous save retries, no cross-account drafts, settings, search and WhatsApp
   gates, moderation and appeal overrides, a points retry, and an expired boost.
   Confirm production-like email, media, auth throttles and migration health.
   Use an approved isolated Paystack test account; the Vercel preview runtime
   ignores any non-test payment key, even when provided with the staging prefix.
5. **Validate production-only services deliberately.** Set `CRON_SECRET` in the
   Vercel production environment and confirm the daily rollup moves the admin
   heartbeat. Set uptime alert routing and backups. Check Paystack webhook
   verification and refunds/reconciliation separately; do not test with real
   merchant data or charges by default. Leave unverified AI and ad rewards off.
6. **Release Android after the compatible backend.** Run the manual Android
   workflow from `main` with `signed_release` and a new code above the version
   already in the store. Unsigned CI outputs are not distribution artifacts.
   Verify the generated APK signature against App Links, install it, exercise
   sign-in, drafts, WhatsApp and push on a real device, and stage the store rollout.
   Do not raise the minimum supported version before the new build is live.
7. **After promotion, monitor and be able to roll back.** Check `/healthz`,
   provider receipts without exposing tokens, media reads, rollup freshness,
   moderation backlog and point settlement. Roll back the app first on failure;
   restore production data only after triage and owner approval. Separate link
   opens from chats and track actual seller outcomes only with consent.

## Verification entry points

- `npm run db:check-migrations -- <base-sha>` — in-memory, no remote writes.
- `npm test` — includes injected rollback failures, overlapping point writes and
  analytics runs, tenant isolation, promotion eligibility and moderation checks.
- `npm run test:e2e -- tests/e2e/listing-draft.spec.ts` — uses the browser to switch
  accounts, retain local work and simulate a server response lost after commit.
- `npm run test:e2e -- tests/e2e/enquiry-basket.spec.ts` — keyboard activation, same-store list and live offer validation, plus storefront and mobile opening hours.
- `E2E_PERF=1 E2E_PERF_PRODUCT_SLUG=<published-fixture> BASE_URL=<isolated-built-preview> npm run test:e2e -- --project=android --grep "under simulated slow 3G"` — synthetic Chromium timing, not a device or field performance gate.
- `npm run recovery:inventory -- verify <snapshot> <media-dir> <manifest>` — offline verification, not a provider restore.
- The Android workflow builds debug and R8 release paths and runs native unit
  tests. Only an explicitly requested, verified signed build is published as a
  release artifact; the workflow does not submit anything to a store.
