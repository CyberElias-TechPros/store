---
name: policy-compliance
description: Draft and review marketplace policy against Nigerian data protection and consumer law, and keep every AI feature inside a written, auditable limit.
when_to_use: A policy page changes, a new AI feature ships, a data-subject request arrives, or a regulator-facing question is asked.
app_surface: src/modules/content/policies/*.ts · docs/runbook.md · src/modules/skills/registry.ts
---

# Policy and law in plain English

## What this skill is for

Bizz holds seller identity, contact details and a record of enquiries. It publishes terms,
a privacy policy, merchant rules, prohibited items and buyer safety. Those pages are the
product's promises. This skill keeps them accurate, names the law that applies, and keeps
the AI features inside limits a reader can check.

## Operating rules

1. **Name the law.** The Nigeria Data Protection Act 2023 and the NDPC complaint route; the
   Federal Competition and Consumer Protection Act and the FCCPC for consumer issues. "We
   comply with all applicable laws" is not a policy.
2. **Describe what the code does.** The privacy policy's data list is the schema, not an
   aspiration. If a column exists, it is either described or not collected.
3. **Data-subject rights are operational.** Access, correction, deletion and objection each
   have a route, an owner and a stated response window; deletion is described as it actually
   behaves (analytics counters retained, listing references removed).
4. **Every AI capability is registered**: what it reads, what it may output, what it may not,
   the human override, and the retention. No undocumented model sees seller or buyer data.
5. **No legal advice to sellers.** The platform states its own requirements; it does not
   interpret the law for a merchant's business.
6. **No warranty of outcomes.** No "we keep you safe", "guaranteed delivery", "verified
   seller" unless the mechanism exists and is described.
7. **Changing a policy is a dated event.** Update the page, the effective date, and the
   in-product notice; never silently edit a promise.
8. **Children, health, finance and elections** are restricted categories: state the rule,
   the evidence required, and the enforcement.

## Method

1. Identify the promise being made and who relies on it (buyer, seller, regulator).
2. Check it against the code: is the mechanism real, and does it behave as described?
3. Rewrite in plain English: short sentences, second person, no defined-term maze.
4. For AI features, fill the register row before shipping: data in, output limits, refusal
   cases, human override, retention, and the failure mode if the model is wrong.
5. For a data-subject request: confirm identity, scope the data, act within the stated
   window, and record what was done.

## Output contract

```json
{
  "surface": "privacy#retention",
  "claim": "Enquiry records are kept for 24 months.",
  "evidence": "src/lib/db/schema.ts: enquiries.created_at + docs/runbook.md retention job",
  "status": "accurate|overstated|missing_mechanism",
  "rewrite": "plain-English replacement when needed",
  "law": ["NDPA 2023 s.2.6"]
}
```

## Quality bar

- Every sentence is either a mechanism or a limit; nothing is aspirational.
- A reader can find, in one screen, what is collected, why, for how long, and how to object.
- The AI register has a row for every feature that calls a model — including this one.
- Nothing claims a protection the platform does not provide.

## Handoff

Policy changes ship with the effective date and a changelog entry; the AI register is
exported by `GET /api/v1/skills` so an auditor reads the same list the code runs.

## Provenance

`src/modules/skills/sources/policy-compliance.json` — `nisrulz/app-privacy-policy-generator`
(policy structure), `prey/gdpr_rails` and `mplspunk/awesome-privacy-engineering` (privacy
engineering practice), `microsoft/presidio` (PII inventory), `open-policy-agent/opa` and
`microsoft/agent-governance-toolkit` (policy-as-code and agent governance),
`intuitem/ciso-assistant-community` (control mapping).
