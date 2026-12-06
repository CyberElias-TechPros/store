# Design audit — web storefront and Android app

Method: the five techniques from *9 Best UI Skills for Claude Code in 2026* that
apply here, used directly rather than installed as plugins (the plugin system is
not available in this environment).

| Skill | What it contributes | How it was applied |
|---|---|---|
| **frontend-design** (Anthropic) | Commit to an aesthetic; reject the default | Assessed whether each product has a stance or is generically competent |
| **UI UX Pro Max** | Design system per industry; rules over guesses | Marketplace/e-commerce heuristics, checked against the code |
| **web-design-guidelines** (Vercel) | 100+ invisible correctness rules | Accessibility, focus, reduced motion, image dimensions, tabular numbers |
| **Emil Kowalski's** | Motion that feels real, not decorative | Easing and duration audit |
| **webapp-testing** | Eyes on the result | Measured against the live site and the source, not assumed |

The article's own advice is to pick **one** style engine, not several. The
position taken here: this is a **marketplace for people selling through
WhatsApp**, and every decision should be defensible as "does this help a buyer
find and message a seller".

> **Correction.** The first version of this audit claimed three things about the
> Android app that were wrong: that it had no brand typography, that its spacing
> was drifting, and that it had no vendor surface. All three were checked
> properly on a second pass and are wrong — it has a deliberate three-family
> type system, a mostly-consistent 4dp scale, and a vendor hub reachable from
> Account. The corrections are recorded below rather than quietly deleted, and
> the one thing that actually matters turned out not to be on the list at all.

---

## Part 1 — Web storefront

### 1.1 The homepage was a dead end at product 25 — fixed

**This was a functional bug, not a matter of taste.**

```ts
// app/routes/_index.tsx, before
listPublishedProducts(db, { city: filters.city, limit: 24 })
```

No page parameter was parsed, no pager was rendered, and `resultTotal` was
computed but only ever read by the `<title>`. `/search` paginated properly and so
did the Android app, so the homepage was the only surface in the product that
truncated silently. With 39 live listings, **15 were unreachable from `/`**. At
500, 476 would have been.

Fixed with `?page=N` plus a "Show more" control that appends rather than
replacing, degrades to a real link, and knows when to stop because the shelf is
now fetched with its own total. See the commit for the full reasoning; seven
tests cover it against the preview database.

### 1.2 The product card was the ceiling on everything — fixed in part

Every listing is rendered by `ChatCard`, so one set of decisions governed every
grid in the product.

| Issue | Status |
|---|---|
| **No `sizes`-aware LCP image** | **Fixed.** Every card was `loading="lazy"`, including whichever photo the browser was about to paint as the largest element on screen. The first four now load eagerly at `fetchPriority="high"` |
| No seller trust signal | Open. A buyer cannot tell an established seller from a new one |
| No quick-action affordance | Open, and arguably correct — the bubble already opens a chat one tap later |

### 1.3 The empty state was fixed; the loading state was not — fixed

There was no skeleton anywhere in the product. `/search` and `/page 2` are
document requests, so a slow connection meant a blank region and then a paint.
`ShelfSkeleton` renders grey cards in the real card's shape — 4:3 photo, two
text lines, bubble — so nothing shifts when the data lands.

### 1.4 Accessibility and correctness

Checked against the Vercel guidelines:

| Rule | Status | Note |
|---|---|---|
| `prefers-reduced-motion` | ✅ | `app/app.css:309` |
| Visible focus | ✅ | `:focus-visible` **is already global** at `app/app.css:138` — brand green, 4.9:1. The first version of this audit said it was missing; it was wrong |
| Touch targets ≥44px | ✅ | Pills and buttons are `py-2.5`+ |
| Images have dimensions | ✅ | `aspect-4/3` on cards; width/height on the lockup |
| Tabular numbers | ✅ | `tabular` class on counts and prices |
| Form labels | ✅ | `/login` uses explicit `htmlFor` |
| Alt text | ✅ | `alt={product.name}` on every card |
| **Colour contrast** | not verified | `text-ink-muted` on `bg-card` needs measuring in a real render; token values alone cannot settle it |

### 1.5 Motion

A `press` scale on tap and `transition-colors` on hover — the patterns are
sound. Two gaps remain:

- **No `ease-out` on entry.** Anything that animates in should use
  `cubic-bezier(0.16, 1, 0.3, 1)`; `ease-in` starts slow exactly when the user
  is watching.
- **No motion when rows append.** The new cards land instantly. A short
  fade-and-rise would keep the eye's place in a long shelf.

### 1.6 The aesthetic question

The web has a real position: warm paper `#f2efe6`, deep green ink `#0b241c`,
amber `#f5b13d`, a display grotesque, and WhatsApp green reserved *exclusively*
for "this opens a chat". That is a stance, and the opposite of the purple
gradient the article complains about.

---

## Part 2 — Android app

### 2.1 What is already good, and worth not breaking

Measured, not assumed:

- **A real theme layer.** `ui/theme/{Color,Theme,Type}.kt`, 69 named colours,
  `lightColorScheme` + `darkColorScheme`, `isSystemInDarkTheme()`.
- **Screens use tokens.** Zero hardcoded `Color(0x…)` in `ui/screens/`; 105 uses
  of `MaterialTheme.colorScheme.*`. That discipline is rare.
