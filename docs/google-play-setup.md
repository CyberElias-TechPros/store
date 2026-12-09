# Bizz for Google Play

| Build | Android application ID | Firebase project |
| --- | --- | --- |
| Samsung | `ng.name.bizz` | `bizz-name-ng` |
| Play | `ng.name.bizz.play` | `bizz-name-ng-play` |

The Firebase client config is selected by Gradle from `app/src/samsung` or
`app/src/play`. The files contain app identifiers and client API keys, not
service-account credentials. They are bundled in the apps and are not secrets.
Do not replace the Samsung config or its existing environment variables.

## Second-project configuration

| Name | Where used | Purpose |
| --- | --- | --- |
| `BIZZ_GOOGLE_WEB_CLIENT_ID_2` | Optional GitHub Actions secret for Android CI, or local Gradle env | Overrides the Play OAuth client identifier from the app config. Local Gradle can also use `-PbizzGoogleWebClientId2=…`. Samsung still reads the unsuffixed value. |
| `FIREBASE_PROJECT_ID_2` | Vercel **Production** runtime variable | Set to `bizz-name-ng-play` only when ready to enable Play sign-in on the mobile API. No Firebase Admin key required. |

Set the Vercel variable from its original value, not by attempting to export a
GitHub secret. GitHub secrets do not have a read-back API. No separate Firebase
web app, web push key, or web analytics setup is required for Android sign-in;
the website still uses the existing Firebase project.

The API verifies the project, issuer and Google's signature, and only accepts
verified Google accounts from the second project. Register the Play signing
certificate SHA-1 and SHA-256 for `ng.name.bizz.play` in Firebase (use the Play
App Signing certificate for installs delivered by Google Play), enable the
Google provider, and verify sign-in on a real installation. Android App Links
for Play need a separate entry with the actual Play signing certificate before
email links can be trusted to open the new app.

## Google Play AdMob IDs (Separate AdMob Account)

Configured in the Gradle product flavor for `play`:
- **AdMob App ID**: `ca-app-pub-9117572925263537~2247927681`
- **App Open**: `ca-app-pub-9117572925263537/9475293975`
- **Banner**: `ca-app-pub-9117572925263537/7308682675`
- **Interstitial**: `ca-app-pub-9117572925263537/6462117821`
- **Native**: `ca-app-pub-9117572925263537/3732012704`
- **Rewarded**: `ca-app-pub-9117572925263537/8242103351`
- **Rewarded Interstitial**: `ca-app-pub-9117572925263537/2303768000`

## Build checks and releases

```sh
cd android
./gradlew :app:testSamsungDebugUnitTest :app:testPlayDebugUnitTest
./gradlew :app:assembleSamsungDebug :app:assemblePlayDebug
./gradlew :app:bundlePlayRelease
```

CI builds both flavors but the signed GitHub release job remains Samsung-only.
The Play bundle command above produces an unsigned AAB; sign it with the
separate Play upload key before uploading. Play never inherits the Samsung
release keystore.

Enquiry push remains Samsung-only. Enabling Firebase Cloud Messaging in the
Play console does not configure project-aware delivery in the shared Bizz
backend. Before enabling Play push, wire separate server delivery credentials
from the Play project and verify routing to both flavors. Do not put a service
account private key in either Android config or any web bundle.
