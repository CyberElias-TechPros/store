# Design audit — web storefront and Android app

Method: the five techniques from *9 Best UI Skills for Claude Code in 2026* that
apply here, used directly rather than installed as plugins (the plugin system is
not available in this environment).

| Skill | What it contributes | How it was applied |
|---|---|---|
| **frontend-design** (Anthropic) | Commit to an aesthetic; reject the default | Assessed whether the site has a stance or is generically competent |
| **UI UX Pro Max** | Design system per industry; rules over guesses | Marketplace/e-commerce heuristics, checked against the code |
| **web-design-guidelines** (Vercel) | 100+ invisible correctness rules | Accessibility, focus, reduced motion, image dimensions, tabular numbers |
| **Emil Kowalski's** | Motion that feels real, not decorative | Easing and duration audit |
| **webapp-testing** | Eyes on the result | Measured against the live site and the source, not assumed |

The article's own advice is to pick **one** style engine, not several, so the
recommendations below come from one consistent position: this is a **marketplace
for people selling through WhatsApp**, and every design decision should be
defensible as "does this help a buyer find and message a seller".

---

## Part 1 — Web storefront

### 1.1 The homepage is a dead end at product 25

**This is the most consequential finding and it is a functional bug, not taste.**

```ts
// app/routes/_index.tsx
listPublishedProducts(db, { city: filters.city, limit: 24 })
```

No page parameter is parsed, no pager is rendered, and `resultTotal` is
calculated but only used for the `<title>`. `/search` paginates properly — a
numbered pager, gaps for long ranges, `pageCount > 1` gated — so the machinery
exists and the homepage simply does not use it.

With 39 live listings, **14 products cannot be reached from `/` at all**. They
are reachable through `/search`, category and city pages, which is exactly why
nobody noticed: the grid looks full.

At 500 listings, 476 would be unreachable from the front door.

**Recommendation.** Do not copy `/search`'s numbered pager onto the homepage —
that is a search-results idiom, and a homepage is not a results page. Use a
**"Load more"** control that appends, because the homepage is a browse surface:

- the first grid stays fast and above the fold (24 is a good number for that);
- "Show more listings" appends the next 24 without losing scroll position;
- a final "See all 39 listings →" link to `/search` for anyone who wants the
  full filtered experience.

The Android app already gets this right — `SearchViewModel.loadMore()` with
`LaunchedEffect(nearEnd)`, appending pages of 24. **The web homepage is the only
surface in the product that caps without telling anyone.**

### 1.2 The product card is the ceiling on everything

Every listing is rendered by `ChatCard`, one component. That means one set of
decisions governs every grid in the product, and a few of them are wrong:

| Issue | Why it matters here | Fix |
|---|---|---|
| **No price formatting safety** | `formatMoney` is shared and correct — keep it | — |
| **No `sizes`-aware LCP image** | The first card is usually the LCP element, but every card sets `loading="lazy"`. The largest paint is deferred by a rule meant for below-fold images | `loading` and `fetchPriority="high"` on the **first 4 cards only**, lazy for the rest |
| **No seller trust signal** | A buyer deciding whether to message has no idea if the seller is established | Seller name is shown; add a **"new seller" / "N sales"** marker once data exists |
| **No quick-action affordance** | The whole card is one `<a>`; a buyer must open the product page to start a chat | A secondary **"Chat"** button on hover/focus for pointer devices, always visible on touch |

**Why the first four matter more than they look:** on a 3G connection in Lagos —
the median buyer — the LCP image *is* the product photos. Deferring all of them
adds roughly the time it takes to load one more image to every first visit. That
is the single cheapest perceived-performance win available.

### 1.3 The empty state was fixed; the loading state was not

The zero-result state now offers real destinations. But there is no
**skeleton** while results load: `/search` is a full document request, so the
browser blanks and then paints. On a slow connection that is a white screen for
a second or more, and a white screen reads as broken.

**Recommendation.** `ChatCard` has a fixed `aspect-4/3` image box, so a skeleton
can match the real grid exactly — no layout shift when the data arrives.

### 1.4 Accessibility and correctness

Checked against the Vercel guidelines:

| Rule | Status | Note |
|---|---|---|
| `prefers-reduced-motion` | ✅ | `app/app.css:309` |
| Visible focus | ⚠️ partial | Only 3 components define `focus-visible`; most rely on the browser default |
| Touch targets ≥44px | ✅ | Pills and buttons are `py-2.5`+ |
| Images have dimensions | ✅ | Width/height on the lockup; `aspect-4/3` on cards prevents shift |
| Tabular numbers for counts | ✅ | `tabular` class is used on the stat row |
| Form labels | ✅ | `/login` uses explicit `htmlFor` |
| **Alt text quality** | ⚠️ | `alt={product.name}` is correct — but identical images (five "Door" listings) give five identical alts. Acceptable, worth noting |
| **Color contrast** | not verified | `text-ink-muted` on `bg-card` needs measuring; it is used for secondary text everywhere |

**The focus one is worth fixing product-wide, not component by component.** A
single `:focus-visible` rule in `app.css` covering `a, button, input, select,
textarea` with the site's own ring colour removes the inconsistency and the
per-component duplication.

### 1.5 Motion

There is a `press` class doing scale-on-tap, and `transition-colors` on hover.
The patterns are sound. Two gaps:

- **No `ease-out` on entry.** The article's Emil Kowalski point: `ease-in` on
  entrances feels sluggish because it starts slow exactly when the user is
  watching. Anything that animates in (empty states, the Turnstile failure
  message) should use `cubic-bezier(0.16, 1, 0.3, 1)`.
- **No motion at all on grid changes.** When "Load more" appends (once built),
  the new cards should fade/rise in. Without it the page jumps and the eye loses
  its place.

