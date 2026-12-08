# Design system — Market OS

The web palette is declared in **two files**, on purpose:

| File                | Half of the product it paints                                    |
| ------------------- | ---------------------------------------------------------------- |
| `app/app.css`       | The storefront: Tailwind v4 `@theme` tokens plus custom utilities |
| `src/ui/theme.ts`   | The dashboard and admin console: the same tokens as MUI constants |

Everything below is what those two files mean, which strings are *contracts* the
gates depend on, and what stops the two files drifting apart. Android maps shared roles to Material 3 in `ui/theme/Color.kt`; the Stitch gate checks the common palette and contrast across both platforms.

The organising idea is the product's one true fact: **buyers discover sellers here and contact them on WhatsApp**. The storefront leads with photos, prices and seller context, then offers chat where there is a seller destination. The merchant side speaks
operations: a dark rail, a queue, a to-do list. Nothing exists to decorate.

## Why two files and not one

MUI + Emotion were already in the app and the dashboard is still built with them;
the public routes are not.

|                       | MUI + Emotion                      | Tailwind v4                     |
| --------------------- | ---------------------------------- | ------------------------------- |
| Styles shipped        | JS that computes CSS at runtime    | CSS, generated at build time    |
| Cost of one more page | grows (more `sx` objects to parse) | ~nothing (utilities are reused) |

