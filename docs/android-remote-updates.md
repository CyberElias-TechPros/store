# Updating the Android app without republishing

The question: can changes to the project flow to installed apps without
recompiling, resigning and re-uploading to Play?

Short answer: **what the app *shows* — yes. What the app *is* — no.** The line
between them is set by Google Play policy, not by what is technically possible,
and the technically-possible-but-forbidden version of this is the fastest way to
get an app removed.

---

## The rule that decides everything

**Galaxy Store App Distribution Guide, rule 1.1.8:** *"Apps must not initiate or
support automatic updates."* Rule 1.2.8 adds that apps offering a download from
inside the app are not allowed, and 3.2.2 forbids downloading another app by a
direct method. This is **stricter than Google Play**, not looser — so moving to
Galaxy Store does not widen what can be pushed remotely, it narrows it.

Worth knowing before planning around it: Galaxy Store enforces this at review,
with a pre-review of roughly one business day plus a device test of two to four,
and it reserves the right to suspend an app that later stops complying. There is
no equivalent of Play's staged-rollout safety net for a rule breach.

**Play policy (Device and Network Abuse), for reference:** an app may not update
itself by any means other than the Play Store. Downloading executable code — a DEX file, a
native library, a JS/WebView bundle that drives the UI, a Lua/DSL-interpreted
screen — and running it to change app behaviour is **prohibited**, with one
narrow exception: code that runs inside a **WebView**.

That exception is why "just ship the website in a WebView and update the site"
works and is compliant, and why "download a new UI bundle" does not.

There is a second rule that matters as much:

**Play policy:** changing the app's core functionality after review, in a way
that makes what Play reviewed different from what users get, is deceptive
behaviour. Even when it is compliant, a remote-config change big enough to turn
the app into something else is a policy risk.

So the honest map of what you can push without a new binary:

| What you want to change | Push without republishing? |
|---|---|
| Styles, spacing, colours, theme | Partly — theme tokens, if the binary reads them |
| Copy, labels, section headings | **Yes** (remote strings/JSON) |
| Announcements, banners, promos, Bizz Points campaigns | **Yes** |
| Category lists, featured products, home sections order | **Yes** — come from the API already |
| Toggles for features that already exist in the binary | **Yes** (remote flags) |
| Legal text (terms, privacy, rules) | **Yes** — and should already be |
| A whole new screen you just wrote in Compose | **No.** New UI = new binary. |
| New logic, new API calls, new permissions | **No.** |
| Self-updating the APK outside the store | **No — explicitly banned (1.1.8).** |

If you want genuinely new *screens* to appear without a release, the only
compliant route is to render them **server-side and show them in a WebView** —
and even that must not become a way to download code or replace the app —
which is exactly what your `product.$slug`, `store.$slug` and legal pages
already are. That is the honest version of "update pages without rebuilding":
build the page on the web, have the app open it.

---

## What is already built (implementation notes)

The recommended option is in the codebase, not just on this page:

- **Server:** `src/modules/config/mobile.ts` builds the document;
  `src/modules/config/routes.ts` serves it at `GET /api/v1/mobile/config` with
  `Cache-Control: public, max-age=300, stale-while-revalidate=3600`.
  `tests/unit/mobile-config.test.ts` covers the shape.
- **Client:** `data/config/MobileConfig.kt` (DTOs, every field defaulted, plus
  `RemoteDefaults` = the values baked into the APK), `data/config/RemoteConfigStore.kt`
  (disk cache via DataStore, background refresh, never blocks first paint),
  `navigation/RemoteRoute.kt` (closed vocabulary — a config can only pick a
  destination the app already has), `ui/components/AnnouncementBanner.kt`,
  `ui/components/UpdateRequired.kt`.
- **Wiring:** `BizzApplication.onCreate` starts the cache read + refresh;
  `BizzApp` reads the gate before rendering anything and shows the banner above
  the nav host.
- **Configuring it:** set `APP_ANNOUNCEMENT_TEXT` (and optionally
  `APP_ANNOUNCEMENT_ID`, `APP_ANNOUNCEMENT_ACTION_LABEL`,
  `APP_ANNOUNCEMENT_ACTION_ROUTE`) or `MIN_APP_VERSION_CODE` /
  `APP_STORE_URL` as plain vars in `wrangler.toml` or Vercel. Nothing is a
  secret — the document is public and carries no user data.
- **`versionCode` is no longer hard-coded:** `-PbizzVersionCode=42
  -PbizzVersionName=1.4.2`, and `BuildConfig.VERSION_CODE` is exposed for the
  gate. Previously it was a literal `1`, which would have failed the second
  Galaxy Store upload.

## What is hardcoded in the app today

Everything the user reads is in the binary:

- `res/values/strings.xml` — 70+ strings (labels, empty states, error copy,
  the sign-in flow).
- **81 `Text("…")` literals** across the screens, not even going through
  `strings.xml`. Changing any of that copy needs a release today.
- Terms/Privacy/Merchant-rules are *already* opened in the browser
  (`Links.open(context, "${baseUrl}/terms")`), which is the right pattern and
  needs no change.
