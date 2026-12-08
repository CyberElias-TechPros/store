import { expect, test } from "@playwright/test";
import { seedStorefront, type Envelope } from "./helpers";

test("a seller keeps private work and is warned to check the catalogue after an unconfirmed save", async ({
  page,
  context,
}) => {
  const first = await seedStorefront({ products: [] });
  const second = await seedStorefront({ products: [] });
  const name = `Blue enamel mug ${first.run}`;
  try {
    const selectVendor = async (fixture: typeof first) => {
      await context.clearCookies();
      await context.addCookies((await fixture.vendor.storageState()).cookies);
      await page.goto("/dashboard/products/new");
    };
    await selectVendor(first);
    await page.getByLabel("Product name", { exact: false }).fill(name);
    await page.getByPlaceholder("35000").fill("5000");
    await expect(page.getByRole("button", { name: "Save private draft" })).toBeEnabled();

    // Keep the browser's storage while changing the signed-in account.
    await selectVendor(second);
    await expect(page.getByLabel("Product name", { exact: false })).toHaveValue("");
    await selectVendor(first);
    await expect(page.getByText("Draft restored on this device.")).toBeVisible();
    await expect(page.getByLabel("Product name", { exact: false })).toHaveValue(name);

    let acceptedId: string | undefined;
    await page.route(
      "**/api/v1/products",
      async (route) => {
        if (route.request().method() !== "POST") return route.continue();
        const response = await route.fetch();
        const body = (await response.json()) as Envelope<{ product: { id: string } }>;
        expect(body.success).toBe(true);
        acceptedId = body.data.product.id;
        // The server committed the write, but the client did not get the reply.
        await route.abort();
      },
      { times: 1 },
    );
    await page.getByRole("button", { name: "Save private draft" }).click();
    await expect(page.getByText(/Check your catalogue before trying again/)).toBeVisible();
    expect(acceptedId).toBeTruthy();
    await page.reload();
    await expect(page.getByText("Draft restored on this device.")).toBeVisible();
    await expect(page.getByLabel("Product name", { exact: false })).toHaveValue(name);
    const body = (await (await first.vendor.get("/api/v1/products/mine")).json()) as Envelope<{
      products: Array<{ id: string; name: string; status: string }>;
    }>;
    expect(body.data.products).toHaveLength(1);
    expect(body.data.products[0]).toMatchObject({ id: acceptedId, name, status: "draft" });
  } finally {
    await first.vendor.dispose();
    await second.vendor.dispose();
  }
});
