import { Hono } from "hono";
import { BRAND_DOMAIN, BRAND_NAME, SUPPORT_EMAIL } from "~/lib/brand";
import { mobileConfig } from "~/modules/config/mobile";

/**
 * Remote configuration for the Android app, mounted at `/api/v1/mobile/config`.
 *
 * ## What this is, and what it deliberately is not
 *
 * The app renders from code compiled into the APK. Nothing here can add a
 * screen, a gesture or a request the binary does not already contain — this
 * endpoint supplies **values** (copy, a banner, feature toggles, brand tokens,
 * a force-update gate) that UI already in the APK consumes. That is the whole
 * point: it is a settings document, not a delivery mechanism for behaviour.
 *
 * That distinction is not stylistic. Galaxy Store's App Distribution Guide
 * forbids apps that "initiate or support automatic updates" (1.1.8) and apps
 * that download another app from inside the app (1.2.8, 3.2.2), and Android's
 * own guidance treats loading code that was not in the installed APK as
 * dynamic code loading — a code-injection path. A settings document is none of
 * those things; a downloaded UI bundle would be all of them.
 *
 * ## Contract rules the app relies on
 *
 * - **Unknown keys are ignored.** The app's JSON decoder sets
 *   `ignoreUnknownKeys = true`, so a server that adds a field cannot crash an
 *   older installed build.
 * - **Missing keys leave the baked-in default.** Every field is optional.
 *   `RemoteConfig` in the app starts from the values it shipped with and only
 *   overwrites what arrives, so a new install with no network still has copy.
 * - **The app never blocks on this.** It renders immediately from cache and
 *   refreshes in the background. See `RemoteConfigStore`.
 *
 * Public and cacheable: it carries no user data, and a stale copy is harmless
 * by design.
 */

/**
 * Cache for one hour; the app also caches on disk, so this is only about
 * how fast a change reaches a device that is already online.
 *
 * `stale-while-revalidate` lets an edge keep serving the old document while it
 * fetches a new one, which is exactly the trade-off we want for copy changes.
 */
const CACHE_CONTROL = "public, max-age=300, stale-while-revalidate=3600";

export const mobileConfigRoutes = new Hono<{ Bindings: CloudflareEnvironment }>().get("/", (c) => {
  const config = mobileConfig({
    brandName: BRAND_NAME,
    brandDomain: BRAND_DOMAIN,
    supportEmail: c.env.SUPPORT_EMAIL ?? SUPPORT_EMAIL,
    // Read at request time so a deploy with new vars needs no code change.
    minSupportedVersionCode: Number(c.env.MIN_APP_VERSION_CODE ?? "0") || 0,
    announcement: c.env.APP_ANNOUNCEMENT_TEXT
      ? {
          id: c.env.APP_ANNOUNCEMENT_ID ?? "announcement",
          text: c.env.APP_ANNOUNCEMENT_TEXT,
          actionLabel: c.env.APP_ANNOUNCEMENT_ACTION_LABEL ?? null,
          actionRoute: c.env.APP_ANNOUNCEMENT_ACTION_ROUTE ?? null,
        }
      : null,
    appStoreUrl: c.env.APP_STORE_URL ?? null,
  });

  return new Response(JSON.stringify({ success: true, data: config }), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": CACHE_CONTROL,
    },
  });
});
