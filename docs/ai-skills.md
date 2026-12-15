# The AI skills this app needs — inventory, library, and method

Written 2026-12-14. This page has three jobs:

1. **Inventory** every professional angle this product can be asked about, and say
   which of its skills are *shipped as an operating instruction*, which are
   *planned*, and which are *deliberately out of scope* because Bizz does not hold
   money, carry parcels or send SMS.
2. Describe the **library that ships** in `src/modules/skills/` — fifteen harmonized
   packs, each with its own method, output contract, quality bar and ten or more
   live citations.
3. Record the **method** so the next person can add a thirteenth skill without
   guessing, and so nobody mistakes a citation for a copy.

The short version: an AI feature without a written limit is a liability. Every
pack below is a limit with a workflow attached.

---

## 1. The library that ships

Fifteen packs. Each is a `SKILL.md`-shaped markdown file with frontmatter
(`name`, `description`, `when_to_use`, `app_surface`), operating rules, a method,
a JSON output contract, a quality bar, a handoff and provenance.

| Pack | Angle | Where it is wired | Fences |
| --- | --- | --- | --- |
| `listing-copy` | Merchandising & copywriting | `seo/listing-draft.ts`, `seo/listing-ai.server.ts`, the seller's "Improve my listing" | 6 |
| `product-photo-review` | Product photography & visual merchandising | `seo/label-ocr.*`, `seo/label-research.ts`, `ui/image-pipeline.ts` | 6 |
| `marketplace-seo` | Technical SEO & merchant listings | `seo/listing-jsonld.ts`, `seo/merchant-readiness.ts`, `/dashboard/readiness` | 5 |
| `search-relevance` | Search engineering & query understanding | `search/query.ts`, `search/service.ts`, `storefront/search.ts` | 7 |
| `trust-and-safety` | Trust & safety operations | `moderation/service.ts`, `moderation/appeals.ts`, `content/policies/prohibited-items.ts` | 7 |
| `review-integrity` | Reputation systems | `reviews/service.ts`, `dashboard.review-moderation.tsx`, review JSON-LD | 8 |
| `pricing-and-promotions` | Pricing strategy & consumer protection | `monetization/promotion.ts`, `monetization/plans.ts`, `products/stock.ts` | 7 |
| `buyer-support` | Customer support & service design | `enquiries/message.ts`, `content/safety.ts`, runbook | 7 |
| `seller-onboarding` | Merchant success & activation | `dashboard.onboarding.tsx`, `listings/completeness.ts` | 7 |
| `catalogue-ops` | Catalogue operations & data quality | `seo/catalogue-copy.ts`, `categories/service.ts`, `listing-draft.ts` | 7 |
| `analytics-insight` | Product analytics & experimentation | `analytics/rollup.ts`, `products/funnel.ts` | 7 |
| `policy-compliance` | Legal, privacy & AI governance | `content/policies/*`, runbook, the AI register itself | 8 |
| `microcopy` | Content design & plain language | `ui/components/EmptyState.tsx`, `dashboard.readiness.tsx`, every error path | 10 |
| `mobile-parity` | Mobile & API contract engineering | `mobile/serialize.ts`, `mobile/routes.ts`, the Kotlin DTOs and `ContractTest.kt` | 7 |
| `threat-model` | Security architecture & LLM safety | `skills/brief.ts` (evidence-is-data), AI endpoints, `docs/runbook.md` | 10 |

Read them at `GET /api/v1/skills`, `GET /api/v1/skills/:id`, or as a flat manifest at
`/skills.json`. `GET /api/v1/skills/audit` returns the library's own quality check —
it fails a pack that has no method, no output contract, fewer than three fences or
fewer than ten citations, and `tests/unit/skills-library.test.ts` asserts it is
clean on every pull request.

### The four rules every pack inherits

`src/modules/skills/brief.ts` prepends the same four sentences to every composed
prompt, because they are the product's fences rather than a style choice:

