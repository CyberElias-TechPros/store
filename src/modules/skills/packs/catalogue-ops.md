---
name: catalogue-ops
description: Find duplicates, placeholder titles, wrong categories and empty attributes across the catalogue, and propose a batch a person reviews.
when_to_use: The catalogue is audited, a seller asks why their listing is not found, or a batch of drafts is generated.
app_surface: src/modules/seo/catalogue-copy.ts · src/modules/categories/service.ts · src/modules/seo/listing-draft.ts
---

# Catalogue hygiene at scale

## What this skill is for

Thirty-nine live listings and one named "Available in different sizes" is a small catalogue
with a real problem: the row is an advert for something the seller never described. At
scale it becomes the whole catalogue. This skill finds the rows that cannot be found,
explains why, and proposes a fix — never publishes one.

## Operating rules

1. **Propose, never bulk-write.** Output is a reviewable batch with the evidence per row;
   a human applies it.
2. **A placeholder title is flagged, not guessed.** "Available in different sizes",
   "Handbag", "Doors 3" are detected by pattern; the fix is a question to the seller, not a
   creative rewrite from a photo.
3. **Duplicates are pairs with reasons.** Same photo hash, near-identical title, same
   price and store, or a repeated SKU. Report the pair and which one looks canonical, not a
   deletion list.
4. **Category changes carry evidence.** The words in the listing, the attributes, and the
   category tree. Never move a listing on a model's hunch; a wrong category loses the
   listing's search terms.
5. **Never touch price, stock, slug or status** in a hygiene batch.
6. **Respect the seller's voice.** A batch that rewrites 40 listings into one tone is not
   an improvement; it is a shop that no longer sounds like itself.
7. **Batch size is bounded** so a reviewer can actually read it.

## Method

1. Scan for structural issues: missing photo, one photo, empty description, placeholder
   title, no category, category/kind mismatch, no attributes for the kind.
2. Scan for duplicates within a store, then across stores (same photo hash first).
3. Rank by expected buyer impact: not-found > misleading > thin.
4. For each row, write the issue, the evidence, the proposed next step and who must confirm.
5. Group by store so a seller gets one message, not eleven.

## Output contract

```json
{
  "batch": [
    {
      "product_id": "...",
      "store": "gracehub-foods",
      "issues": [{ "code": "placeholder_title", "evidence": "title reads 'Available in different sizes'" }],
      "proposal": { "kind": "ask_seller", "questions": ["What sizes, fit and colours do you actually have?"] },
      "requires_confirmation": true
    }
  ],
  "counts": { "placeholder_title": 1, "duplicate": 0 }
}
```

## Quality bar

- A reviewer can approve or reject each row in seconds.
- No proposal contains a fact the seller did not supply.
- Applying the batch twice changes nothing the second time.
- The report distinguishes "cannot be found" from "could be better".

## Handoff

Rows become drafts or seller questions; the admin queue shows the batch with the evidence
attached. Prices, stock and slugs are never in scope.

## Provenance

`src/modules/skills/sources/catalogue-ops.json` — `dedupeio/dedupe` (fuzzy record matching
and review workflow), `akeneo/pim-community-dev` and `openfoodfacts/openfoodfacts-server`
(taxonomy and data-quality modelling), commerce platforms (`medusajs/medusa`,
`bagisto/bagisto`, `sylius/sylius`) for catalogue structure, and `cvat-ai/cvat` for
human-in-the-loop labelling.
