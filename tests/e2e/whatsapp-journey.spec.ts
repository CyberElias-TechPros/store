import { expect, test, request as playwrightRequest } from "@playwright/test";
import type { APIRequestContext, BrowserContext } from "@playwright/test";

/**
 * The M3 acceptance journey (docs/implementation-plan.md §9):
 * a stranger lands on a product page, taps WhatsApp, and the vendor's chat
 * opens with product name + price + URL prefilled; the vendor sees the click.
 *
 * `wa.me` is intercepted rather than visited: what matters is the URL we hand
 * the browser, and intercepting keeps the suite hermetic and offline-safe.
 */

const BASE_URL = process.env.BASE_URL ?? "http://127.0.0.1:5173";
const PHONE = "2348012345678";
const PRICE_LABEL = "₦18,500";
const WA_ME = /^https?:\/\/wa\.me\//;

type Envelope<T> = { success: boolean; data: T; error?: { code: string; message: string } };

type Seed = {
  vendor: APIRequestContext;
  storeSlug: string;
  productSlug: string;
  productName: string;
};

/** Create a signed-in vendor with one published product, via the dev API. */
async function seedPublishedProduct(): Promise<Seed> {
  const vendor = await playwrightRequest.newContext({ baseURL: BASE_URL });
  const run = Date.now();

  const linkBody = await vendor
    .post("/api/v1/auth/magic-link", { data: { email: `e2e-${run}@example.com` } })
    .then((r) => r.json() as Promise<Envelope<{ devLink?: string }>>);
  const devLink = linkBody.data.devLink;
  if (!devLink) {
    throw new Error(
      "No devLink returned — magic links only expose it outside production. Run these tests against a dev server.",
    );
  }
  await vendor.get(devLink); // session cookie is stored on this context

  const categories = await vendor
    .get("/api/v1/categories")
    .then(
      (r) => r.json() as Promise<Envelope<{ categories: Array<{ id: string; slug: string }> }>>,
    );
  const categoryId = categories.data.categories[0]?.id;
  if (!categoryId) throw new Error("No categories seeded — run npm run db:seed:local");

  const storeSlug = `e2e-store-${run}`;
  const storeResponse = await vendor.post("/api/v1/stores", {
    data: {
      businessName: "E2E Store",
      slug: storeSlug,
      whatsappE164: `+${PHONE}`,
      city: "Lagos",
      categoryId,
    },
  });
  expect(storeResponse.ok(), await storeResponse.text()).toBeTruthy();

  const productName = `E2E Ankara Tote ${run}`;
  const productBody = await vendor
    .post("/api/v1/products", {
      data: {
        name: productName,
        priceMinor: 1850000,
        categoryId,
        stockStatus: "in_stock",
        status: "published",
      },
    })
    .then((r) => r.json() as Promise<Envelope<{ product: { id: string; slug: string } }>>);
  expect(productBody.success, JSON.stringify(productBody.error)).toBeTruthy();

  return { vendor, storeSlug, productSlug: productBody.data.product.slug, productName };
}

type WhatsAppCapture = {
  /** The wa.me URL handed to the browser, or null while we wait. */
  url: () => string | null;
  /** Every URL seen, for diagnostics when nothing is captured. */
  seen: () => string[];
};

/**
 * Capture the wa.me URL the browser is sent to.
 *
 * Two mechanisms, because the CTA opens in a new tab (`target="_blank"`): a
 * context-wide `request` listener sees every request including popups, and the
 * route fulfils with a stub so nothing reaches the real network.
 */
async function interceptWhatsApp(context: BrowserContext): Promise<WhatsAppCapture> {
  let captured: string | null = null;
  const requests: string[] = [];

  const observe = (url: string) => {
    requests.push(url);
    if (!captured && WA_ME.test(url)) captured = url;
  };

  context.on("request", (request) => observe(request.url()));
  await context.route(WA_ME, async (route) => {
    observe(route.request().url());
    await route.fulfill({
      status: 200,
      contentType: "text/html",
      body: "<!doctype html><title>wa.me intercepted by test</title>",
    });
  });

  return {
    url: () => captured,
    seen: () => requests.filter((url) => !url.includes("/assets/")),
  };
}

/** Assert the prefilled message carries the three things the AC names. */
function expectPrefilledMessage(location: string, seed: Seed) {
  const url = new URL(location);
  expect(url.host, "hands off to wa.me").toBe("wa.me");
  expect(url.pathname, "opens the vendor's number").toBe(`/${PHONE}`);

  const text = url.searchParams.get("text") ?? "";
  expect(text, "prefilled with the product name").toContain(seed.productName);
  expect(text, "prefilled with the price").toContain(PRICE_LABEL);
  expect(text, "prefilled with the product URL").toContain(
    `${BASE_URL}/product/${seed.productSlug}`,
  );
}

