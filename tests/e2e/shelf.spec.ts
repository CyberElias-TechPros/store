import { expect, test } from "@playwright/test";
import { seedStorefront } from "./helpers";

/**
 * "Show more listings" shipped broken and nobody noticed for months.
 *
 * It fetched the page and parsed the answer as JSON, but a document request
 * comes back as HTML, so the parse threw every time and the button fell through
 * to its own "Could not load the next page here" message. The failure was
 * graceful enough to read as a flaky connection, and the `<a href>` behind the
 * button kept working, so a crawler and an impatient shopper were both fine —
 * only a person watching the button saw it do nothing.
 *
 * That shape of bug — client-side code that no unit test exercises and no
 * crawler can see — is exactly what a browser test is for. This seeds more than
 * one page of listings into one shop, clicks the real button, and asserts the
 * grid actually grew.
 */

const PAGE_SIZE = 24;
const TOTAL = 30;

test.describe("shelf paging", () => {
  test("Show more appends the second page instead of failing quietly", async ({ page }) => {
    const seed = await seedStorefront({
      storeName: "Paged Shop",
      products: Array.from({ length: TOTAL }, (_, i) => ({
        name: `Paged Item ${i + 1}`,
        priceMinor: 100_000 + i * 1000,
      })),
    });

    await page.goto(`/store/${seed.storeSlug}`);
    // Each card is one anchor to its product page; the chat bubble beside it
    // points at /go/whatsapp and is deliberately not counted.
    const cards = page.locator('a[href^="/product/"]');

    // Page one is a full shelf, and the button offers the rest of it.
    const button = page.getByRole("link", { name: /Show more listings/i });
    await expect(button).toBeVisible();
    const before = await cards.count();

    await button.click();

    // The bug's own symptom: this message appears when the fetch is read wrong.
    await expect(page.getByText(/Could not load the next page/i)).toHaveCount(0);
    await expect
      .poll(() => cards.count(), {
        message: "the shelf should hold more rows than the first page after the click",
      })
      .toBeGreaterThan(before);
    await expect(cards).toHaveCount(TOTAL);

    // The count in the button is the shelf's own idea of how much it holds.
    await expect(page.getByText(`${TOTAL} of ${TOTAL}`)).toBeVisible();
    expect(before).toBe(PAGE_SIZE);
  });
});