1. The conversation ends on WhatsApp; Bizz introduces and steps out.
2. Bizz never holds money, never escrows, no cart or checkout, 0% commission.
3. Bizz never sends SMS — in-app, push or email only.
4. Never invent a fact about a real shop, listing or buyer.

---

## 2. How the sources were assembled

The instruction was "find at least ten repositories per skill, take what each one
knows, harmonize it, and tailor it to this app". The library does that in a way
that survives contact with reality:

- **Ten live citations per skill, 150 in total.** `catalogue.json` holds a
  curated domain set per skill (SEO tooling for `marketplace-seo`, ranking services
  for `search-relevance`, PIM and dedupe tooling for `catalogue-ops`, and so on).
  `scripts/skills/sync-sources.mjs` verifies every repository through the GitHub
  API and records what it saw: name, URL, description, stars, licence, topics, and
  the query or curation that found it. A renamed repository is followed; a deleted
  or archived one is reported and replaced by discovery rather than left in the
  list.
- **Two roles, recorded honestly.** `role: "domain"` marks a repository about the
  discipline; `role: "skill-craft"` marks a repository about writing agent skills
  (frontmatter, when-to-use, refusal patterns, verification). Both matter: a pack
  needs domain truth and it needs the shape that makes an agent follow it.
- **`read: false` means nobody read it yet.** The field is not decoration. Sources a
  maintainer actually read carry `read: true` and a `contribution` sentence naming
  the specific idea taken. Today that is `obra/superpowers` (spec before output,
  verification before completion), `addyosmani/agent-skills` (constraints decided
  once and enforced everywhere; measure before optimising; automation is a smoke
  test) and `coreyhaines31/marketingskills` (a shared product-context skill every
  other skill reads first — mirrored by `PLATFORM_BRIEF`). Reading the rest and
  recording contributions is the obvious next maintenance pass.
- **Citation, not vendoring.** The repository's no-foreign-source rule stands
  (`docs/skills-audit.md`). No source code, prompt text or configuration from any
  cited project is copied into this repository. What is stored is what was learned,
  expressed for Bizz, with the source named so a reader can check it. Packs are
  asserted to contain no fenced source-code blocks.
- **Harmonization rules.** Where sources disagree, the pack resolves it by this
  order: (1) what is true for a Nigerian WhatsApp-first marketplace, (2) what the
  platform can actually observe, (3) what a seller or buyer can verify, (4) what
  keeps the platform inside its fences. A generic best practice that fails (1) is
  dropped, not softened.
- **Tailoring.** Each pack names real files, real routes and real fields in this
  codebase, and its output contract matches a TypeScript type that exists. A pack
  that cannot be wired is a blog post.

```bash
node scripts/skills/sync-sources.mjs            # refresh every citation list
node scripts/skills/sync-sources.mjs listing-copy
npx vitest run tests/unit/skills-library.test.ts
```

---

## 3. The complete inventory, by professional angle

Legend: **✅ shipped pack** · **◻ planned, with its home named** · **✖ out of scope**
(and why).

### Commerce & merchandising

| Skill | Status | Note |
| --- | --- | --- |
| Listing copy from seller facts | ✅ `listing-copy` | Draft only, seller reviews |
| Listing completeness & quality scoring | ✅ `catalogue-ops` (+ `listings/completeness.ts`) | Deterministic rules first |
| Category & attribute assignment | ✅ taxonomy + ◻ `catalogue-ops` classifier | Proposes, never moves silently |
| Variant and option normalisation | ◻ | `products/variants.ts` is the seam; no model needed yet |
| Wholesale / MOQ offer framing | ◻ `pricing-and-promotions` | Columns exist (`moq`, `wholesalePriceMinor`) |
| Bundle / cross-sell suggestions | ✖ | No cart, so a bundle is only advice inside a chat |

### Search & discovery

