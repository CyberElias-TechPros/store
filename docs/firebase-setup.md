# Firebase setup — what is done, what only you can do

The code is written and committed (`98e5261`). It has **not** been built or run:
this sandbox has no Java, no Android SDK, and no Firebase login. Everything
below marked **you** needs your hands; everything marked **done** is in the
repo and covered by tests.

---

## 1. Enable the providers in Firebase (you, console)

Firebase Console → project **bizz-name-ng** → *Authentication* → *Sign-in method*:

| Provider | Action |
|---|---|
| **Email/Password** | Enable — required as the base provider. |
| **Email link (passwordless)** | Enable. It lives under the same "Email/Password" row in the console. Our own magic link still exists alongside it. |
| **Google** | Enable. Set the support email, then save. |

`firebase.json` in the repo also declares both, so
`npx firebase-tools deploy --only auth` would do it — but that needs
`firebase login`, which I cannot run here.

**If you want Cloudflare to be the only backend, stop here.** Firebase Auth
does not store your product or store data; it only proves identity. See
§7 for why Firestore should stay empty.

---

## 2. Register the Android app (done — verify only)

`android/app/google-services.json` is committed. Before that file was valid,
the Android app already existed in the project:

```
package_name : ng.name.bizz
mobilesdk_app_id : 1:171614619556:android:09669f7a6cca392713e331
project      : bizz-name-ng
```

The `google-services` Gradle plugin is wired in, so the file is compiled into
the build. **The app will not build without it** — that is by design: it fails
loudly rather than crashing at the first sign-in attempt.

Add the **debug** and **release** SHA-1/SHA-256 fingerprints to that Android
app in the console (Project settings → Your apps → Android → *Add fingerprint*).
Get them with:

```bash
# debug
keytool -list -v -keystore ~/.android/debug.keystore -alias androiddebugkey \
        -storepass android -keypass android
# release
keytool -list -v -keystore bizz-release.jks -alias <alias>
```

Without the release fingerprint, Google Sign-In fails **only in release
builds** — the single most common and most confusing Firebase Android bug.
The same SHA-256 also belongs in `public/.well-known/assetlinks.json`, which
is still a placeholder.

---

## 3. Create the Web app and get the client ID (you, console)

Three separate values are needed and **none of them exist yet** — the
`google-services.json` you sent has `"oauth_client": []`, meaning no Web app
has ever been registered in the project.

### 3a. Web app (for the reset/verify pages)

Project settings → *Your apps* → **Add app** → Web (`</>`). Copy:

```
FIREBASE_WEB_API_KEY=AIza...
FIREBASE_WEB_PROJECT_ID=bizz-name-ng
FIREBASE_WEB_APP_ID=1:171614619556:web:...
FIREBASE_WEB_AUTH_DOMAIN=bizz-name-ng.firebaseapp.com
```

Set those in Vercel (project `store` → Settings → Environment Variables,
**all environments**). Until they exist, `/reset-password` and `/verify-email`
both render "not switched on" instead of breaking.

### 3b. Web OAuth client ID (for Google Sign-In)

Google Cloud Console → APIs & Services → *Credentials*. After enabling Google
in §1, a **Web client** named "Web client (auto created by Google Service)"
appears. Copy its client ID (`…apps.googleusercontent.com`).

Then either:

```bash
# local builds
./gradlew assembleDebug -PbizzGoogleWebClientId=123-abc.apps.googleusercontent.com
# or
export BIZZ_GOOGLE_WEB_CLIENT_ID=123-abc.apps.googleusercontent.com
```

or, for CI, add a GitHub Actions secret `BIZZ_GOOGLE_WEB_CLIENT_ID` (the
workflow already reads it — see `.github/workflows/android.yml`).

**If this is not set, the Google button is hidden** and email/password still
works. Nothing crashes.

---

## 3c. Authorized domains and the Android fingerprint (you, console)

Email-link sign-in fails with a misleading "invalid" error if either is missing.

1. **Authentication → Settings → Authorized domains**: add `bizz.name.ng` if it
   is not already there. The `continueUrl` in `ActionCodeSettings` must be on
   an authorized domain.
2. **Project settings → Your apps → Android**: add the **release** SHA-256.
   Firebase Hosting serves `/.well-known/assetlinks.json` for
   `bizz-name-ng.firebaseapp.com` only once the fingerprint is present — and
   without it the App Link filter in `AndroidManifest.xml` never verifies, so
   the email opens a browser instead of the app.

Quick check once deployed:

```bash
curl -s https://bizz-name-ng.firebaseapp.com/.well-known/assetlinks.json
```

It must include `ng.name.bizz` and your release fingerprint. If it returns a
404 or Google's default placeholder, step 2 has not taken effect.

## 4. Customise the email templates (you, console)

Authentication → *Templates*. Firebase sends these itself, so **they cost
nothing against your Resend quota** — which is the whole point of this work.

| Template | Set | Why |
|---|---|---|
| Password reset | Action URL → `https://bizz.name.ng/reset-password` | Otherwise the link goes to the default Firebase handler page |
| Email verification | Action URL → `https://bizz.name.ng/verify-email` | Same |
| **Email link sign-in** | Leave the link alone — `handleCodeInApp` overrides it | The SDK builds this URL; editing it breaks the `oobCode` |
| Sender name | `Bizz` | Trust — an unfamiliar sender is marked spam |

