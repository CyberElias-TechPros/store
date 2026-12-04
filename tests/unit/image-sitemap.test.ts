import { describe, expect, it } from "vitest";
import { buildUrlSet, escapeXml } from "~/modules/seo/sitemap";

const ORIGIN = "https://bizz.name.ng";

/**
 * The image extension is easy to emit *almost* right: the XML stays parseable,
 * Google reports the sitemap as read, and the images are simply never indexed.
 * These pin the three ways that happens silently.
 */

describe("image sitemap namespace", () => {
  it("declares the image namespace only when images are present", () => {
    const withImages = buildUrlSet(ORIGIN, [
      { loc: "/product/a", images: [{ loc: "/media/products/a-medium.webp", title: "A" }] },
    ]);
    expect(withImages).toContain('xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"');

    // A plain URL set must not carry an unused namespace: it is valid, but it is
    // noise in a file people hand-check when Search Console complains.
    const plain = buildUrlSet(ORIGIN, [{ loc: "/product/a" }]);
    expect(plain).not.toContain("xmlns:image");
  });

  it("emits image:loc inside image:image, nested in the page's url entry", () => {
    const xml = buildUrlSet(ORIGIN, [
      { loc: "/product/a", images: [{ loc: "/media/products/a-medium.webp", title: "A" }] },
    ]);
    // Ordering matters: an <image:image> outside <url> is discarded, which is the
    // classic way an image sitemap reads cleanly and indexes nothing.
    const urlIndex = xml.indexOf("<url>");
    const imageIndex = xml.indexOf("<image:image>");
    const closeUrl = xml.indexOf("</url>");
    expect(urlIndex).toBeLessThan(imageIndex);
    expect(imageIndex).toBeLessThan(closeUrl);
    expect(xml).toContain(
      "<image:loc>https://bizz.name.ng/media/products/a-medium.webp</image:loc>",
    );
  });

  it("carries the title and caption Image Search actually displays", () => {
    const xml = buildUrlSet(ORIGIN, [
      {
        loc: "/product/a",
        images: [{ loc: "/media/x.webp", title: "Barakuda", caption: "Sold per kg" }],
      },
    ]);
    expect(xml).toContain("<image:title>Barakuda</image:title>");
    expect(xml).toContain("<image:caption>Sold per kg</image:caption>");
  });

  it("omits empty title and caption rather than emitting blank tags", () => {
    const xml = buildUrlSet(ORIGIN, [
      { loc: "/product/a", images: [{ loc: "/media/x.webp", title: "   ", caption: null }] },
    ]);
    expect(xml).not.toContain("<image:title>");
    expect(xml).not.toContain("<image:caption>");
  });
});

describe("image URLs", () => {
  it("leaves an absolute supplier URL alone", () => {
    // Dropshipped rows store the supplier's CDN URL. Prefixing it with our
    // origin produced https://bizz.name.ng/https://afkit.ng/... — a 404 that
    // teaches the crawler this sitemap's images are broken.
    const xml = buildUrlSet(ORIGIN, [
      { loc: "/product/a", images: [{ loc: "https://afkit.ng/img/x.jpg" }] },
    ]);
    expect(xml).toContain("<image:loc>https://afkit.ng/img/x.jpg</image:loc>");
    expect(xml).not.toContain("bizz.name.ng/https://");
  });

  it("resolves a protocol-relative URL against the origin's scheme", () => {
    const xml = buildUrlSet(ORIGIN, [
      { loc: "/product/a", images: [{ loc: "//cdn.example/y.jpg" }] },
    ]);
    expect(xml).toContain("<image:loc>https://cdn.example/y.jpg</image:loc>");
  });

  it("absolutises a root-relative variant path", () => {
    const xml = buildUrlSet(ORIGIN, [
      { loc: "/product/a", images: [{ loc: "/media/products/a-medium.webp" }] },
    ]);
    expect(xml).toContain(
      "<image:loc>https://bizz.name.ng/media/products/a-medium.webp</image:loc>",
    );
  });

  it("escapes an ampersand in a caption, or the whole file is dropped", () => {
    // One raw & is a parse error, and Google discards every URL in the document.
    const caption = "Prawns & tilapia";
    const xml = buildUrlSet(ORIGIN, [
      { loc: "/product/a", images: [{ loc: "/media/x.webp", title: "A", caption }] },
    ]);
    expect(xml).toContain("<image:caption>Prawns &amp; tilapia</image:caption>");
    expect(xml).not.toContain("Prawns & tilapia");
    expect(escapeXml(caption)).toBe("Prawns &amp; tilapia");
  });
});

describe("image sets", () => {
  it("emits one image:image block per image, in the order given", () => {
    const xml = buildUrlSet(ORIGIN, [
      {
        loc: "/product/a",
        images: [
          { loc: "/media/1.webp", title: "cover" },
          { loc: "/media/2.webp", title: "second" },
        ],
      },
    ]);
    expect(xml.match(/<image:image>/g)).toHaveLength(2);
    expect(xml.indexOf("cover")).toBeLessThan(xml.indexOf("second"));
  });

  it("keeps a product with no images as a plain URL entry", () => {
    const xml = buildUrlSet(ORIGIN, [
      { loc: "/product/bare" },
      { loc: "/product/a", images: [{ loc: "/media/1.webp" }] },
    ]);
    expect(xml).toContain("<loc>https://bizz.name.ng/product/bare</loc>");
    expect(xml.match(/<image:image>/g)).toHaveLength(1);
  });
});
