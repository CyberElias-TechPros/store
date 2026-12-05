import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * `public/.well-known/assetlinks.json` is App Link verification.
 *
 * If it is wrong — a placeholder, a malformed fingerprint, the wrong package —
 * Android simply does not open the app for `bizz.name.ng` links. Nothing fails
 * loudly: the link opens a browser, and the owner reports it as "the app link
 * doesn't work". This file shipped with a placeholder once; these assertions
 * exist so it cannot ship that way again.
 *
 * The fingerprint must also match `android/scripts/assetlinks.sh`, otherwise
 * running that script overwrites the correct file with a different key.
 */
describe("assetlinks.json", () => {
  const raw = readFileSync(
    new URL("../../public/.well-known/assetlinks.json", import.meta.url),
    "utf8",
  );
  const parsed = JSON.parse(raw) as Array<{
    relation: string[];
    target: {
      namespace: string;
      package_name: string;
      sha256_cert_fingerprints: string[];
    };
  }>;
  const statements = parsed.flatMap((entry) =>
    entry.target.sha256_cert_fingerprints.map((fingerprint) => ({
      fingerprint,
      packageName: entry.target.package_name,
      namespace: entry.target.namespace,
    })),
  );

  it("names the Android package and app namespace", () => {
    expect(parsed).toHaveLength(1);
    expect(statements[0]?.packageName).toBe("ng.name.bizz");
    expect(statements[0]?.namespace).toBe("android_app");
  });

  it("uses the App Links relation, not a narrower one", () => {
    // `handle_all_urls` is what makes every path on the host open in the app.
    // `get_login_creds` would only ever help with sign-in links.
    expect(parsed[0]?.relation).toEqual(["delegate_permission/common.handle_all_urls"]);
  });

  it("contains no placeholder", () => {
    expect(raw.toUpperCase()).not.toContain("REPLACE");
    expect(raw.toUpperCase()).not.toContain("SHA256_WITH_COLONS");
  });

  it("every fingerprint is a well-formed SHA-256 (32 colon-separated hex pairs)", () => {
    expect(statements.length).toBeGreaterThan(0);
    for (const { fingerprint } of statements) {
      const pairs = fingerprint.split(":");
      expect(pairs, `fingerprint ${fingerprint}`).toHaveLength(32);
      for (const pair of pairs) expect(pair).toMatch(/^[0-9A-Fa-f]{2}$/);
    }
  });

  it("matches the fingerprint embedded in android/scripts/assetlinks.sh", () => {
    // Two sources of truth that disagree is the failure mode this catches.
    const script = readFileSync(
      new URL("../../android/scripts/assetlinks.sh", import.meta.url),
      "utf8",
    );
    const declared = /RELEASE_SHA256="([0-9A-Fa-f:]{95})"/.exec(script)?.[1];
    expect(declared, "RELEASE_SHA256 not found in assetlinks.sh").toBeTruthy();
    // Compared case-insensitively: Android accepts either, but a difference
    // beyond case means the two files describe different certificates.
    const normalise = (value: string) => value.toUpperCase();
    expect(statements.map((s) => normalise(s.fingerprint))).toContain(normalise(declared!));
  });
});