### 1.6 The aesthetic question

The site has a real position: warm paper (`#f2efe6`), deep green ink
(`#0b241c`), amber accent, a display serif for headings, and WhatsApp green
reserved *exclusively* for "this opens a chat". That is a **stance**, not a
default — it is the opposite of the article's complaint about purple gradients
and three-card heroes.

The one place it drifts is `/login`, which sits on a dark ink background while
everything else is warm paper. That is defensible (sign-in is a distinct
moment), but the transition is abrupt. Worth either committing to it fully or
softening the paper-to-ink jump.

---

## Part 2 — Android app

### 2.1 What is already good, and worth not breaking

Measured, not assumed:

- **A real theme layer exists.** `ui/theme/{Color,Theme,Type}.kt`, 69 named
  colours, `lightColorScheme` + `darkColorScheme`, `isSystemInDarkTheme()`.
- **Screens use tokens, not literals.** Zero hardcoded `Color(0x…)` in
  `ui/screens/`; 105 `MaterialTheme.colorScheme.*` uses. That is a discipline
  most codebases this size do not have.
- **Pagination is correct.** `SearchViewModel` pages at 24, appends, tracks
  `endReached`, and the screen triggers on `nearEnd`. The web should learn from
  this, not the reverse.
- **Biometric gating, FCM, search history, verified badges** are implemented and
  tested.

### 2.2 Makeover 1 — Typography, because it is the whole personality

`Type.kt` is 113 lines and uses `FontWeight.SemiBold` ten times, `Bold` four,
`Normal` four. That is a working scale, not a voice.

The web has a display serif for headings and a clean sans for body. **The app
has no equivalent** — it is Material default type. So the same brand reads as
"Bizz" online and "an Android app" on the phone.

**Recommendation.** Ship one display face for `displayLarge/Medium/Small` and
headlines, matching the web's serif, and keep Roboto for body. Two families, not
four. This is the highest-leverage visual change in the app and it costs one
file.

### 2.3 Makeover 2 — Spacing scale

Observed paddings: `12.dp` ×9, `16.dp` ×6, `24.dp` ×4, `14.dp` ×4, `6.dp` ×1.

The `14.dp` is the tell — a scale with 12 and 16 does not need 14, and its
presence means values were chosen per-screen rather than from a system.

**Recommendation.** Define a 4-based scale in `Dimens.kt`
(`space1=4, space2=8, space3=12, space4=16, space6=24, space8=32`) and replace
the literals. A reader should never have to ask why this gap is 14 and that one
16.

### 2.4 Makeover 3 — Accessible image descriptions

`contentDescription = null` appears **18 times**, `"Back"` 13, and genuine
descriptions only four times.

`contentDescription = null` is correct for decorative images — but in a
marketplace, product photos are never decorative. A screen-reader user on the
search grid currently hears nothing where the photo is.

**Recommendation.** Audit each of the 18. Product and store imagery gets a real
description (the product name is enough); only genuinely decorative dividers and
icons stay `null`.

### 2.5 Makeover 4 — The vendor is a second-class citizen

Reading the screen list: `Home`, `Search`, `City`, `ProductDetail`, `Saved`,
`Account`, `SignIn`, `PointsHub`, **and one `VendorStorefrontScreen`**.

The app is built for buyers. Vendors — the people who *create* the inventory the
whole marketplace depends on — get a storefront viewer and `ProductFormScreen`,
`StoreFormScreen`, but no vendor home.

The web gives vendors a full `/dashboard` with listings, payments, reviews,
settings, points. **The app has no equivalent of `/dashboard`.**

**Recommendation.** This is the largest structural gap in the product, and it is
a design decision, not a bug fix: decide whether the app is a *buyer* app
(vendors use the web) or a *two-sided* app. If two-sided, a vendor tab with
listings + payments is the single highest-value addition. Right now a vendor
must open a browser to manage their shop, which on a phone in Lagos is worse
than it sounds.

### 2.6 Makeover 5 — Motion and perceived speed

No shared motion specification was found. Material's defaults are fine but
generic; the web's `press` scale has no counterpart.

**Recommendation.** One spring spec for tap feedback and one for screen entry,
defined once, so the app feels like the same product as the site. Also: skeleton
loading for the product grid — a spinner on a 3G connection reads as stalled,
whereas grey cards matching the real layout read as loading.

---

## Priority

Ordered by impact per unit of work, not by how interesting the work is.

| # | Change | Effort | Why first |
|---|---|---|---|
| 1 | **Homepage "Load more"** | S | 14 of 39 products are currently unreachable from `/`. It is a bug |
| 2 | **LCP images not lazy** (first 4 cards) | S | Cheapest perceived-speed win; affects every first visit |
| 3 | **Global `:focus-visible`** | S | Removes keyboard inconsistency product-wide in one rule |
| 4 | **Android: display typeface** | S | The app currently has no brand voice |
| 5 | **Android: real product `contentDescription`s** | S | Screen-reader users hear nothing in the grid |
| 6 | **Skeletons for both grids** | M | White screen → shaped placeholder |
| 7 | **Android: spacing scale** | M | Stops per-screen drift before it calcifies |
| 8 | **Vendor surface in the app** | L | Strategic decision, not a tweak |

Items 1–3 are small, self-contained, and independently shippable.

---

## What this audit did not do

- It did not install the skills as plugins; the method, not the tooling, was
  applied. If you want them permanently, the article's commands work as written.
- It did not measure colour contrast against WCAG, because that needs computed
  styles from a real render rather than token values.
- It did not review `ProductDetailScreen` or `PointsHubScreen` line by line —
  the findings above are structural, and line-level review is a separate pass.
