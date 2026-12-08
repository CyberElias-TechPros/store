# Bizz — Production Flows, User Stories & Business Logic

> **Product Principle:** Bizz is a Nigerian marketplace where people discover local sellers and start the conversation on WhatsApp. It is a **storefront, not a checkout**.

---

## 1. Core Gaps & Production Readiness Checklist

To operate reliably in production across Web (39 user-facing pages + 13 technical endpoints) and Android (13 navigation destinations + embedded states), the following systems must work together cleanly:

1. **Tracked WhatsApp Handoff & Validation (`/enquiry-basket/:slug` → `/go/whatsapp/:token`):**
   - Never expose raw `wa.me` links without first re-validating listing status (`Live`), stock count (`> 0` for goods), and selected variant price.
   - Generate a short-lived signed token (`whatsapp_token`) that logs a **WhatsApp link open** event (distinct from sales or answered chats) and redirects to WhatsApp with a URL-encoded prefilled message.
2. **Offline-First & Low-Bandwidth Resilience (Nigerian Mobile Networks):**
   - **Android Saved** and **Recent Searches** persist in local Room/SQLite storage without requiring sign-in or network sync.
   - **Draft Recovery** in Add/Edit Listing saves form state + local photo URIs before upload so a dropped connection never loses a seller's work.
   - **Image Fallbacks** render solid neutral containers (`#EFEEEB`) with category icons and legible naira prices before photos finish loading.
3. **Strict Role & Billing Separation (Paystack):**
   - Paystack is wired **exclusively** to `/dashboard/points` (seller plans and promotion points).
   - Buyer-facing screens never display checkout, escrow, order tracking, or payment-processing UI.
4. **Moderation, Appeals & Auditability:**
   - Every report (`/report/:slug`, `/report/store/:slug`) enters `/dashboard/reports` with an immutable audit trail (`/dashboard/audit`).
   - Hidden listings/stores display **Hidden by moderation** with a direct **Submit appeal** path (`/dashboard/appeals`).
   - On Web, editing OCR-extracted label text resets approval state before re-publishing.

---

## 2. End-to-End User Stories & Flows

### Flow A: Buyer Discovery → Variant Selection → WhatsApp Handoff
1. **Discover:** Buyer opens Home (`/`) or City Market (`/city/:slug`), browses photo-led cards showing naira price (`₦`), seller name, and city.
2. **Filter:** Buyer refines by keyword, category, city, `In stock only`, and (on Web) price range (`/search`).
3. **Inspect:** Buyer opens Listing Detail (`/product/:slug`):
   - **Goods:** Selects variant (e.g., *Indigo & Tan*), optionally adds to same-store **Enquiry list**, taps **Chat on WhatsApp** (*Ask about delivery*).
   - **Services:** Taps **Book a service on WhatsApp**.
   - **Vehicles / Property:** Taps **Ask about inspection / Schedule viewing on WhatsApp**.
   - **Jobs:** Taps **Enquire about a job on WhatsApp**.
4. **Handoff:** System validates stock/price via `/enquiry-basket/:slug`, records `whatsapp_link_open`, and opens WhatsApp via `/go/whatsapp/:token`.

### Flow B: Seller Onboarding → Listing Creation → Enquiry Follow-Up
1. **Sign In:** Seller enters email on `/login` → receives magic link (`/sign-in-email-link`) → optional browser-to-Android handoff (`/verify/app`).
2. **Open Store:** Seller sets shop name, primary category, city, WhatsApp number, delivery/payment terms, and accepts Merchant Rules (`/dashboard/onboarding`).
3. **Create Listing:** Seller uploads up to 6 photos, sets naira price & stock, edits variants (Web) or reviews local OCR label text (Web), and saves as **Draft** or publishes **Live**.
4. **Shop Counter & Boosts:** Seller tracks **WhatsApp link opens** (not sales), views recorded enquiries (`/dashboard/requests`), replies via prefilled WhatsApp links, and spends points (earned via daily check-in/referrals or bought via Paystack) on featured placement or city pins.

