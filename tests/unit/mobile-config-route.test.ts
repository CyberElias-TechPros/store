import { describe, expect, it } from "vitest";
import { mobileConfigRoutes } from "~/modules/config/routes";
import type { MobileConfig } from "~/modules/config/mobile";

/** The envelope the route actually returns. */
type Envelope = { success: boolean; data: MobileConfig };

async function getConfig(env: Record<string, string> = {}): Promise<Envelope> {
  const res = await mobileConfigRoutes.request("/", {}, env as never);
  return (await res.json()) as Envelope;
}

describe("GET /config", () => {
  it("serves the document with the right cache headers", async () => {
    const res = await mobileConfigRoutes.request("/", {}, {} as never);
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toContain("max-age=300");
    const body = (await res.json()) as Envelope;
    expect(body.success).toBe(true);
    expect(body.data.version).toBe(1);
    expect(body.data.announcement).toBeNull();
    expect(body.data.minSupportedVersionCode).toBe(0);
  });

  it("reads the announcement and gate from env", async () => {
    const env = {
      APP_ANNOUNCEMENT_TEXT: " Points are doubled ",
      APP_ANNOUNCEMENT_ID: "dec-2026",
      APP_ANNOUNCEMENT_ACTION_LABEL: "See points",
      APP_ANNOUNCEMENT_ACTION_ROUTE: "points",
      MIN_APP_VERSION_CODE: "3",
      APP_STORE_URL: "https://galaxy.store/bizz",
    };
    const body = await getConfig(env);
    // Non-null asserted rather than optional-chained: an announcement was
    // configured, so a null here is the failure this test exists to catch.
    const announcement = body.data.announcement!;
    expect(announcement.text).toBe("Points are doubled");
    expect(announcement.id).toBe("dec-2026");
    expect(announcement.actionRoute).toBe("points");
    expect(body.data.minSupportedVersionCode).toBe(3);
    expect(body.data.appStoreUrl).toBe("https://galaxy.store/bizz");
  });

  it("survives a non-numeric gate instead of sending NaN", async () => {
    const body = await getConfig({ MIN_APP_VERSION_CODE: "v2" });
    expect(body.data.minSupportedVersionCode).toBe(0);
  });
});
