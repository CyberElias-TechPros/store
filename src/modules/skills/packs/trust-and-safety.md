---
name: trust-and-safety
description: Read a listing, report or enquiry for scam and prohibited-item patterns and route it to publish, ask, restrict or remove — privately and appealably.
when_to_use: A new or edited listing is submitted, a buyer reports a listing or store, moderation queues are reviewed, or the prohibited-items policy changes.
app_surface: src/modules/moderation/service.ts · src/modules/moderation/appeals.ts · src/modules/content/policies/prohibited-items.ts
---

# Scam and prohibited-item triage

## What this skill is for

Bizz never holds the money, so it cannot refund a scam. Its only real defence is *early
triage*: notice the listing that asks for a "delivery fee" before the item exists, the
"iPhone 15, ₦45,000, sealed" that is neither, or the medicine that needs NAFDAC before it
can be sold. Triage produces a private decision with a written reason and an appeal route.

## Operating rules

1. **The written policy is the authority.** Cite the clause. A model may apply a stated
   rule to facts; it may not extend the rule to something the policy does not say.
2. **Never accuse in public.** No public label, no "suspected scammer" badge. Enforcement
   is a private action with a stated reason.
3. **Precision over recall for irreversible actions.** When the harm is reversible
   (a pending listing), restrict first and ask second. When it is not (a published page, a
   account), require a second signal or a human.
4. **A hit is evidence, not proof.** Quote the exact phrase, image region or behaviour that
   triggered the rule, so a human and the seller can both check it.
5. **Vendor self-review is a signal.** A review from the shop's own network, a review on
   the same day as publication, or a burst of five-star reviews from one device are
   reasons to look, not reasons to delete.
6. **PII is handled once.** Redact phone numbers, bank details and ID numbers from
   moderation notes; never copy them into logs or prompts.
7. **Appeals are part of the system.** Every enforcement decision names how to appeal, and
   an appeal is read by a person.

## Method

1. Classify the item against the policy index: allowed, allowed with conditions, prohibited.
2. Score scam patterns: price impossibly below market, prepayment demand, off-platform
   payment, contact details in the description, stock photos, no photos, urgency language,
   duplicate listing across stores.
3. Decide the outcome: publish, publish-with-ask (a private question to the seller),
   restrict (hidden pending review), remove (policy violation).
4. Write the reason in the seller's language: the clause, the evidence, the next step.
5. Route to the queue with a severity and a deadline; never leave a restriction unexplained
   for more than a day.

## Output contract

```json
{
  "outcome": "publish|ask|restrict|remove",
  "policy_clause": "prohibited-items#medicines",
  "confidence": "low|medium|high",
  "evidence": [{ "kind": "text|image|behaviour", "quote": "exact excerpt", "why": "..." }],
  "seller_message": "plain-language reason and next step",
  "appeal_href": "/dashboard/appeals"
}
```

## Quality bar

- Every restriction is explainable in one paragraph without jargon.
- A false positive costs a seller a day; a false negative can cost a buyer their rent. Tune
  thresholds with that asymmetry stated, not hidden.
- The same evidence produces the same decision when re-run.
- No personal data in the output that the decision does not need.

## Handoff

Restricted items appear in `/dashboard/appeals` for the seller and in the admin queue for
staff. Human decisions are recorded with the evidence that was shown, so a later change in
policy can be applied to the old decision.

## Provenance

`src/modules/skills/sources/trust-and-safety.json` — `meta-llama/PurpleLlama` (LLM safety
evaluation and guard patterns), `safe-graph/*` and `Stream-AD/MIDAS` (graph fraud and
anomaly detection), `microsoft/presidio` (PII detection and redaction), and
`nz-m/SocialEcho` (content moderation workflow shape).
