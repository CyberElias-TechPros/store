# The Bizz Android app

`android/` holds a native **Kotlin + Jetpack Compose** app — "Bizz" on the
Play Store, package `ng.name.bizz` — backed by the site's API at
`https://bizz.name.ng`. It is a second client of the same backend, not a
wrapper around the website: shoppers browse, search and reach vendors on
WhatsApp; vendors sign in, open a store, publish products and see their
numbers. The website stays the source of truth for everything public.

```
android/
  app/src/main/java/ng/name/bizz/app/
    BizzApplication, AppContainer   one-process DI container (no framework)
    MainActivity, BizzApp           activity → theme, nav, bottom bar, deep links
    navigation/                     Routes, BizzNavHost, DeepLink
    data/api/                       DTOs + BizzApi (OkHttp + kotlinx.serialization)
    data/session/                   SessionStore (Keystore-wrapped token), SignInCoordinator
    data/local/                     FavoritesStore (DataStore JSON)
    media/                          ProductImagePipeline (→ 3 WebP variants)
    ui/screens/{home,search,product,browse,saved,account,vendor}
    util/                           Money, Slug, Dates, Links, WhatsApp
```

## What it does

| Area | In the app |
| --- | --- |
| Shopper | Home (categories, cities, newest), search with filters and infinite scroll, product page with photos and **Chat on WhatsApp** (the server's tracked link, so the vendor's counter works), store page, city page, saved products (offline-capable) |
| Vendor | Sign-in by magic link, dashboard (views / WhatsApp clicks / published, "Do next", recent chats), product list with stock and publish toggles, add / edit / duplicate product with up to four photos, open a store, sign out |
| Platform | App Links for `/verify/app`, `/product/*`, `/store/*`; `bizz://verify` fallback; offline banner; pull-to-refresh; dark theme; no account data in backups |

Not in v1: reporting an item, moderation console, appeals, editing store
settings after creation (the web has them at `/dashboard/settings`), push
notifications, and payments (there are none on the web either — everything
ends in a WhatsApp chat).

## The API it uses

Public reads come from the mobile module added for it (`src/modules/mobile/`):

| Endpoint | Purpose |
| --- | --- |
| `GET /api/v1/mobile/bootstrap` | Categories, cities, totals — one call for Home |
| `GET /api/v1/mobile/products?q&category&city&min&max&in_stock&sort&page` | Same parser and FTS5 engine as `/search` on the web |
| `GET /api/v1/mobile/products/:slug` | Detail, store, related items, tracked WhatsApp link |
| `POST /api/v1/mobile/products/:id/view` | Counts a product open |
| `GET /api/v1/mobile/stores/:slug`, `GET /api/v1/mobile/cities/:slug` | Store and city pages |
| `POST /api/v1/mobile/auth/magic-link` | Emails a link to `/verify/app?token=…` |
| `POST /api/v1/mobile/auth/exchange` | One-time token → session token (JSON, no cookie) |
| `GET /api/v1/mobile/auth/me`, `POST /api/v1/mobile/auth/logout` | Profile, stores, dashboard totals; revoke |

Vendor writes reuse the web's endpoints unchanged
(`/api/v1/products/*`, `/api/v1/stores/*`, `/api/v1/media/*`,
`/api/v1/categories`) — `requireUserFromRequest` accepts
`Authorization: Bearer <session token>` alongside the cookie, which is the only
server-side change they needed. Every payload is self-contained: absolute
image URLs (`https://bizz.name.ng/media/<key>-thumb.webp`), formatted prices,
no R2 keys. `tests/unit/mobile-routes.test.ts` drives the real Hono app through
the whole contract, including the sign-in flow; `android/app/src/test/…/ContractTest.kt`
pins the same JSON shapes on the Kotlin side.

## Sign-in on a phone

