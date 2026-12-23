import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { compressed, dailyJobDay, mediaRedirect, staticHeaders } from "../../server/node-http";
import { runtimeSettings } from "../../server/runtime-settings";

const live = {
  RENDER: "true",
  IS_PULL_REQUEST: "false",
  TURSO_DATABASE_URL: "libsql://live.invalid",
  TURSO_AUTH_TOKEN: "fixture",
};

describe("on Render", () => {
  it("treats the service as production and refuses to run without the database", () => {
    expect(runtimeSettings(live)).toMatchObject({
      production: true,
      databaseUrl: live.TURSO_DATABASE_URL,
    });
    expect(() => runtimeSettings({ RENDER: "true" })).toThrow(/database/i);
  });

  it("keeps live credentials out of a pull-request preview", () => {
    const preview = runtimeSettings({ ...live, IS_PULL_REQUEST: "true" });
    expect(preview.production).toBe(false);
    expect(preview.databaseUrl).toBeUndefined();
  });
});

describe("the Node server", () => {
  it("compresses text for clients that accept it, and leaves photos alone", async () => {
    const html = "<p>hello</p>".repeat(200);
    const page = () => new Response(html, { headers: { "Content-Type": "text/html" } });
    const accepts = new Request("https://x/", { headers: { "Accept-Encoding": "br, gzip" } });

    const small = compressed(accepts, page());
    expect(small.headers.get("Content-Encoding")).toBe("gzip");
    const bytes = Buffer.from(await small.arrayBuffer());
    expect(bytes.length).toBeLessThan(html.length / 5);
    expect(gunzipSync(bytes).toString()).toBe(html);

    const plain = compressed(new Request("https://x/"), page());
    expect(plain.headers.get("Content-Encoding")).toBeNull();
    expect(plain.headers.get("Vary")).toBe("Accept-Encoding");
    expect(await plain.text()).toBe(html);

    const photo = new Response("jpeg", { headers: { "Content-Type": "image/jpeg" } });
    expect(compressed(accepts, photo)).toBe(photo);
  });

  it("keeps both cookies of a compressed response", () => {
    const headers = new Headers({ "Content-Type": "text/html" });
    headers.append("Set-Cookie", "a=1");
    headers.append("Set-Cookie", "b=2");
    const request = new Request("https://x/", { headers: { "Accept-Encoding": "gzip" } });
    const response = compressed(request, new Response("hi", { headers }));
    expect(response.headers.getSetCookie()).toEqual(["a=1", "b=2"]);
  });

  it("sends photos to the media host, on the live domain only", () => {
    const at = (url: string) => mediaRedirect(new URL(url))?.headers.get("Location");
    expect(at("https://bizz.name.ng/media/products/a.webp?w=1")).toBe(
      "https://media.bizz.name.ng/products/a.webp?w=1",
    );
    expect(at("https://bizz.name.ng/media/other/a.webp")).toBeUndefined();
    expect(at("https://bizz.onrender.com/media/products/a.webp")).toBeUndefined();
  });

  it("lets only hashed files be kept forever", () => {
    expect(staticHeaders("/assets/a-1b2c.js", ".js")["Cache-Control"]).toContain("immutable");
    expect(staticHeaders("/favicon.ico", ".ico")["Cache-Control"]).not.toContain("immutable");
  });

  it("starts a new job day at 00:17 UTC", () => {
    expect(dailyJobDay(new Date("2026-12-23T00:16:59Z"))).toBe("2026-12-22");
    expect(dailyJobDay(new Date("2026-12-23T00:17:00Z"))).toBe("2026-12-23");
  });
});