test.describe("WhatsApp enquiry journey", () => {
  test("a stranger taps WhatsApp and lands in the vendor chat with the product prefilled", async ({
    page,
  }) => {
    const seed = await seedPublishedProduct();
    const capture = await interceptWhatsApp(page.context());

    await page.goto(`/product/${seed.productSlug}`);

    // What a stranger sees before tapping.
    await expect(page.getByRole("heading", { level: 1, name: seed.productName })).toBeVisible();
    await expect(page.getByText(PRICE_LABEL).first()).toBeVisible();
    await expect(page.getByText("In stock").first()).toBeVisible();

    const cta = page.getByRole("link", { name: /order on whatsapp/i });
    await expect(cta, "CTA is a tracked deep link").toHaveAttribute("href", /^\/go\/whatsapp\/.+/);
    const href = (await cta.getAttribute("href")) as string;

    // Server half, isolated: the tracked link 302s to wa.me with the product
    // prefilled. If this fails the problem is server-side, not the click.
    const probe = await seed.vendor.get(href, { maxRedirects: 0 });
    expect(probe.status(), "tracked link redirects").toBe(302);
    expectPrefilledMessage(probe.headers()["location"] ?? "", seed);

    // Browser half: tapping the CTA hands that same URL to the browser.
    await cta.click();
    try {
      await expect.poll(capture.url, { timeout: 15_000 }).not.toBeNull();
    } catch (error) {
      console.log("[diagnostics] requests seen after the click:\n" + capture.seen().join("\n"));
      throw error;
    }
    expectPrefilledMessage(capture.url() as string, seed);
  });

  test("the click is counted once and appears in the vendor dashboard", async ({ browser }) => {
    const seed = await seedPublishedProduct();

    // A stranger clicks through.
    const strangerContext = await browser.newContext();
    const capture = await interceptWhatsApp(strangerContext);
    const stranger = await strangerContext.newPage();
    await stranger.goto(`/product/${seed.productSlug}`);
    await stranger.getByRole("link", { name: /order on whatsapp/i }).click();
    try {
      await expect.poll(capture.url, { timeout: 15_000 }).not.toBeNull();
    } catch (error) {
      console.log("[diagnostics] requests seen after the click:\n" + capture.seen().join("\n"));
      throw error;
    }
    await strangerContext.close();

    // The vendor's counters moved by exactly one.
    const mine = await seed.vendor.get("/api/v1/products/mine").then(
      (r) =>
        r.json() as Promise<
          Envelope<{
            products: Array<{ slug: string; waClicks: number; viewCount: number }>;
          }>
        >,
    );
    const row = mine.data.products.find((p) => p.slug === seed.productSlug);
    expect(row, "vendor can see the product").toBeDefined();
    expect(row?.waClicks, "one genuine tap = one counted click").toBe(1);
    expect(row?.viewCount, "the visit was counted as a view").toBeGreaterThan(0);

    // And it is visible in the dashboard UI.
    const vendorPage = await browser.newPage({
      storageState: await seed.vendor.storageState(),
    });
    await vendorPage.goto("/dashboard");
    await expect(vendorPage.getByText("Latest WhatsApp clicks")).toBeVisible();
    await expect(vendorPage.getByText(seed.productName).first()).toBeVisible();
    await vendorPage.close();
  });

  test("the storefront is reachable by its permanent link", async ({ page }) => {
    const seed = await seedPublishedProduct();
    await page.goto(`/store/${seed.storeSlug}`);

    await expect(page.getByRole("heading", { level: 1, name: "E2E Store" })).toBeVisible();
    const card = page.locator(`a[href="/product/${seed.productSlug}"]`).first();
    await expect(card).toBeVisible();
    await expect(card).toContainText(seed.productName);
  });
});

/**
 * The AC's performance half: LCP < 2.5s on slow 3G.
 *
 * Guarded, because a throttled desktop is only a proxy — the number that
 * matters comes from a real mid-range Android on a real network. Run with
 * E2E_PERF=1 against staging and treat the printed figure as the measurement.
 */
test("product page LCP under simulated slow 3G", async ({ page }) => {
  test.skip(
    process.env.E2E_PERF !== "1",
    "Set E2E_PERF=1 to measure; thresholds need calibration on real hardware.",
  );

  const seed = await seedPublishedProduct();
  const client = await page.context().newCDPSession(page);
  await client.send("Network.enable");
  // Slow 3G: 400ms RTT, ~1.6 Mbps down / 750 Kbps up, plus 4x CPU throttle.
  await client.send("Network.emulateNetworkConditions", {
    offline: false,
    latency: 400,
    downloadThroughput: (1.6 * 1024 * 1024) / 8,
    uploadThroughput: (750 * 1024) / 8,
  });
  await client.send("Emulation.setCPUThrottlingRate", { rate: 4 });

  await page.addInitScript(() => {
    const w = window as unknown as { __lcp: number };
    w.__lcp = 0;
    new PerformanceObserver((list) => {
      const entries = list.getEntries();
      const last = entries[entries.length - 1];
      if (last) w.__lcp = last.startTime;
    }).observe({ type: "largest-contentful-paint", buffered: true });
  });

  await page.goto(`/product/${seed.productSlug}`, { waitUntil: "load" });
  await page.waitForTimeout(3_000);

  const lcp = await page.evaluate(() => (window as unknown as { __lcp: number }).__lcp);
  console.log(`[LCP] product page under simulated slow 3G: ${Math.round(lcp)} ms`);
  expect(lcp, "LCP was recorded").toBeGreaterThan(0);
});
