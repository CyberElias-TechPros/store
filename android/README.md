# Bizz for Android

Native Kotlin / Jetpack Compose client of `https://bizz.name.ng`. Full
description, API contract and release steps: [`../docs/android-app.md`](../docs/android-app.md).

```sh
./gradlew assembleDebug          # app/build/outputs/apk/debug/app-debug.apk
./gradlew testDebugUnitTest
./gradlew bundleRelease          # needs keystore.properties or BIZZ_KEYSTORE_* env vars to be signed
```

- JDK 17, Android SDK platform 36. Gradle 8.13 via the wrapper; AGP 8.13.2.
- `keystore.properties` and `*.jks` are gitignored — see the "Signing" section
  of `docs/android-app.md`.
- CI: `.github/workflows/android.yml` builds and attaches APK/AAB artifacts.
- After the first signed build, publish the certificate fingerprint:
  `scripts/assetlinks.sh <keystore> <alias> > ../public/.well-known/assetlinks.json`.