| Skill | Status | Note |
| --- | --- | --- |
| Query understanding (item, place, kind, budget) | ✅ `search-relevance` | Filters are law |
| Typo and spelling tolerance | ✅ engine-level (`search/query.ts`) | Nigerian spellings normalised |
| Result explanation and empty-state copy | ✅ `search-relevance` | "No matches in Ikeja — 12 nationwide" |
| Personalised ranking | ✖ | No account-level behavioural profile; explicit signals only |
| Semantic / vector search | ◻ | Needs an embedding store; the free path is SQLite FTS5 + synonyms |
| Image search ("find this") | ◻ | Requires a paid or self-hosted vision index; see `docs/ecommerce-skills-roadmap.md` |

### Trust, safety & moderation

| Skill | Status | Note |
| --- | --- | --- |
| Prohibited-item triage | ✅ `trust-and-safety` | Policy clause cited, appeal attached |
| Scam-pattern detection in listings | ✅ `trust-and-safety` | Precision over recall for irreversible actions |
| Report triage & enforcement writing | ✅ `trust-and-safety` | Private, appealable |
| Review authenticity | ✅ `review-integrity` | Publish criticism, reject abuse |
| Seller identity / trust passport copy | ✅ `trust-and-safety` + `trust/service.ts` | No badge without a mechanism |
| Marketplace fraud graph | ◻ | Needs volume; `safe-graph` sources are the reference |
| CSAM / illegal-content escalation | ◻ | Human-only, legal route; never automated |

### Support & merchant success

| Skill | Status | Note |
| --- | --- | --- |
| Buyer support replies | ✅ `buyer-support` | No escrow promise, no SMS |
| Dispute de-escalation | ✅ `buyer-support` | Escalates money-already-sent to a person |
| Seller onboarding guidance | ✅ `seller-onboarding` | One next step |
| Re-engagement / win-back | ◻ | Needs consent-respecting email flows; never SMS |
| Multi-language support (Pidgin, Hausa, Yoruba, Igbo, French) | ◻ | Packs are English; the reply contract already accepts the buyer's language |

### Data & analytics

| Skill | Status | Note |
| --- | --- | --- |
| Funnel reading (views → handoffs) | ✅ `analytics-insight` | A handoff is not a sale |
| Search-zero-query mining | ◻ | Needs query logging without identity |
| Experiment design & sample-size honesty | ✅ `analytics-insight` | GrowthBook cited |
| Forecasts / demand prediction | ✖ | No cost or sales data to model; would be invention |
| Catalogue anomaly detection | ◻ `catalogue-ops` | Duplicate clusters first |

### Growth, marketing & partnerships

| Skill | Status | Note |
| --- | --- | --- |
| Merchant acquisition copy | ◻ | `docs/feature-roadmap.md` territory |
| SEO landing copy for cities & categories | ✅ `marketplace-seo` + `seo/catalogue-copy.ts` | Facts only, no "best in Lagos" |
| Referral programme design | ◻ | Referral-shaped by rule; no custody |
| Social/WhatsApp share copy | ✅ (`enquiries/message.ts`) | The message is the product |
| Paid acquisition analytics | ✖ | No ad spend to optimise |

### Engineering & platform

| Skill | Status | Note |
| --- | --- | --- |
| API contract review (web ↔ Android) | ✅ `mobile-parity` pack | One resolver per fact, additive fields |
| Migration safety review | ✅ deterministic (`scripts/migration-safety.mjs`) | Not a model job |
| Test-first and verification discipline | ✅ by process | `obra/superpowers`, `addyosmani/agent-skills` |
| Incident triage and runbook answers | ◻ | `docs/runbook.md` is the corpus |
| Accessibility review | ✅ process (`docs/skills-audit.md`) | Automation plus manual verification |
| Performance budgeting | ✅ `scripts/check-bundle.mjs` | Measure before optimising |

### Design & UX

| Skill | Status | Note |
| --- | --- | --- |
| Copy tone and microcopy | ✅ `microcopy` pack | Tone, buttons, empty states, errors |
| Empty-state and error copy | ✅ Same pack | Empty state is a fork, not a dead end |
| Design-token contrast checks | ✅ deterministic (`scripts/design-tokens.py`) | Machine-checked, not judged |
| Screenshot/UI review | ◻ | Needs a browser in the loop (CI-only today) |

