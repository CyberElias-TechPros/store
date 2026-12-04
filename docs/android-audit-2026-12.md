# Android audit — December 2026

A read of `android/` as a whole: UI (Compose), architecture (MVVM / unidirectional
state), performance, build configuration, and the AdMob integration. Findings are
ordered by impact, and every one marked **Fixed** is in this branch.

## What I could and could not verify

There is **no JDK and no Android SDK in this environment**, so I could not compile
or run the app. Everything below was found by reading, plus mechanical checks
(brace/paren balance, import resolution, API-shape matching against the call
sites). The Kotlin changes are conservative and each is backed by a test where the
logic is pure. **Run `./gradlew test lint assembleDebug` before merging** — I have
not, and that is the one thing I cannot substitute for.

---

## Critical

### 1. Ad ID publisher prefix disagrees with the one you gave me — **needs you**

All seven AdMob IDs in the app share the publisher prefix `5010473500037610`
(16 digits). The App ID in your brief is `ca-app-pub-5010470037610~1661892727`
— the same *unit id* (`1661892727`) under a different *publisher* (`5010470037610`).

AdMob publisher IDs are 16 digits, so `5010470037610` as written is almost
certainly a two-digit transcription slip of `5010473500037610`. Every app unit id
you supplied (`7490640760`, `8935743088`, …) is consistent with the 16-digit
publisher, which strongly suggests the 16-digit form is the real one and the
App ID in the brief was mistyped.

I did **not** change it. A wrong App ID is a crash at `MobileAds.initialize`, and
I cannot confirm which string AdMob has by looking here.

**What to do:** open AdMob → App settings → App ID, and compare to
`AdMobIds.APP_ID` in `ads/AdMobManager.kt` and the `meta-data` in
`AndroidManifest.xml` (they must match each other, and the manifest is what
Google Play validates against). If they differ, both need the value AdMob shows.

### 2. App-open ad fired in `onCreate`, before any UI existed — **fixed**

`MainActivity.onCreate` called `AdMobManager.showAppOpen(this)` immediately after
`enableEdgeToEdge()` and before `setContent {}`. Two problems:

- It puts a full-screen ad on **first launch**, which the app-open policy
  prohibits — the format is for returning to an app, not for the first thing a
  new user sees.
- The ad loaded before the first frame was composed, so the "ad at launch" had no
  app behind it yet.

**Fixed:** the call is now `showAppOpenIfDue(...)` from a `LaunchedEffect` inside
`setContent`, i.e. after the first composition; it returns early unless the
Activity has been resumed at least twice (once on launch, once on return).

### 3. Interstitial shown while the product page was still loading — **fixed**

```kotlin
// before — ProductDetailScreen
LaunchedEffect(slug) {
    viewModel.load()
    (context as? Activity)?.let { AdMobManager.maybeShowInterstitial(it) }
}
```

One in four product opens put an interstitial over a page whose content had not
arrived. Google's interstitial policy names this exact pattern: do not show an
interstitial in place of content the user requested before that content displays.
It was also a likely cause of "app not serving ads" enforcement, which is a
revenue problem before it is a user problem.

**Fixed:** the counter now increments on `onDispose` of a *successfully loaded*
product, so the ad appears when the shopper leaves content they actually saw.
A 60-second minimum gap was added between any two full-screen ads.

### 4. Cold-start ANR risk in the OkHttp interceptor — **fixed**

`SessionStore.tokenBlocking()` sits on every request path and fell back to
`runBlocking { dataStore.data.first() }`. `loadAsync()` is fired in
`Application.onCreate`, but `tokenBlocking()` can win that race on a cold start,
so the first requests each started their own blocking DataStore read on a network
thread — while the main thread was still drawing the first frame.

**Fixed:** `tokenBlocking()` now waits on the single warm-up job (bounded to 750 ms)
instead of starting a second read, and returns `null` rather than blocking
indefinitely. Failing open is deliberate: a request with no token gets a 401 and
the UI treats that as signed out, which is recoverable; a hung call is not.

---

## High

### 5. A failed refresh destroyed the screen — **fixed**

`LoadViewModel.load(force = true)` set `UiState.Loading` and then, on failure,
replaced state with the error. Every pull-to-refresh blanked the feed, and on a
flaky connection replaced readable content with a full-screen error.

**Fixed:** content stays on screen, `refreshing` drives the spinner, and a failed
refresh reports through a separate `refreshError` flow so the failure is neither
destructive nor silent. Six tests in `LoadViewModelTest.kt` pin this.

### 6. Rotating the device re-verified the magic-link token — **fixed**

