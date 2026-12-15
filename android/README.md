> **Being replaced by `mobile/` (Expo).** The buyer journey, sign-in, saved
> listings and the seller's AI-draft flow now exist as a React Native/Expo app in
> `mobile/`, which talks to the same API. This Kotlin app remains the shipped
> binary until an Expo build is signed and released — see `mobile/README.md` for
> exactly what is ported and what is still native-only (widget, push, biometrics).

# Bizz for Android

Native Kotlin / Jetpack Compose client of `https://bizz.name.ng`. Full
description, API contract and release steps: [`../docs/android-app.md`](../docs/android-app.md).

```sh
./gradlew assembleSamsungDebug          # app/build/outputs/apk/samsung/debug/app-samsung-debug.apk
./gradlew testSamsungDebugUnitTest testPlayDebugUnitTest
./gradlew bundleSamsungRelease          # needs keystore.properties or BIZZ_KEYSTORE_* env vars to be signed
```

- JDK 17, Android SDK platform 36. Gradle 8.13 via the wrapper; AGP 8.13.2.
- `keystore.properties` and `*.jks` are gitignored — see the "Signing" section
  of `docs/android-app.md`.
- CI: `.github/workflows/android.yml` builds and attaches APK/AAB artifacts.
- For `ng.name.bizz.play`, see the [separate Play setup](../docs/google-play-setup.md).
  Keep the existing Samsung App Links entry when adding the Play certificate.
