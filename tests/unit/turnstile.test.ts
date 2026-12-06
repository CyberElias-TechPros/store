import { afterEach, describe, expect, it, vi } from "vitest";
import { verifyTurnstile } from "~/modules/auth/turnstile";

/**
 * `verifyTurnstile` decides whether a public form is protected. Its failure
 * modes are asymmetric and both matter:
 *
 *   - no secret configured → it passes, so local development and any deploy
 *     that has not turned Turnstile on still works;
 *   - secret configured but no token → it fails, because a caller that skips
 *     the widget must not be treated as having passed it.
 *
 * That second case was the actual hole on `/login`: the page had no widget, so
 * every request arrived tokenless. Verification existed on the API route only.
 */
describe("verifyTurnstile", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("passes when no secret is configured (development)", async () => {
    await expect(verifyTurnstile(undefined, undefined)).resolves.toBe(true);
  });

  it("fails when a secret is configured but no token arrived", async () => {
    await expect(verifyTurnstile("secret", undefined)).resolves.toBe(false);
    await expect(verifyTurnstile("secret", "")).resolves.toBe(false);
  });

  it("passes when Cloudflare accepts the token", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ success: true }), { status: 200 })),
    );
    await expect(verifyTurnstile("secret", "good-token")).resolves.toBe(true);
  });

  it("fails when Cloudflare rejects the token", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ success: false }), { status: 200 })),
    );
    await expect(verifyTurnstile("secret", "bad-token")).resolves.toBe(false);
  });

  it("fails closed when Cloudflare is unreachable", async () => {
    // A network error must never be mistaken for a pass.
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("network down");
      }),
    );
    await expect(verifyTurnstile("secret", "any-token")).resolves.toBe(false);
  });
});
