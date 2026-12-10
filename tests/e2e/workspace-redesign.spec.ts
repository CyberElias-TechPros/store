import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { BASE_URL, confirmDevSignIn, requestDevSignInLink, seedStorefront } from "./helpers";

async function expectNoHorizontalOverflow(page: Page) {
  await expect
    .poll(() =>
      page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
    )
    .toBe(0);
}

test("account and help pages remain usable on dark narrow screens", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.emulateMedia({ colorScheme: "dark" });
  for (const [path, title] of [
    ["/login", "Sign in to Bizz"],
    ["/reset-password", "Reset your password"],
    ["/verify-email", "Verify your email"],
    ["/sign-in-email-link", "Complete sign in"],
    ["/verify/app", "Sign in to Bizz"],
  ]) {
    expect((await page.goto(path))?.ok()).toBeTruthy();
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
    await expectNoHorizontalOverflow(page);
  }
  await page.goto("/how-it-works");
  const question = page.locator("#faq + div summary").first();
  await question.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("details[open]").first()).toBeVisible();
  await expect(page.getByRole("link", { name: "Read the full buying-safely guide" })).toBeVisible();
  await expectNoHorizontalOverflow(page);
});

test("browser confirmation is explicit and opens the account setup", async ({ page }) => {
  const link = await requestDevSignInLink(page.request, `account-layout-${Date.now()}@example.com`);
  await page.goto(link.href);
  await expect(page.getByRole("button", { name: "Continue on the web" })).toBeVisible();
  expect((await page.context().cookies()).some((cookie) => cookie.name === "store_session")).toBe(
    false,
  );
  await page.getByRole("button", { name: "Continue on the web" }).click();
  await page.goto("/dashboard");
  const nav = page.getByRole("navigation", { name: "Account", exact: true });
  await nav.getByRole("link", { name: "Open a store" }).click();
  await expect(page).toHaveURL(/\/dashboard\/onboarding$/);
  await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
  await expectNoHorizontalOverflow(page);
});

test("seller navigation reaches its workflows and not admin", async ({ page }) => {
  const fixture = await seedStorefront({
    products: [{ name: "Workspace listing", priceMinor: 2000 }],
  });
  try {
    await page.context().addCookies((await fixture.vendor.storageState()).cookies);
    await page.goto("/dashboard");
    const nav = page.getByRole("navigation", { name: "Shop counter" });
    await expect(page.getByRole("heading", { name: fixture.storeName, exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "View my store" })).toHaveAttribute(
      "href",
      `/store/${fixture.storeSlug}`,
    );
    // "Requests" became "Inbox" when the enquiry outcomes landed on that page:
    // it is now the screen a vendor opens after every chat, not a list of buyer
    // requests. The label is what a vendor reads, so the test reads it too.
    for (const [label, path] of [
      ["Catalogue", "products"],
      ["Inbox", "requests"],
      ["Reviews", "reviews"],
      ["Shop settings", "settings"],
      ["Points & boosts", "points"],
    ]) {
      await nav.getByRole("link", { name: label, exact: true }).click();
      await expect(page).toHaveURL(`${BASE_URL}/dashboard/${path}`);
      await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
      await expectNoHorizontalOverflow(page);
    }
    // The surfaces added with the expansion: assert each is reachable from the
    // nav and points where it claims. Their own layouts are exercised by the
    // pages' unit coverage rather than by a third overflow sweep per viewport.
    for (const [label, path] of [
      ["Customers", "customers"],
      ["Bookings", "bookings"],
      ["Receipts", "records"],
      ["Trust record", "verify"],
      ["Notifications", "notifications"],
    ]) {
      await expect(nav.getByRole("link", { name: label, exact: true })).toHaveAttribute(
        "href",
        `/dashboard/${path}`,
      );
    }
    for (const id of ["new", fixture.products[0]!.id]) {
      expect((await page.goto(`/dashboard/products/${id}`))?.ok()).toBeTruthy();
      await expect(page.getByRole("heading", { name: "Listing details" })).toBeVisible();
      await expectNoHorizontalOverflow(page);
    }
    await expect(page.getByRole("navigation", { name: "Administration" })).toHaveCount(0);
    expect((await page.request.get("/dashboard/reports")).status()).toBe(404);
  } finally {
    await fixture.vendor.dispose();
  }
});

test("admin navigation and report detail retain their separate routes", async ({ page }) => {
  test.skip(
    process.env.E2E_LOCAL_D1_ADMIN !== "1" || new URL(BASE_URL).hostname !== "127.0.0.1",
    "Requires the local D1 database and an explicit opt-in for a temporary admin fixture.",
  );
  const email = `admin-layout-${Date.now()}@example.com`;
  const link = await requestDevSignInLink(page.request, email);
  await confirmDevSignIn(page.request, link);
  const setRole = (role: "admin" | "vendor") =>
    execFileSync("npx", [
      "wrangler",
      "d1",
      "execute",
      "store-dev",
      "--local",
      "--command",
      `UPDATE users SET role='${role}' WHERE email='${email}'`,
    ]);
  const fixture = await seedStorefront({
    products: [{ name: "Report layout listing", priceMinor: 2000 }],
  });
  setRole("admin");
  try {
    const product = fixture.products[0]!;
    expect(
      (
        await page.request.post(`/report/${product.slug}`, {
          form: { reason: "counterfeit", note: "This is a layout fixture for the report review." },
          maxRedirects: 0,
        })
      ).status(),
    ).toBe(302);
    await page.goto("/dashboard/console");
    const nav = page.getByRole("navigation", { name: "Administration" });
    for (const [label, path] of [
      ["Console", "console"],
      ["Appeals", "appeals"],
      ["Reviews", "review-moderation"],
      ["Stores", "stores"],
      ["Listings", "listings"],
      ["Accounts", "users"],
      ["Payments", "payments"],
      ["Audit log", "audit"],
      ["System health", "system"],
      ["Reports", "reports"],
    ]) {
      await nav.getByRole("link", { name: label, exact: true }).click();
      await expect(page).toHaveURL(`${BASE_URL}/dashboard/${path}`);
      await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
      await expectNoHorizontalOverflow(page);
    }
    const report = page.getByRole("article").filter({ hasText: product.name });
    await report.getByRole("link", { name: "Details" }).click();
    await expect(page).toHaveURL(/\/dashboard\/reports\/[^/]+$/);
    await expect(page.getByRole("heading", { name: /^Report [a-z0-9]{8}$/i })).toBeVisible();
    await expect(page.getByRole("button", { name: "Hide listing" })).toBeVisible();
    await expectNoHorizontalOverflow(page);
  } finally {
    setRole("vendor");
    await fixture.vendor.dispose();
  }
});
