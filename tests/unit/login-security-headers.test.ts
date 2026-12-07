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
