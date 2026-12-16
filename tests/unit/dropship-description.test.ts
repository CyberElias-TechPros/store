import { describe, expect, it } from "vitest";
import {
  DROPSHIPPED_DESCRIPTION,
  LEGACY_DROPSHIPPED_DESCRIPTION,
} from "~/modules/dropshipping/sync";

/**
 * The dropshipping sync writes a description onto a real, published listing.
 * The platform's fences (AGENTS.md §4, the buyer-support pack) mean that text
 * must state provenance and point the buyer at the chat — never promise a
 * delivery time, speed, or refund. These tests keep the shipped constant honest.
 */
describe("the dropshipped-listing description", () => {
  it("does not promise a delivery time, speed, or refund", () => {
    const forbidden = [
      "guaranteed",
      "fast delivery",
      "fast delivery guaranteed",
      "free delivery",
      "same-day",
      "refund",
      "next day",
      "express delivery",
    ];
    const lower = DROPSHIPPED_DESCRIPTION.toLowerCase();
    for (const phrase of forbidden) {
      expect(lower, `must not promise "${phrase}"`).not.toContain(phrase);
    }
  });

  it("says where the item came from and that the buyer confirms in chat", () => {
    const lower = DROPSHIPPED_DESCRIPTION.toLowerCase();
    expect(lower).toContain("supply partner");
    expect(lower).toContain("chat");
  });

  it("keeps the legacy wording distinct so the sweep still matches old rows", () => {
    expect(DROPSHIPPED_DESCRIPTION).not.toBe(LEGACY_DROPSHIPPED_DESCRIPTION);
    // The legacy sentence is retained only for the out-of-stock sweep; it is the
    // one that carried the delivery guarantee, and it is the one we are replacing.
    expect(LEGACY_DROPSHIPPED_DESCRIPTION.toLowerCase()).toContain("guaranteed");
  });
});
