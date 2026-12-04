/**
 * The remote-config document the Android app reads at `/api/v1/mobile/config`.
 *
 * Kept as a pure function of its inputs so it is testable without an HTTP
 * request and so the shape lives in one place. The app's mirror of this is
 * `RemoteConfig` / `MobileConfigDto` in `android/.../data/config/`.
 *
 * **Every field is optional on the client.** Adding one is a server change;
 * removing one is a server change; *renaming* one is a release, because an
 * older installed APK will keep looking for the old name and silently fall back
 * to its baked-in default. Rename by adding the new key, shipping an app that
 * reads both, then dropping the old one a release later.
 */

/** A banner the app shows above the feed. Dismissal is keyed by `id`. */
export type Announcement = {
  /** Stable across edits, so "dismissed" survives a copy change. Change it to re-show. */
  id: string;
  text: string;
  /** Optional call to action. Without a route it renders as plain text. */
  actionLabel?: string | null;
  /**
   * Where the action goes. Only values the app already knows are honoured
   * (`points`, `search`, `saved`, `account`, `open-store:<slug>`); an unknown
   * value is ignored and the label is not shown. This is a closed vocabulary by
   * design — an open one would be a way to make the binary do things it was not
   * reviewed for.
   */
  actionRoute?: string | null;
};

export type MobileConfig = {
  /** Bumped by hand when the shape changes in a way the app should notice. */
  version: number;
  brand: { name: string; domain: string };
  supportEmail: string;
  /**
   * Below this, the app must refuse to talk to the API and send the user to
   * `appStoreUrl`. **0 means no minimum**, which is the safe default: a wrong
   * non-zero value locks out every installed user.
   */
  minSupportedVersionCode: number;
  /** Null when there is nothing to announce — the app checks this first. */
  announcement: Announcement | null;
  /**
   * Where "update the app" points. Galaxy Store deep link; Play link also
   * works if the app is ever listed there.
   */
  appStoreUrl: string | null;
};

export type MobileConfigInput = {
  brandName: string;
  brandDomain: string;
  supportEmail: string;
  minSupportedVersionCode?: number;
  announcement?: {
    id: string;
    text: string;
    actionLabel?: string | null;
    actionRoute?: string | null;
  } | null;
  appStoreUrl?: string | null;
};

/**
 * Route prefixes the app can navigate to from a config-driven banner.
 *
 * Kept here rather than in the app so the server can validate before sending:
 * a banner whose action does nothing is a bug the user sees and the server
 * could have caught.
 */
const KNOWN_ROUTES = ["points", "search", "saved", "account"] as const;

/** Prefixes that carry an argument, e.g. `open-store:ankara-house`. */
const KNOWN_ROUTE_PREFIXES = ["open-store:"] as const;

export function isKnownRoute(route: string | null | undefined): boolean {
  if (!route) return false;
  // Exact match for the fixed routes: `"pointsextra".startsWith("points")` is
  // true, and a prefix match would let any string that merely begins with a
  // known name through.
  if ((KNOWN_ROUTES as readonly string[]).includes(route)) return true;
  return KNOWN_ROUTE_PREFIXES.some(
    (prefix) => route.startsWith(prefix) && route.length > prefix.length,
  );
}

/**
 * Blank strings are treated as absent. A config with `text: ""` would render an
 * empty banner, and an empty announcement is exactly what a half-filled admin
 * form produces.
 */
function clean(value: string | null | undefined): string | null {
  if (value == null) return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

export function mobileConfig(input: MobileConfigInput): MobileConfig {
  const text = clean(input.announcement?.text);
  const actionLabel = clean(input.announcement?.actionLabel);
  const route = clean(input.announcement?.actionRoute);

  // An announcement needs text. A call to action needs a label *and* a route
  // the app can honour; otherwise the label is dropped and the banner is text.
  const announcement =
    text === null
      ? null
      : {
          id: clean(input.announcement?.id) ?? "announcement",
          text,
          actionLabel: actionLabel !== null && isKnownRoute(route) ? actionLabel : null,
          actionRoute: actionLabel !== null && isKnownRoute(route) ? route : null,
        };

  // Clamp rather than trust: a negative or NaN value would compare as "no
  // minimum" in the app and silently disable the gate.
  const rawMin = input.minSupportedVersionCode ?? 0;
  const minSupportedVersionCode = Number.isFinite(rawMin) && rawMin > 0 ? Math.floor(rawMin) : 0;

  return {
    version: 1,
    brand: { name: input.brandName, domain: input.brandDomain },
    supportEmail: input.supportEmail,
    minSupportedVersionCode,
    announcement,
    appStoreUrl: clean(input.appStoreUrl),
  };
}
