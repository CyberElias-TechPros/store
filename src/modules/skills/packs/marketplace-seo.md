---
name: marketplace-seo
description: Decide which structured-data fields a page may publish, which must stay silent, and how to turn a Rich Results warning into a seller task.
when_to_use: A listing, store or category page renders; a Rich Results or Merchant Center report arrives; a new listing kind is added.
app_surface: src/modules/seo/listing-jsonld.ts · src/modules/seo/merchant-readiness.ts · app/routes/dashboard.readiness.tsx
---

# Structured data that tells the truth

## What this skill is for

Bizz's pages are marketing for one seller's listing and hand the buyer to WhatsApp. Search
is how buyers arrive. Structured data is how a result says what the listing *is* — and the
only safe rule is that every field is derived from a declaration somebody made.

The Rich Results Test will flag `shippingDetails`, `hasMerchantReturnPolicy`,
`aggregateRating`, `review` and "no global identifier" on listings where the seller has
said nothing. Those warnings are **questions**, not bugs. This skill keeps them open until
a human answers, and closes them by asking, not by defaulting.

## Operating rules

1. **Type follows kind.** Goods and vehicles are `Product`; a service is `Service`; a job
   is `JobPosting`; a flat is `RealEstateListing`. A job marked up as an in-stock product
   is a misdescription, not a shortcut.
2. **No defaulted merchant terms.** A delivery fee publishes only when the seller set one,
   `0` included (0 means free, and is a real answer). A return window publishes only when
   the seller answered; `null` (never asked) publishes nothing, `0` publishes
   `MerchantReturnNotPermitted`.
3. **Ratings and reviews come from published rows.** `aggregateRating` reads the
   recomputed summary; `review` nodes read published reviews with their own author, date
   and stars. No review is synthesised, back-dated or rounded up.
4. **Identifiers are declared, never generated.** A brand comes from the seller's typed
   brand or an explicit "this is my own brand". A barcode publishes as `gtin8/12/13/14`
   only when its length and GS1 check digit are valid. The platform id stays `sku`.
5. **No price, no offer.** A negotiable listing with no asking price publishes no
   `Offer`; a `0.00` offer would be read as free.
6. **Nothing is added to make a result look richer.** If the field is empty, it is empty.
7. `sameAs`, `foundingDate`, opening hours and similar identity claims stay out until the
   data exists.

## Method

1. Read the listing's kind, then the columns behind every field you intend to emit.
2. Build the offer: price type, period, availability, condition, seller.
3. Resolve identity: typed brand → own-brand declaration → validated barcode.
4. Attach merchant terms only if declared, and only for shippable kinds.
5. Attach rating and the newest published reviews (cap five).
6. Emit variants as their own offers when they differ in price or availability.
7. Run the readiness report and translate each remaining warning into a task with a link.

## Output contract

A JSON-LD object, or a readiness report:

```json
{ "code": "missing_shipping", "severity": "needed", "title": "...", "detail": "...", "fixHref": "/dashboard/settings#delivery" }
```

The JSON-LD contract lives in `ListingJsonLdInput`; if a value is not in that type, it does
not belong in the markup.

## Quality bar

- For every emitted field, name the column it came from. If you cannot, delete it.
- A listing with a sold-out variant shows `OutOfStock` for that variant only.
- The same listing renders one story on the web page, in the mobile API and in the
  readiness report.
- Google's warning list may be non-empty on a perfect listing. That is acceptable; an
  invented value is not.

## Handoff

Warnings live in `/dashboard/readiness`, grouped and counted, each linked to the field
that answers it. The report never writes for the seller.

## Provenance

`src/modules/skills/sources/marketplace-seo.json` (SEO audit tools, skill collections,
Merchant Center tooling). The "measure before you optimise, automation is a smoke test,
manual verification completes the audit" rule is credited to `addyosmani/agent-skills`;
the audit-rule catalogue approach is credited to `seo-skills/seo-audit-skill`.
