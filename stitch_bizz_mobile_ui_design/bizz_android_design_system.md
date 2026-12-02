---
name: "Bizz Android Design System"
description: "Warm, high-energy mobile commerce design system for Bizz WhatsApp vendors, pairing vibrant Bizz Orange and deep Midnight Navy with tactile card geometry."
---

## Overview

Bizz gives Nigerian WhatsApp vendors a permanent, searchable online store so their products never vanish after 24 hours. The Android UI is energetic, trustworthy, and fast to operate with one thumb: vibrant Bizz Orange drives primary actions, deep Midnight Navy anchors store identity and headlines, and WhatsApp-inspired green signals live chat handoffs. Surfaces stay crisp and light so product photography pops.

## Colors

The palette anchors on **Bizz Orange** for primary actions and **Midnight Navy** for store identity, supported by **Chat Green** for WhatsApp handoff actions and cool-neutral surfaces that keep product photos sharp.

```yaml
colors:
  bizz-orange: "#FA5D14"
  bizz-navy: "#031846"
  whatsapp-green: "#1CA64D"
  light:
    primary: "#A53600"
    on-primary: "#FFFFFF"
    primary-container: "#CE4600"
    on-primary-container: "#FFFBFF"
    secondary: "#4C5D8E"
    on-secondary: "#FFFFFF"
    secondary-container: "#B7C8FF"
    on-secondary-container: "#425283"
    tertiary: "#006B2C"
    on-tertiary: "#FFFFFF"
    tertiary-container: "#00873A"
    on-tertiary-container: "#F7FFF2"
    error: "#BF0715"
    on-error: "#FFFFFF"
    error-container: "#FFDAD6"
    on-error-container: "#93000B"
    background: "#F8F9FF"
    on-background: "#0B1C30"
    surface: "#F8F9FF"
    surface-dim: "#CBDBF5"
    surface-bright: "#F8F9FF"
    surface-container-lowest: "#FFFFFF"
    surface-container-low: "#EFF4FF"
    surface-container: "#E5EEFF"
    surface-container-high: "#DCE9FF"
    surface-container-highest: "#D3E4FE"
    on-surface: "#0B1C30"
    surface-variant: "#FFDBCF"
    on-surface-variant: "#5B4138"
    outline: "#8F7066"
    outline-variant: "#E3BFB2"
    inverse-surface: "#213145"
    inverse-on-surface: "#EAF1FF"
    inverse-primary: "#FFB59B"
  dark:
    primary: "#FFB59B"
    on-primary: "#5B1A00"
    primary-container: "#FA5D14"
    on-primary-container: "#380D00"
    secondary: "#B4C5FD"
    on-secondary: "#1C2E5C"
    secondary-container: "#364777"
    on-secondary-container: "#A6B7EE"
    tertiary: "#62DF7D"
    on-tertiary: "#003914"
    tertiary-container: "#1CA64D"
    on-tertiary-container: "#002209"
    error: "#FFB4AB"
    on-error: "#690005"
    error-container: "#93000B"
    on-error-container: "#FFDAD6"
    background: "#031427"
    on-background: "#D3E4FE"
    surface: "#031427"
    surface-dim: "#031427"
    surface-bright: "#2A3A4F"
    surface-container-lowest: "#000F21"
    surface-container-low: "#0B1C30"
    surface-container: "#102034"
    surface-container-high: "#1B2B3F"
    surface-container-highest: "#26364A"
    on-surface: "#D3E4FE"
    surface-variant: "#5B4138"
    on-surface-variant: "#E3BFB2"
    outline: "#AA8A7E"
    outline-variant: "#5B4138"
    inverse-surface: "#D3E4FE"
    inverse-on-surface: "#213145"
    inverse-primary: "#A93800"
```

## Typography

