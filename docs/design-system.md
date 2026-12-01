# Design system

The storefront's look is defined once, in **`app/app.css`**, as Tailwind v4 theme
tokens plus a handful of custom utilities. This document explains what the tokens
mean and — more importantly — which strings and labels are *contracts* that the
acceptance gates depend on. Restyle freely; do not rename those.

## Why Tailwind and not MUI everywhere

MUI + Emotion were already in the app, and the dashboard is still built with them.
The public routes are not:

|                       | MUI + Emotion                        | Tailwind v4                    |
| --------------------- | ------------------------------------ | ------------------------------ |
| Styles shipped        | JS that computes CSS at runtime      | CSS, generated at build time   |
| Cost of one more page | grows (more `sx` objects to parse)   | ~nothing (utilities are reused) |
| Worst public route    | 197 KB gz JS (`/product/:slug`)      | 162 KB gz JS                   |

Both are in the bundle today. `src/ui/theme.ts` carries the same palette and
typefaces into MUI's theme, so a vendor moving from their public store page into
their dashboard does not feel like they changed products. When the dashboard is
ported, `theme.ts`, Emotion and the `ThemeProvider`/`CssBaseline` in `app/root.tsx`
can all be deleted.

The two files are the one place a token is written twice. That duplication is
deliberate and small: bridging Tailwind's CSS variables into an MUI theme at
runtime would mean shipping a mapping layer to avoid repeating six hex values.

## Tokens

Colours are named for what they are made of, not for what they happen to be used
for this week. `--color-*` in `app.css` becomes `bg-*` / `text-*` / `border-*`.

