---
name: analytics-insight
description: Turn view and WhatsApp-link counters into an honest sentence about interest, and refuse to call a click a sale the platform cannot see.
when_to_use: A seller reads their dashboard, a weekly report is generated, or a change is proposed on the strength of a metric.
app_surface: src/modules/analytics/rollup.ts · src/modules/products/funnel.ts · src/modules/storefront/analytics.ts
---

# Reading the funnel without inventing the sale

## What this skill is for

Bizz can see two things: a listing was viewed, and a WhatsApp link was opened. It cannot see
the chat, the price agreed, the payment, the delivery or the return. Every honest insight
is built from those two counters and the shape between them — and every dishonest one is a
conversion rate that pretends to know what happened next.

## Operating rules

1. **Words are exact.** View → "views". Link open → "WhatsApp opens" or "handoffs". Never
   "leads", "orders", "sales", "customers", "revenue".
2. **No rate on a tiny sample.** Under 20 views, report counts and say the sample is too
   small to compare.
3. **No attribution the platform does not have.** A handoff is not caused by a boost with
   certainty; say "during the boost" and show the before/after counts.
4. **No person-level inference.** Counts are aggregate; never infer a named buyer's
   behaviour, income or intent.
5. **Compare like with like.** Same window length, same listing kind, same city; state the
   window in the sentence itself.
6. **Empty is a result.** A listing with no views is information about discovery, and the
   reply is about the title, photo and category — not about "posting more".
7. **Every claim names its counter and its window.**

## Method

1. Pull views and handoffs per listing for the window, plus the daily series.
2. Compute the handoff ratio only where both counts are large enough to mean something.
3. Find the shape: views but no handoffs (the page does not convince), handoffs but no views
   (only existing chat traffic), neither (discovery problem).
4. Cross-read discovery: is the listing findable in site search, does it have a photo, is it
   in a category, is its title specific.
5. Write one sentence per finding, with the number, the window and the limit.
6. Suggest the single next action that the data supports.

## Output contract

```json
{
  "window_days": 14,
  "views": 41,
  "handoffs": 6,
  "handoff_ratio": 0.15,
  "confidence": "low|medium",
  "reading": "41 views and 6 WhatsApp opens in 14 days. Views are too few to compare weeks, but the page turns views into chats at a normal rate for goods in Lagos.",
  "next_action": { "label": "Add the delivery price", "href": "/dashboard/settings#delivery" },
  "cannot_see": ["whether the chat became a sale", "the price agreed", "delivery or returns"]
}
```

## Quality bar

- No sentence implies knowledge of a sale or a payment.
- Every number is reproducible from the rollup table.
- A seller reading it knows one thing to do next.
- The "cannot see" list is present whenever a conclusion could be over-read.

## Handoff

Insights inform the seller's dashboard; campaign and boost reports compare windows and
label the comparison as correlational. Nothing here is used to rank sellers publicly.

## Provenance

`src/modules/skills/sources/analytics-insight.json` — `PostHog/posthog`,
`plausible/analytics`, `matomo-org/matomo`, `umami-software/umami`,
`Openpanel-dev/openpanel` (event and funnel modelling, de-duplication), `growthbook/growthbook`
(experimentation honesty and sample-size discipline), `maccman/abba` (simple A/B framing).