### Flow C: Trust, Reporting & Moderation
1. **Report:** Buyer flags a listing (`/report/:slug`) or store (`/report/store/:slug`).
2. **Investigate:** Operator reviews case in `/dashboard/reports/:id`, hides listing/store if needed, and logs action in `/dashboard/audit`.
3. **Appeal:** Seller sees **Hidden by moderation**, fixes the issue (e.g., clearer label photo), and submits an appeal reviewed in `/dashboard/appeals`.

---

## 3. Kotlin + Jetpack Compose Implementation Specification

This section gives Android engineers everything needed to implement the Bizz Android design system and all 13 navigation destinations + embedded states natively in **Kotlin + Jetpack Compose (Material 3)**.

### 3.1 Material 3 Color Schemes & Extended Brand Colors

Map `tailwind.config.js` tokens 1:1 into `BizzLightColorScheme`, `BizzDarkColorScheme`, and a `LocalBizzColors` `CompositionLocal` for brand-specific and status tokens:

```kotlin
// Theme/Color.kt
val BizzLightColorScheme = lightColorScheme(
    primary = Color(0xFF003B1B),
    onPrimary = Color(0xFFFFFFFF),
    primaryContainer = Color(0xFF14532D),
    onPrimaryContainer = Color(0xFFFFFFFF),
    secondary = Color(0xFFA73A00),
    onSecondary = Color(0xFFFFFFFF),
    secondaryContainer = Color(0xFFFFEDE7),
    onSecondaryContainer = Color(0xFF571A00),
    tertiary = Color(0xFF2A3146),
    onTertiary = Color(0xFFFFFFFF),
    tertiaryContainer = Color(0xFFDAE2FD),
    onTertiaryContainer = Color(0xFF131B2E),
    error = Color(0xFFBA1A1A),
    onError = Color(0xFFFFFFFF),
    errorContainer = Color(0xFFFFDAD6),
    onErrorContainer = Color(0xFF93000A),
    background = Color(0xFFFBF9F6),
    onBackground = Color(0xFF1B1C1A),
    surface = Color(0xFFFBF9F6),
    onSurface = Color(0xFF1B1C1A),
    surfaceVariant = Color(0xFFDCE5DA),
    onSurfaceVariant = Color(0xFF404941),
    surfaceContainerLowest = Color(0xFFFFFFFF),
    surfaceContainerLow = Color(0xFFF5F3F0),
    surfaceContainer = Color(0xFFEFEEEB),
    surfaceContainerHigh = Color(0xFFEAE8E5),
    surfaceContainerHighest = Color(0xFFE4E2DF),
    outline = Color(0xFF717970),
    outlineVariant = Color(0xFFC0C9BE),
    inverseSurface = Color(0xFF30312F),
    inverseOnSurface = Color(0xFFF2F0ED),
    inversePrimary = Color(0xFF96D5A3)
)

val BizzDarkColorScheme = darkColorScheme(
    primary = Color(0xFF96D5A3),
    onPrimary = Color(0xFF00391A),
    primaryContainer = Color(0xFF14532D),
    onPrimaryContainer = Color(0xFFC3FFCE),
    secondary = Color(0xFFFFB599),
    onSecondary = Color(0xFF5A1C00),
    secondaryContainer = Color(0xFF7F2B00),
    onSecondaryContainer = Color(0xFFFFDBCE),
    tertiary = Color(0xFFBEC6E0),
    onTertiary = Color(0xFF283044),
    tertiaryContainer = Color(0xFF40485D),
    onTertiaryContainer = Color(0xFFDAE2FD),
    error = Color(0xFFFFB4AB),
    onError = Color(0xFF690005),
    errorContainer = Color(0xFF93000A),
    onErrorContainer = Color(0xFFFFDAD6),
    background = Color(0xFF131412),
    onBackground = Color(0xFFE4E2DF),
    surface = Color(0xFF131412),
    onSurface = Color(0xFFE4E2DF),
    surfaceVariant = Color(0xFF404941),
    onSurfaceVariant = Color(0xFFC0C9BE),
    surfaceContainerLowest = Color(0xFF0E0E0D),
    surfaceContainerLow = Color(0xFF1B1C1A),
    surfaceContainer = Color(0xFF1F201E),
    surfaceContainerHigh = Color(0xFF2A2A28),
    surfaceContainerHighest = Color(0xFF343533),
    outline = Color(0xFF8A9389),
    outlineVariant = Color(0xFF404941),
    inverseSurface = Color(0xFFE4E2DF),
    inverseOnSurface = Color(0xFF30312F),
    inversePrimary = Color(0xFF2E6A41)
)

@Immutable
data class BizzExtendedColors(
    val bizzOrange: Color = Color(0xFFF97316),
    val onBizzOrange: Color = Color(0xFF1B1C1A),
    val bizzNavy: Color = Color(0xFF131B2E),
    val onBizzNavy: Color = Color(0xFFFFFFFF),
    // Strictly reserved for actions that open WhatsApp
    val whatsapp: Color = Color(0xFF25D366),
    val onWhatsapp: Color = Color(0xFF052E16),
    val statusLiveContainer: Color = Color(0xFFDCE5DA),
    val onStatusLiveContainer: Color = Color(0xFF00391A),
    val statusDraftContainer: Color = Color(0xFFEFEEEB),
    val onStatusDraftContainer: Color = Color(0xFF30312F),
    val statusSoldOutContainer: Color = Color(0xFFFFDBCE),
    val onStatusSoldOutContainer: Color = Color(0xFF5A1C00),
)
```

