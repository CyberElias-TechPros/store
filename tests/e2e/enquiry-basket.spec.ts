import { expect, test } from "@playwright/test";
import { seedStorefront } from "./helpers";

test("buyer prepares a single-store enquiry using current prices and in-stock variants", async ({
  page,
}) => {
  const seed = await seedStorefront({
    products: [
      { name: "Basket blue shirt", priceMinor: 100000 },
      { name: "Basket shoes", priceMinor: 200000 },
    ],
  });
  const other = await seedStorefront({
    products: [{ name: "Other store item", priceMinor: 1000 }],
  });
  const [shirt, shoes] = seed.products;
  try {
    const variants = await seed.vendor.put(`/api/v1/products/${shirt.id}/variants`, {
      data: {
        variants: [
          {
            sku: "BLUE-S",
            options: [{ name: "Size", value: "Small" }],
            priceMinor: 150000,
            stockStatus: "in_stock",
          },
          {
            sku: "BLUE-M",
            options: [{ name: "Size", value: "Medium" }],
            stockStatus: "out_of_stock",
          },
        ],
      },
    });
    expect(variants.ok(), await variants.text()).toBeTruthy();
    await page.goto(`/product/${shirt.slug}`);
    await expect(page.getByRole("button", { name: "Add to enquiry list" })).toBeVisible();
    await page.goto(`/product/${shirt.slug}?variant=BLUE-M`);
    await expect(page.getByRole("button", { name: "Add to enquiry list" })).toHaveCount(0);
    await page.goto(`/product/${shirt.slug}?variant=BLUE-S`);
    const add = page.getByRole("button", { name: "Add to enquiry list" });
    await add.focus();
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("status").filter({ hasText: "1 item option in this store’s enquiry list." }),
    ).toBeVisible();
    await add.click();
    await page.goto(`/product/${shoes.slug}`);
    await add.click();
    await page.goto(`/store/${other.storeSlug}`);
    await expect(page.getByRole("region", { name: "Store enquiry list" })).toHaveCount(0);
    await page.goto(`/store/${seed.storeSlug}`);
    const panel = page.getByRole("region", { name: "Store enquiry list" });
    await expect(panel.getByText("2 item options in this store’s enquiry list.")).toBeVisible();
    const patch = await seed.vendor.patch(`/api/v1/products/${shoes.id}`, {
      data: { priceMinor: 300000 },
    });
    expect(patch.ok(), await patch.text()).toBeTruthy();
    await panel.getByRole("button", { name: "Prepare WhatsApp enquiry" }).click();
    const chat = panel.getByRole("link", { name: "Open enquiry in WhatsApp" });
    await expect(chat).toBeVisible();
    const href = new URL((await chat.getAttribute("href"))!);
    expect(href.pathname).toBe(`/${seed.whatsappE164.slice(1)}`);
    expect(href.searchParams.get("text")).toContain("(Small) × 2");
    expect(href.searchParams.get("text")).toContain("Estimated subtotal: ₦6,000");
    await panel.getByRole("button", { name: `Remove one ${shirt.name} (Small)` }).click();
    await expect(chat).toHaveCount(0);
    const foreign = await page.request.post(`/enquiry-basket/${seed.storeSlug}`, {
      data: [{ slug: other.products[0].slug, variant: null, quantity: 1 }],
    });
    expect(foreign.status()).toBe(409);
    expect(
      (
        await seed.vendor.patch(`/api/v1/products/${shoes.id}`, {
          data: { stockStatus: "out_of_stock" },
        })
      ).ok(),
    ).toBeTruthy();
    await panel.getByRole("button", { name: "Prepare WhatsApp enquiry" }).click();
    await expect(panel.getByRole("alert")).toContainText("no longer available");
    await expect(chat).toHaveCount(0);
  } finally {
    await seed.vendor.dispose();
    await other.vendor.dispose();
  }
});

test("seller-entered hours appear on storefront and mobile, and can be cleared", async ({
  page,
}) => {
  const seed = await seedStorefront({ products: [] });
  try {
    const mine = await (await seed.vendor.get("/api/v1/stores/mine")).json();
    const url = `/api/v1/stores/${mine.data.stores[0].id}`;
    const weekly = "Mon–Fri 09:00–17:00";
    const exceptions = "Closed on 25 December";
    expect(
      (
        await seed.vendor.patch(url, { data: { openingHours: { weekly, timeZone: "Lagos" } } })
      ).status(),
    ).toBe(400);
    const save = await seed.vendor.patch(url, {
      data: { openingHours: { weekly, timeZone: "Africa/Lagos", exceptions } },
    });
    expect(save.ok(), await save.text()).toBeTruthy();
    await page.goto(`/store/${seed.storeSlug}`);
    const hours = page.getByRole("region", { name: "Seller-reported opening hours" });
    await expect(hours).toContainText("Africa/Lagos");
    await expect(hours).toContainText(exceptions);
    const mobile = await (await page.request.get(`/api/v1/mobile/stores/${seed.storeSlug}`)).json();
    expect(mobile.data.store.openingHours).toEqual({
      weekly,
      timeZone: "Africa/Lagos",
      exceptions,
    });
    expect((await seed.vendor.patch(url, { data: { openingHours: null } })).ok()).toBeTruthy();
    await page.reload();
    await expect(hours).toHaveCount(0);
  } finally {
    await seed.vendor.dispose();
  }
});
