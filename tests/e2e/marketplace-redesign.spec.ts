import { expect, test } from "@playwright/test";
import { seedStorefront, type Envelope } from "./helpers";

for (const colorScheme of ["light", "dark"] as const) {
  test(`buyer routes share the ${colorScheme} shell and keep their actions`, async ({
    page,
  }, testInfo) => {
    if (testInfo.project.name === "android")
      await page.setViewportSize({ width: 320, height: 720 });
    const seed = await seedStorefront({
      city: "Lagos",
      products: [{ name: "Market Walk Tote", priceMinor: 2200000 }],
    });
    try {
      const item = seed.products[0];
      const { data } = (await (await page.request.get("/api/v1/categories")).json()) as Envelope<{
        categories: Array<{ id: string; slug: string; name: string }>;
      }>;
      const category = data.categories.find(({ id }) => id === seed.categoryId);
      expect(category).toBeDefined();
      await page.emulateMedia({ colorScheme });

      const routes = [
        ["/search", "Browse the market"],
        [`/category/${category!.slug}`, category!.name],
        ["/city/lagos", "Lagos"],
        [`/product/${item.slug}`, item.name],
        [`/store/${seed.storeSlug}`, seed.storeName],
        [`/report/${item.slug}`, "Report this listing"],
        [`/report/store/${seed.storeSlug}`, "Report this store"],
        ["/merchant-rules", /merchant rules/i],
      ] as const;

      for (const [route, title] of routes) {
        expect((await page.goto(route))?.status(), route).toBe(200);
        const heading = page.getByRole("heading", { level: 1, name: title });
        await expect(heading).toBeVisible();
        await expect(heading).toHaveCSS(
          "color",
          colorScheme === "dark" ? "rgb(245, 242, 238)" : "rgb(19, 27, 46)",
        );
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
          ),
          `${route} fits the viewport`,
        ).toBeLessThanOrEqual(0);
      }

      await page.goto(`/product/${item.slug}`);
      await expect(page.locator('main a[href^="/go/whatsapp/"]').first()).toBeVisible();
      await page.goto(`/store/${seed.storeSlug}`);
      await expect(page.locator(`main a[href="/product/${item.slug}"]`)).toBeVisible();
    } finally {
      await seed.vendor.dispose();
    }
  });
}