- **A deliberate type system.** Three families with jobs:
  - **Red Hat Text** — display and headlines
  - **Instrument Sans** — body, titles, labels
  - **Source Code Pro** — money and counts, with `fontFeatureSettings = "tnum"`
  - This is *not* Material default. The first audit said it was; it was wrong.
- **Pagination is correct.** `SearchViewModel` pages at 24, appends, tracks
  `endReached`; the screen triggers on `nearEnd`.
- **Decorative images are correctly decorative.** The handful of
  `contentDescription = null` uses are icons sitting beside a text label, or a
  shop logo beside the shop's name — the one case where naming the image would
  make TalkBack read the same thing twice. Product photos are described.
- **A vendor hub exists.** `Account` opens `VendorStorefront`, `PointsHub`,
  `ProductForm` and `StoreForm`. Not a full dashboard, but not absent.

### 2.2 The finding that matters: the app and the website are two different brands

This was not on the original list and is more consequential than everything
that was.

| | Web (`bizz.name.ng`) | Android app |
|---|---|---|
| Primary | `#0b241c` deep green | `#FA5D14` **bright orange** |
| Surface | `#f2efe6` warm cream | `#F8F9FF` blue-white |
| Accent | `#f5b13d` amber | `#031846` navy |
| Display face | Bricolage Grotesque | Red Hat Text |
| Body face | Instrument Sans | Instrument Sans ✅ |
| **Colours in common** | — | **zero** |

**Not one colour is shared.** A vendor installs the app from the store listing,
opens it, and it is orange and navy; they visit the site and it is green and
cream. That is not a theming oversight, it is two identities.

It also explains the rejected favicon. The icon was orange-and-navy — which
matched the *app* perfectly and the *website* not at all. Google's reviewer was
looking at an orange bag beside a green site.

#### Why this cannot be fixed with a find-and-replace

`BizzOrange` is used as `primary`, `selectedIconColor` on the bottom navigation,
and inside ad cards. Repainting it changes contrast ratios that were chosen
against orange — the M3 `onPrimary`/`PrimaryContainer` pairs in particular. Doing
this badly produces text that fails AA, and nobody notices until a vendor cannot
read a price.

#### Recommendation

Pick the brand, then propagate it deliberately:

1. **Decide**: is Bizz green-and-cream (the website, the marketing, the current
   favicon) or orange-and-navy (the app, the Play listing)? The website is the
   shop window, so it should probably win — but this is a business decision, not
   a code one.
2. **If green wins**, the app change is not "swap one constant". It is:
   regenerate the M3 tonal palette from the green seed, rebuild light *and* dark
   schemes, and re-check every `on*` pair for contrast. Material's colour
   utilities do this properly; hand-picking hexes does not.
3. **Until then**, do not change the favicon again. It is currently the app's
   identity on the website, which is why the two look like different companies.

### 2.3 Makeover — the one genuine typography gap

Body is Instrument Sans on both platforms, which is good. Display is not: the web
uses **Bricolage Grotesque**, the app uses **Red Hat Text**. Headlines are where
brand voice lives, and the two products speak differently at exactly the size
where it is most visible.

**Recommendation.** Ship Bricolage Grotesque for `displaySmall` / `headlineMedium`
/ `headlineSmall` in the app. One font file, no colour risk, and the two products
start sounding like one company in the place it counts.

### 2.4 Spacing — a smaller correction than claimed

The distribution is `16.dp` ×68, `8.dp` ×51, `4.dp` ×37, `12.dp` ×37, `14.dp`
×21, `24.dp` ×18. That is a 4dp scale with a well-used 14 as a secondary step —
not the drift the first audit described. `14.dp` beside `12` and `16` is untidy
but it is consistent untidiness, and it is not worth a 100-site refactor.

**If** a `Dimens.kt` gets introduced, do it when touching screens for another
reason. Not as its own change.

### 2.5 The remaining structural question

The app's vendor surface is real but shallow: a storefront viewer, product and
store forms, and a points hub. The web has a full `/dashboard` — listings,
payments, reviews, settings.

**Recommendation.** Decide whether the app is a buyer app (vendors use the web)
or two-sided. If two-sided, the next vendor screen is **listings management**
(`Account` currently jumps straight to an edit form with no list to edit). That
is a product decision, and the app should not grow a half-built dashboard by
accident.

---

## Priority

| # | Change | Effort | Why |
|---|---|---|---|
| 1 | **Homepage "Show more"** | S | ✅ Done — 15 listings were unreachable |
| 2 | **LCP images not lazy** | S | ✅ Done — affects every first visit |
| 3 | **Skeletons** | S | ✅ Done — white screen → shaped placeholder |
| 4 | **Decide the brand**: green-and-cream or orange-and-navy | S | **Blocking the logo verification.** Two identities is the root cause |
| 5 | **Android: Bricolage Grotesque for display** | S | The products currently sound like different companies |
| 6 | **Android: vendor listings list** | M | Only if the app is two-sided |
| 7 | Motion: ease-out on entry, fade on appended rows | S | Polish |
| 8 | Contrast audit of `text-ink-muted` in a real render | M | Accessibility, unverified |

---

## What this audit did not do

- It did not install the skills as plugins; the method was applied, not the
  tooling.
- It did not build or run the Android app — Kotlin cannot be compiled in this
  environment, so nothing in Part 2 was verified by running it. Everything there
  comes from reading source.
- It did not measure colour contrast against WCAG, which needs a real render.
- It did not review individual screens line by line; these findings are
  structural.
