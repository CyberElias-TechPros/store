# Product coverage audit — 2026-12-22

Bizz scored against [`product-coverage-framework.md`](./product-coverage-framework.md), at revision
`1aaae82` plus the caching change described in [`vercel-usage.md`](./vercel-usage.md). Evidence
marks: **P** production, **T** test, **R** run or measured locally, **C** code read,
**D** documented only.

**In short:** the buyer and seller journeys are in better shape than the operation around them.
The urgent gaps are recovery and visibility: production has no automated backup and nothing
reports an error.

| # | Domain | Score | Evidence | What holds it there |
| --- | --- | --- | --- | --- |
| 1 | Discovery | 3 | T: `search.spec.ts`, `shelf.spec.ts` | Ranking is basic; no measured search success rate |
| 2 | Product and store pages | 3 | T: `marketplace-redesign.spec.ts`, structured-data tests | No speed budget on these pages |
| 3 | Contact and enquiry | 3 | T: `whatsapp-journey.spec.ts`, `public-cache.test.ts`; R: browser run | Counts taps, not conversations or sales |
| 4 | Selling | 3 | T: launch gate, `listing-draft.spec.ts` | Android cannot yet show an AI draft for review (D) |
| 5 | Identity and accounts | 3 | T: security pass, `magic-link-handoff.spec.ts`, account export and deletion | No alert when sign-in email stops arriving |
| 6 | Trust and safety | 3 | T: moderation, bulk and review tests | Enforcement sends no email (D) |
| 7 | Money | 2 | T: webhook signature test | Ad rewards trust the app, so points can be claimed without watching (D, `app-audit-2026-12.md` §6) |
| 8 | Messaging | 2 | C | Until this change, work after the response could be lost on Vercel; delivery failures are not visible |
| 9 | Admin and support | 3 | T: launch gate; every action audited | Support cases live in email |
| 10 | Analytics and growth | 2 | T: rollup in launch gate; C | The AdSense script is blocked by our own CSP, so ads cannot load |
| 11 | Security and privacy | 3 | T: security pass, 153 checks | In-app limits are per instance; the `*.vercel.app` address skips Cloudflare, so the client IP can be forged there |
| 12 | Reliability and recovery | 1 | R: `ops` run history; D: `turso-recovery.md` | No automated Turso backup; the nightly job covers another database and fails every day seen (17–22 Dec) |
| 13 | Performance and cost | 3 | R: `vercel-usage.md` | Production saving not yet seen; no usage alert |
| 14 | Accessibility and inclusion | 2 | T: contrast sweep, 173 pairs, two fixed today | No keyboard or screen-reader test; the contrast gate prints failures without failing |
| 15 | Android | 2 | C; unit tests only | No tests on a device; the enquiry check repeats a notification already seen |
| 16 | AI features | 3 | T: skills library and evals | No live quality measure |
| 17 | Legal and policy | 3 | T: policy pages checked against their stated status | Legal review itself not evidenced |
| 18 | Engineering | 3 | T: CI, 964 unit tests, migration rehearsal | Older smoke scripts are outside CI and had gone stale |

## What to do, in order

| Priority | Finding | Smallest fix | Proof |
| --- | --- | --- | --- |
| **P0** | Production data has no automated backup | Scheduled job: export Turso, encrypt, store in a private bucket | Restore into an empty database; row counts match |
| **P0** | Nobody is told when the site errors or nears its Vercel limit | Error tracker on server and browser; a usage check at 75% | A deliberate test error reaches a person |
| **P1** | The nightly backup job is always red, so a real failure would be missed | Repoint it at Turso, or remove it | Seven green nights |
| **P1** | Rate limits do not hold across instances | Cloudflare rate-limiting rule on sign-in and reports; ignore `cf-connecting-ip` on the `*.vercel.app` hosts (do not block them, the daily cron uses one) | The rule logs a block in a test |
| **P1** | Points can be claimed without watching an ad | Verify Google's signed callback, or stop awarding points for ads | An unsigned claim is refused |
| **P2** | Android repeats old enquiry notifications | Remember the newest enquiry already shown | Two checks, one notification |
| **P2** | Accessibility is only tested for contrast | Automated check on home, product, store and login in the existing browser tests | A seeded fault fails CI |
| **P2** | The contrast gate does not fail | Count the token checker's `FAIL` lines in `launch-bash.sh` | A seeded bad pair turns the gate red |
| **P2** | AdSense is loaded and then blocked | Decide: allow its domains in the CSP and update the privacy page, or remove the script | No blocked request in the console |
| **P3** | Page speed has no budget | Lighthouse limits on home, product and store | A heavy change fails the check |

## Not missing, by decision

Cart, checkout, escrow, wallet, commission, delivery fleet, lending and SMS are fenced
(`AGENTS.md` §4), and Bizz deliberately has no buyer accounts
(`production-readiness-gaps.md` P1.2). They are left out of every score.

## Not checked

- Vercel's usage figures, production logs and real cache hit rate.
- Whether production email, push and payment webhooks currently deliver.
- Any Android screen on a device. The Android change here has not been compiled.
- Whether a manual Turso backup exists; only the lack of an automated one in this repository.
