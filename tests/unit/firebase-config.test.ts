import { describe, expect, it } from "vitest";
import { firebaseWebConfig } from "../../app/lib/firebase-client";

/**
 * `firebaseWebConfig` returning `null` is the worst failure mode in the app:
 * the page hides the Google button, and the Firebase mail sender is skipped, so
 * sign-in silently falls back to Resend. Nothing throws and nothing logs.
 *
 * The requirement used to include `appId`, which made this stricter than the
 * Firebase SDK it configures — there, appId only feeds a measurement header and
 * is guarded by an `if`. A missing value therefore switched off authentication
 * to avoid losing an analytics label.
 */
describe("firebaseWebConfig", () => {
  const base = { FIREBASE_WEB_API_KEY: "AIza-key", FIREBASE_WEB_PROJECT_ID: "bizz-name-ng" };

  it("works without appId, because the SDK does", () => {
    const config = firebaseWebConfig(base);
    expect(config).not.toBeNull();
    expect(config?.projectId).toBe("bizz-name-ng");
    expect(config?.appId).toBeUndefined();
  });

  it("derives the auth domain from the project id", () => {
    expect(firebaseWebConfig(base)?.authDomain).toBe("bizz-name-ng.firebaseapp.com");
  });

  it("still requires an api key", () => {
    expect(firebaseWebConfig({ FIREBASE_WEB_PROJECT_ID: "bizz-name-ng" })).toBeNull();
  });

  it("still requires a project id", () => {
    expect(firebaseWebConfig({ FIREBASE_WEB_API_KEY: "AIza-key" })).toBeNull();
  });

  it("uses the explicit server project if no web project was configured", () => {
    expect(
      firebaseWebConfig({
        FIREBASE_WEB_API_KEY: "public-web-key",
        FIREBASE_PROJECT_ID: "staging-project",
      }),
    ).toMatchObject({
      projectId: "staging-project",
      authDomain: "staging-project.firebaseapp.com",
    });
  });

  it("reads legacy public values when the new variables are blank", () => {
    expect(
      firebaseWebConfig({
        FIREBASE_WEB_API_KEY: " ",
        FIREBASE_WEB_PROJECT_ID: " ",
        VITE_FIREBASE_API_KEY: "legacy-web-key",
        VITE_FIREBASE_PROJECT_ID: "legacy-project",
      }),
    ).toMatchObject({ apiKey: "legacy-web-key", projectId: "legacy-project" });
  });

  it("does not use an unscoped or non-web API key for browser sign-in", () => {
    expect(
      firebaseWebConfig({
        FIREBASE_PROJECT_ID: "staging-project",
        FIREBASE_API_KEY: "not-web",
        STAGING_FIREBASE_WEB_API_KEY: "not-resolved-here",
      }),
    ).toBeNull();
  });

  it("carries appId through when it is set", () => {
    expect(firebaseWebConfig({ ...base, FIREBASE_WEB_APP_ID: "1:1:web:abc" })?.appId).toBe(
      "1:1:web:abc",
    );
  });

  it("trims whitespace, which dashboards add when pasting", () => {
    const config = firebaseWebConfig({
      FIREBASE_WEB_API_KEY: "  AIza-key  ",
      FIREBASE_WEB_PROJECT_ID: "\nbizz-name-ng\n",
    });
    expect(config?.apiKey).toBe("AIza-key");
    expect(config?.projectId).toBe("bizz-name-ng");
  });
});

/**
 * `authDomain` must be a domain **Firebase serves**. Pointing it at the app's
 * own host produces a request that looks legitimate —
 * `https://bizz.name.ng/__/auth/handler?...` — reaches our router, finds no such
 * route, and shows our own 404 inside Google's popup. Nothing says
 * "authDomain", which is why it is worth refusing rather than trusting.
 */
describe("firebaseWebConfig authDomain", () => {
  const base = { FIREBASE_WEB_API_KEY: "AIza-key", FIREBASE_WEB_PROJECT_ID: "bizz-name-ng" };

  it("falls back to the project domain when pointed at the site itself", () => {
    const config = firebaseWebConfig({ ...base, FIREBASE_WEB_AUTH_DOMAIN: "bizz.name.ng" });
    expect(config?.authDomain).toBe("bizz-name-ng.firebaseapp.com");
  });

  it("refuses a vercel.app preview host", () => {
    const config = firebaseWebConfig({
      ...base,
      FIREBASE_WEB_AUTH_DOMAIN: "store-git-main.vercel.app",
    });
    expect(config?.authDomain).toBe("bizz-name-ng.firebaseapp.com");
  });

  it("refuses localhost", () => {
    expect(firebaseWebConfig({ ...base, FIREBASE_WEB_AUTH_DOMAIN: "localhost" })?.authDomain).toBe(
      "bizz-name-ng.firebaseapp.com",
    );
  });

  it("keeps a real Firebase auth domain", () => {
    expect(
      firebaseWebConfig({ ...base, FIREBASE_WEB_AUTH_DOMAIN: "bizz-name-ng.firebaseapp.com" })
        ?.authDomain,
    ).toBe("bizz-name-ng.firebaseapp.com");
  });

  it("keeps a custom domain attached in Firebase Hosting", () => {
    expect(
      firebaseWebConfig({ ...base, FIREBASE_WEB_AUTH_DOMAIN: "auth.bizz.name.ng" })?.authDomain,
    ).toBe("auth.bizz.name.ng");
  });
});
