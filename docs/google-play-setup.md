# Google Play Store Isolation & Setup (bizz-name-ng-play)

To isolate Google Play from the Samsung Galaxy Store (protecting against account suspension or revenue loss), Bizz uses **Gradle Product Flavors**:
- **Samsung Build**: `ng.name.bizz` (uses `src/samsung/google-services.json`)
- **Google Play Build**: `ng.name.bizz.play` (uses `src/play/google-services.json`)

---

## 🔑 GitHub Secrets Naming Convention (Suffixed with `_PLAY` or `_2`)

To prevent overwriting your existing production secrets for the main app, use these suffixed secret names in your GitHub Repository Settings (Settings → Secrets and variables → Actions):

| Secret Name | Value / Description |
| :--- | :--- |
| `FIREBASE_ADMIN_PRIVATE_KEY_PLAY` | PKCS#8 private key JSON from `bizz-name-ng-play` service account |
| `FIREBASE_WEB_API_KEY_PLAY` | `AIzaSyCZTmYsh6gkNPrlRUdUuaLd1tCwpnUjK7Q` |
| `FIREBASE_WEB_APP_ID_PLAY` | `1:1097680947873:web:30545956e9a306c0c57ee0` |
| `FIREBASE_WEB_AUTH_DOMAIN_PLAY` | `bizz-name-ng-play.firebaseapp.com` |
| `BIZZ_GOOGLE_WEB_CLIENT_ID_PLAY` | `1097680947873-g7glqako5vjh19bdqfqrospsfuh4hr5f.apps.googleusercontent.com` |

---

## 🚀 Building Each Flavor

- **Samsung Galaxy Store APK/AAB**:
  ```bash
  ./gradlew assembleSamsungRelease
  ```
- **Google Play Store APK/AAB**:
  ```bash
  ./gradlew assemblePlayRelease
  ```

---

## 🔒 Critical Firebase Console Verification Checklist (`bizz-name-ng-play`)

Before releasing the Google Play build (`ng.name.bizz.play`), ensure you have completed these two steps in the **bizz-name-ng-play** Firebase Console:

1. **Enable Google Sign-In Provider**:
   - Go to **Authentication** → **Sign-in method** → **Google**.
   - Enable the provider, enter your support email, and click **Save**.
2. **Register Android App Fingerprints (SHA-1 & SHA-256)**:
   - Go to **Project settings** → Your apps → Android app (`ng.name.bizz.play`).
   - Add your **Debug keystore SHA-1/SHA-256** (for local testing).
   - **Crucial**: Go to your **Google Play Console** → Setup → **App integrity** → copy your **App signing key certificate SHA-1 and SHA-256** and add them to this Firebase Android app. Without this, Google Sign-In will fail in production release builds downloaded from the Play Store.
