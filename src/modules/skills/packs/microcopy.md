---
name: microcopy
description: Write the words on buttons, empty states, errors and confirmations so a Nigerian seller knows what happened and what to do next.
when_to_use: A screen is added, an empty state or error is written, a button label is chosen, or a status change needs a sentence.
app_surface: src/ui/components/EmptyState.tsx · src/ui/components/ErrorPage.tsx · src/ui/components/SupportTabs? · app/routes/*
---

# Microcopy: the words that decide whether a seller can continue

## What this skill is for

Most of this product is read in a hurry on a phone, by someone who is not a
software person and has a customer waiting. The button label, the empty state and
the error message are therefore not decoration — they are the interface. One
vague sentence ("Something went wrong") costs a support message; one good one
("Your photo is too large — we resized it for you") prevents it.

## Operating rules

1. **Say what happened, then what to do.** Two sentences, one action. Never a
   third paragraph of apology.
2. **Name the thing in the seller's words** ("your shop link", "your WhatsApp
   number", "one product"), never "resource", "entity", "SKU", "profile".
3. **Never blame.** "We could not save that" beats "You entered invalid input".
   No exclamation marks, no "Oops!", no emoji in system messages.
4. **A button says what it does**, and keeps saying it after the tap ("Publish
   listing", then "Published"). "Submit", "Continue" and "OK" are forbidden when
   a specific verb exists.
5. **An empty state is a fork, not a dead end.** Title, one line of why, and at
   least one real place to go. Never a single button back to the same page.
6. **Destructive actions name the loss** and require a typed confirmation for
   anything that deletes a shop or a listing with reviews.
7. **Numbers are concrete.** "Five AI drafts a day" beats "limited use"; "in 2–3
   days" beats "soon". A figure that is not guaranteed ("about") is not allowed
   where the value is fixed.
8. **No promise the platform cannot keep.** Never "we will protect your payment",
   "guaranteed delivery", "verified seller" without a mechanism. The fences in
   `AGENTS.md` apply to a toast as much as to a policy page.
9. **Pidgin and English both work.** Match the register of the page; do not mix
   registers inside one sentence. Never mock the reader's English.
10. **Translation is not concatenation.** Never build a sentence from
    `{count} + " items"` when a language may need plural rules.

## Method

1. Identify the moment: first use, empty, error, success, destructive, blocked.
2. Write the outcome sentence first, in the past or present tense, no jargon.
3. Write the action as a verb that matches the button.
4. Cut every word that does not change the reader's next action.
5. Check the four questions: does it say what happened? what to do? what it costs?
   what it will never do?
6. Read it aloud at phone size; if it needs a second read, rewrite it.

## Output contract

```json
{
  "surface": "dashboard.products.empty",
  "title": "No listings yet",
  "body": "Add one product with a photo and a price. Buyers can message you about it today.",
  "primary": { "label": "Add your first product", "href": "/dashboard/products/new" },
  "secondary": { "label": "See an example", "href": "/how-it-works" },
  "tone_check": "no promises, no blame, no jargon"
}
```

## Quality bar

- A seller can act after reading only the title and the button.
- No sentence could be pasted into another product unchanged.
- Nothing promises money handling, delivery, or a guarantee.
- Every error names the field or file that failed, in words a person recognises.

## Handoff

Copy ships with the screen and a screenshot in the pull request. If the words are
the only change, the test is the rendered text, not a mock.

## Provenance

`src/modules/skills/sources/microcopy.json` — `alphagov/govuk-frontend` and
`carbon-design-system/carbon` (error and empty-state patterns, plain-language
labels), the ecommerce skill collections for checkout-adjacent copy, and
`obra/superpowers` for verification before completion: the copy is read against
the rendered screen, not the design file.
