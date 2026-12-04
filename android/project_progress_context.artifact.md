# Project Progress Context

## Recent Changes: Bizz Logo Headers

### New Component
- **`app/src/main/java/ng/name/bizz/app/ui/components/LogoHeader.kt`**: Reusable `LogoHeader` composable that displays the Bizz logo in the top-left corner of a screen header, with a centered title and right-side actions. Uses `bizz_logo_light.png` in dark mode and `bizz_logo.png` in light mode.

### Screens Updated to Use `LogoHeader`

| Screen | File | Change |
|--------|------|--------|
| CityScreen | `ui/screens/browse/CityScreen.kt` | Replaced `BizzTopBar` with `LogoHeader` in success state; back button moved to `LogoHeader` actions |
| StoreScreen | `ui/screens/browse/StoreScreen.kt` | Replaced `BizzTopBar` with `LogoHeader` in success state; back button moved to `LogoHeader` actions |
| ProductDetailScreen | `ui/screens/product/ProductDetailScreen.kt` | Replaced `BizzTopBar` with `LogoHeader` in success state; back/save/share buttons in `LogoHeader` actions |
| SignInScreen | `ui/screens/account/SignInScreen.kt` | No change — already has logo with dark mode swap |
| ProductFormScreen | `ui/screens/vendor/ProductFormScreen.kt` | Replaced `BizzTopBar` with `LogoHeader`; back/duplicate/save buttons in actions |
| StoreFormScreen | `ui/screens/vendor/StoreFormScreen.kt` | Replaced `BizzTopBar` with `LogoHeader`; back/create buttons in actions |
| PointsHubScreen | `ui/screens/vendor/PointsHubScreen.kt` | Replaced `BizzTopBar` with `LogoHeader`; back button in actions |
| VendorStorefrontScreen | `ui/screens/vendor/VendorStorefrontScreen.kt` | Replaced `BizzTopBar` with `LogoHeader` in success state; back/points/fee badges in actions |
| AccountScreen | `ui/screens/account/AccountScreen.kt` | Replaced `BizzTopBar` with `LogoHeader` in success state; sign-out in actions |
| SavedScreen | `ui/screens/saved/SavedScreen.kt` | Added `LogoHeader` at top of grid header |
| SearchScreen | `ui/screens/search/SearchScreen.kt` | Added `LogoHeader` at top of all states (loading, error, empty, results) |
| HomeScreen | `ui/screens/home/HomeScreen.kt` | No change — already has logo with dark mode swap |

### Edge-to-Edge Verification
- `MainActivity.kt` calls `enableEdgeToEdge()` which keeps system bars visible.
- `BizzApp.kt` root `Column` applies `windowInsetsPadding(WindowInsets.safeDrawing.only(Top + Horizontal))` to push content below the status bar.
- Screens with scrollable content use `navigationBarsPadding()` for bottom bar clearance.
- No screen hides the status bar or navigation bar; the `LogoHeader` is always below the status bar inset.
- All `LogoHeader` instances are inside the content area that already receives the top inset from `BizzApp.kt`, so the logo is never obscured.

### Build Status
- `app:assembleDebug` — **BUILD SUCCESSFUL**
