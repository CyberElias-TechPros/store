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

test("the development sign-in form can complete a browser session without Google", async ({
  page,
}) => {
  await page.goto("/login");
  await page
    .getByRole("textbox", { name: "Your email" })
    .fill(`preview-login-${Date.now()}@example.com`);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expect(page.getByRole("heading", { name: "Your sign-in link is ready" })).toBeVisible();
  await page.getByRole("link", { name: "click here to sign in now" }).click();
  await page.getByRole("button", { name: "Continue on the web" }).click();
  const session = await page.request.get("/api/v1/auth/me");
  expect(session.ok()).toBeTruthy();
  expect((await session.json()).success).toBe(true);
});

test("the Vite preview can be embedded by Arena but not an unrelated site", async ({ page }) => {
  const child = "https://5173-test-sandbox.e2b.app";
  const response = await page.request.get("/login", {
    headers: { Host: new URL(child).host, "X-Forwarded-Proto": "https" },
  });
  expect(response.ok()).toBeTruthy();
  const csp = response.headers()["content-security-policy"]!;
  expect(csp).toContain("frame-ancestors 'self' https://arena.ai https://*.arena.ai");
  expect(response.headers()["x-frame-options"]).toBeUndefined();

  // Drive Chromium's actual iframe/CSP check with the running server's document.
  // The simulated external hosts never receive any requests.
  const body = await response.text();
  await page.route(`${child}/**`, (route) =>
    route.request().url() === `${child}/login`
      ? route.fulfill({
          body,
          contentType: "text/html",
          headers: { "content-security-policy": csp },
        })
      : route.abort(),
  );
  for (const parent of ["https://arena.ai", "https://unrelated.test"]) {
    await page.route(`${parent}/**`, (route) =>
      route.fulfill({
        contentType: "text/html",
        body: `<iframe title="Preview" src="${child}/login"></iframe>`,
      }),
    );
  }
  const frame = page.frameLocator('iframe[title="Preview"]');
  await page.goto("https://arena.ai/");
  await expect(frame.getByRole("heading", { name: "Sign in to Bizz" })).toBeVisible();
  await expect(frame.getByRole("button", { name: "Get a development sign-in link" })).toBeVisible();
  await page.goto("https://unrelated.test/");
  await expect(frame.getByRole("heading", { name: "Sign in to Bizz" })).toHaveCount(0);
});

test("the Arena proxy keeps development links and confirmation on the HTTPS preview origin", async ({
  request,
}) => {
  const host = "5173-test-sandbox.e2b.app";
  const origin = `https://${host}`;
  const headers = { Host: host, "X-Forwarded-Proto": "https" };
  const response = await request.post("/api/v1/auth/magic-link", {
    headers,
    data: { email: `preview-proxy-${Date.now()}@example.com` },
  });
  expect(response.ok()).toBeTruthy();
  const link = new URL((await response.json()).data.devLink);
  expect(link.origin).toBe(origin);
  expect(link.pathname).toBe("/verify/app");
  const confirmed = await request.post(link.pathname, {
    headers: { ...headers, Origin: origin },
    form: { token: link.searchParams.get("token")! },
    maxRedirects: 0,
  });
  expect(confirmed.status()).toBe(303);
  expect(confirmed.headers()["set-cookie"]).toContain("store_session=");
  expect(confirmed.headers()["set-cookie"]).toContain("Secure");
});
