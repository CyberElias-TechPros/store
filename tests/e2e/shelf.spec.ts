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
 * That shape of bug — client-side code no unit test exercises and no crawler can
 * see — is what a browser test is for. The shop here holds 20 listings, which
 * needs a page size of 5 to fill two pages; the page size is lowered on purpose
 * for this seed rather than pushing 25 listings through the Starter plan's
 * 15-product cap, which would be testing the plan limit and not the shelf.
 */

/** Lowered through the loader's own input, not by editing the constant. */
const SHELF_PAGE_SIZE = 5;
/**
 * Twelve listings: two full pages plus two, and inside the free plan's cap of
 * fifteen. Twenty was the obvious number and CI rejected it at listing sixteen,
 * which is the plan limit working correctly.
 */
const TOTAL = 12;

test.describe("shelf paging", () => {
  test("Show more appends the second page instead of failing quietly", async ({ page }) => {
    const seed = await seedStorefront({
      storeName: "Paged Shop",
      products: Array.from({ length: TOTAL }, (_, i) => ({
        name: `Paged Item ${i + 1}`,
        priceMinor: 100_000 + i * 1000,
      })),
    });

    // `pageSize` is honoured only outside a production build — it is there so
    // this test can fill two pages from a shop that fits under the free plan's
    // 15-listing cap, without testing the cap instead of the shelf.
    await page.goto(`/store/${seed.storeSlug}?pageSize=${SHELF_PAGE_SIZE}`);

    // Each card is one anchor to its product page; the chat bubble beside it
    // points at /go/whatsapp and is deliberately not counted.
    const cards = page.locator('a[href^="/product/"]');
    const button = page.getByRole("link", { name: /Show more listings/i });
    await expect(button).toBeVisible();

    // Page one is one page's worth, and the shelf says how much of it there is.
    await expect(cards).toHaveCount(SHELF_PAGE_SIZE);
    await expect(page.getByText(`${SHELF_PAGE_SIZE} of ${TOTAL}`)).toBeVisible();

    await button.click();

    // The bug's own symptom: this message appears when the fetch is read wrong.
    await expect(page.getByText(/Could not load the next page/i)).toHaveCount(0);
    await expect
      .poll(() => cards.count(), {
        message: "the shelf should hold more rows than the first page after the click",
      })
      .toBeGreaterThan(SHELF_PAGE_SIZE);
  });
});
