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
