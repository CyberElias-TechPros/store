import { expect, test } from "@playwright/test";
import { seedStorefront } from "./helpers";

for (const scheme of ["light", "dark"] as const) {
  test(`Home uses the ${scheme} marketplace palette and wordmark`, async ({ page }, testInfo) => {
    if (testInfo.project.name === "android")
      await page.setViewportSize({ width: 320, height: 720 });
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto("/");

    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Discover local Nigerian sellers",
    );
    const logo = page.getByRole("banner").getByRole("img", { name: "Bizz", exact: true });
    await expect
      .poll(() => logo.evaluate((image: HTMLImageElement) => new URL(image.currentSrc).pathname))
      .toBe(scheme === "dark" ? "/logo-lockup-light.png" : "/logo-lockup.png");
    await expect(page.getByRole("main")).toHaveCSS(
      "background-color",
      scheme === "dark" ? "rgb(19, 27, 46)" : "rgb(251, 249, 246)",
    );
    const widths = await page.evaluate(() => ({
      content: document.documentElement.scrollWidth,
      viewport: document.documentElement.clientWidth,
    }));
    expect(widths.content).toBeLessThanOrEqual(widths.viewport);
    await expect(
      page.getByRole("navigation", { name: "Market sections" }).getByRole("link", {
        name: "All listings",
      }),
    ).toHaveAttribute("aria-current", "page");
  });
}

test("Home cards route to listings and keep WhatsApp actions on the detail page", async ({
  page,
}) => {
  const { products } = await seedStorefront({
    city: "Lagos",
    products: [{ name: "Stitchmarket Tote", priceMinor: 1850000 }],
  });
  const [listing] = products;
  await page.goto("/?q=Stitchmarket");
  const card = page.locator(`main a[href="/product/${listing.slug}"]`);
  await expect(card).toContainText(listing.name);
  await expect(card).toContainText("₦18,500");
  await expect(page.locator('#marketplace a[href^="/go/whatsapp/"]')).toHaveCount(0);
  await card.click();
  await expect(page).toHaveURL(new RegExp(`/product/${listing.slug}$`));
  await expect(page.locator('a[href^="/go/whatsapp/"]').first()).toBeVisible();
});