### Legal, privacy & AI governance

| Skill | Status | Note |
| --- | --- | --- |
| Policy drafting & review (NDPA 2023, FCCPC) | ✅ `policy-compliance` | Names the law and the regulator |
| Data-subject request handling | ✅ runbook + `policy-compliance` | Route, owner, window |
| AI feature register | ✅ this library + `/skills.json` + `/api/v1/skills` | Every capability, its data, its limit |
| Vendor / DPA review | ◻ | Needed when a paid provider is added |
| Content licensing review | ✅ process | Citations only, licence recorded per source |

### Payments & finance (referral-shaped only)

| Skill | Status | Note |
| --- | --- | --- |
| Promotion / boost fulfilment reconciliation | ◻ | `monetization/paystack.ts` exists; a pack would name the ledger rules |
| Escrow, wallet, lending, credit scoring | ✖ | Product fences; not a gap |
| Pricing guidance for sellers | ✅ `pricing-and-promotions` | Arithmetic, not promises |

### Logistics & delivery

| Skill | Status | Note |
| --- | --- | --- |
| Delivery-term declaration guidance | ✅ `marketplace-seo` + readiness | The seller's terms, never a Bizz rate |
| Courier routing / tracking | ✖ | Bizz carries no parcel |
| Address normalisation for Nigerian cities | ◻ | `location/*` exists; a pack would encode the spellings |

### Security

| Skill | Status | Note |
| --- | --- | --- |
| Secret and dependency hygiene | ✅ deterministic (`security-pass.sh`) | Not a model job |
| Prompt-injection resistance | ✅ `brief.ts` + pack rules | Evidence is data, JSON-quoted |
| Abuse rate-limiting | ✅ `security/rate-limit.ts` | Deterministic |
| Threat modelling for new features | ✅ `threat-model` pack | Controls, residual risk, named test |

---

## 4. What is still missing, in the order worth doing

This is the honest half of the answer to "what does the app still need". Full
detail, with user stories and acceptance tests, is in
`docs/production-readiness-gaps.md`.

1. **Reading the remaining citations.** A minority of source links carry a recorded
   contribution; the rest are registered and unread. Reading them and writing the
   contribution sentence is maintenance work a person can do in an afternoon, and it
   is the difference between a bibliography and a library.
2. **Running the eval cases against the provider.** `docs/skill-evals.md` now holds
   one golden case per skill (must / must-not / pass), and
   `tests/unit/skills-evals.test.ts` keeps the document honest. The remaining step is
   a scheduled run that sends each case to the configured model and records pass or
   fail, so a prompt change cannot quietly break a refusal.
3. **Consent and retention per AI feature.** The register lists what each skill may
   see; the retention half belongs with the privacy policy's data table.
4. **The packs that are still advisory.** Logistics and finance rows in §3 stay ◻
   because Bizz carries no parcel and holds no money — a pack there would invent a
   capability the product does not have.

---

## 5. Adding a sixteenth skill

1. Add the entry to `src/modules/skills/catalogue.json`: id, title, angle, purpose,
   `appUse` (real files), `queries` (fallback discovery) and at least three fences.
2. Add the curated domain set to `sources`.
3. Write `src/modules/skills/packs/<id>.md` with the seven sections the audit
   checks: purpose, operating rules, method, output contract, quality bar, handoff,
   provenance.
4. Register the pack and its source file in `src/modules/skills/registry.ts`, and
   the id in `SkillId` in `brief.ts`.
5. `node scripts/skills/sync-sources.mjs <id>` then
   `npx vitest run tests/unit/skills-library.test.ts`.
6. Wire it: either compose it into a prompt (`composeSkillPrompt`), or — better —
   make the code path it describes call it.

A pack that is not wired to a code path is documentation, and documentation is
fine, but it should be labelled as such rather than counted as a feature.
