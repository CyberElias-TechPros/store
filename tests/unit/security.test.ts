import { describe, expect, it } from "vitest";
import {
  contentSecurityPolicy,
  immutableAssetCacheControl,
  publicHtmlCacheControl,
  securityHeaders,
  TURNSTILE_ORIGIN,
} from "~/modules/security/headers";
import {
  checkIpLimit,
  checkLimit,
  clientIp,
  isPublicIp,
  LIMITS,
  prune,
  resetLimits,
  takeToken,
} from "~/modules/security/rate-limit";

const HOUR = 60 * 60 * 1000;

describe("Content-Security-Policy", () => {
  const csp = contentSecurityPolicy();

  it("refuses to be framed and refuses plugins", () => {
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'self'");
  });

  /**
   * Every assertion below corresponds to a console error that reached
   * production, because the directive was missing and the failure is only
   * visible in a browser:
   *
   *   "Loading the script 'https://apis.google.com/js/api.js' violates the
   *    following Content Security Policy directive: script-src ..."
   *
   * A CSP needs a test per origin for the same reason a route needs one per
   * method: nothing else exercises it. The build is clean either way.
   */
  it("allows public R2 images after the media redirect", () => {
    const imgSrc = csp.split("; ").find((d) => d.startsWith("img-src")) ?? "";
    expect(imgSrc).toContain("https://media.bizz.name.ng");
  });

  it("lets Google sign-in load its script and open its popup", () => {
    expect(csp).toContain("apis.google.com");
    expect(csp).toContain("accounts.google.com");
  });

  it("lets the Firebase SDK talk to identity toolkit and the auth domain", () => {
    expect(csp).toContain("https://*.googleapis.com");
    expect(csp).toContain("https://*.firebaseapp.com");
    // The sign-in popup is served from the auth domain, so frame-src needs it.
    const frameSrc = csp.split("; ").find((d) => d.startsWith("frame-src")) ?? "";
    expect(frameSrc).toContain("accounts.google.com");
  });

  it("allows the auth-domain frame that signInWithRedirect needs", () => {
    // The popup path talks to accounts.google.com; the redirect path bounces
    // through <project>.firebaseapp.com/__/auth/handler in a frame. Without
    // this the redirect flow fails with a CSP violation and no explanation.
    const frameSrc = csp.split("; ").find((d) => d.startsWith("frame-src")) ?? "";
    expect(frameSrc).toContain("firebaseapp.com");
  });

  it("still refuses to be framed by anyone else", () => {
    expect(csp).toContain("frame-ancestors 'none'");
  });

  it("does not reach for 'unsafe-eval' to make any of this work", () => {
    // `wasm-unsafe-eval` is for the HEIC decoder; the broad directive would
    // hand the whole page an eval surface for a convenience.
    expect(csp).not.toContain("'unsafe-eval'");
  });

  it("keeps the bot check allow-listed", () => {
    const scriptSrc = csp.split("; ").find((d) => d.startsWith("script-src")) ?? "";
    expect(scriptSrc).toContain(TURNSTILE_ORIGIN);
  });

  it("allows only our own scripts, plus Turnstile so the bot check can be switched on later", () => {
    expect(csp).toContain("script-src");
    expect(csp).toContain(TURNSTILE_ORIGIN);
    expect(csp).toContain("connect-src 'self'");
    expect(csp).toContain("form-action 'self'");
  });

  it("permits WebAssembly for the HEIC fallback, but not eval", () => {
    // wasm-unsafe-eval compiles the bundled libheif decoder and nothing else:
    // a vendor's iPhone photo must not be refused because of the CSP.
    expect(csp).toContain("'wasm-unsafe-eval'");
    expect(csp).not.toContain("'unsafe-eval'");
    expect(csp).not.toContain("wasm-eval");
  });

  it("documents the one real gap: inline styles, forced by Emotion/MUI", () => {
    // If this ever fails because the gap was closed, delete the assertion and
    // the comment in headers.ts — that is an improvement, not a regression.
    expect(csp).toContain("style-src 'self' 'unsafe-inline'");
  });
});

