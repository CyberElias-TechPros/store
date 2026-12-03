# Bizz Marketplace — Master Product & Technical Implementation Roadmap

> **Version:** 1.0.0
> **Last Updated:** December 3, 2026
> **Target Platforms:** Web ([bizz.name.ng](https://bizz.name.ng)) + Native Android (`ng.name.bizz`)
> **Architecture:** Cloudflare Workers/Pages + React Router 8 SSR + D1/Turso + Native Jetpack Compose (100% Native, Zero WebViews)

---

## 1. Executive Summary & Strategic Vision

**Bizz** is Nigeria’s zero-commission, direct-to-vendor commerce network. Shoppers browse local products and connect directly with vendors over WhatsApp. Vendors manage their storefronts, track buyer interest, run promotions, and manage inventory.

### Key Shift: Native-First Android App (Zero WebViews)
The Android app (`ng.name.bizz`) is a **100% native Kotlin + Jetpack Compose application**, not a webview shell or hybrid wrapper. Every screen — Home, Search, Product Detail, Storefront, Vendor Dashboard, Store Creation, Product Management, Analytics, Gamification, and Checkout — is rendered natively using Compose Material 3, backed by OkHttp + kotlinx.serialization, DataStore session encryption, and native AdMob SDKs.

---

## 2. Current Status & Feature Completion Matrix

| Feature / Subsystem | Web Status | Android Status | DB Schema Status | Next Step |
|---|---|---|---|---|
| **SSR Hydration Engine** | ✅ **Fixed** (allReady streaming) | N/A | N/A | Done |
| **Database Parity** | ✅ All 6 migrations applied | N/A | ✅ Turso + D1 parity verified | Done |
| **Plan Enforcement** | ✅ **Fixed** (Starter = 7 products) | N/A | ✅ `stores.plan` wired | Add UI banner on limit |
| **Search Boost Ranking** | ✅ **Fixed** (`BOOST_RANK_SQL` leading) | N/A | ✅ `product_boosts` indexed | Surface "Featured" badge in UI |
| **Vendor Plan Limits** | ⚠️ API wired, no UI warning | ⚠️ API error shown on 409 | ✅ Enforced at API | Build "Upgrade Plan" screen |
| **Gamification UI** | ❌ API exists (`/monetization/*`) | ❌ No native UI screens | ✅ `points_ledger`, `users.points_balance` | Build Points Hub screen |
| **Paystack Monetization** | ❌ API exists (`/paystack/*`) | ❌ No native SDK integration | ✅ `payment_transactions` | Build Native Paystack Checkout |
| **App Links & Deep Linking** | ✅ `/verify/app` fallback | ✅ `DeepLink.kt` parser | N/A | Replace `assetlinks.json` fingerprint |
| **Rewarded Ad Points** | ❌ API exists (`POST /reward-ad`) | ⚠️ `AdMobManager` exists, uncalled | N/A | Wire Rewarded Ad button in Points Hub |
| **Referral System** | ❌ API exists (`POST /referral`) | ❌ No UI | ✅ `users.referral_code`, `referred_by` | Build Referral Share Screen |
| **Storefront Analytics** | ✅ M4 Rollup cron | ⚠️ Views/clicks tracked | ✅ `daily_stats`, `stats_cursors` | Build Native Analytics Dashboard |
| **Buyer Reviews & Ratings** | ❌ Not implemented | ❌ Not implemented | ❌ No schema | Design Reviews module |
| **Push Notifications** | ❌ Not implemented | ❌ Not implemented | ❌ No tokens table | Integrate Firebase Cloud Messaging |

---

## 3. Phase 1: Completed Work (Verified)

### 3.1 Web SSR Hydration Repair
- **What was done:** Replaced `renderToString` with `renderToReadableStream` + `await stream.allReady` in [`app/entry.server.tsx`](file:///C:/Users/Cyber%20Elias%20Academy/StudioProjects/store/app/entry.server.tsx).
- **Why:** `renderToString` dropped React Router 8's streaming scripts (`streamController.enqueue(...)`), causing `HydratedRouter` to suspend indefinitely. All click handlers (dropdowns, sign out, forms) were dead on arrival.
- **Outcome:** Full client-side hydration restored. Verified across 24 Playwright e2e tests and both Cloudflare and Vercel production builds.

### 3.2 Production Database Parity
- **What was done:** Inspected binary dump `bizz.db` using `node:sqlite`. Verified all 6 migrations are applied in production (`d1_migrations` table).
- **Why:** Ensure local dev database matches production Turso database.
- **Outcome:** Zero database migration needed for launch. Verified schema includes `appeals`, `daily_stats`, `products_fts` (FTS5), `reports.note`, `product_boosts`, `points_ledger`, `payment_transactions`.

### 3.3 Free Plan Product Cap Enforced
- **What was done:** Reduced free plan max products from 15 to 7 in [`src/modules/monetization/plans.ts`](file:///C:/Users/Cyber%20Elias%20Academy/StudioProjects/store/src/modules/monetization/plans.ts). Wired `checkStorePlanLimits` into [`createProduct`](file:///C:/Users/Cyber%20Elias%20Academy/StudioProjects/store/src/modules/products/service.ts#L89) and `duplicateProduct`.
- **Why:** Fulfill request to cut free tier by 50% and convert active vendors to paid tiers.
- **Outcome:** API now rejects the 8th product for free vendors with a `409 PLAN_LIMIT_REACHED` error.

### 3.4 Search Boost Ranking Engine
- **What was done:** Added `BOOST_RANK_SQL` to [`src/modules/search/service.ts`](file:///C:/Users/Cyber%20Elias%20Academy/StudioProjects/store/src/modules/search/service.ts) as the leading `ORDER BY` clause.
- **Why:** Previously, paid `product_boosts` rows and `pro`/`business` plans had no effect on search order.
- **Outcome:** Products with active paid boosts or from verified Pro/Business stores automatically float to the top of Home and Search results.

### 3.5 Android Edge-to-Edge & System Bar Insets Fix
- **What was done:** Updated [`BizzApp.kt`](file:///C:/Users/Cyber%20Elias%20Academy/StudioProjects/store/android/app/src/main/java/ng/name/bizz/app/BizzApp.kt) to apply `WindowInsets.statusBars` to the content column and `WindowInsets.navigationBars` to the bottom navigation bar. Added `AdBanner` import to [`HomeScreen.kt`](file:///C:/Users/Cyber%20Elias%20Academy/StudioProjects/store/android/app/src/main/java/ng/name/bizz/app/ui/screens/home/HomeScreen.kt).
- **Why:** Content was bleeding under the Android status bar at the top and navigation gesture bar at the bottom.
- **Outcome:** Clean 100% native layout that respects device status and gesture bars seamlessly.

---

## 4. Phase 2: Ultra-Granular Implementation Roadmap

---

### EPIC 1: Domain Verification & App Links Security
> **Goal:** Ensure seamless 1-tap sign-in from emails on Android, bypassing the browser fallback entirely.

#### Task 1.1: Release Keystore SHA-256 Fingerprint Extraction
- **What to do:** Generate or locate the production release keystore (`bizz-release.jks`), run [`android/scripts/assetlinks.sh`](file:///C:/Users/Cyber%20Elias%20Academy/StudioProjects/store/android/scripts/assetlinks.sh) to extract the SHA-256 certificate fingerprint.
- **Why:** Android's `autoVerify="true"` rejects any domain whose `/.well-known/assetlinks.json` carries a placeholder or mismatched fingerprint.
- **Outcome:** Valid `assetlinks.json` file.
- **Connects to:** [`public/.well-known/assetlinks.json`](file:///C:/Users/Cyber%20Elias%20Academy/StudioProjects/store/public/.well-known/assetlinks.json), `android/app/src/main/AndroidManifest.xml` (intent filter `autoVerify`).

#### Task 1.2: Deploy Signed AssetLinks to Public Root
- **What to do:** Update [`public/.well-known/assetlinks.json`](file:///C:/Users/Cyber%20Elias%20Academy/StudioProjects/store/public/.well-known/assetlinks.json) with the extracted release SHA-256 hash and deploy to Cloudflare/Vercel.
- **Why:** Digital Asset Links verification happens server-side via Google's crawler upon app installation.
- **Outcome:** Android OS automatically opens `https://bizz.name.ng/verify/app?token=…` directly in the native app without opening Chrome.

---

### EPIC 2: Native Gamification & Points Hub (Android + Web)
> **Goal:** Give vendors an active daily reason to open the app, earn points, check in, and refer other vendors.

#### Task 2.1: BizzApi Kotlin DTOs for Gamification
- **What to do:** Add `PointsSummaryResponse`, `DailyCheckinResponse`, `AdRewardResponse`, and `ReferralResponse` DTOs to [`Dto.kt`](file:///C:/Users/Cyber%20Elias%20Academy/StudioProjects/store/android/app/src/main/java/ng/name/bizz/app/data/api/Dto.kt) and matching suspend functions in [`BizzApi.kt`](file:///C:/Users/Cyber%20Elias%20Academy/StudioProjects/store/android/app/src/main/java/ng/name/bizz/app/data/api/BizzApi.kt):
  - `getPointsSummary()` → `GET /api/v1/monetization/summary`
  - `claimDailyCheckin()` → `POST /api/v1/monetization/claim-daily`
  - `claimAdReward(adUnitId: String)` → `POST /api/v1/monetization/reward-ad`
  - `applyReferralCode(code: String)` → `POST /api/v1/monetization/referral`
- **Why:** Connect the Android app to the already-built monetization backend endpoints.
- **Outcome:** Type-safe API methods for all points and gamification actions.

#### Task 2.2: Native Compose Points Hub Screen (`PointsHubScreen.kt`)
- **What to do:** Create a native Compose screen in `android/app/src/main/java/ng/name/bizz/app/ui/screens/vendor/PointsHubScreen.kt`:
  - Balance Card: Total points balance with animated counter.
  - Daily Check-in Card: 1-tap "Claim +10 Points" button (disabled if already claimed today).
  - Watch Rewarded Ad Card: "Watch Ad for +15 Points (X/5 today)" button wired to `AdMobManager.showRewarded`.
  - Referral Card: Display `referralCode`, copy button, Android native Share Sheet launcher (`Intent.ACTION_SEND`), and an "Enter Referral Code" input field.
  - History List: LazyColumn showing the last 20 point transactions (`daily_checkin`, `rewarded_ad`, `referral_signup`, `boost_featured`).
- **Why:** Provides vendors a fun, rewarding loop to grow their points balance without spending cash.
- **Connects to:** `BizzApi`, `AdMobManager`, `PointsViewModel`, `SessionStore`.

#### Task 2.3: Rewarded Ad Integration Flow
- **What to do:** In `PointsHubScreen.kt`, when the vendor taps "Watch Ad for +15 Points":
  1. Invoke `AdMobManager.showRewarded(activity, onRewarded = { ... })`.
  2. Upon completion, call `BizzApi.claimAdReward(AdMobIds.REWARDED)`.
  3. Update points balance state and show a Toast ("+15 points earned!").
- **Why:** Monetize non-paying vendors via Google AdMob rewarded video ads while rewarding them with points.

#### Task 2.4: Web Vendor Dashboard Points Widget
- **What to do:** Create `app/routes/dashboard.points.tsx` and a summary widget on `app/routes/dashboard._index.tsx` using MUI components:
  - Display balance, daily check-in button, referral code, and history table.
- **Why:** Achieve 100% feature parity between Web and Android for vendor gamification.

---

### EPIC 3: Native Boosts & Promotions Engine
> **Goal:** Allow vendors to spend earned points or money to boost their products to the top of Home and Search.

#### Task 3.1: Product Boost API Integration in Kotlin
- **What to do:** Add `boostProduct(productId: String, kind: String)` to [`BizzApi.kt`](file:///C:/Users/Cyber%20Elias%20Academy/StudioProjects/store/android/app/src/main/java/ng/name/bizz/app/data/api/BizzApi.kt), calling `POST /api/v1/monetization/boost`.
- **Why:** Allow vendors to boost products directly from the native app's product list.

#### Task 3.2: Native Boost Dialog in Product List
- **What to do:** In `VendorStorefrontScreen.kt` / `ProductFormScreen.kt`:
  - Add a "🚀 Boost Product" action button to each published product card.
  - Show a ModalBottomSheet / AlertDialog with options:
    - **Featured (24h):** 50 points — floats product to top of Home & Search.
    - **City Pin (7 days):** 200 points — pins product in city feed.
  - Display the vendor's current points balance.
  - On confirm: call `boostProduct`, deduct balance, and show an active "FLASH" / "FEATURED" badge on the product item.
- **Why:** Direct utility for earned points; immediate visual feedback on product visibility.
- **Connects to:** `product_boosts` DB table via API, `BOOST_RANK_SQL` search ranker.

#### Task 3.3: Native Visual Indicators for Boosted Products
- **What to do:** In `ProductCard.kt` (Android) and `ProductCard.tsx` (Web), check if the product is boosted or from a verified store, and render a small, elegant "Featured" / "⚡ Top Pick" tag.
- **Why:** Buyers clearly see promoted items, driving value for the vendor's spend.

---

### EPIC 4: Paystack In-App & Web Purchases
> **Goal:** Allow vendors to purchase point packs or upgrade to Pro (₦3,500/mo) / Business (₦10,000/mo) plans directly.

#### Task 4.1: Paystack Webhook & Verification Audit
- **What to do:** Audit `src/modules/monetization/paystack.ts` to ensure:
  - Plan upgrades properly set `stores.plan = 'pro'|'business'`, `plan_expires_at = NOW + 30 days`, and `verified = 1`.
  - Point pack purchases add points directly to `users.points_balance` via `awardPoints`.
- **Why:** Ensure 100% reliability for financial transactions before opening paid tiers.

#### Task 4.2: Web Paystack Checkout (`dashboard.plans.tsx`)
- **What to do:** Build a native web pricing table at `/dashboard/plans`:
  - Starter (Free, 7 products max)
  - Pro (₦3,500/mo, 100 products, 2 video ads, Verified badge)
  - Business (₦10,000/mo, unlimited products, 10 video ads, Verified badge)
  - Point Packs (₦500 / ₦2,000 / ₦5,000)
  - Integrate Paystack Inline JS SDK or redirect to `authorization_url` returned by `POST /api/v1/monetization/paystack/initialize`.

#### Task 4.3: Native Android Paystack Flow (WebView-Free)
- **What to do:** In `android/app/src/main/java/ng/name/bizz/app/ui/screens/vendor/PlanUpgradeScreen.kt`:
  - Show native Compose cards for Pro, Business, and Point Packs.
  - On selecting a plan/pack, call `POST /api/v1/monetization/paystack/initialize`.
  - Launch Paystack's official Android SDK (`com.paystack.android:paystack:3.1.3`) or launch a Custom Chrome Tab pointing to `authorization_url` with deep link callback `bizz://paystack-callback?reference=…`.
  - On callback, call `GET /api/v1/monetization/paystack/verify?reference=…` and update UI.
- **Why:** Keep the Android app 100% native while handling Paystack payments securely.

---

### EPIC 5: Native Android Store & Product Management Enhancement
> **Goal:** Ensure every vendor action — creating a store, uploading multi-variant photos, editing inventory, toggling status — is fast, smooth, and handles errors gracefully.

#### Task 5.1: Plan Limit Warning Banner in Product Form
- **What to do:** In `ProductFormScreen.kt`, check the vendor's product count against their plan limit (7 for Free, 100 for Pro). If at 7/7, display an inline warning banner: *"You've reached the 7-product limit on the Starter plan. Upgrade to Pro for 100 products."* with an "Upgrade" button.
- **Why:** Prevent frustration before the vendor fills out a full product form only to hit a 409 error on submit.

#### Task 5.2: Multi-Image Compression & WebP Pipeline Polish
- **What to do:** Review `ProductImagePipeline.kt` in Android:
  - Ensure images selected from the native photo picker (`PickMultipleVisualMedia`) are resized in background coroutines to 3 WebP variants (thumb: 320px, medium: 720px, large: 1200px).
  - Add upload progress indicators per image.
- **Why:** Deliver lightning-fast image loading on low-bandwidth 3G networks across Nigeria.

#### Task 5.3: Native Offline Draft Persistence
- **What to do:** Store unsaved product form inputs in Room / DataStore locally so if the vendor loses signal or closes the app, their draft is preserved when re-opened.

---

### EPIC 6: Complete Native Android Shopper Experience
> **Goal:** Ensure shoppers get a rich, fast native experience with search, filtering, favorites, store pages, and WhatsApp conversion.

#### Task 6.1: Native Infinite Scroll & Pull-to-Refresh
- **What to do:** In `SearchScreen.kt` and `HomeScreen.kt`:
  - Use `LazyGridState` scroll position to trigger next-page loads when 4 items from the bottom.
  - Ensure `PullToRefreshBox` smoothly refreshes categories, cities, and product lists.

#### Task 6.2: Offline Favorites Store (DataStore)
- **What to do:** Audit `FavoritesStore.kt` to ensure favorited products are saved locally in DataStore JSON so shoppers can browse saved items even when completely offline.

#### Task 6.3: Native WhatsApp Direct Contact Flow
- **What to do:** In `ProductDetailScreen.kt`:
  - Tapping "Chat on WhatsApp" calls `BizzApi.recordView(productId)` asynchronously, then launches the official WhatsApp app via `Intent(Intent.ACTION_VIEW, Uri.parse("https://wa.me/..."))`.
  - Fall back gracefully if WhatsApp is not installed by offering a copy-phone-number action.

---

### EPIC 7: Performance, Quality & Store Readiness
> **Goal:** Production polish, R8 shrinking, security audits, and Play Store package compliance.

#### Task 7.1: R8 ProGuard Keep Rules Audit
- **What to do:** Review `android/app/proguard-rules.pro`:
  - Ensure `kotlinx.serialization`, `OkHttp`, `Compose`, `AdMob`, and `DataStore` keep rules prevent runtime reflection crashes in release builds.
  - Run `./gradlew assembleRelease` and test the minified APK on device.

#### Task 7.2: Play Store Data Safety & Privacy Compliance
- **What to do:** Audit app permissions in `AndroidManifest.xml` (only `INTERNET` and `ACCESS_NETWORK_STATE`). Verify zero background data collection. Ensure privacy policy link in app matches `bizz.name.ng/privacy`.

#### Task 7.3: Automated E2E & Unit Test Coverage Expansion
- **What to do:**
  - Add unit tests for `checkStorePlanLimits` (7-product cap).
  - Add unit tests for `BOOST_RANK_SQL` search sorting.
  - Add Android unit tests for `PointsViewModel` and `PlanUpgradeViewModel`.

---

### EPIC 8: Deployment & CI/CD Pipeline
> **Goal:** Final deployment to Cloudflare/Vercel and Play Store production release.

#### Task 8.1: Git Commit & Merge Strategy
- **What to do:** Commit all 14 modified files with a structured commit message detailing hydration fix, schema parity, plan limits, boost rank, and edge-to-edge layout fixes.

#### Task 8.2: Production Push to `main`
- **What to do:** Push `main` branch to trigger automatic Vercel + Cloudflare Pages deployment.

#### Task 8.3: Play Store Release Build (AAB)
- **What to do:** Run `./gradlew bundleRelease` with release keystore, verify signed `.aab`, and upload to Google Play Console internal testing track.

---

## 5. Execution Summary Table

```
[DONE] ───────────────────► [NEXT UP] ───────────────────► [FUTURE]
• SSR Hydration Fix         • Task 1.1 Extract SHA-256     • Native Paystack SDK
• Database Schema Parity    • Task 1.2 Deploy AssetLinks   • Push Notifications
• Starter 7-Product Cap     • Task 2.1 Points DTOs          • Buyer Reviews
• Boost-Rank Search         • Task 2.2 Points Hub UI        • Multi-language
• Native Edge Insets Fix    • Task 3.2 Native Boost Dialog
```

---
*Roadmap generated for Bizz Marketplace codebase.*
