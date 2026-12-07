import { expect, test } from "@playwright/test";

test("a link requested on the web finishes in a fresh browser without asking for email", async ({
  page,
  browser,
}) => {
  await page.goto("/login");
  await page.getByLabel("Your email").fill(`magic-link-${crypto.randomUUID()}@example.com`);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  const devLink = page.getByRole("link", { name: "click here to sign in now" });
  await expect(devLink).toHaveAttribute("href", /\/verify\/app\?token=/);
  const href = (await devLink.getAttribute("href"))!;

  // No local storage or cookies from the browser that requested the link.
  const fresh = await browser.newContext();
  try {
    const landing = await fresh.newPage();
    await landing.goto(href);
    await expect(landing.getByRole("textbox")).toHaveCount(0);
    await landing.getByRole("button", { name: "Continue on the web" }).click();
    await expect(landing).toHaveURL(/\/dashboard$/);
  } finally {
    await fresh.close();
  }
});