- Content that does come from the server: products, stores, cities, categories,
  stats, prices, photos. `/api/v1/mobile/bootstrap` already returns brand,
  support email, categories, cities and stats — so **new products, stores and
  categories already appear with no update.** That is the big one and it is
  already solved.

---

## Three options, in the order I would do them

### Option A — Remote app config (recommended, ~half a day)

A single `GET /api/v1/mobile/config` returning JSON, cached on the device, plus
a `RemoteConfig` object in the app that the UI reads instead of literals.

```jsonc
{
  "version": 1,
  "announcement": { "enabled": true, "id": "dec-2026",
                    "text": "Points are doubled this week.",
                    "actionLabel": "See points", "actionRoute": "points" },
  "strings": { "dashboard_do_next": "What to do next",
               "state_empty_saved": "Nothing saved yet." },
  "theme": { "brandColor": "#0E6B4A", "cornerRadius": 20 },
  "flags": { "showPointsHub": true, "showReviews": false },
  "minSupportedVersionCode": 1,
  "updateUrl": "https://play.google.com/store/apps/details?id=ng.name.bizz"
}
```

**Why this is compliant:** it never downloads code. Every string it sets is a
*value* rendered by UI the binary already contains, every flag only switches on
something already compiled in, and an unknown key is ignored. Nothing it can do
is a capability the reviewed APK did not have.

**What it buys you, concretely:**
- Fix a typo or an awkward label in seconds, for everyone, without a release.
- Show an announcement or promo banner without shipping code.
- Kill-switch a feature that misbehaves (set its flag to `false`) instead of
  rushing a hotfix through review.
- Retune the brand colour and corner radius between releases.
- Force-update nudge for users on a version that no longer works with the API
  (`minSupportedVersionCode`) — you will need this eventually regardless.

**What it deliberately does not do:** new screens, new gestures, new logic. A
remote config that could add a screen would be a remote-code loader wearing a
different hat.

### Option B — Server-driven sections (the compliant middle)

If what you actually mean is "the home screen should be able to look different
next month", the answer is **server-driven UI within a fixed vocabulary**: the
server sends a list of *section types the binary already knows how to render*.

```jsonc
{ "sections": [
    { "type": "announcement", "text": "…" },
    { "type": "categoryStrip" },
    { "type": "productGrid", "title": "Trending in Lagos", "source": "city:lagos", "limit": 8 },
    { "type": "banner", "imageUrl": "…", "target": "store:ankara-house" }
] }
```

The app has `when (type) { "announcement" -> …, "categoryStrip" -> …,
"productGrid" -> … }` compiled in. Reordering, retitling, adding or removing
those sections is a server change. **Adding a section type the app does not know
is still a release** — that is the boundary, and it is the correct one.

This is how most marketplaces get a "living" home screen without shipping
remote code.

### Option C — WebView for new pages (only if B is not enough)

If you want a genuinely *new screen* live tomorrow, build the page on the web
(you already have the router, the styles and the data) and open it in a Custom
Tab or a WebView. `ProductDetailScreen` already has a "View on bizz.name.ng"
button, so the pattern is established.

Costs, honestly: WebViews feel foreign, they need their own offline and error
handling, they cannot use the native components, and a page that is 90% of the
app inside a WebView is both worse UX and a signal to Play reviewers that the
app is a wrapper around the website — which is its own review problem.

---

## What I would explicitly not do

- **Do not add a remote-code loader** (`DexClassLoader`, downloading a DEX/JAR,
  a bundle of JS that drives Compose, a JSON-driven screen interpreter). It works,
  it is common in grey-market apps, and it is grounds for removal — including
  removal of apps that did it *before* it was enforced.
- **Do not use an in-app-update SDK as a substitute.** Play's in-app updates
  (`app-update` library) is the sanctioned way to nudge people onto a new version
  — it still requires a Play release, it just makes uptake faster. Worth adding
  alongside Option A's `minSupportedVersionCode`.
- **Do not put a "needs new release" change behind a remote flag** hoping it
  slips through. If the reviewed binary cannot render it, the flag does nothing;
  if you make the binary render arbitrary things, you have remote code.

---

## Recommended sequence

1. **Option A now** — `/api/v1/mobile/config` + `RemoteConfig` + a cache. This is
   the highest value per hour and it also gives you the force-update nudge.
2. **Option B next**, when the home screen starts wanting to change monthly.
3. **In-app updates** (`app-update` library) so the releases you *do* ship get
   adopted, instead of users sitting on old versions.
4. Keep new screens as Play releases, or as web pages opened in a Custom Tab.

### Why "cache it on disk" matters here

A config fetched on every launch is a config that is missing when the network is
missing — this app already has an `OfflineBanner` because that is a normal state
in Nigeria. The cache must be: last-known-good on disk, refreshed in the
background, and *never* block first paint on a network call. A stale config is
fine; a blank screen is not.

### Why the version gate matters

`minSupportedVersionCode` plus a hard block on requests from older codes is the
only way to stop an old binary from calling an API you have since changed. Without
it, every server-side change is a risk to every user who never updated — and the
users who never update are the ones whose app is already oldest.
