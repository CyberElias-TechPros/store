import { expect, test } from "@playwright/test";

test("the sign-in link loads a new document so the popup policy takes effect", async ({ page }) => {
  await page.goto("/");
  const login = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === "/login" && response.request().isNavigationRequest(),
  );
  await page.getByRole("banner").getByRole("link", { name: "Open your store" }).click();
  expect((await login).headers()["cross-origin-opener-policy"]).toBe("same-origin-allow-popups");
});
