import { describe, expect, it } from "vitest";
import { isImageBaseKey, variantKey, variantUrl, VARIANT_WIDTHS } from "~/modules/products/images";
import { pickTargetWidth, qualityLadder } from "~/ui/image-pipeline";

describe("image variant helpers", () => {
  it("builds variant keys and URLs from a base key", () => {
    const base = "products/0199b000-0000-7000-8000-000000000001";
    expect(variantKey(base, "thumb")).toBe(`${base}-thumb.webp`);
    expect(variantKey(base, "large")).toBe(`${base}-large.webp`);
    expect(variantUrl(base, "medium")).toBe(`/media/${base}-medium.webp`);
  });

  it("validates base keys", () => {
    expect(isImageBaseKey("products/0199b000-0000-7000-8000-000000000001")).toBe(true);
    expect(isImageBaseKey("logos/0199b000-0000-7000-8000-000000000001")).toBe(false);
    expect(isImageBaseKey("products/../etc/passwd")).toBe(false);
    expect(isImageBaseKey("products/short")).toBe(false);
  });

  it("has the planned widths", () => {
    expect(VARIANT_WIDTHS).toEqual({ thumb: 320, medium: 800, large: 1400 });
  });
});

describe("pickTargetWidth (no upscaling)", () => {
  const targets = [320, 800, 1400] as const;

  it("picks the largest target that fits", () => {
    expect(pickTargetWidth(1000, targets)).toBe(800);
    expect(pickTargetWidth(1400, targets)).toBe(1400);
    expect(pickTargetWidth(4000, targets)).toBe(1400);
  });

  it("never upscales a small original", () => {
    expect(pickTargetWidth(200, targets)).toBe(200);
    expect(pickTargetWidth(1, targets)).toBe(1);
  });

  it("handles a single target", () => {
    expect(pickTargetWidth(640, [320])).toBe(320);
    expect(pickTargetWidth(160, [320])).toBe(160);
  });
});

describe("qualityLadder", () => {
  it("steps down from 0.82 without floating-point drift", () => {
    expect(qualityLadder()).toEqual([0.82, 0.7, 0.58, 0.46]);
  });

  it("never goes below the floor", () => {
    for (const q of qualityLadder()) expect(q).toBeGreaterThanOrEqual(0.45);
  });

  it("honours a max-attempts cap", () => {
    expect(qualityLadder(1)).toEqual([0.82]);
    expect(qualityLadder(2)).toEqual([0.82, 0.7]);
  });
});
