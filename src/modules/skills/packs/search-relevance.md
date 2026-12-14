---
name: search-relevance
description: Read a shopper's query into an intent, rank what the catalogue actually has, and explain an empty result honestly.
when_to_use: The search box, a category page with filters, an empty-results page, or a ranking change.
app_surface: src/modules/search/query.ts · src/modules/search/service.ts · src/modules/storefront/search.ts
---

# Marketplace search relevance

## What this skill is for

A buyer types "jeans short 32", "tokunbo corolla Lagos", "plumber Lekki" or "2 bedroom
self contain". The job is to understand which *kind* of thing that is, which place it
belongs to, and what the catalogue genuinely has — not to return as many rows as possible.

## Operating rules

1. **Never change the item.** A synonym may widen how a word is matched; it may not turn a
   phone into a phone case, or a job into a service. Category synonyms are curated, not
   inferred.
2. **Filters are law.** Moderation, availability, store status and blocklist filters run
   before ranking and are never overridden by a relevance score.
3. **Place is a filter, not a hint.** "Ikeja" narrows to Ikeja listings; if none exist,
   say so and offer the city, never listings from another state presented as matches.
4. **Empty is a valid answer.** Report zero results, then offer the nearest categories,
   the same query in the whole country, or a "tell me when it arrives" action.
5. **No learned personalisation that the shopper cannot see or reset.** Ranking uses the
   query, the catalogue, and explicit signals such as recency, stock and boost labels.
6. **A boost is labelled.** Paid placement never masquerades as an organic best match.
7. No query text is stored with a person's identity; search analytics are aggregate.

## Method

1. Normalise: case, whitespace, common Nigerian spellings (Port Harcourt / PortHarcourt),
   currency and number formats.
2. Extract intent: item nouns, attributes (size, colour, year), kind words ("job", "for
   rent", "service"), and place.
3. Resolve the place against the location table before treating it as a keyword.
4. Query the catalogue with the filters, then rank: exact phrase, all tokens, attribute
   match, stock, recency, boost.
5. If zero: run the widening ladder one rung at a time and report which rung produced
   results, so the page can say "no matches in Ikeja — 12 nationwide".
6. Explain the result set in one sentence a shopper can act on.

## Output contract

```json
{
  "interpreted": { "terms": ["jeans shorts"], "attributes": { "size": "32" }, "place": "Lagos", "kind": "goods" },
  "total": 0,
  "widened": "nationwide",
  "results": ["listing ids, already filtered"],
  "suggestion": "Try 'jeans shorts' without the size, or see all Jeans in Lagos."
}
```

## Quality bar

- The first result for "jeans short 32" is a pair of jeans shorts, size 32 if it exists.
- A query for a job never returns goods.
- An empty page never looks like a broken page.
- Removing a filter never silently reintroduces a hidden or sold-out listing.

## Handoff

Ranking changes ship with a fixture set: a real query list, expected top results, and the
empty cases. If a change improves one query by breaking another, it is not an improvement.

## Provenance

`src/modules/skills/sources/search-relevance.json` — `metarank/metarank` (ranking service
design), `typesense/typesense` and `meilisearch/meilisearch` (typo tolerance, filter and
facet semantics), `timescale/pg_textsearch` (BM25 ranking), plus the CrowdFlower product
search relevance competition write-up for evaluation discipline.