### 3.2 Dark / Light Mode & Mode-Aware Logo Switching

- Persist `ThemePreference` (`SYSTEM`, `LIGHT`, `DARK`) in `DataStore<Preferences>` and expose it from `AccountScreen` ("App theme") + top-bar theme toggle.
- Resolve `darkTheme: Boolean` at the root `BizzTheme(darkTheme = ...)` and provide `LocalIsDarkTheme`.
- Render `BizzLogo`:
  - Light mode (`!isDark`): `R.drawable.bizz_logo_light` (orange bag + navy wordmark, `uploads/image-2bd435.png`).
  - Dark mode (`isDark`): `R.drawable.bizz_logo_dark` (transparent white wordmark, `uploads/image-4ce82d.png`).
  - Use `Crossfade(targetState = isDark, animationSpec = tween(220))` so logo and surface transitions stay synchronized.

### 3.3 Typography, Shapes & Spacing Scale

- **Fonts (`res/font/` or Google Fonts `FontProvider`):**
  - `InstrumentSans` (weights `500`, `600`, `700`) → `display`, `headline`, `title`, `label`.
  - `Alata` (weight `400`) → `bodyLarge` (`16.sp/24.sp`), `bodyMedium` (`14.sp/20.sp`), `bodySmall` (`12.sp/16.sp`).
  - `SplineSansMono` (weight `500`) → `monoMedium` (`13.sp/18.sp`) for points, stock counts, and reference codes.
- **Tabular Numerals:** Apply `fontFeatureSettings = "tnum"` on all `₦` prices, stock counts, and Shop Counter metrics so numbers never jitter during variant or filter updates.
- **Shapes (`BizzShapes`):** `extraSmall = 4.dp`, `small = 8.dp`, `medium = 12.dp`, `large = 16.dp`, `extraLarge = 24.dp`; pills/buttons/chips use `CircleShape`.
- **Spacing (`BizzSpacing`):** `xs = 4.dp`, `sm = 8.dp`, `md = 12.dp`, `lg = 16.dp`, `xl = 24.dp`, `section = 32.dp`.

### 3.4 Motion & Reduced-Motion Specs

| Interaction | Compose Spec | Duration & Easing |
|---|---|---|
| Chip / Button / Variant selection | `animateColorAsState` + `animateFloatAsState` (`0.95f` press scale) | `100ms`, `EaseOut` |
| Screen / Section entrance | `AnimatedVisibility` (`fadeIn + slideInVertically(initialOffsetY = { 16 })`) | `220ms`, `CubicBezierEasing(0.2f, 0f, 0f, 1f)` |
| Sheet / Dialog exit | `fadeOut + slideOutVertically` | `150ms`, `CubicBezierEasing(0.3f, 0f, 1f, 1f)` |
| Reduced motion | Check `Settings.Global.ANIMATOR_DURATION_SCALE == 0f` | Snap (`0ms`) |

