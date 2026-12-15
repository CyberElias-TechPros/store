---
name: mobile-parity
description: Keep the web app and the Android app telling the same story about the same listing — same price, same stock, same options, same links.
when_to_use: A field is added to a listing, a serializer changes, an Android screen is built, or a contract test fails.
app_surface: src/modules/mobile/serialize.ts · src/modules/mobile/routes.ts · android/app/src/main/java/ng/name/bizz/app/data/api/Dto.kt
---

# Web ↔ Android parity

## What this skill is for

Two clients read one database. When they disagree, the buyer sees one price on
the page they were sent and another in the app, or the seller marks a size sold
out and the app still offers it. Every disagreement is a bug that looks like a
lie, and it is always in the client that was not changed.

The rule is never "keep them in sync". The rule is: **one server-side function
decides, and both clients render its answer.**

## Operating rules

1. **One resolver per fact.** Price label, availability, variant selection and
   the WhatsApp message come from `listings/kinds.ts`, `products/stock.ts`,
   `products/variants.ts` and `enquiries/message.ts`. A client that re-implements
   one of them has created a second source of truth.
2. **The API is additive.** A new field is optional in the serializer; a renamed
   field ships with the old one for one app-release cycle. Android users update
   on their own schedule — the Play Store will hold an old binary for months.
3. **Null means unknown, not zero.** A missing `stockQuantity` is "not counted",
   a missing delivery fee is "not declared". Never serialise an unknown as `0` to
   satisfy a client.
4. **Derived values are sent, not recomputed.** `priceLabel`, `availability`, the
   variant handle and the tracked chat link all arrive ready to display.
5. **No provider credentials in the app.** Any AI, payment or media operation is
   a server endpoint with the seller's session; a key on a device is a key that
   leaks.
6. **The contract test is the spec.** A DTO change updates
   `tests/unit/mobile-api.test.ts` (web) and `ContractTest.kt` (Android) in the
   same change, or the change is not finished.
7. **Stale writes are refused, not merged.** A draft or edit generated against an
   older row is rejected with a reason the client can show (see
   `seo/draft-guard.ts`).

## Method

1. Name the fact and find its server-side resolver.
2. Extend the serializer by adding a field; keep the old shape.
3. Update the Kotlin DTO with a nullable field and a default.
4. Update both contract tests with the same fixture.
5. Render from the serialized value only — no arithmetic, no formatting, no
   string building in the client.
6. Check the three journeys that break most often: variant selection, sold-out
   state, and the WhatsApp handoff.

## Output contract

```json
{
  "fact": "priceLabel",
  "server": "src/modules/listings/kinds.ts#formatListingPrice",
  "web": "rendered from loader data",
  "android": "rendered from DTO field priceLabel",
  "contract_test": "tests/unit/mobile-api.test.ts · ContractTest.kt",
  "breaking": false
}
```

## Quality bar

- The same fixture produces the same price label in both clients.
- Selecting size and colour keeps both, on both clients.
- A sold-out combination is unavailable in both, with the same words.
- An old app binary still parses a new response.

## Handoff

Every serializer change names the Android file it touches in the pull request
body. If the Android side cannot be updated in the same release, the field is
additive and the client keeps rendering the old one.

## Provenance

`src/modules/skills/sources/mobile-parity.json` — `pact-foundation/pact` (consumer-
driven contract testing), `OpenAPITools/openapi-generator`, `stoplightio/prism` and
`microsoft/typespec` (schema-first API design and mock validation), plus this
repository's own `ContractTest.kt` as the existing enforcement point.