Approved sender domains matter here: a link in an email from a domain you
don't own will look like phishing.

---

## 5. Autodelete unverified accounts (you, console)

Authentication → *Settings* → **User actions** → enable *Delete unverified
accounts after* 7 days (or similar).

Without this, anyone can create unlimited accounts with fake addresses and
balloon your Firebase Auth user count — the one Firebase quota that is based
on stored users, not requests.

---

## 6. How the flows fit together

```
                 ┌─────────────────────────────┐
  email+password │  Firebase SDK (on device)   │──┐
  Google Sign-In │  → ID token (JWT, RS256)    │  │
  email link     │  (link clicked → same token)│  │
                 └─────────────────────────────┘  │
                                                   ├─→ POST /api/v1/mobile/auth/firebase
                 ┌─────────────────────────────┐  │    verify signature + aud + iss
  magic link     │  Firebase sends the email   │──┘    ↓ upsertUserByEmail (keyed on email)
  (default)      │  link → same ID token       │       ↓ createSession
                 └─────────────────────────────┘
                 ┌─────────────────────────────┐
  magic link     │  our mailer → one-time token│──┘
  (fallback)     └─────────────────────────────┘       Bizz session (30 days)
                                                          ↓
                                            every existing screen & guard
```

There is **one** `users` table and **one** session model. The Firebase `uid`
is not stored — email is the join key, so an account created by magic link an
hour ago is the same account Google sign-in finds tomorrow.

### Why Firebase sends the sign-in email

`/login` asks Firebase to send the link first, and falls back to our own mailer
only when Firebase is unconfigured or refuses. Three reasons, in order of how
much they matter:

1. **It cannot be blocked by domain verification.** Firebase mails from a domain
   it already owns. Our own sender needs `bizz.name.ng` verified with Resend,
   which is still outstanding — and is why the From name is not "Bizz" yet. The
   primary sign-in route should not depend on an unfinished step.
2. **It spends no Resend quota.** Resend's free tier is 100 emails/day for the
   whole product; Firebase's sign-in emails do not touch it.
3. **No new secrets.** `FIREBASE_WEB_*` is already required for Google sign-in.

The fallback is not dead code. With no web config at all — a local checkout, or a
deployment that never registered a Web app — the form posts to the server action,
which sends through Resend/Brevo behind Turnstile and the rate limits. If Firebase
returns a continue-URL or send failure, the page switches to that path on the
next submit rather than looping on the error.

`continueUrl` **must** be on an authorised domain (see 3c) — `bizz.name.ng`, not
`www.` and not a preview URL. That is the one way this fails quietly.

### Email link: three paths, one rule

The address a sign-in link was sent to is **never** carried in the URL. Firebase
requires it to complete the sign-in, and the docs warn that putting it in the
redirect "may enable session injections". So:

| Situation | What happens |
|---|---|
| Link opened on the phone that requested it | Address found in `EmailLinkStore`; sign-in completes silently |
| Link opened on another phone | Nothing stored → app asks for the address; Firebase rejects it if it does not match |
| Link opened on the web | `/sign-in-email-link` reads `localStorage`; asks if absent |
| Address older than 1 hour | Treated as absent (Firebase's links expire at 1h anyway) |
| Link already used | `auth/action-code-expired` → "expired or already used" |

On Android the click never reaches a browser: Firebase addresses the mail to the
app, and the `__/auth/links` intent filter in the manifest claims it.

### What the server refuses

| Case | Response | Why |
|---|---|---|
| Bad signature / `alg:none` | `401 FIREBASE_MALFORMED` | Forged token |
| Expired | `401 FIREBASE_EXPIRED` | Re-sign-in needed |
| Token from another project | `401 FIREBASE_WRONG_AUDIENCE` | Stops a second Firebase app signing into yours |
| Unverified email, address already exists | `403 FIREBASE_UNVERIFIED` | An unproven mailbox must not take over an account |
| No email (anonymous/phone) | `403 FIREBASE_NO_EMAIL` | No account model exists for it |
| Suspended user | `403 SUSPENDED` | Unchanged from magic link |

---

## 7. Firestore: deliberately empty

You asked for Firestore, and the SDK is wired in — but **there is no code
writing to it, and the rules deny everything**. That is the correct state
today, not an omission.

Products, stores, orders and points live in D1/Turso behind bizz.name.ng. That
server is the only writer, and the app reads it over HTTP. Mirroring that data
into Firestore would create a second copy that drifts, with security rules that
must be kept in sync by hand — the classic way to leak a catalogue.

When you have a collection that genuinely belongs client-side (a notification
inbox is the usual first one), add a rule for that path only. `firestore.rules`
contains a commented example of the shape.

---

## 8. Verify what I could not

The sandbox had no JDK, so **the Kotlin has never been compiled**. Build before
trusting it:

```bash
cd android && ./gradlew testDebugUnitTest assembleDebug
```

Then, with a real Firebase project:

1. Sign up with email/password → expect "verify your email" on the first
   attempt, then success after clicking the Firebase link.
2. Sign out, sign in with Google → same account, same points balance.
3. Sign in by magic link with that same address → **same account again**.
4. `curl -X POST https://bizz.name.ng/api/v1/mobile/auth/firebase \
   -H 'Content-Type: application/json' -d '{"idToken":"garbage"}'`
   → `401 FIREBASE_MALFORMED`.

Step 3 is the one that matters: it is the promise that existing accounts are
not orphaned.
