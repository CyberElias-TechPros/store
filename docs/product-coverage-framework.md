# Product coverage framework

How to check that Bizz has thought about everything a production marketplace needs, without
building what it should not have. The current result is in
[`product-coverage-audit.md`](./product-coverage-audit.md).

## Part 18 — Coverage

### The rule

Every cell below gets an answer. "Not applicable, because…" is a good answer; silence is not.
A feature is not covered because a file exists. It is covered when its normal path, its failure
paths and its permissions have evidence.

### Who

Visitor · buyer who has messaged a seller · seller · store with a paid plan · moderator ·
admin · support · operator on call · Android user · crawler or AI assistant · attacker.

### What each feature must answer

1. **Story and rule.** Who wants it, why, and the business rule in one sentence.
2. **Entry and exit.** How they find it, what happens next, how they undo it.
3. **States.** Loading, empty, one, many, partial, error, offline, expired, forbidden, suspended.
4. **Failure.** Double tap, slow network, timeout, stale tab, two people editing, a third party down.
5. **Access.** Who may read it, change it and see that it exists.
6. **Data.** Where it is stored, for how long, in the export, removed on deletion.
7. **Abuse.** Spam, fraud, scraping, forged input, gaming a counter.
8. **Reach.** Keyboard, screen reader, contrast, small phone, expensive data, web and Android.
9. **Operation.** How we know it broke, who acts, how it is switched off.
10. **Cost.** CPU, queries, storage and messages per use, and whether the page may be cached.
11. **Proof.** The test or measurement, and the number that says it is working.

### Domains

| # | Domain | Includes |
| --- | --- | --- |
| 1 | Discovery | home, search, categories, cities, guides, no-result paths |
| 2 | Product and store pages | variants, price, stock, terms, sharing |
| 3 | Contact and enquiry | tracked links, channels, basket, bookings, requests |
| 4 | Selling | onboarding, listings, drafts, import, seller tools |
| 5 | Identity and accounts | sign-in, recovery, sessions, roles, deletion, export |
| 6 | Trust and safety | verification, reports, appeals, reviews, prohibited items |
| 7 | Money | plans, boosts, points, receipts, reconciliation |
| 8 | Messaging | in-app, push, email, preferences, delivery failures |
| 9 | Admin and support | consoles, audit log, support cases, bulk actions |
| 10 | Analytics and growth | events, funnels, SEO, structured data, referrals |
| 11 | Security and privacy | access, abuse limits, secrets, headers, retention |
| 12 | Reliability and recovery | health, alerts, backups, restore, incident steps |
| 13 | Performance and cost | CPU, caching, page weight, queries, quotas |
| 14 | Accessibility and inclusion | WCAG 2.2 AA, language, low-end devices |
| 15 | Android | parity, updates, offline, store compliance |
| 16 | AI features | limits, provenance, fallback, evaluation |
| 17 | Legal and policy | terms, privacy, disclosures, retention, takedown |
| 18 | Engineering | tests, CI, migrations, documentation, release and rollback |

### Fences

Checked before anything is proposed (`AGENTS.md` §4): no cart, checkout, wallet, escrow,
commission, delivery fleet or lending; no SMS; no invented ratings, shipping rates, return
windows, brands or GTINs. A gap that needs one of these is marked "Fenced", not "Missing".

## Part 19 — Audit and maturity

### Evidence

Say which kind you have. Never report a weaker kind as a stronger one.

| Mark | Means |
| --- | --- |
| **P** | Seen working in production |
| **T** | An automated test or gate asserts it |
| **R** | Run by hand, or measured locally |
| **C** | Read in the code only |
| **D** | A document claims it; not checked |
| **?** | Unknown. Say what would settle it |

### Maturity

| Score | Means |
| --- | --- |
| 0 | Absent |
| 1 | Present, but breaks or only works on the normal path |
| 2 | Main path works; important gaps known |
| 3 | Failure paths, permissions and tests in place |
| 4 | Also monitored, with an owner and a way to recover |
| 5 | Also measured against a target, and improved from what users do |

Score the weakest important part, not the average. Without **P**, **T** or **R** evidence the
score cannot exceed 2. Without monitoring it cannot exceed 3.

### Priority

- **P0** loses data, money, trust or the site itself.
- **P1** blocks or misleads a user on a main journey.
- **P2** costs conversion, support time or money.
- **P3** polish.

Each finding needs: who is affected, evidence, the smallest fix, and the check that proves it.

## The three modes

**Build** — one feature. Answer the eleven questions before coding, build the smallest version
that answers them, add the test, then update the audit row.

**Audit** — the whole product or one domain. Change nothing. Collect evidence, score, rank.
Finish with what you could not check.

**Improve** — take the top findings from the audit, fix them one at a time, re-measure, and move
the score only when the evidence changed.

Pick the mode before starting and say which one it is. If the request is mixed, audit first.
