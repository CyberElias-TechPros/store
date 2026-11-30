import { describe, expect, it } from "vitest";
import {
  clearSessionCookie,
  parseSessionCookie,
  serializeSessionCookie,
} from "~/modules/auth/session";

describe("session cookie", () => {
  it("round-trips the token", () => {
    const header = serializeSessionCookie("abc.def-ghi_123", { secure: false });
    expect(parseSessionCookie(header)).toBe("abc.def-ghi_123");
  });

  it("marks HttpOnly, SameSite=Lax, Path=/", () => {
    const header = serializeSessionCookie("t", { secure: false });
    expect(header).toContain("HttpOnly");
    expect(header).toContain("SameSite=Lax");
    expect(header).toContain("Path=/");
    expect(header).not.toContain("Secure");
  });

  it("adds Secure only over https", () => {
    expect(serializeSessionCookie("t", { secure: true })).toContain("Secure");
    expect(serializeSessionCookie("t", { secure: false })).not.toContain("Secure");
  });

  it("clears with Max-Age=0", () => {
    expect(clearSessionCookie({ secure: false })).toContain("Max-Age=0");
  });

  it("ignores unrelated cookies and missing headers", () => {
    expect(parseSessionCookie(null)).toBeNull();
    expect(parseSessionCookie("other=1; foo=bar")).toBeNull();
    expect(parseSessionCookie("store_session=; other=1")).toBeNull();
  });

  it("parses when other cookies surround it", () => {
    const header = `a=1; ${serializeSessionCookie("tok", { secure: false })}; b=2`;
    expect(parseSessionCookie(header)).toBe("tok");
  });
});
