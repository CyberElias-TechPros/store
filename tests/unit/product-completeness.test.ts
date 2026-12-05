import { describe, expect, it } from "vitest";
import {
  completenessHeadline,
  isGenericName,
  listingIssues,
  primaryHint,
  MIN_DESCRIPTION_LENGTH,
} from "~/modules/products/completeness";

/**
 * These tests are the contract between two very different clients — a React
 * dashboard and a Compose screen — so they assert behaviour, not shape. If a
 * rule changes here it has to change in both places, which is the point.
 */
describe("isGenericName", () => {
  it("catches the one-word listings vendors actually post", () => {
    expect(isGenericName("door")).toBe(true);
    expect(isGenericName("Elevator")).toBe(true);
    expect(isGenericName("aquarium")).toBe(true);
    expect(isGenericName("PRODUCT")).toBe(true);
  });

  it("ignores case and punctuation, because nobody types carefully", () => {
    expect(isGenericName("  Doors! ")).toBe(true);
    expect(isGenericName("TV.")).toBe(true);
    expect(isGenericName("sofas")).toBe(true);
  });

  it("folds plurals so a category is still a category", () => {
    expect(isGenericName("shoes")).toBe(true);
    expect(isGenericName("tiles")).toBe(true);
    expect(isGenericName("books")).toBe(true);
  });

  it("lets two words through — that is already a description", () => {
    expect(isGenericName("Glass Door")).toBe(false);
    expect(isGenericName("Passenger Elevator")).toBe(false);
    expect(isGenericName("Wooden Door Frame")).toBe(false);
  });

  it("does not flag a real product that happens to be one word", () => {
    // The list is a known vocabulary, not a length rule: a genuine one-word
    // product ("Agbada", "Jollof") must never be nagged about.
    expect(isGenericName("Agbada")).toBe(false);
    expect(isGenericName("Jollof")).toBe(false);
    expect(isGenericName("Ankara")).toBe(false);
  });
});

describe("listingIssues", () => {
  it("reports nothing for a complete listing", () => {
    expect(
      listingIssues({
        name: "Handwoven Silk Scarf",
        description: "Handwoven silk scarf in earth tones, 180cm by 60cm.",
      }),
    ).toEqual([]);
  });

  it("reports a missing description as missing, not thin", () => {
    expect(listingIssues({ name: "Leather Handbag", description: null })).toContain(
      "missing-description",
    );
    expect(listingIssues({ name: "Leather Handbag", description: "   " })).toContain(
      "missing-description",
    );
    expect(listingIssues({ name: "Leather Handbag", description: null })).not.toContain(
      "thin-description",
    );
  });

  it("reports a one-word description as thin", () => {
    expect(listingIssues({ name: "Leather Handbag", description: "Nice" })).toContain(
      "thin-description",
    );
  });

  it("treats the threshold as inclusive", () => {
    const exactly = "a".repeat(MIN_DESCRIPTION_LENGTH);
    const oneShort = "a".repeat(MIN_DESCRIPTION_LENGTH - 1);
    expect(listingIssues({ name: "Bag", description: exactly })).not.toContain("thin-description");
    expect(listingIssues({ name: "Bag", description: oneShort })).toContain("thin-description");
  });

  it("reports both problems when both are present, name first", () => {
    expect(listingIssues({ name: "door", description: "" })).toEqual([
      "generic-name",
      "missing-description",
    ]);
  });

  it("is not fooled by whitespace padding to reach the length", () => {
    // A description of spaces must count as missing, never as complete.
    expect(listingIssues({ name: "Door", description: " ".repeat(200) })).toContain(
      "missing-description",
    );
  });
});

describe("completenessHeadline", () => {
  it("says nothing when everything is fine", () => {
    expect(completenessHeadline(7, 0)).toBeNull();
  });

  it("counts in plain language", () => {
    expect(completenessHeadline(7, 2)).toBe("2 of 7 listings need attention");
  });

  it("gets singular right", () => {
    expect(completenessHeadline(1, 1)).toBe("1 of 1 listing needs attention");
  });
});

describe("primaryHint", () => {
  it("is null for a good listing, so no empty box is rendered", () => {
    expect(
      primaryHint({
        name: "Ankara Tote Bag",
        description: "Handmade ankara tote with leather trim and a reinforced base.",
      }),
    ).toBeNull();
  });

  it("leads with the unfindable name, which costs the vendor most", () => {
    expect(primaryHint({ name: "door", description: "" })).toMatch(/cannot search/i);
  });

  it("asks for a description once the name is usable", () => {
    expect(primaryHint({ name: "Wooden Door", description: "" })).toMatch(/add a description/i);
  });
});