### 3.5 Navigation Graph & Deep Links (`Navigation Compose`)

Use type-safe `@Serializable` routes inside a single `NavHost` with a shared bottom `NavigationBar` on the 4 top-level tabs (`Home`, `Search`, `Saved`, `Account`):

| Route | Screen | Top-Level Tab | App Link URI |
|---|---|---|---|
| `HomeRoute` | Marketplace Home | Yes | `https://bizz.name.ng/` |
| `SearchRoute(query, category, city, inStockOnly)` | Search & Filters | Yes | `https://bizz.name.ng/search` |
| `SavedRoute` | Saved (Offline Room) | Yes | — |
| `AccountRoute` | Account & Settings | Yes | — |
| `CityMarketRoute(citySlug)` | City Market | No | `https://bizz.name.ng/city/{citySlug}` |
| `ListingDetailRoute(listingSlug)` | Listing Detail & Variants | No | `https://bizz.name.ng/product/{listingSlug}` |
| `PublicStoreRoute(storeSlug)` | Public Storefront | No | `https://bizz.name.ng/store/{storeSlug}` |
| `OpenStoreRoute` | Open a Store | No | `https://bizz.name.ng/dashboard/onboarding` |
| `MyStorefrontRoute` | My Storefront & Requests | No | — |
| `AddEditListingRoute(listingId?)` | Add / Edit Listing | No | — |
| `PointsRewardsRoute` | Points & Rewards Hub | No | — |
| `ShopSettingsRoute` | Shop Settings & Appeals | No | — |
| `KeyStatesModal` | Enquiry Sheet / App Update / Widget | Overlay | — |

### 3.6 Component Mapping (HTML Kit → Jetpack Compose)

| Design Component | Compose Primitive | Key Behaviour |
|---|---|---|
| `searchbar-standard` | `Surface(shape = CircleShape)` + `BasicTextField` | `48.dp` min height, `primary` submit icon button |
| `card-interactive` | `Card(shape = RoundedCornerShape(12.dp))` | `1:1` `AsyncImage` (`ContentScale.Crop`), `₦` price in `tnum`, seller + city footer |
| `chip-filter` / `chip-action` | `FilterChip` / `AssistChip` (`CircleShape`) | `36.dp` min height, horizontal `LazyRow` |
| `button-whatsapp` | `Button(colors = whatsapp/onWhatsapp, shape = CircleShape)` | `48.dp` min height; category-specific CTA (*Ask about delivery*, *Book a service*, *Schedule viewing*, *Enquire about a job*) |
| `enquiry-list-sheet` | `ModalBottomSheet` | Groups multi-item enquiries for one seller before `wa.me` handoff |
| `status-pill` | `Surface(shape = CircleShape)` | `Live`, `Draft`, `Sold out`, or `Hidden by moderation` |

### 3.7 Native Android Platform Integrations

1. **Tracked WhatsApp Handoff:** Call `POST /enquiry-basket/{slug}` to validate stock/price and receive `whatsapp_token`, then launch `Intent(Intent.ACTION_VIEW, Uri.parse("https://bizz.name.ng/go/whatsapp/$token"))`. Catch `ActivityNotFoundException` and fall back to Custom Tabs / browser.
2. **Offline Storage (`Room` + `DataStore`):** Store `SavedListingEntity`, `RecentSearchEntity`, and `ListingDraftEntity` (local `content://` photo URIs + form fields) locally so Saved and draft recovery work with zero connectivity.
3. **Biometric Seller Lock (`androidx.biometric.BiometricPrompt`):** Gate `MyStorefrontRoute`, `AddEditListingRoute`, `ShopSettingsRoute`, and `PointsRewardsRoute` when enabled in `AccountRoute`.
4. **On-Device OCR (`ML Kit Text Recognition`):** Optional label-scan helper in `AddEditListingRoute` for extracting product/model text before publishing.
5. **Home Screen Widget (`Jetpack Glance`):** Displays quick search bar, saved count, and seller enquiry badge (`4`).