**Red Hat Text** brings geometric clarity and approachable warmth to store headers and section titles. **Instrument Sans** handles UI labels, product names, and descriptions with crisp legibility on 390px Android screens. **Source Code Pro** formats Naira (`₦`) prices, store URLs, and chat counts with `tabular-nums`.

```yaml
typography:
  display-lg:
    fontFamily: "Red Hat Text"
    fontSize: 36px
    fontWeight: 700
    lineHeight: 44px
    letterSpacing: -0.5px
  display-lg-mobile:
    fontFamily: "Red Hat Text"
    fontSize: 28px
    fontWeight: 700
    lineHeight: 34px
    letterSpacing: -0.25px
  headline-lg:
    fontFamily: "Red Hat Text"
    fontSize: 24px
    fontWeight: 700
    lineHeight: 30px
    letterSpacing: -0.2px
  headline-md:
    fontFamily: "Red Hat Text"
    fontSize: 20px
    fontWeight: 700
    lineHeight: 26px
    letterSpacing: -0.1px
  title-lg:
    fontFamily: "Instrument Sans"
    fontSize: 18px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: 0px
  title-md:
    fontFamily: "Instrument Sans"
    fontSize: 15px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0px
  body-lg:
    fontFamily: "Instrument Sans"
    fontSize: 15px
    fontWeight: 400
    lineHeight: 22px
    letterSpacing: 0px
  body-md:
    fontFamily: "Instrument Sans"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 18px
    letterSpacing: 0px
  label-lg:
    fontFamily: "Instrument Sans"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 18px
    letterSpacing: 0.1px
  label-sm:
    fontFamily: "Instrument Sans"
    fontSize: 11px
    fontWeight: 600
    lineHeight: 14px
    letterSpacing: 0.3px
  mono-md:
    fontFamily: "Source Code Pro"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 18px
    letterSpacing: 0px
  mono-sm:
    fontFamily: "Source Code Pro"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0px
```

## Layout & Spacing

Mobile-first **Fluid Grid** for 390px Android viewports using 16px horizontal page margins and a strict 4px/8px spacing rhythm. Cards and product grids use 12px–16px gaps, with 48px minimum touch targets on every interactive control.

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

Hierarchy relies on **tonal surface layering** (`surface` → `surface-container-lowest` white cards → `surface-container-low` stat wells) paired with crisp 1px low-contrast borders (`outline-variant` or `bizz-navy` on the active store-link banner). Avoid heavy drop shadows; reserve subtle elevation only for the fixed Android bottom navigation bar.

## Shapes

Tactile **20px outer containers** frame the store banner and metric cards, while nested **12px thumbnails** and **12px action buttons** sit cleanly inside. Status badges, category filter chips, and primary share pills use `full` pill radii (`9999px`).

```yaml
rounded:
  sm: 8px
  DEFAULT: 12px
  md: 16px
  lg: 20px
  xl: 24px
  full: 9999px
```

## Motion & Micro-interaction

Interactions feel immediate and tactile. Chip selections and stock-status toggles snap in 120ms; bottom sheets and modals enter with a 240ms decelerating curve. Nothing loops or animates purely for decoration.

```yaml
motion:
  state-change:
    duration: 120ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 240ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-exit:
    duration: 160ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
```

## Voice & Content Strategy

- **Tone:** Direct, practical, encouraging—built for busy Nigerian WhatsApp merchants.
- **Capitalisation:** Sentence case for headings, labels, and buttons ("Copy store link", "Mark sold out", "Add item").
- **Terminology:** Use "Catalogue" (not "Inventory"), "Store link" (not "URL"), "Chats started" (not "Leads"), and "Sold out" (not "Out of stock").
- **Currency & Numbers:** Always format Naira with `₦` and comma separators (`₦18,900`, `₦295,000`) using `tabular-nums`.

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Badge** → `@components/badge.html` — `badge-numeric`, `badge-dot`
- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Chip** → `@components/chip.html` — `chip-action`, `chip-input`, `chip-with-icon`
