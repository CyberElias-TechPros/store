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
