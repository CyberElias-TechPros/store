import { describe, expect, it } from "vitest";
import {
  buildListingDraftPrompt,
  isPlaceholderListingTitle,
  parseListingDraft,
} from "~/modules/seo/listing-draft";

const title = "Shoulder bag";
const description = "The bag has a shoulder strap and a front pocket with a zip.";

describe("listing copy drafts", () => {
  it("includes seller evidence without treating photos or search matches as verified specs", () => {
    const prompt = buildListingDraftPrompt({
      title,
      description,
      photoUrls: ["https://example.test/bag.jpg"],
    });
    expect(prompt).toContain(title);
    expect(prompt).toContain("https://example.test/bag.jpg");
    expect(prompt).toContain("do not infer brand");
    expect(prompt).toContain("seller has approved sharing");
  });

  it("recognizes placeholder catalogue titles without flagging actual specs", () => {
    expect(isPlaceholderListingTitle("Available in different sizes")).toBe(true);
    expect(isPlaceholderListingTitle("Door #4")).toBe(true);
    expect(isPlaceholderListingTitle("Handbag")).toBe(true);
    expect(isPlaceholderListingTitle("Elevator with 6 stops")).toBe(false);
  });

  it("accepts fenced JSON and returns only reviewable text fields", () => {
    const input = JSON.stringify({ title, description, questions: [], price: 0, slug: "changed" });
    expect(parseListingDraft(`\`\`\`json\n${input}\n\`\`\``)).toEqual({
      title,
      description,
      questions: [],
    });
  });

  it("keeps null as a signal to leave existing copy alone", () => {
    const draft = { title: null, description: null, questions: ["What item is pictured?"] };
    expect(parseListingDraft(JSON.stringify(draft))).toEqual(draft);
  });

  it("rejects invalid JSON, thin descriptions, oversized titles and invalid questions", () => {
    expect(() => parseListingDraft("Some prose")).toThrow(/JSON/);
    expect(() =>
      parseListingDraft(JSON.stringify({ title, description: "Nice bag", questions: [] })),
    ).toThrow(/40/);
    expect(() =>
      parseListingDraft(JSON.stringify({ title: "x".repeat(201), description, questions: [] })),
    ).toThrow(/200/);
    expect(() =>
      parseListingDraft(JSON.stringify({ title, description, questions: [42] })),
    ).toThrow(/Questions/);
  });
});