```
SignInScreen ──POST /auth/magic-link──▶ email lands in the inbox
   link: https://bizz.name.ng/verify/app?token=…
   ├─ app installed + App Links verified ──▶ MainActivity (App Link) ─┐
   ├─ app installed, verification pending ─▶ web page "Open the app"  ─┤─ DeepLink.VerifyToken
   └─ no app ──────────────────────────────▶ web page "Continue on web" │  → SignInCoordinator
                                                                      ▼
                                        POST /auth/exchange {token} → session token
                                        → Keystore-wrapped in DataStore → Bearer on every call
```

The token is single-use: whichever side consumes it first wins. The app's
session is the same 30-day `user_sessions` row the website's cookie carries.

**App Link verification** needs `https://bizz.name.ng/.well-known/assetlinks.json`
with the release certificate's SHA-256 fingerprint. After the first signed
build: `android/scripts/assetlinks.sh <keystore> <alias>` prints the file; put
it at `public/.well-known/assetlinks.json`, deploy. Until then the web page's
"Open the app" button (`intent://…;scheme=https;package=ng.name.bizz`) and the
`bizz://verify` scheme still complete the flow.

## Building

Requirements: JDK 17, Android SDK (platform 36; Android Studio sets this up),
nothing else — the Gradle wrapper pins Gradle 8.13 and AGP 8.13.2.

```sh
cd android
./gradlew assembleDebug                 # app/build/outputs/apk/debug/app-debug.apk
./gradlew testDebugUnitTest             # money / slug / deep-link / JSON contract tests
./gradlew assembleRelease bundleRelease # R8-minified APK + AAB (unsigned without a keystore)
```

Point a build at another backend with `-PbizzBaseUrl=https://staging.example`
(it also sets the App Link host).

**Signing.** Either create `android/keystore.properties` (gitignored) with
`storeFile`, `storePassword`, `keyAlias`, `keyPassword`, or set
`BIZZ_KEYSTORE_PATH`, `BIZZ_KEYSTORE_PASSWORD`, `BIZZ_KEY_ALIAS`,
`BIZZ_KEY_PASSWORD`. Keep the keystore and its passwords somewhere you will
not lose them — Google Play's App Signing can recover a *lost upload key*, but
only if you enrolled; a lost signing key without it means a new package name.

**CI** (`.github/workflows/android.yml`): on changes under `android/`, runs
the unit tests, builds a debug APK and a release APK/AAB, and attaches them as
the `bizz-android` artifact. Add the four `BIZZ_KEYSTORE_*` secrets to the
repository (`BIZZ_KEYSTORE_BASE64` = `base64 -w0 bizz-release.jks`) and the
release build is signed. The workflow prints the certificate fingerprint for
`assetlinks.json`. When a build fails, the Kotlin/test errors are attached to
the failed step as annotations (and, when the workflow token is allowed to, a
PR comment), so `gh api repos/<owner>/<repo>/check-runs/<id>/annotations`
shows them without downloading the raw logs.

## Installing / testing on a phone

```sh
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```

Debug builds point at production (`bizz.name.ng`). Use `-PbizzBaseUrl` for a
preview deployment if you want to test sign-in against a throwaway database.

## Play Store

1. Build a signed **AAB**: `./gradlew bundleRelease` with the keystore set.
2. Create the app in Play Console (package `ng.name.bizz`), enrol in Play App
   Signing, upload the AAB to an internal testing track.
3. Data safety: the app collects nothing itself; account email and store data
   are entered by vendors and held by the backend (`docs/privacy` pages apply).
4. Content rating questionnaire, and the "News / WhatsApp seller" style store
   listing with the icons from `scripts/make-logo.py`.

## Keeping web and app in step

- Adding a public field: add it in `src/modules/mobile/serialize.ts`, then to
  the matching DTO in `android/.../data/api/Dto.kt` (unknown fields are
  ignored by the app, so the server can ship first).
- Changing auth: the app depends on exactly three things — `POST
  /auth/magic-link` returning `sent`, `POST /auth/exchange` returning
  `{ sessionToken, expiresAt, user }`, and bearer acceptance on every
  authenticated endpoint. `tests/unit/mobile-routes.test.ts` covers all three.
- Brand: `android/.../ui/theme/Color.kt` mirrors `src/ui/theme.ts`; the app
  label is "Bizz" in `strings.xml`.
