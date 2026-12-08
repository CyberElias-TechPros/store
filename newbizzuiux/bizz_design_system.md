---
name: "Bizz Marketplace Design System"
description: "Warm, trustworthy, mobile-first Nigerian marketplace design system built for photo-led discovery and WhatsApp-first storefront enquiries."
---

## Overview

Bizz is a Nigerian marketplace where people discover local sellers and start the conversation on WhatsApp. It is a storefront, not a checkout. The visual language balances a welcoming, sun-lit local market feel for buyers with calm, focused, practical shop-counter tools for sellers.

The system pairs warm off-white market surfaces and crisp white photo-led listing cards with deep forest green navigation, Bizz's signature orange bag and deep navy wordmark, and bright WhatsApp green reserved exclusively for actions that open WhatsApp.

### Do's and Don'ts

- **Do** reserve bright WhatsApp green (`whatsapp`) strictly for buttons and actions that actually open WhatsApp.
- **Do** use plain, category-appropriate action copy: *Ask about delivery*, *Book a service*, *Enquire about a job*, or *Chat on WhatsApp*—never *Buy now* or *Checkout*.
- **Do** call multi-item seller collections an **Enquiry list**, never a cart or basket.
- **Do** design cards with solid neutral image placeholders and clear typography so layouts remain legible on slow mobile connections.
- **Don't** invent verification badges, "online now" indicators, escrow badges, or order-tracking timelines.
- **Don't** use gradients, backdrop blur, or heavy drop shadows; rely on warm tonal surface shifts and crisp 1px borders.

## Colors

Warm off-white (`surface` / `background`) grounds the marketplace so white photo-led cards (`surface-container-lowest`) lift naturally off the page. Deep forest green (`primary` and `primary-container`) anchors navigation and key marketplace emphasis, while Bizz orange (`bizz-orange`) and navy (`bizz-navy`) carry the brand mark. Bright WhatsApp green (`whatsapp`) is isolated to WhatsApp handoff actions.

```yaml
colors:
  bizz-orange: "#F97316"
  on-bizz-orange: "#1B1C1A"
  bizz-navy: "#131B2E"
  on-bizz-navy: "#FFFFFF"
  whatsapp: "#25D366"
  on-whatsapp: "#052E16"
  status-live: "#14532D"
  on-status-live: "#FFFFFF"
  status-live-container: "#DCE5DA"
  on-status-live-container: "#00391A"
  status-draft: "#474745"
  on-status-draft: "#FFFFFF"
  status-draft-container: "#EFEEEB"
  on-status-draft-container: "#30312F"
  status-sold-out: "#7F2B00"
  on-status-sold-out: "#FFFFFF"
  status-sold-out-container: "#FFDBCE"
  on-status-sold-out-container: "#5A1C00"
  light:
    primary: "#003B1B"
    on-primary: "#FFFFFF"
    primary-container: "#14532D"
    on-primary-container: "#FFFFFF"
    secondary: "#A73A00"
    on-secondary: "#FFFFFF"
    secondary-container: "#FFEDE7"
    on-secondary-container: "#571A00"
    tertiary: "#2A3146"
    on-tertiary: "#FFFFFF"
    tertiary-container: "#DAE2FD"
    on-tertiary-container: "#131B2E"
    error: "#BA1A1A"
    on-error: "#FFFFFF"
    error-container: "#FFDAD6"
    on-error-container: "#93000A"
    background: "#FBF9F6"
    on-background: "#1B1C1A"
    surface: "#FBF9F6"
    surface-dim: "#DBDAD7"
    surface-bright: "#FBF9F6"
    surface-container-lowest: "#FFFFFF"
    surface-container-low: "#F5F3F0"
    surface-container: "#EFEEEB"
    surface-container-high: "#EAE8E5"
    surface-container-highest: "#E4E2DF"
    on-surface: "#1B1C1A"
    surface-variant: "#DCE5DA"
    on-surface-variant: "#404941"
    outline: "#717970"
    outline-variant: "#C0C9BE"
    inverse-surface: "#30312F"
    inverse-on-surface: "#F2F0ED"
    inverse-primary: "#96D5A3"
  dark:
    primary: "#96D5A3"
    on-primary: "#00391A"
    primary-container: "#14532D"
    on-primary-container: "#C3FFCE"
    secondary: "#FFB599"
    on-secondary: "#5A1C00"
    secondary-container: "#7F2B00"
    on-secondary-container: "#FFDBCE"
    tertiary: "#BEC6E0"
    on-tertiary: "#283044"
    tertiary-container: "#40485D"
    on-tertiary-container: "#DAE2FD"
    error: "#FFB4AB"
    on-error: "#690005"
    error-container: "#93000A"
    on-error-container: "#FFDAD6"
    background: "#131412"
    on-background: "#E4E2DF"
    surface: "#131412"
    surface-dim: "#131412"
    surface-bright: "#393938"
    surface-container-lowest: "#0E0E0D"
    surface-container-low: "#1B1C1A"
    surface-container: "#1F201E"
    surface-container-high: "#2A2A28"
    surface-container-highest: "#343533"
    on-surface: "#E4E2DF"
    surface-variant: "#404941"
    on-surface-variant: "#C0C9BE"
    outline: "#8A9389"
    outline-variant: "#404941"
    inverse-surface: "#E4E2DF"
    inverse-on-surface: "#30312F"
    inverse-primary: "#2E6A41"
```

