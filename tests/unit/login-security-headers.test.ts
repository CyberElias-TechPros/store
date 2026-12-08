import { describe, expect, it } from "vitest";
import { withSecurityHeaders } from "~/modules/security/apply-headers";

const html = { "Content-Type": "text/html; charset=utf-8" };
const openerPolicy = (path: string, init: ResponseInit = { headers: html }) =>
  withSecurityHeaders(new Response(null, init), new URL(path, "https://bizz.name.ng"), true)
    .headers;

describe("Google login document security headers", () => {
  it.each(["/login", "/login/?deleted=1", "/login?ref=CODE"])(
    "allows the Google popup to retain its opener on %s",
    (path) => {
      const headers = openerPolicy(path);
      expect(headers.get("Cross-Origin-Opener-Policy")).toBe("same-origin-allow-popups");
      expect(headers.get("Cross-Origin-Resource-Policy")).toBe("same-origin");
      expect(headers.get("Content-Security-Policy")).toContain("frame-ancestors 'none'");
    },
  );

  it.each(["/", "/dashboard", "/login.data", "/login/anything"])(
    "keeps the stricter policy on %s",
    (path) => {
      expect(openerPolicy(path).get("Cross-Origin-Opener-Policy")).toBe("same-origin");
    },
  );

  it("keeps the stricter policy on login redirects, errors and non-HTML responses", () => {
    for (const init of [
      { status: 302, headers: html },
      { status: 500, headers: html },
      { headers: { "Content-Type": "application/json" } },
    ]) {
      expect(openerPolicy("/login", init).get("Cross-Origin-Opener-Policy")).toBe("same-origin");
    }
  });
});

describe("Arena's development iframe", () => {
  it("allows the Arena parent but does not change the login popup or script policy", () => {
    const url = new URL("https://5173-test-sandbox.e2b.app/login");
    const headers = withSecurityHeaders(new Response(null, { headers: html }), url, false, {
      allowArenaPreview: true,
    }).headers;
    expect(headers.get("Content-Security-Policy")).toContain(
      "frame-ancestors 'self' https://arena.ai https://*.arena.ai",
    );
    expect(headers.get("Content-Security-Policy")).toContain("object-src 'none'");
    expect(headers.has("X-Frame-Options")).toBe(false);
    expect(headers.get("Cross-Origin-Opener-Policy")).toBe("same-origin-allow-popups");
  });

  it.each([
    ["https://5173-test-sandbox.e2b.app/", true, true],
    ["https://5173-test-sandbox.e2b.app/", false, false],
    ["https://bizz.name.ng/", false, true],
    ["https://5173-test-sandbox.e2b.app.example.com/", false, true],
    ["https://branch-preview.vercel.app/", false, true],
  ] as const)(
    "keeps anti-framing protections on %s (production=%s, dev opt-in=%s)",
    (address, production, allowArenaPreview) => {
      const headers = withSecurityHeaders(
        new Response(null, { headers: html }),
        new URL(address),
        production,
        {
          allowArenaPreview,
        },
      ).headers;
      expect(headers.get("Content-Security-Policy")).toContain("frame-ancestors 'none'");
      expect(headers.get("X-Frame-Options")).toBe("DENY");
    },
  );
});
