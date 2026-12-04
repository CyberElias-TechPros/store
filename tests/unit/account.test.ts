import { describe, expect, it } from "vitest";
import {
  anonymisedEmail,
  authoriseDeletion,
  DELETED_EMAIL_DOMAIN,
  IMAGE_VARIANTS,
  ownedObjectKeys,
} from "~/modules/account/service";

describe("authoriseDeletion", () => {
  it("lets a vendor delete their own account", () => {
    expect(authoriseDeletion({ id: "u1", role: "vendor" })).toEqual({ allowed: true });
  });

  it("refuses an admin, because the moderation record needs an actor and this deployment bootstraps one", () => {
    expect(authoriseDeletion({ id: "a1", role: "admin" })).toEqual({
      allowed: false,
      reason: "admin",
    });
  });

  it("refuses a missing user rather than deleting nothing and reporting success", () => {
    expect(authoriseDeletion(null)).toEqual({ allowed: false, reason: "not-found" });
  });
});

describe("anonymisedEmail", () => {
  it("is unique per user and can never receive mail", () => {
    const a = anonymisedEmail("u1");
    const b = anonymisedEmail("u2");
    expect(a).not.toBe(b);
    expect(a).toBe("deleted-u1@deleted.invalid");
    // RFC 2606 reserves .invalid, so a leftover row can never be mailed by
    // accident — users.email is UNIQUE, so a collision would block a signup.
    expect(DELETED_EMAIL_DOMAIN).toBe("deleted.invalid");
    expect(a.endsWith(`@${DELETED_EMAIL_DOMAIN}`)).toBe(true);
  });
});

describe("ownedObjectKeys", () => {
  it("expands every image base key into the three variants the upload route writes", () => {
    const keys = ownedObjectKeys({
      imageBaseKeys: ["products/01j"],
      logoKeys: [],
    });
    expect(keys).toEqual(IMAGE_VARIANTS.map((v) => `products/01j-${v}.webp`));
  });

  it("follows the encoding of the key, so JPEG uploads are cleaned up too", () => {
    expect(ownedObjectKeys({ imageBaseKeys: ["products/01j.jpg"], logoKeys: [] })).toEqual(
      IMAGE_VARIANTS.map((v) => `products/01j-${v}.jpg`),
    );
  });

  it("includes store logos and skips the ones a vendor never uploaded", () => {
    expect(
      ownedObjectKeys({ imageBaseKeys: [], logoKeys: ["logos/a.webp", null, undefined, ""] }),
    ).toEqual(["logos/a.webp"]);
  });

  it("deduplicates, so a reused logo is not deleted twice", () => {
    const keys = ownedObjectKeys({
      imageBaseKeys: ["products/01j", "products/01j"],
      logoKeys: ["logos/a.webp", "logos/a.webp"],
    });
    expect(keys).toHaveLength(IMAGE_VARIANTS.length + 1);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("returns nothing for a vendor who never uploaded media", () => {
    expect(ownedObjectKeys({ imageBaseKeys: [], logoKeys: [] })).toEqual([]);
  });
});