Bridging Tailwind's CSS variables into an MUI theme at runtime would mean shipping
a mapping layer to avoid repeating fifteen hex values, on a bundle budget that is
already tight. So the palette is written twice, and **`scripts/design-tokens.py`
checks the two copies against each other on every launch run** (see
[Gates](#gates--what-stops-this-drifting)). Duplication is only safe if something
verifies it.

## Tokens

Colours are named for what they are made of, not for what they happen to be used
for this week. `--color-*` in `app.css` becomes `bg-*` / `text-*` / `border-*`.
Every ratio below was measured with WCAG 2.2 relative luminance; AA for body text
is 4.5:1.

### Ink — the page's voice

| Token         | Value     | On paper  | On a card | Use                                            |
| ------------- | --------- | --------- | --------- | ---------------------------------------------- |
| `ink`         | `#131b2e` | **16.33** | **17.16** | Body text, headings, dark panels, the rail     |
| `ink-2`       | `#33584a` | 7.58      | 7.97      | Secondary text ("Mary Fashion · Lagos")        |
| `ink-muted`   | `#566d61` | 5.32      | 5.59      | Captions, meta, hints — the floor for text     |

`ink-muted` is the faintest colour allowed to carry meaning. Two greener greys
were rejected during the port at 3.47:1 and 4.34:1 on paper.

### Surfaces

| Token       | Value     | Use                                                  |
| ----------- | --------- | ---------------------------------------------------- |
| `paper`     | `#fbf9f6` | The page. Warm off-white, never pure `#fff`          |
| `paper-dim` | `#efeeeb` | Recessed panels, table headers, input wells           |
| `card`      | `#ffffff` | A lifted sheet of paper: every listing, every panel   |
| `line`      | `#e1ded8` | Every border and divider                             |

A card is white and the page is not. That single step is the whole depth system;
shadows only reinforce it.

### Green — the brand and the trust colour

| Token        | Value     | Measured                                            |
| ------------ | --------- | --------------------------------------------------- |
| `green`      | `#003b1b` | 12.17 on paper · 12.79 on a card · 10.81 on green-soft |
| `green-deep` | `#002b13` | 15.50 on a card — the pressed/hover variant          |
| `green-soft` | `#e2efe8` | pill background for "good / live / yours"           |

MUI `primary.main` is `green`, with white text at 12.79:1. The public header, marketplace, report and policy pages use scoped `prefers-color-scheme` overrides. Dashboard and other unmigrated page bodies keep the light palette. Android follows its existing System/Light/Dark setting.

### WhatsApp green — reserved

| Token    | Value     | Measured                                                        |
| -------- | --------- | --------------------------------------------------------------- |
| `wa`     | `#25d366` | 8.65 on ink · **1.9 with white text — never**                    |
| `wa-ink` | `#073b2c` | **6.34 on `wa`** — the only AA-safe text colour on chat green    |
| `live`   | `#d9f7e4` | presence pill background; ink on it is 15.01                     |

`wa` means exactly one thing: **this opens a conversation with a seller**. It is
never the brand primary, never a navigating CTA and never a "you are here"
marker. The consequences, all of them enforced by a gate:

- "Open your store" uses the orange brand accent with navy text in the header. Search and section links use neutral or forest tones, not wa-green.
- The active chip in the browse rail is `green-soft` + `green`, the same treatment
  as the category sidebar. `aria-current="page"` and the chat hue never co-occur.
- Text on a wa surface is `wa-ink`. Use it consistently rather than taking a surface-dependent text token.
- **No exceptions.** There used to be one: the wordmark tile wore the chat hue
  while it carried the WhatsApp glyph. The mark is now the brand's own lockup —
  an orange bag, a navy wordmark — served as a raster and carrying no chat hue
  at all, and §20 fails on *any* solid wa surface that is not a bubble or a
  pill. Retiring an exception is better than scoping it.

### The identity: one master raster, every asset derived

The logo is the brand's own lockup — an orange shopping bag carrying a white B,
navy handles, the "Bizz" wordmark with an orange dot, a spark and a swoosh. It
replaced a WhatsApp glyph that had reached the header tile, the sign-in tile,
the favicon and the manifest: a third party's trademark worn as an identity is
an affiliation claim the product never meant to make. The WhatsApp name and
glyph still appear *next to chat actions*, which is nominative use, and every
footer carries the sentence that says so (`TRADEMARK_NOTICE` in
`src/modules/content/safety.ts`).

The master lives in `brand/bizz-logo-master.png` and is the only hand-touched
image in the identity; `scripts/make-logo.py` derives everything served from it,
so a redraw is one file and a run, and the served copies cannot drift:

- Two lockups at a fixed 96 px height: navy wordmark for paper surfaces
  (`logo-lockup.png`) and the same lockup with the navy recoloured to paper for
  ink surfaces (`logo-lockup-light.png`). The header and footer sit on ink, the
  sign-in and error pages on paper; `Wordmark` in `SiteHeader.tsx` is the one
  component that picks between them, exported so no screen can keep its own
  copy again.
- Five icon tiles — `icon-32`, `favicon-48`, `apple-touch-icon` (180),
  `favicon-192`, `favicon-512` (maskable) — plus the 16/32/48 `.ico`, carrying
  the bag component alone on an opaque paper tile. The bag is isolated by flood
  fill from one orange pixel, not by coordinates, so a redraw cannot misplace
  it; tiles are opaque because launchers put transparent icons on black.
- The 1200×630 og card: the light lockup on the ink wash, the approved tagline,
  and the wa-green "Chat to buy on WhatsApp" pill — nominative use, which is
  why §22 excludes the card from the chat-hue scan by name.

The master ships with a soft grey drop-shadow drawn for a white page; on a paper
tile it is a smudge and on ink it is a hole, so the script drops the connected
grey component before deriving anything. The chat hue appears in no identity
raster, and `design-tokens.py assets` decodes every committed PNG under
`public/` (the og card excepted) with the stdlib and fails §22 if a single
`#25d366` pixel returns.

### Amber — money and the sticker

| Token        | Value     | Measured                                          |
| ------------ | --------- | ------------------------------------------------- |
| `amber`      | `#f5b13d` | sticker background; **white on it is 1.9 — never** |
| `amber-ink`  | `#4a2f05` | **6.61 on amber** — the price sticker's text       |
| `amber-soft` | `#fdeccd` | caution panel background                          |
| `amber-note` | `#8a5b12` | **5.04 on amber-soft**; MUI `warning.main`         |

The price is a sticker: amber, tabular, rotated −1.6°, sitting *on* the
photograph rather than in a row beneath it. Vendor CTAs use the same hue, so
"this is the money action" is one colour across the whole site.

### Clay — alerts only

| Token       | Value     | Measured                                                  |
| ----------- | --------- | --------------------------------------------------------- |
| `clay`      | `#d4502e` | **graphics only** — 4.21 with white text, so it fails AA   |
| `clay-deep` | `#a63a24` | 6.14 on paper · 6.46 on a card — the text and button colour |
| `clay-soft` | `#f8ddd4` | alert panel background                                    |
| `clay-ink`  | `#a03c22` | 5.15 on clay-soft · 5.77 with paper — and the pressed state |

Raw `clay` never carries text and never reaches the MUI palette, because MUI
paints white on a palette `main`. §20 asserts both.

### Elevation, radii, type

```
--shadow-card    0 1px 2px + 0 8px 24px   a listing at rest
--shadow-lift    0 2px 4px + 0 20px 40px  a listing picked up (card-hover)
--shadow-sticker 0 2px 10px               the price, because it sits on a photo
--radius-card    12px → rounded-card      cards, panels, table wrappers
--radius-sheet   24px → rounded-sheet     page headers, sheets, big blocks
```

Radii are a hierarchy, not a preference: `rounded-full` for buttons, chips and
pills · `rounded-2xl` for controls and inputs · `rounded-card` for the things
that hold content · `rounded-sheet` for the blocks that hold those things. A card
is always less round than the sheet it sits on, so the nesting reads at a glance.

Two default families, self-hosted from `@fontsource-variable/*` and imported in
`app/root.tsx`, plus a marketplace display face:

- **Bricolage Grotesque Variable** — `font-display`. Headings, prices, numerals
  that need presence. Weight 700–800, tracking `-0.02em`, line-height ~1.08.
- **Instrument Sans Variable** — `font-sans`, the body default.
- Marketplace titles use **Alata**, loaded from a local Latin subset on web and an OFL-licensed bundled resource on Android.

Self-hosted on purpose: Google Fonts `<link>`s need a CSP change and fetch from a
third party on the critical path. `font-src 'self' data:` is already allowed
(`src/modules/security/headers.ts`). Fonts are **not** preloaded — the two latin
subsets are ~71 KB that would compete with the LCP image and the JS bundle on a
slow connection, and `font-display: swap` already prevents invisible text.

Prices and counters use `tabular` (`font-variant-numeric: tabular-nums`): a price
that changes width when a total goes from ₦9,000 to ₦10,000 makes a grid jitter.

## Utilities

| Utility         | Use                                                                       |
| --------------- | ------------------------------------------------------------------------- |
| `bubble`        | The chat shape: `999px 999px 999px 6px` — the small corner is the tail     |
| `sticker`       | Amber price on a photograph, rotated −1.6°, with its own shadow            |
| `ring-presence` | A soft halo around a wa dot, the way a chat list marks somebody who is there |
| `grain`         | Paper tooth on light sections (ink dots at 5.5%)                           |
| `grain-light`   | The same on dark sections — ink dots vanish on an ink background           |
| `glow-wa`       | Blurred green radial behind the hero. Always `aria-hidden`                 |
| `card-hover`    | Lift + shadow on hover, 220 ms `cubic-bezier(.22,1,.36,1)`                 |
| `press`         | `:active` scale 0.975 — tactile feedback on buttons and pill links         |
| `fade-up`       | Entrance animation for hero content                                        |
| `no-scrollbar`  | Hides the scrollbar on horizontally scrolling rails                        |
| `tabular`       | Tabular figures for every number a person compares                         |

All motion is disabled wholesale under `prefers-reduced-motion: reduce`.

**An unused utility is deleted, not kept "for later."** Tailwind v4's scanner
reads every non-ignored file, *prose included*: a weave pattern and two glows
nobody rendered were shipping as dead CSS because the words appeared in a
documentation table and in a code comment. `app.css` now excludes `docs/`,
`mockups/`, `newbizzuiux/` and `scripts/` with `@source not`, and the utilities themselves were
removed. If you add one, use it in the same commit.

## Component idioms

- **Listing card**: `ChatCard` — `rounded-card border border-line bg-card
  shadow-card`, a photo or neutral fallback, then the price and seller/location.
  A wa-green `BubbleCta` needs a real handoff link. Sold-out listings keep an availability label and an appropriate restock action when available.
- **Seller card**: `StoreCard` — initial tile, name, city, live-item count. Store
  logos never go through `variantUrl`: there is no `-thumb.webp` for them in R2.
- **CTA**: `rounded-full` pill. Navigating/money `bg-amber text-amber-ink`,
  system `bg-ink text-paper`, outline `border-line bg-card`, destructive
  `bg-clay-deep text-paper`. Chat `bg-wa text-wa-ink`, and only for chat.
- **Eyebrow**: `text-xs font-extrabold uppercase tracking-[0.14em]`, usually
  `text-green`.
- **Dark section**: `bg-ink text-paper` + `grain-light` + one blurred `glow-wa`.
- **Pill/state**: `rounded-full` with a `*-soft` background and its `*-ink`/hue
  text — `green-soft`+`green` live, `amber-soft`+`amber-note` warning,
  `clay-soft`+`clay-ink` report. A status colour is never the only carrier of
  meaning: every pill also has a word ("In stock", "Sold out", "Draft").
- **Dashboard**: a paper workspace with a bordered navigation rail on desktop
  and horizontally scrollable role-based navigation on phones. Use
  `WorkspacePanel` for task headers, including admin queues. Stat cards read
  `k` / `v` / `d` — label, number, and what changed.
- **Table**: `overflow-x-auto rounded-card border border-line bg-card
  shadow-card` with a `bg-paper` uppercase `thead`. Tables scroll rather than
  crush their columns.
- **Page container**: `mx-auto max-w-7xl px-4 sm:px-6`; prose is capped
  (`max-w-3xl`) because a full-width line of body text is unreadable on a desktop.
- **Explanatory copy**: `<details>`/`<summary>` for anything collapsible — it
  works with JavaScript disabled and is keyboard-operable with no script.

`src/ui/cx.ts` joins conditional classes. No `clsx`/`tailwind-merge` dependency:
each component decides its own classes in one place, so there is nothing to merge.

## Icons

`src/ui/components/icons.tsx` — 38 hand-rolled inline icons sharing one `Stroke`
wrapper. No icon library: a dependency for twenty paths is ~30 KB of gzipped JS on
a budget that is already tight. Every icon is `currentColor` with no fixed size,
so a caller sets colour and size with the same utilities it uses for text. All are
`aria-hidden`; an icon that carries meaning gets a text label beside it, not an
`aria-label` on the svg.

## Gates — what stops this drifting

`scripts/design-tokens.py`, called from `scripts/launch-bash.sh` §20 and §21.
Every mode prints `PASS`/`FAIL` in the gate's own format and **contains no
expected colour values**: the pairs are names, the values are read out of the
files under test, so repainting the whole brand is a two-file change and the gate
still tells the truth.

| Mode                       | What it asserts                                                             |
| -------------------------- | --------------------------------------------------------------------------- |
| `pair <css-var> <ts-name>` | The two files declare the same colour, including `inkPanel.*` members        |
| `stray`                    | Every hex in `theme.ts` is a named constant or an `inkPanel` member          |
| `forbid <css-var>`         | A sticker colour never reaches the MUI palette (white could not read on it)  |
| `contrast <fg> <bg> <why>` | A named pair is AA, resolving tokens and compositing alpha first             |
| `panel`                    | The rail's alpha text colours are AA once composited over ink                |
| `over <fg> <pct> <text> <under> <why>` | An alpha surface, measured as the blend it actually paints       |
| `sweep <dir>…`             | **Every** `bg-*`/`text-*` pair in the source is AA, hover and focus included |
| `theme-color` / `manifest` | The SEO constant and the installed app's chrome match the tokens             |
| `css <built> <var>…`       | The built stylesheet actually carries the tokens                             |
| `rail`, `rail-total`, `shelf` | Rendered counts equal the data behind them, read from one response        |

`sweep` is the one that earns its keep. It found `bg-clay text-white` in the
toast (4.21:1), `hover:bg-clay` under paper text on the report submit (3.66:1)
and a sold-out caption at 4.32:1 — three failures that had survived a human
review of the same diff, because a reviewer reads `clay` and sees "the alert
colour", not a ratio.

Two honest gaps, both reported in the PASS line rather than hidden:

- **Alpha surfaces** (`bg-wa/12`) depend on the ancestor underneath, which a
  class string cannot know. §20 measures the three real ones with `over`; the
  rest are counted in the output so the number stays visible.
- **Disabled controls** are exempt from WCAG 2.2 1.4.3 and are counted
  separately. A control that looks readable while disabled gets tapped and does
  nothing, so the faintness is the design.

§20 also polices the rendered page: no solid wa surface carries ink text, every
solid wa surface is a bubble or a pill, no `aria-current`
marker is painted with the chat hue, and the browse rail's counts add up to the
inventory the homepage advertises. That last one found a real bug — two modules
each defined "live" slightly differently, so the rail said 17 items in a
category whose shelf held 16. There is now one exported predicate
(`PUBLISHED` in `src/modules/storefront/service.ts`) that every public count
derives from.

§21 does the same for `/how-it-works`: the promises are read out of
`src/modules/content/platform.ts` and each one has to appear in the rendered
HTML, so copy cannot quietly leave the page.

## Contracts — do not rename

Asserted by `tests/e2e/*.spec.ts`, `scripts/launch-bash.sh` and the smoke suites.

| Where              | Contract                                                                                                                             |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| Header/search form | `name="q"`, `aria-label="Search products"`, `name="city"`, submit button text **Search**                                               |
| `/search`          | h1 **Browse the market** (or the group name when `?group=` is set, or `Results for "…"`); labels **Category** (grouped), **City**, **Sort by**, **Minimum price**, **Maximum price**; checkbox **Available only**; body contains **Page 1 of**; filtered pages carry `noindex` |
| `/product/:slug`   | h1 = product name; availability word for the kind (**In stock** for goods, **Available**/**Sold** for a vehicle, **Open**/**Filled** for a job…); the kind's CTA (`/order on whatsapp/i` for goods, **Apply on WhatsApp** for a job…) whose href starts `/go/whatsapp/`; related items as `a[href="/product/<slug>"]` |
| `/store/:slug`     | h1 = store name; live-item count; bubbles **Chat to buy** / **Ask about restock** (goods), **Chat to book**, **Chat to apply**, **Chat to ask**, **Chat to enquire** for the other kinds |
| `/category/:slug`  | visible breadcrumb trail; grouped rail `aria-label="Browse categories"`; the rail's count for the current chip equals the shelf's own **N <noun> listed** (products, vehicles, properties, services, jobs) |
| `/city/:slug`      | h1 = city name; link matching `/filter & search/i` → `/search?city=<City>`                                                              |
| `/`                | `name="q"`, `name="city"`, `>Lagos<`, links to `/category/<slug>`, `rel="canonical"`, **no** `noindex`, and **no** phone demo in the hero |
| `/how-it-works`    | one `<h1`; breadcrumb trail + BreadcrumbList; `index,follow`; in `sitemap-pages.xml`; **The whole sale, in three bubbles**; every `WHAT_BIZZ_NEVER_DOES` title and every `PLATFORM_FAQ` question |
| `/login?deleted=1` | body contains **have been deleted**                                                                                                    |
| `/report/:slug`    | POST fields `reason` and `note`; the 24-hour first-human-look promise                                                                   |
| Policy pages       | exactly one `<h1`; while `status: "draft"` the body contains **Draft for review** and must **not** contain `Effective 2…`; once approved it shows `Effective <date>` and no banner |
| Dashboard          | texts **Latest WhatsApp clicks**, **Last 7 days**; the rail links `/` and the merchant's public store                                    |

The policy status line is the load-bearing one: §16 reads the declared
`status`/`effectiveDate` from `src/modules/content/policies/<page>.ts` and asserts
the rendered page agrees. It never asserts a fixed value, so signing a page off is
two field edits and no gate changes. All four are `approved`, effective
**2026-11-30**.

## Bundle budget

Every public route must stay under **200 KB of gzipped JS**
(`scripts/measure-bundle.sh`, run against a preview of the current build — it
prints `STALE` rather than a size when the served HTML references assets that are
not in `build/client`).

| Route             | JS (gz) |
| ----------------- | ------- |
| `/`               | 161 KB  |
| `/how-it-works`   | 161 KB  |
| `/login`          | 152 KB  |
| `/search`         | 158 KB  |
| `/product/:slug`  | 165 KB  |
| `/store/:slug`    | 165 KB  |
| `/category/:slug` | 157 KB  |
| `/city/:slug`     | 157 KB  |

The rule that keeps it there: **a shared component must never import a document
or data module.** That is why `policy-index.ts` (paths and labels) exists next to
`policy.ts` (the prose), why `SiteHeader`/`SiteFooter` take navigation as a prop
instead of querying it, and why `platform.ts` is a small data module both the
homepage and the explainer can afford.

## Adding a page

1. Use `SiteHeader` / `SiteFooter` from `src/ui/components/SiteHeader.tsx`.
2. Wrap content in `mx-auto max-w-7xl px-4 sm:px-6`.
3. Give it a visible breadcrumb trail **and** a matching BreadcrumbList in
   JSON-LD — same items, same order.
4. Reach for the idioms above rather than inventing a card shape. One card style
   across the marketplace is a plan requirement, and inconsistency reads as
   unreliability on a site asking strangers to message each other.
5. Leave at least one way onward: a link home, a browse row, or an empty-state
   action. §19 fails a screen that strands somebody.
6. `aria-hidden` on anything purely decorative, including glows and textures.
7. If it states a number, take it from the same query the thing it counts uses.
8. Add it to `sitemap-pages[.xml].tsx`, and to `LINKABLE_PATHS` if policy prose
   should be allowed to link it.
9. Run `npm run build`, then `bash scripts/measure-bundle.sh` and
   `bash scripts/launch-bash.sh`.
