import { readFileSync } from "node:fs";
import { runtimeSettings } from "../../server/runtime-settings";
import { describe, expect, it } from "vitest";

/**
 * `server/env.ts` builds the Vercel deployment's `env` object by hand — it is an
 * allowlist, not a spread of `process.env`. A variable set in the Vercel
 * dashboard is therefore invisible to the app until it is named in that file,
 * and the failure is silent: the endpoint returns 200 with defaults.
 *
 * That is exactly the kind of bug nobody notices, so it is pinned here: every
 * `c.env.*` the mobile config route reads must be forwarded by the shim.
 */
const CONFIG_VARS = [
  "MIN_APP_VERSION_CODE",
  "APP_ANNOUNCEMENT_TEXT",
  "APP_ANNOUNCEMENT_ID",
  "APP_ANNOUNCEMENT_ACTION_LABEL",
  "APP_ANNOUNCEMENT_ACTION_ROUTE",
  "APP_STORE_URL",
  // Read by the config route too (it decides the support address the app
  // shows), so it belongs in the same guard even though it predates this
  // feature.
  "SUPPORT_EMAIL",
] as const;

describe("server/env.ts forwards the mobile config vars", () => {
  const shim = readFileSync("server/env.ts", "utf8");

  it.each(CONFIG_VARS)("forwards %s from process.env", (name) => {
    expect(shim).toContain(`${name}: secret("${name}")`);
  });

  it("names every var the config route actually reads", () => {
    // If the route starts reading a new env var and this list is not updated,
    // that var silently becomes a no-op on Vercel. Keep them in step.
    const route = readFileSync("src/modules/config/routes.ts", "utf8");
    const read = [...route.matchAll(/c\.env\.([A-Z0-9_]+)/g)].map((m) => m[1]);
    const unique = [...new Set(read)];
    expect(unique.sort()).toEqual([...CONFIG_VARS].sort());
  });
});

/**
 * The monetization routes take money. `PAYSTACK_SECRET_KEY` must be forwarded by
 * the shim, or a payment initialises at Paystack and the webhook answers 503
 * "Not configured" — the customer is charged and nothing is credited. That is
 * the worst failure this app can have, so it is pinned separately from the
 * config vars above.
 */
describe("server/env.ts forwards the payment key", () => {
  it("forwards the production key and only an explicitly staged test key in previews", () => {
    const shim = readFileSync("server/env.ts", "utf8");
    expect(shim).toContain("PAYSTACK_SECRET_KEY: settings.paymentKey");
    const credentials = {
      TURSO_DATABASE_URL: "libsql://prod.invalid",
      TURSO_AUTH_TOKEN: "fixture",
      PAYSTACK_SECRET_KEY: "sk_live_fixture",
    };
    expect(runtimeSettings({ ...credentials, VERCEL_ENV: "production" }).paymentKey).toBe(
      "sk_live_fixture",
    );
    expect(runtimeSettings({ ...credentials, VERCEL_ENV: "preview" }).paymentKey).toBeUndefined();
    expect(
      runtimeSettings({
        ...credentials,
        VERCEL_ENV: "preview",
        STAGING_PAYSTACK_SECRET_KEY: "sk_live_fixture",
      }).paymentKey,
    ).toBeUndefined();
    expect(
      runtimeSettings({
        ...credentials,
        VERCEL_ENV: "preview",
        STAGING_PAYSTACK_SECRET_KEY: "sk_test_fixture",
      }).paymentKey,
    ).toBe("sk_test_fixture");
  });

  it("reads the key through the typed env, not an index-signature cast", () => {
    // `c.env as unknown as Record<…>` defeats the `Env` typing and hides a
    // missing field from the compiler. The routes should reach the key the way
    // every other module does.
    const route = readFileSync("src/modules/monetization/routes.ts", "utf8");
    expect(route).not.toContain("as unknown as Record<string, string | undefined>");
    expect(route).toContain("PAYSTACK_SECRET_KEY");
  });
});
