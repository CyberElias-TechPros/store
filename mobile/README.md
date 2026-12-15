# Bizz for Android — Expo

The Android app, as a React Native / Expo project. Same API, same marketplace,
same rules as the website; one codebase in TypeScript instead of Kotlin.

```bash
cd mobile
npm ci --legacy-peer-deps   # Expo Router's web peers conflict with React 19.3.0
npm run start            # Expo dev server, scan the QR with Expo Go
npm run typecheck        # tsc --noEmit
npm run export           # production Android bundle (Metro + Hermes)
npm run prebuild:android # generate the native project for a store build
```

`EXPO_PUBLIC_API_URL` overrides the API origin (default `https://bizz.name.ng`).
Point it at a preview deployment to try a change end to end.

## What it talks to

Everything is the mobile module on the server — `src/modules/mobile/*`, with
`serialize.ts` as the single author of every shape:

| Screen | Endpoint |
| --- | --- |
| Home | `GET /api/v1/mobile/bootstrap`, `GET /api/v1/mobile/products` |
| Search | `GET /api/v1/mobile/products` (same parser and FTS5 index as the web) |
| Listing | `GET /api/v1/mobile/products/:slug`, `POST …/:id/view` |
| Shop | `GET /api/v1/mobile/stores/:slug` |
| Sign-in | `POST /api/v1/mobile/auth/magic-link`, `POST …/auth/exchange` |
| Account | `GET /api/v1/mobile/auth/me` |
| Selling | `GET /api/v1/products/mine`, `POST …/:id/seo-draft`, `PATCH …/:id` |

Two contract rules the app depends on, both enforced by the server's own tests:

- **The server decides, the client renders.** `priceLabel`, `availabilityLabel`,
  `ctaLabel` and the tracked WhatsApp URL arrive ready to display. Re-formatting
  money here is how an app starts disagreeing with the page it links to.
- **Stale writes are refused.** A draft response carries
  `generatedFor.updatedAt`; the apply sends it back as `expectedUpdatedAt`, and a
  listing edited elsewhere in between answers `409 STALE_PRODUCT`. The screen
  explains that instead of silently reverting someone's newer edit.

## Sign-in, and why there is no password

The seller types their email; the server mails
`https://bizz.name.ng/verify/app?token=…`. Android opens that URL **in this app**
through the App Link filter in `app.json`, `app/verify/app.tsx` exchanges the
token once, and the session token goes to **SecureStore** (Keychain / Encrypted
SharedPreferences) — never AsyncStorage. Single-use token, no stored password, no
Firebase dependency.

## What is ported, and what is not

Ported: browse, search and filters, listing detail with variants and the tracked
WhatsApp handoff, shop pages, saved listings (device-local), sign-in, account and
data-export links, the seller's listing list, "next moves", and the AI draft with
the stale-edit guard.

Not yet ported — still only in the Kotlin app, and each is a real piece of work
rather than a checkbox:

| Missing | Why it is not a one-liner |
| --- | --- |
| New listing + photo upload | Needs an image pipeline (resize, EXIF strip), multipart to `/api/v1/media/product-images`, and a form long enough to deserve a tablet |
| Push notifications (FCM) | Expo Notifications + a token registered at `/api/v1/mobile/fcm/register`; the server side already exists |
| Home-screen widget | Genuinely native — a `react-native-widget-extension` style package or a small native module; Expo cannot express it in JS |
| Biometric app lock | `expo-local-authentication` plus a policy decision about when to re-prompt |
| Ads and in-app review | Store policy surfaces; both are optional revenue/quality features, neither is core |
| Report form | The web sheet and `POST /api/v1/mobile/reports` exist; this is a screen, not a contract |

## Build and release

- `expo prebuild --platform android` generates `android/` from `app.json`; that
  directory is **not** committed here (see `.gitignore`) — it is a build artifact.
- `versionCode`/`version` live in `app.json` and must be bumped for every store
  upload; Galaxy Store rejects a binary that is not higher than the published one.
- `applicationId` is `ng.name.bizz`, identical to the Kotlin app, so an Expo build
  is an **upgrade** of the installed app — same App Links, same data directory.
  That also means both apps cannot be installed side by side under one package
  name; use a `.play` application id for a staged rollout (the Kotlin project did
  the same for its Play build).
- `.github/workflows/mobile.yml` typechecks and bundles every change to this
  directory. A signed release stays a manual, deliberate step.

## Relationship to `android/`

The Kotlin/Compose app in `android/` still builds and still ships. This project
replaces it incrementally: the buyer journey and the seller's draft flow are here,
and the native-only features (widget, push, biometrics) are listed above so nobody
has to guess what "parity" means. Delete `android/` once a signed Expo release is
live and the store listing points at it — not before, because an empty space in the
store is worse than a second codebase.
