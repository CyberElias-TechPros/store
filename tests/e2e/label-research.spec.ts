import { expect, test } from "@playwright/test";
import { dismissDownloadPromo, seedStorefront } from "./helpers";

test("a seller can read a label locally, review it and copy two distinct prompts", async ({
  page,
  context,
}) => {
  test.setTimeout(90_000);
  await dismissDownloadPromo(page);
  const seed = await seedStorefront({ products: [] });
  try {
    await context.addCookies((await seed.vendor.storageState()).cookies);
    // Optionally exercise a packaged Worker sharing the dev fixture's local D1.
    await page.goto(
      new URL(
        "/dashboard/products/new",
        process.env.OCR_TEST_PREVIEW_URL || test.info().project.use.baseURL,
      ).href,
    );
    await page.getByRole("button", { name: "Draft better listing copy with AI" }).click();
    const evidence = page.getByRole("textbox", { name: "Product label text" });
    const draft = page.getByRole("textbox", { name: "Copyable AI prompt", exact: true });
    const research = page.getByRole("textbox", {
      name: "Copyable similar-item and keyword research prompt",
    });
    const confirmation = page.getByRole("checkbox", { name: /I checked the label text/ });
    const image = await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = 1000;
      canvas.height = 280;
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "white";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = "black";
      ctx.font = "bold 76px sans-serif";
      ctx.fillText("BLUE CERAMIC MUG", 50, 120);
      ctx.fillText("CAPACITY 350 ML", 50, 220);
      return canvas.toDataURL("image/png").split(",")[1];
    });
    const outbound: string[] = [];
    context.on("request", (request) => {
      if (request.method() === "POST" || !request.url().startsWith(new URL(page.url()).origin))
        outbound.push(request.url());
    });
    await page.locator('input[aria-label="Photo for label reading"]').setInputFiles({
      name: "synthetic-label.png",
      mimeType: "image/png",
      buffer: Buffer.from(image, "base64"),
    });
    await expect(evidence).toHaveValue(/CAPACITY 350 ML/, { timeout: 45_000 });
    await expect(draft).not.toHaveValue(/CAPACITY 350 ML/);
    await expect(research).toHaveCount(0);
    await confirmation.check();
    await expect(draft).toHaveValue(/CAPACITY 350 ML/);
    await expect(research).toHaveValue(/CAPACITY 350 ML/);
    await evidence.fill("Corrected label: 300 mL");
    await expect(confirmation).not.toBeChecked();
    await expect(draft).not.toHaveValue(/Corrected label/);
    await expect(research).toHaveCount(0);
    await page.locator('input[aria-label="Photo for label reading"]').setInputFiles({
      name: "not-a-photo.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("Not an image"),
    });
    await expect(page.getByRole("status").filter({ hasText: /Choose a JPEG/ })).toBeVisible();
    await expect(evidence).toHaveValue("Corrected label: 300 mL");
    await confirmation.check();
    await expect(research).toHaveValue(/Corrected label: 300 mL/);
    expect(outbound).toEqual([]);
  } finally {
    await seed.vendor.dispose();
  }
});
