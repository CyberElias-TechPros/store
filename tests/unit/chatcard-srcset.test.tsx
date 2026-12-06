import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ChatCard } from "~/ui/components/ChatCard";

/**
 * The card shipped one 320w file with no `srcset`, so a 3x phone upscaled it and
 * a desktop over-fetched the same file. The seeded catalogue has no photos, so
 * this cannot be seen by loading a page — it is asserted on the rendered markup.
 */
describe("ChatCard product image", () => {
  const product = {
    id: "p1",
    slug: "leather-handbag",
    name: "Leather Handbag",
    image: "products/abc123",
    priceMinor: 4500000,
    currency: "NGN",
    stockStatus: "in_stock",
  };

  it("offers both widths, describes the slot, and keeps a fallback src", () => {
    const html = renderToStaticMarkup(<ChatCard product={product as never} />);
    expect(html).toContain("320w");
    expect(html).toContain("800w");
    expect(html).toMatch(/sizes="[^"]*vw[^"]*"/);
    // Browsers without srcset still need a working `src`.
    expect(html).toContain('src="/media/');
    // The thumb stays the default, so the smallest file is the one nobody
    // srcset-aware downloads.
    expect(html).toMatch(/src="\/media\/[^"]*thumb[^"]*"/);
  });
});