describe("securityHeaders", () => {
  it("always sends the headers that have no downside", () => {
    const h = securityHeaders();
    expect(h["X-Content-Type-Options"]).toBe("nosniff");
    expect(h["X-Frame-Options"]).toBe("DENY");
    expect(h["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
    expect(h["Permissions-Policy"]).toContain("camera=()");
  });

  it("sends HSTS and upgrade-insecure-requests only over TLS", () => {
    // Over http:// an HSTS header is ignored by browsers, and
    // upgrade-insecure-requests would rewrite every dev-server request to a
    // port nothing is listening on.
    expect(securityHeaders({ isHttps: false })["Strict-Transport-Security"]).toBeUndefined();
    expect(securityHeaders({ isHttps: false })["Content-Security-Policy"]).not.toContain(
      "upgrade-insecure-requests",
    );

    const tls = securityHeaders({ isHttps: true });
    expect(tls["Strict-Transport-Security"]).toContain("max-age=31536000");
    // No `preload`: that list is effectively irreversible and there is no domain yet.
    expect(tls["Strict-Transport-Security"]).not.toContain("preload");
    expect(tls["Content-Security-Policy"]).toContain("upgrade-insecure-requests");
  });
});

describe("cache policy", () => {
  it("gives no lifetime to caches that cannot be purged, so hiding a listing is instant", () => {
    // The M5 acceptance criterion is that a hidden product disappears from
    // public routes. Any s-maxage here is a window where it does not. Vercel's
    // CDN is purged on the write instead: tests/unit/public-cache.test.ts.
    expect(publicHtmlCacheControl()).not.toContain("s-maxage");
    expect(publicHtmlCacheControl()).toContain("no-cache");
  });

  it("caches content-addressed images forever", () => {
    expect(immutableAssetCacheControl()).toBe("public, max-age=31536000, immutable");
  });
});

describe("takeToken", () => {
  const rule = { limit: 3, windowMs: 60_000 };

  it("allows up to the limit, then refuses with a retry-after", () => {
    const buckets = new Map();
    const t0 = 1_000_000;
    expect(takeToken(buckets, "k", rule, t0)).toMatchObject({ ok: true, remaining: 2 });
    expect(takeToken(buckets, "k", rule, t0 + 1)).toMatchObject({ ok: true, remaining: 1 });
    expect(takeToken(buckets, "k", rule, t0 + 2)).toMatchObject({ ok: true, remaining: 0 });

    const blocked = takeToken(buckets, "k", rule, t0 + 3);
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) {
      expect(blocked.retryAfter).toBe(60);
      expect(blocked.retryAfter).toBeGreaterThan(0);
    }
  });

  it("opens a fresh window after the old one expires", () => {
    const buckets = new Map();
    const t0 = 1_000_000;
    for (let i = 0; i < 3; i++) takeToken(buckets, "k", rule, t0 + i);
    expect(takeToken(buckets, "k", rule, t0 + rule.windowMs).ok).toBe(true);
  });

  it("keeps keys isolated, so one noisy client cannot lock out another", () => {
    const buckets = new Map();
    for (let i = 0; i < 3; i++) takeToken(buckets, "noisy", rule, i);
    expect(takeToken(buckets, "noisy", rule, 10).ok).toBe(false);
    expect(takeToken(buckets, "quiet", rule, 10).ok).toBe(true);
  });

  it("prunes expired buckets so a spray of keys cannot grow the map forever", () => {
    const buckets = new Map();
    for (let i = 0; i < 100; i++) takeToken(buckets, `ip-${i}`, rule, 0);
    expect(buckets.size).toBe(100);
    expect(prune(buckets, rule.windowMs + 1)).toBe(100);
    expect(buckets.size).toBe(0);
  });
});

describe("limit policy", () => {
  it("pins the numbers, because they are a product decision rather than a detail", () => {
    // Mail-bombing one address is the abuse that actually harms a person, so the
    // per-email limit is the tightest in the app.
    expect(LIMITS.magicLinkPerEmail).toEqual({ limit: 3, windowMs: HOUR });
    // Per-IP limits stay generous: carrier-grade NAT puts hundreds of unrelated
    // Nigerian mobile users behind one address. The endpoint also answers
    // `sent: true` for unknown addresses, so there is nothing to enumerate.
    expect(LIMITS.magicLinkPerIp.limit).toBeGreaterThanOrEqual(60);
    expect(LIMITS.reportPerIp.limit).toBeGreaterThanOrEqual(20);
    expect(LIMITS.uploadPerUser).toEqual({ limit: 60, windowMs: 60_000 });
  });

  it("namespaces keys per rule so two rules on one request do not share a bucket", () => {
    resetLimits();
    // The magic-link endpoint takes a token from both the email and the IP
    // bucket; if they collided, three requests from one IP would exhaust the
    // per-email budget for every address behind it.
    for (let i = 0; i < 3; i++) expect(checkLimit("magicLinkPerEmail", "a@b.c").ok).toBe(true);
    expect(checkLimit("magicLinkPerEmail", "a@b.c").ok).toBe(false);
    expect(checkLimit("magicLinkPerIp", "1.2.3.4").ok).toBe(true);
    expect(checkLimit("magicLinkPerEmail", "other@b.c").ok).toBe(true);
    resetLimits();
  });
});

describe("clientIp", () => {
  const req = (headers: Record<string, string>) =>
    new Request("https://example.test/x", { headers });

  it("prefers the header Cloudflare actually sets", () => {
    expect(
      clientIp(req({ "cf-connecting-ip": "9.9.9.9", "x-forwarded-for": "1.1.1.1, 2.2.2.2" })),
    ).toBe("9.9.9.9");
  });

  it("ignores x-forwarded-for, which a client can forge to dodge a limit or burn a victim's bucket", () => {
    expect(clientIp(req({ "x-forwarded-for": "1.1.1.1, 2.2.2.2" }))).toBeNull();
  });

  it("refuses the loopback address that wrangler dev injects into every local request", () => {
    // Without this, one bucket serves the whole machine and a test battery
    // throttles itself out of existence — which is exactly how this was found.
    expect(clientIp(req({ "cf-connecting-ip": "127.0.0.1" }))).toBeNull();
    expect(clientIp(req({ "cf-connecting-ip": "::1" }))).toBeNull();
  });

  it("accepts a public address, including the documentation ranges a harness can present", () => {
    expect(clientIp(req({ "cf-connecting-ip": "203.0.113.7" }))).toBe("203.0.113.7");
    expect(clientIp(req({ "cf-connecting-ip": "102.89.44.7" }))).toBe("102.89.44.7");
  });

  it("returns null rather than a shared placeholder when there is no trustworthy source", () => {
    // A placeholder like "unknown" would put every IP-less request — in local
    // dev that is all of them — into one bucket and throttle them as a group.
    expect(clientIp(req({}))).toBeNull();
    expect(clientIp(req({ "cf-connecting-ip": "   " }))).toBeNull();
  });
});

describe("checkIpLimit", () => {
  const req = (headers: Record<string, string> = {}) =>
    new Request("https://example.test/x", { headers });

  it("skips rather than shares a bucket when no trustworthy IP exists", () => {
    resetLimits();
    const rule = LIMITS.reportPerIp;
    for (let i = 0; i < rule.limit + 5; i++) {
      const decision = checkIpLimit("reportPerIp", req());
      expect(decision.ok).toBe(true);
      if (!("skipped" in decision)) throw new Error("expected the limit to be skipped");
      expect(decision.skipped).toBe("no-trusted-ip");
    }
    resetLimits();
  });

  it("still limits a client that does present a trusted IP", () => {
    resetLimits();
    const rule = LIMITS.reportPerIp;
    for (let i = 0; i < rule.limit; i++) {
      expect(checkIpLimit("reportPerIp", req({ "cf-connecting-ip": "203.0.113.7" })).ok).toBe(true);
    }
    const blocked = checkIpLimit("reportPerIp", req({ "cf-connecting-ip": "203.0.113.7" }));
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.retryAfter).toBeGreaterThan(0);
    // A different IP is a different allowance.
    expect(checkIpLimit("reportPerIp", req({ "cf-connecting-ip": "203.0.113.8" })).ok).toBe(true);
    resetLimits();
  });
});

