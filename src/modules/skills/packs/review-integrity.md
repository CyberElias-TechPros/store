---
name: review-integrity
description: Separate a buyer's real experience from a vendor's self-review, a competitor's hit and a template — without deleting criticism for being unflattering.
when_to_use: A review enters the moderation queue, a rating summary is recomputed, or a store is suspected of manipulating its rating.
app_surface: src/modules/reviews/service.ts · app/routes/dashboard.review-moderation.tsx · src/modules/seo/listing-jsonld.ts
---

# Reviews worth publishing

## What this skill is for

Bizz's review proof is weak by design: anyone who opens the product's chat link may review,
and the vendor can open their own link. The platform cannot prove a purchase because the
money never passes through it. So the integrity work is: raise the cost of a fake, publish
the real thing fast, and never let moderation become a tool for hiding criticism.

## Operating rules

1. **Publish the useful and the negative.** A one-star review that names a real problem is
   the most valuable page on the site. It is published.
2. **Reject abuse, not dissatisfaction.** Slurs, threats, a person's phone number, a
   competitor's name, or text with no experience in it are removable. "The item arrived
   late and the seller stopped replying" is not.
3. **Eligibility is checked, not assumed.** A review requires a real enquiry row for that
   product; the cookie alone is not evidence.
4. **Rating math is recomputed, never incremented.** Published rows only.
5. **Hiding is visible.** The hidden count stays on the storefront. Silent suppression is
   the failure mode this rule exists to prevent.
6. **Vendor replies are answers, not edits.** A seller may reply once, publicly, and the
   reply is attributed.
7. **Structured data follows publication.** A pending review cannot move a number Google
   sees.
8. No model-written review, ever, in any language. Drafting help is offered to the buyer as
   prompts ("what did you buy, was it as described"), never as text to publish.

## Method

1. Verify eligibility and duplicate status.
2. Read for: experience content, specific claims, abuse, PII, competitor mention,
   template reuse.
3. Classify: publish, publish with PII redacted, ask the buyer for one clarification, or
   reject with a reason.
4. If the pattern suggests rating manipulation across listings, escalate to a store-level
   look: timing clusters, device reuse, vocabulary reuse, reviewer overlap.
5. Recompute the product and store summaries from published rows only.

## Output contract

```json
{
  "decision": "publish|redact|clarify|reject",
  "reason_code": "abuse|pii|no_experience|competitor|template|duplicate|ok",
  "rationale": "one sentence citing the text",
  "redactions": ["phone number at offset 42"],
  "store_level_signal": "none|timing_cluster|shared_vocabulary|device_reuse"
}
```

## Quality bar

- A negative, specific review survives this skill every time.
- Removing a review requires a reason a buyer could read without feeling silenced.
- The hidden count and the rating always agree.
- A store cannot improve its rating by hiding; it can only make the hiding visible.

## Handoff

Rejections notify the buyer with the reason and a route to reply. Store-level signals go to
the admin queue, not to the seller.

## Provenance

`src/modules/skills/sources/review-integrity.json` — fake-review detection projects
(`SayamAlt/Fake-Reviews-Detection`, `darshandagly/Fake-Review-Detection`) for feature
vocabulary, aspect-based sentiment work (`howardhsu/BERT-for-RRC-ABSA`,
`Meituan-Dianping/asap`) for separating a claim about an aspect from overall sentiment, and
`obra/superpowers` for the verification-before-publication discipline.