## Typography

**Instrument Sans** provides crisp, modern authority for headlines, prices, and store names. **Alata** handles body copy, seller terms, and category labels with warm, open counters that stay legible on budget Android screens. **Spline Sans Mono** formats naira figures, stock counts, and reference codes with tabular alignment.

```yaml
typography:
  display-lg:
    fontFamily: "Instrument Sans"
    fontSize: 40px
    fontWeight: 700
    lineHeight: 46px
    letterSpacing: -0.5px
  display-lg-mobile:
    fontFamily: "Instrument Sans"
    fontSize: 28px
    fontWeight: 700
    lineHeight: 34px
    letterSpacing: -0.25px
  headline-lg:
    fontFamily: "Instrument Sans"
    fontSize: 34px
    fontWeight: 700
    lineHeight: 40px
    letterSpacing: -0.25px
  headline-lg-mobile:
    fontFamily: "Instrument Sans"
    fontSize: 24px
    fontWeight: 700
    lineHeight: 30px
    letterSpacing: -0.2px
  headline-md:
    fontFamily: "Instrument Sans"
    fontSize: 22px
    fontWeight: 600
    lineHeight: 28px
    letterSpacing: -0.15px
  title-lg:
    fontFamily: "Instrument Sans"
    fontSize: 18px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: 0px
  title-md:
    fontFamily: "Instrument Sans"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 22px
    letterSpacing: 0px
  body-lg:
    fontFamily: "Alata"
    fontSize: 16px
    fontWeight: 400
    lineHeight: 24px
    letterSpacing: 0px
  body-md:
    fontFamily: "Alata"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  body-sm:
    fontFamily: "Alata"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 16px
    letterSpacing: 0.1px
  label-lg:
    fontFamily: "Instrument Sans"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0.1px
  label-md:
    fontFamily: "Instrument Sans"
    fontSize: 12px
    fontWeight: 600
    lineHeight: 16px
    letterSpacing: 0.2px
  label-sm:
    fontFamily: "Instrument Sans"
    fontSize: 11px
    fontWeight: 500
    lineHeight: 14px
    letterSpacing: 0.2px
  mono-md:
    fontFamily: "Spline Sans Mono"
    fontSize: 13px
    fontWeight: 500
    lineHeight: 18px
    letterSpacing: 0px
```

## Layout & Spacing

Bizz is mobile-first (`390px` base, 2-column listing grid with `12px`–`16px` gutters and `16px` page margins) and scales up to a `1280px` max-width desktop container with 4-column listing shelves and a persistent top search bar. All interactive tap targets meet a minimum `44px`–`48px` height for comfortable thumb navigation.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 12px
  gutter-lg: 16px
  gutter-xl: 24px
  section: 32px
  page-margin: 16px
```

## Elevation & Depth

Cards sit on a warm off-white canvas (`surface`) using pure white (`surface-container-lowest`) and a hairline `1px` `outline-variant` border rather than heavy drop shadows. Sticky bars (top search header, bottom Android navigation, and sticky WhatsApp CTA bar) use a crisp `1px` border and solid surface background without backdrop blur.

## Shapes

Friendly, practical rounded corners: `12px` (`md`) for listing cards and inputs, `16px` (`lg`) for storefront banners and sheets, and `9999px` (`full`) for category pills, stock badges, and primary action buttons.

```yaml
rounded:
  sm: 4px
  DEFAULT: 8px
  md: 12px
  lg: 16px
  xl: 24px
  full: 9999px
```

## Motion & Micro-interaction

Transitions are snappy and lightweight so budget devices feel responsive. Interactive press states resolve in `100ms`, and bottom sheets or filter drawers enter over `220ms` with smooth deceleration.

```yaml
motion:
  state-change:
    duration: 100ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 220ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-exit:
    duration: 150ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
```

## Voice & Content Strategy

- **Tone of voice:** Plain-spoken, practical, and welcoming. Speak like a helpful local shopkeeper, not a fintech app.
- **Capitalisation:** Sentence case across all headings, buttons, tabs, and filter chips.
- **Terminology:** Always use *Listing*, *Storefront*, *Enquiry list*, *WhatsApp link opens*, and *Chat on WhatsApp*. Never use *Cart*, *Checkout*, *Order*, *Buy now*, or *Verified*.
- **Category-specific CTAs:** *Ask about delivery* or *Chat on WhatsApp* for goods, *Book a service* for services, *Enquire about a job* for jobs, and *Ask about inspection* for vehicles and property.
- **Currency & numbers:** Format prices with the naira symbol and comma separators (`₦45,000`) using `tabular-nums`.

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Badge** → `@components/badge.html` — `badge-numeric`, `badge-dot`
- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Chip** → `@components/chip.html` — `chip-action`, `chip-input`, `chip-with-icon`
- **Searchbar** → `@components/searchbar.html` — `searchbar-standard`, `searchbar-with-suggestions`