describe("isPublicIp", () => {
  const privateOrReserved = [
    "127.0.0.1",
    "127.5.5.5",
    "0.0.0.0",
    "10.1.2.3",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.0.1",
    "169.254.1.1",
    "192.0.2.1",
    "198.18.0.1",
    "224.0.0.1",
    "255.255.255.255",
    "::",
    "::1",
    "fe80::1",
    "fc00::1",
    "fd12:3456::1",
    "ff02::1",
    "::ffff:127.0.0.1",
    "not-an-ip",
    "",
  ];

  it("rejects loopback, RFC1918, link-local, unique-local, multicast and junk", () => {
    for (const ip of privateOrReserved) expect(isPublicIp(ip), ip).toBe(false);
  });

  it("accepts real client addresses, including carrier-grade NAT", () => {
    // 100.64/10 is shared but genuinely public-facing: a large share of Nigerian
    // mobile traffic arrives behind it, so it must still be limited.
    for (const ip of [
      "102.89.44.7",
      "8.8.8.8",
      "203.0.113.7",
      "100.64.0.1",
      "172.15.0.1",
      "172.32.0.1",
      "2606:4700::1",
      "::ffff:102.89.44.7",
    ]) {
      expect(isPublicIp(ip), ip).toBe(true);
    }
  });
});
