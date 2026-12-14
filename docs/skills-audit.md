# External-skills audit — 2026-12-01

Source: `github.com/alirezarezvani/claude-skills` (cloned shallow to a scratch
directory outside the repo on 2026-12-01; **not vendored** — the repo's
no-foreign-source rule stands). The collection was inventoried (~40 skill
families) and the ones that map to this codebase were applied as audit lenses.
This page records what each applied skill found, what changed, and what was
deliberately dismissed or deferred, so the next reader can re-run the same
passes.

## Skills applied

| Skill | Tool used | Result |
| --- | --- | --- |
| `engineering-team/a11y-audit` | `scripts/a11y_scanner.py`, `scripts/contrast_checker.py` | 4 real findings fixed (commit `948edec`); 4 finding classes dismissed with reasons (below) |
| `marketing-skill/skills/schema-markup` | `scripts/schema_validator.py` against rendered HTML | Caught one real gap: the homepage had **zero** JSON-LD. `Organization` + `WebSite` added; product gained a factual `sku`. Scores after: homepage Organization 76→(with contactPoint/description) higher, WebSite 85; product 91; BreadcrumbList 100 |
| `marketing-skill/skills/seo-audit` + `site-architecture` | checklist cross-read | Confirmed: flat depth ≤2, every indexable page linked from the homepage (categories, cities) or an entity page (product→category/store), breadcrumbs + BreadcrumbList LD, per-request sitemaps, canonicals, noindex policy on utility pages. Core Web Vitals field data: **not attainable in-sandbox** (needs real users / CrUX) |
| `standards/security` | secret-detection pattern set run over the repo | No secret literals; secrets live in wrangler secrets / CI only (already gated by `security-pass.sh`, 139 assertions) |
| `compliance-os` (privacy lens) | cross-read against `src/modules/content/policies/privacy.ts` | Already satisfied: the policy cites the **Nigeria Data Protection Act 2023** and the NDPC complaint path; data-subject rights enumerated; support address real and gated (`launch-bash` §17) |

## a11y findings — fixed

1. **WCAG 2.4.1** skip link: first focusable element in the root layout,
   targets `#main-content`.
2. **WCAG 1.3.1** exactly one `<main id="main-content" tabIndex={-1}>` per
   document: added to login and the dashboard layout (MUI `Container` as
   `component="main"`), id added to the seven public mains + `PolicyPage`.
3. **WCAG 4.1.3** login error alert: explicit `aria-live="assertive"`.
4. **WCAG 1.4.3** contrast: `green-deep` on paper was 3.76:1 and `clay` 3.73:1 —
   passing for graphics (3:1) but failing AA text (4.5:1). Body text moved to
   `green` and a new `clay-deep` was added; MUI `primary.main` moved off
   `green-deep`, whose contained buttons painted white at 3.9:1.
   **Superseded by the Market OS port**, which re-measured every pair against the
   new palette (`green` 5.67:1 on paper, `clay-deep` 5.62:1, `primary.main` white
   on `green` 6.52:1) and then stopped relying on a person remembering to: the
   whole token table is now asserted by `scripts/design-tokens.py` in
   `launch-bash.sh` §20, including a `sweep` mode that measures every
   `bg-*`/`text-*` pair in the source, hover and focus states included. That
   sweep immediately found three failures a human review of the same diff had
   passed — `bg-clay text-white` in the toast (4.21:1), `hover:bg-clay` under
   paper text on the report submit (3.66:1), and a sold-out caption at 4.32:1 —
   now `bg-clay-deep text-paper` (5.62:1), `hover:bg-clay-ink` (5.77:1) and
   `text-ink-2` (6.16:1). See `docs/design-system.md` §Gates.

## a11y findings — dismissed with reasons

- `img-alt-missing` (critical): the scanner matched the literal `<img` inside
  a code comment; every real `<img>` in the repo carries `alt`.
- `color-text-over-image` ×5: low-opacity decorative gradients (`.glow-*`,
  `.grain*`) over solid ink/paper; contrast is governed by the solid base,
  measured and passing.
- `form-missing-fieldset`: a single labelled checkbox, not a group.
- per-file `landmark-no-*`: the scanner cannot see layout composition (and
  misses MUI `component="main"`); the rendered DOM was verified instead.

## Schema findings — deliberately absent

- `aggregateRating` / `review` — **superseded 2026-12-14**: the marketplace now has
  a moderated review system, so both are published from `published` rows only
  (`src/modules/reviews/service.ts` → `listing-jsonld.ts`). The rule that survives
  is the one this audit was protecting: nothing is fabricated, and a review
  without a date or a valid rating is skipped rather than repaired.
- `sameAs`, `foundingDate`: no social profiles exist; the date would be
  invented. Structured data stays factual or stays out.
- `potentialAction` (SearchAction): Google retired the sitelinks search box
  in Oct 2024; the markup buys nothing.
- product `image`: emitted only when the product actually has photos.

## Skills reviewed and not applied (with reasons)

- Python/Django/Kubernetes/Helm/finance/video families: wrong stack.
- `engineering-team/playwright-pro`: no browser exists in this sandbox; the
  Playwright specs run in CI by design.
- CRO suite (`form-cro`, `signup-flow-cro`, `page-cro`, …), `aeo`,
  `local-seo-manager` off-platform parts: pre-traffic experiment stage — no
  users, no funnel data; changes now would be guesswork dressed as
  optimisation. Revisit after launch with real analytics.
- `marketing/copy-editing`, `content-humanizer`: homepage copy was written
  against the design system and signed-off policies; a rewrite lens with no
  reader data adds churn, not quality.

## Re-running these passes

```bash
# scanner + contrast (needs only python3 stdlib)
python3 <skills>/engineering-team/a11y-audit/skills/a11y-audit/scripts/a11y_scanner.py app --json
python3 <skills>/engineering-team/a11y-audit/skills/a11y-audit/scripts/contrast_checker.py <fg> <bg>
# schema validator against a rendered page
curl -s <origin>/product/<slug> | python3 <skills>/marketing-skill/skills/schema-markup/scripts/schema_validator.py /dev/stdin
```