| Token         | Value     | Meaning                                                          |
| ------------- | --------- | ---------------------------------------------------------------- |
| `ink`         | `#0a1f1a` | Body text, dark sections, primary buttons. Almost-black green.   |
| `ink-soft`    | `#16352c` | Secondary text on paper; hover state for ink.                     |
| `ink-muted`   | `#4c6b62` | Captions, meta, placeholders.                                     |
| `paper`       | `#f7f4ec` | Page background. Warm off-white, never pure `#fff`.               |
| `paper-dim`   | `#ece7d8` | Recessed panels, table headers, input wells.                      |
| `line`        | `#ddd6c4` | Every border and divider.                                         |
| `wa`          | `#25d366` | **WhatsApp green. Reserved** — see below.                         |
| `wa-deep`     | `#128c7e` | Links, eyebrows, focus rings, secondary green.                    |
> **A11y amendment (2026-12-01, WCAG 2.2 AA).** `wa-deep` (#128c7e, 3.8:1 on paper) and
> `clay` (#d94f36, 3.7:1) pass the 3:1 *graphics* threshold but fail the 4.5:1 *text*
> threshold on light surfaces. Body-size text therefore uses `wa-dark` (#075e54, 7.0:1)
> and the new `clay-deep` (#a63a24, 5.9:1); the brand hues stay for icons, borders,
> large display type and dark surfaces. MUI `primary.main` is `wa-dark` for the same
> reason (white-on-wa-deep contained buttons failed AA).

| `wa-dark`     | `#075e54` | Green text on light backgrounds (contrast-safe).                  |
| `clay`        | `#d94f36` | Danger: destructive actions, report buttons, errors.              |
| `amber`       | `#eda02c` | Caution: draft banners, rate-limit notices.                       |
| `plum`        | `#6c4ab6` | Accent, used sparingly in data displays.                          |

### WhatsApp green is reserved

`wa` means exactly one thing: **this starts a conversation with a seller**. It is
never the general brand primary and never decorates a non-WhatsApp control. That
rule (plan §5) is why `primary.main` in the MUI theme is `wa-deep`, not `wa`, and
why the "Open your store" and "Create your store" buttons use `bg-wa` — they are
the vendor's entry to the same conversation.

### Tones

Green = good/brand · amber = caution · clay = danger · plum = accent. A status
colour must never be the only carrier of meaning: every tone also has a label
("In stock", "Draft for review") or an icon.

### Type

Two families, self-hosted from `@fontsource-variable/*` and imported in
`app/root.tsx`:

- **Bricolage Grotesque Variable** — `font-display`. Headings, prices, numerals
  that need presence. Weight 700–800, tracking `-0.02em`, line-height ~1.05.
- **Instrument Sans Variable** — `font-sans`, the body default.

Self-hosted on purpose: the reference design used Google Fonts `<link>`s, which
need a CSP change and fetch from a third party on the critical path. CSP already
allows `font-src 'self' data:` (`src/modules/security/headers.ts`), so no policy
change was needed. Fonts are **not** preloaded — the two latin subsets are ~71 KB
that would compete with the LCP image and the JS bundle on a slow connection, and
`font-display: swap` already prevents invisible text.

Prices and counters use the `tabular` utility (`font-variant-numeric:
tabular-nums`). A price that changes width when a total goes from ₦9,000 to
₦10,000 makes a grid jitter.

## Utilities

| Utility       | Use                                                                     |
| ------------- | ----------------------------------------------------------------------- |
| `grain`       | Paper tooth on light sections (ink dots at 5.5%).                        |
| `grain-light` | The same on dark sections — ink dots vanish on an ink background.        |
| `checker`     | Faint diagonal weave for large empty panels.                            |
| `glow-wa`     | Blurred green radial. Always behind content, always `aria-hidden`.       |
| `glow-clay`   | The same in clay, for destructive/danger contexts.                      |
| `card-hover`  | Lift + shadow on card hover, 220 ms `cubic-bezier(.22,1,.36,1)`.         |
| `press`       | `:active` scale 0.975 — tactile feedback on buttons and pill links.      |
| `fade-up`     | Entrance animation for hero content.                                     |
| `no-scrollbar`| Hides the scrollbar on horizontally scrolling chip rows and sidebars.    |
| `tabular`     | Tabular figures for every number a person compares.                      |

All motion is disabled wholesale under `prefers-reduced-motion: reduce` at the end
of `app.css`.

## Component idioms

- **Card**: `rounded-2xl border border-line bg-white p-5 shadow-card`.
- **CTA**: `rounded-full` pill. Solid `bg-ink text-paper`, brand `bg-wa text-ink`,
  outline `border border-line bg-white`, destructive `bg-clay text-white`.
- **Eyebrow**: `text-xs font-semibold uppercase tracking-[0.12em]`–`[0.14em]`,
  usually `text-wa-deep`.
- **Dark section**: `bg-ink text-paper` + `grain-light` + one blurred `glow-wa`.
- **CTA band**: `rounded-3xl bg-ink`.
- **Table**: wrapped in `overflow-x-auto rounded-2xl border border-line bg-white
  shadow-card`, with a `bg-paper` uppercase `thead`. Tables scroll rather than
  crush their columns — the prohibited-items table is wide and merchants consult it.
- **Numbered step**: `grid size-9 place-items-center rounded-full bg-ink
  font-display text-sm font-bold text-wa`.
- **Page container**: `mx-auto max-w-7xl px-4 sm:px-6`.
- **Reading measure**: prose is capped (`max-w-3xl` on policy pages) — a
  full-width line of body text is unreadable on a desktop.

`src/ui/cx.ts` joins conditional classes. No `clsx`/`tailwind-merge` dependency:
each component decides its own classes in one place, so there is nothing to merge.

## Contracts — do not rename

These strings and labels are asserted by `tests/e2e/*.spec.ts`,
`scripts/launch-bash.sh` and the smoke suites. Changing one breaks a gate.

| Where                | Contract                                                          |
| -------------------- | ----------------------------------------------------------------- |
| Header/search form   | `name="q"`, `aria-label="Search products"`, `name="city"`, submit button text **Search** |
| `/search`            | h1 **Browse products** (or `Results for "…"`); labels **Category**, **City**, **Sort by**, **Minimum price**, **Maximum price**; checkbox **In stock only**; body contains **Page 1 of**; filtered pages carry `noindex` |
| `/product/:slug`     | h1 = product name; text **In stock**; link matching `/order on whatsapp/i` whose href starts `/go/whatsapp/`; related items as `a[href="/product/<slug>"]` |
| `/store/:slug`       | h1 = store name                                                   |
| `/city/:slug`        | h1 = city name; link matching `/filter & search/i` → `/search?city=<City>` |
| `/`                  | `name="q"`, `name="city"`, `>Lagos<`, links to `/category/<slug>`, `rel="canonical"`, and **no** `noindex` |
| `/login?deleted=1`   | body contains **have been deleted**                               |
| `/report/:slug`      | POST fields `reason` and `note`                                   |
| Policy pages         | exactly one `<h1`; while `status: "draft"` the body contains **Draft for review** and must **not** contain `Effective 2…`; once approved it shows `Effective <date>` and no banner |
| Dashboard            | texts **Latest WhatsApp clicks**, **Last 7 days**                 |

The status line on a policy page is the load-bearing one: `launch-bash.sh` §16
reads the declared `status`/`effectiveDate` from
`src/modules/content/policies/<page>.ts` and asserts the rendered page agrees. It
never asserts a fixed value, so signing a page off is two field edits in that file
and no gate changes.

All four pages are now `approved`, effective **2026-11-30**. Signing off the *last*
draft did need one test edit: `tests/unit/policy.test.ts` asserted that at least
one page was still a draft, whose whole premise was that nobody had read them yet.
It was replaced rather than deleted — it now requires every page to be signed and
forbids an approved page from claiming a future effective date, since the renderer
has no "coming into force on X" state. Both directions were proven by flipping the
values and watching it fail.

## Icons

`src/ui/components/icons.tsx` — 35 hand-rolled inline icons sharing one `Stroke`
wrapper. No icon library: a dependency for twenty paths is ~30 KB of gzipped JS on
a budget that is already tight. Every icon is `currentColor` with no fixed size, so
a caller sets colour and size with the same utilities it uses for text
(`text-wa-deep`, `size-4`). All are `aria-hidden`; an icon that carries meaning
gets a text label beside it, not an `aria-label` on the svg.

## Adding a page

1. Use `SiteHeader` / `SiteFooter` from `src/ui/components/SiteHeader.tsx`.
2. Wrap content in `mx-auto max-w-7xl px-4 sm:px-6`.
3. Reach for the idioms above rather than inventing a new card shape — one card
   style across the marketplace is a plan requirement (§5), and inconsistency
   reads as unreliability on a site asking strangers to message each other.
4. Put `aria-hidden` on anything purely decorative, including glows and textures.
5. Run `npm run build` and `bash scripts/measure-bundle.sh` if the page adds
   imports. A shared component must never import a document/data module — that is
   how `/product/:slug` once went 39 KB over budget.
