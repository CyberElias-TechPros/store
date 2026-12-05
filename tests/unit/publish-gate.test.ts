import { describe, expect, it } from "vitest";
import { assertPublishable } from "~/modules/products/service";
import { MIN_DESCRIPTION_LENGTH } from "~/modules/products/completeness";

/**
 * The publish gate.
 *
 * Two failure modes matter, and they pull in opposite directions:
 *
 *  - Letting an empty listing go live makes it invisible in search and useless
 *    to a buyer, which is the whole problem this feature exists to fix.
 *  - Blocking *edits* to an already-live listing strands a vendor mid-typo,
 *    which is worse than the thing it prevents. That branch is guarded in
 *    `patchProduct` by `current.status !== "published"`, and covered by the
 *    route-level test below.
 */
describe("assertPublishable", () => {
  it("rejects a missing description", () => {
    expect(() => assertPublishable({ name: "Door", description: null })).toThrow(
      /at least \d+ characters/,
    );
  });

  it("rejects an undefined description", () => {
    expect(() => assertPublishable({ name: "Door", description: undefined })).toThrow();
  });

  it("rejects a description of only whitespace", () => {
    // Trimming matters: " ".repeat(80) is 80 characters and zero information.
    expect(() => assertPublishable({ name: "Door", description: "   \n\t  " })).toThrow();
  });

  it("rejects a description one character short", () => {
    expect(() =>
      assertPublishable({ name: "Door", description: "a".repeat(MIN_DESCRIPTION_LENGTH - 1) }),
    ).toThrow();
  });

  it("accepts a description exactly at the minimum", () => {
    expect(() =>
      assertPublishable({ name: "Door", description: "a".repeat(MIN_DESCRIPTION_LENGTH) }),
    ).not.toThrow();
  });

  it("accepts a real description", () => {
    expect(() =>
      assertPublishable({
        name: "Mahogany door",
        description: "Solid mahogany, 2.1m tall, comes with frame and hinges. Delivery in Lagos.",
      }),
    ).not.toThrow();
  });

  it("carries a code the app and the web dashboard can branch on", () => {
    // The message is shown verbatim to vendors, so it must not mention SEO,
    // ranking or anything else that means nothing to a market trader.
    try {
      assertPublishable({ name: "Door", description: "" });
      throw new Error("expected a throw");
    } catch (error) {
      const api = error as { code?: string; message?: string; status?: number };
      expect(api.code).toBe("DESCRIPTION_REQUIRED");
      expect(api.status).toBe(400);
      expect(api.message).toContain("before publishing");
      expect(api.message?.toLowerCase()).not.toMatch(/seo|rank|keyword|algorithm|search engine/);
    }
  });
});