`onCreate` always re-parsed `intent.data`. Rotating while the sign-in overlay was
showing re-ran `onCreate`, re-parsed the *launch* intent, and called
`signInWithToken` a second time with a token the server had already consumed — so
the user saw "sign-in link not valid" after rotating their phone.

**Fixed:** the pending link is written to `onSaveInstanceState` and restored from
it; `DeepLink` gained a lossless `toStateString()` / `parseForState()` round trip
(unit-tested).

### 7. `onNewIntent` never called `setIntent` — **fixed**

`getIntent()` kept returning the launch intent after a second deep link arrived,
so any later `onCreate` (config change, process restore) re-handled the first link.
**Fixed:** `setIntent(intent)` plus an explicit re-parse.

### 8. Six screens used non-lifecycle-aware collection — **fixed**

`collectAsState()` keeps collecting while the screen is stopped, and restarts on
every recomposition of the collecting scope. `HomeScreen`, `SearchScreen`,
`CityScreen`, `StoreScreen` and `ProductDetailScreen` are all now on
`collectAsStateWithLifecycle()`. `MainActivity`'s use is correct — a
`MutableStateFlow` owned by the Activity has no lifecycle to outlive.

---

## Medium

### 9. No `rememberSaveable`, no scroll-position retention

Nothing in the app uses `rememberSaveable`, and `LazyColumn`/`LazyVerticalGrid`
scroll state is not hoisted. A rotation or process-death restore drops the user
back to the top of a feed. Not a bug so much as an absence — the fix is mechanical
(`rememberLazyListState()` + `rememberSaveable` for filter state) but touches five
screens, so I left it as a documented next step rather than a large unreviewed
diff.

### 10. `versionCode = 1` is hard-coded

Fine for the first upload; every subsequent Play release needs a higher
`versionCode`. Wire it to a `-PbizzVersionCode` property or CI run number before
the second release, or the upload will be rejected.

### 11. `lint { abortOnError = false }`

Lint runs but cannot fail the build, so a new `NewApi` or `MissingPermission`
violation ships silently. Worth flipping once the baseline is clean and committing
a `lint-baseline.xml` for the existing warnings.

### 12. `rewardAd(adUnitId)` trusts the client — carries over from the web audit

`PointsHubViewModel.watchAd` credits points on the `onRewarded` callback with no
AdMob server-side verification. Same finding as the web one: the fix is SSV
(AdMob console + a public callback URL), which needs your account.

---

## What is genuinely good — worth saying, so it does not get rewritten

These are not filler; each is a decision a lot of Android codebases get wrong.

- **The build is disciplined.** Version catalog, `compileSdk` 36 / `minSdk` 24,
  R8 + resource shrinking on release, `resourceConfigurations += "en"` (strips
  ~60 locales of strings), and release signing wired from *either* a local
  `keystore.properties` or CI env vars, degrading to an unsigned build rather
  than failing. That is better than most projects this size.
- **Manual DI, and it is the right call.** Four objects, no annotation processor,
  `by lazy` so nothing is constructed that is not used. A Hilt graph here would be
  more code and a slower build for no benefit.
- **`TokenCipher` is correct.** AES-256/GCM in the Android Keystore, key
  non-exportable, IV stored beside the ciphertext, and any decrypt failure
  degrades to "signed out" instead of crashing. People get this wrong constantly
  (ECB, or a key in `SharedPreferences`).
- **The image pipeline is properly bounded.** `inJustDecodeBounds` → `inSampleSize`
  → decode → scale, all on `Dispatchers.IO`, EXIF handled via `ExifInterface`.
  This is the code that usually OOMs on a 12 MP phone photo, and it does not.
- **`DeepLink` parsing is written for testability** — primitives in, sealed class
  out, `Uri` adaptation isolated in one overload. That is why I could add tests
  for it without an emulator.
- **`ContractTest` exists and tests the JSON envelope against fixtures copied from
  the server's serializer**, which is the single highest-value unit test an app
  with a hand-rolled HTTP client can have.
- **The app-open path is `singleTop` + `enableOnBackInvokedCallback`,** and edge
  insets are handled explicitly (`WindowInsets(0,0,0,0)` on the Scaffold with bars
  padding themselves) — the correct modern setup, not the usual double-inset
  padding.

## Suggested next steps, in order

1. Confirm the App ID (finding 1) and run `./gradlew test lint assembleDebug`.
2. `rememberSaveable` for scroll and filter state (finding 9).
3. `versionCode` from CI (finding 10) before the second Play upload.
4. AdMob SSV for rewarded points (finding 12), with the web-side `/reward-ad` fix.
5. Flip `abortOnError` once the baseline is clean (finding 11).
