import { describe, expect, it } from "vitest";
import {
  cataloguePhotoUrl,
  encodingOf,
  isImageBaseKey,
  isVariantKey,
  isVideoBaseKey,
  variantKey,
  variantUrl,
  VARIANT_WIDTHS,
  videoUrl,
} from "~/modules/products/images";
import {
  extensionFor,
  normaliseEncoding,
  pickTargetWidth,
  qualityLadder,
} from "~/ui/image-pipeline";

describe("image variant helpers", () => {
  it("builds variant keys and URLs from a base key", () => {
    const base = "products/0199b000-0000-7000-8000-000000000001";
    expect(variantKey(base, "thumb")).toBe(`${base}-thumb.webp`);
    expect(variantKey(base, "large")).toBe(`${base}-large.webp`);
    expect(variantUrl(base, "medium")).toBe(`/media/${base}-medium.webp`);
  });

  it("preserves remote and pre-sized catalogue photos for pages and metadata", () => {
    const remote = "https://cdn.example.test/bag.jpg?width=1024";
    const uploaded = "products/0199b000-0000-7000-8000-000000000001";
    expect(cataloguePhotoUrl(remote, "medium")).toBe(remote);
    expect(cataloguePhotoUrl(`${uploaded}-thumb.webp`, "medium")).toBe(
      `/media/${uploaded}-thumb.webp`,
    );
    expect(cataloguePhotoUrl(uploaded, "medium")).toBe(`/media/${uploaded}-medium.webp`);
  });

  it("keeps WebP for keys written before the JPEG fallback existed", () => {
    const base = "products/0199b000-0000-7000-8000-000000000001";
    expect(encodingOf(base)).toBe("webp");
    expect(variantKey(base, "medium")).toBe(`${base}-medium.webp`);
  });

  it("derives the extension from the key, so a JPEG upload resolves", () => {
    // What an iPhone produces: the canvas cannot encode WebP, so the pipeline
    // stores JPEG and the URL has to say so or the image 404s.
    const base = "products/0199b000-0000-7000-8000-000000000001.jpg";
    expect(encodingOf(base)).toBe("jpg");
    expect(variantKey(base, "thumb")).toBe(`${base.replace(".jpg", "")}-thumb.jpg`);
    expect(variantUrl(base, "large")).toBe(`/media/${base.replace(".jpg", "")}-large.jpg`);
  });

  it("does not stack a second variant suffix on an already-sized key", () => {
    const one = "products/0199b000-0000-7000-8000-000000000001-medium.webp";
    expect(isVariantKey(one)).toBe(true);
    expect(variantKey(one, "thumb")).toBe(
      "products/0199b000-0000-7000-8000-000000000001-thumb.webp",
    );
  });

  it("validates base keys", () => {
    expect(isImageBaseKey("products/0199b000-0000-7000-8000-000000000001")).toBe(true);
    expect(isImageBaseKey("logos/0199b000-0000-7000-8000-000000000001")).toBe(false);
    expect(isImageBaseKey("products/../etc/passwd")).toBe(false);
    expect(isImageBaseKey("products/short")).toBe(false);
    // A JPEG or PNG variant from a browser that cannot encode WebP is a valid
    // key too — both as a base key and as one size of a set.
    expect(isImageBaseKey("products/0199b000-0000-7000-8000-000000000001.jpg")).toBe(true);
    expect(isImageBaseKey("products/0199b000-0000-7000-8000-000000000001-large.png")).toBe(true);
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

describe("normaliseEncoding (what the canvas actually produced)", () => {
  it("keeps the encodings the pipeline can store", () => {
    expect(normaliseEncoding("image/webp")).toBe("image/webp");
    expect(normaliseEncoding("image/jpeg")).toBe("image/jpeg");
    expect(normaliseEncoding("image/png")).toBe("image/png");
    expect(normaliseEncoding("IMAGE/WEBP")).toBe("image/webp");
  });

  it("treats an empty or unknown type as JPEG, never as the type we asked for", () => {
    // Safari answers a WebP request with PNG; reporting it as WebP is how a
    // `.webp` filename ends up holding PNG bytes and the server rejects it.
    expect(normaliseEncoding("")).toBe("image/jpeg");
    expect(normaliseEncoding("image/gif")).toBe("image/jpeg");
    expect(normaliseEncoding("application/octet-stream")).toBe("image/jpeg");
  });

  it("maps a MIME type to the upload extension", () => {
    expect(extensionFor("image/webp")).toBe("webp");
    expect(extensionFor("image/jpeg")).toBe("jpg");
    expect(extensionFor("image/png")).toBe("png");
    expect(extensionFor("image/avif")).toBe("jpg");
  });
});

/**
 * The clip key helpers.
 *
 * A photo and a clip share the `products/` prefix but are not interchangeable:
 * a photo key may carry no extension at all (`products/<uuid>`, resolved as
 * WebP), and a clip must name a playable encoding. Accepting an image key where
 * a clip belongs would store a JPEG the player cannot open.
 */
describe("video key helpers", () => {
  it("accepts a clip key and refuses a photo key", () => {
    expect(isVideoBaseKey("products/0199b000-0000-7000-8000-000000000001.mp4")).toBe(true);
    expect(isVideoBaseKey("products/0199b000-0000-7000-8000-000000000001.webm")).toBe(true);
    expect(isVideoBaseKey("products/0199b000-0000-7000-8000-000000000001.mov")).toBe(true);

    // A bare photo key and a resized photo are not clips.
    expect(isVideoBaseKey("products/0199b000-0000-7000-8000-000000000001")).toBe(false);
    expect(isVideoBaseKey("products/0199b000-0000-7000-8000-000000000001.jpg")).toBe(false);
    expect(isVideoBaseKey("products/0199b000-0000-7000-8000-000000000001-medium.webp")).toBe(false);
  });

  it("refuses a clip key where a photo belongs", () => {
    // The mirror image: a photo key must not carry a video extension, or the
    // variant builder would ask for a `-medium.mp4` that was never written.
    expect(isImageBaseKey("products/0199b000-0000-7000-8000-000000000001.mp4")).toBe(false);
  });

  it("serves a clip directly, with no size variant", () => {
    // Unlike a photo, a clip has one file and the player streams it, so this is
    // a direct /media/<key> rather than a variantUrl.
    const key = "products/0199b000-0000-7000-8000-000000000001.mp4";
    expect(videoUrl(key)).toBe(`/media/${key}`);
    expect(videoUrl(key)).not.toMatch(/-medium/);
  });
});
