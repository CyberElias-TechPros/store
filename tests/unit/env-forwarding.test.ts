import { readFileSync } from "node:fs";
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
