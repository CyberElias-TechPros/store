import { expect, test } from "@playwright/test";
import type { BrowserContext } from "@playwright/test";
import { BASE_URL, seedStorefront } from "./helpers";
import type { Envelope } from "./helpers";

/**
 * The M3 acceptance journey (docs/implementation-plan.md §9):
 * a stranger lands on a product page, taps WhatsApp, and the vendor's chat
 * opens with product name + price + URL prefilled; the vendor sees the click.
 *
 * `wa.me` is intercepted rather than visited: what matters is the URL we hand
 * the browser, and intercepting keeps the suite hermetic and offline-safe.
 */

const PHONE = "2348012345678";
const PRICE_LABEL = "₦18,500";
const WA_ME = /^https?:\/\/wa\.me\//;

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
function expectPrefilledMessage(location: string, productName: string, productUrl: string) {
  const url = new URL(location);
  expect(url.host, "hands off to wa.me").toBe("wa.me");
  expect(url.pathname, "opens the vendor's number").toBe(`/${PHONE}`);

  const text = url.searchParams.get("text") ?? "";
  expect(text, "prefilled with the product name").toContain(productName);
  expect(text, "prefilled with the price").toContain(PRICE_LABEL);
  expect(text, "prefilled with the product URL").toContain(productUrl);
}

/** Fail with the request log instead of an opaque poll timeout. */
async function expectWhatsAppClick(capture: WhatsAppCapture) {
  try {
    await expect.poll(capture.url, { timeout: 15_000 }).not.toBeNull();
  } catch (error) {
    console.log("[diagnostics] requests seen after the click:\n" + capture.seen().join("\n"));
    throw error;
  }
  return capture.url() as string;
}

test.describe("WhatsApp enquiry journey", () => {
  test("a stranger taps WhatsApp and lands in the vendor chat with the product prefilled", async ({
    page,
  }) => {
    const seed = await seedStorefront({
      whatsappE164: `+${PHONE}`,
      products: [{ name: "E2E Ankara Tote", priceMinor: 1850000 }],
    });
    const product = seed.products[0];
    const capture = await interceptWhatsApp(page.context());

    await page.goto(`/product/${product.slug}`);

    // What a stranger sees before tapping.
    await expect(page.getByRole("heading", { level: 1, name: product.name })).toBeVisible();
    await expect(page.getByText(PRICE_LABEL).first()).toBeVisible();
    await expect(page.getByText("In stock").first()).toBeVisible();

    const cta = page.getByRole("link", { name: /order on whatsapp/i });
    await expect(cta, "CTA is a tracked deep link").toHaveAttribute("href", /^\/go\/whatsapp\/.+/);
    const href = (await cta.getAttribute("href")) as string;

    // Server half, isolated: the tracked link 302s to wa.me with the product
    // prefilled. If this fails the problem is server-side, not the click.
    const probe = await seed.vendor.get(href, { maxRedirects: 0 });
    expect(probe.status(), "tracked link redirects").toBe(302);
    expectPrefilledMessage(
      probe.headers()["location"] ?? "",
      product.name,
      `${BASE_URL}/product/${product.slug}`,
    );

    // Browser half: tapping the CTA hands that same URL to the browser.
    await cta.click();
    expectPrefilledMessage(
      await expectWhatsAppClick(capture),
      product.name,
      `${BASE_URL}/product/${product.slug}`,
    );
  });

  test("the click is counted once and appears in the vendor dashboard", async ({ browser }) => {
    const seed = await seedStorefront({
      whatsappE164: `+${PHONE}`,
      products: [{ name: "E2E Counted Tote", priceMinor: 1850000 }],
    });
    const product = seed.products[0];

    // A stranger clicks through.
    const strangerContext = await browser.newContext();
    const capture = await interceptWhatsApp(strangerContext);
    const stranger = await strangerContext.newPage();
    await stranger.goto(`/product/${product.slug}`);
    await stranger.getByRole("link", { name: /order on whatsapp/i }).click();
    await expectWhatsAppClick(capture);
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
    const row = mine.data.products.find((p) => p.slug === product.slug);
    expect(row, "vendor can see the product").toBeDefined();
    expect(row?.waClicks, "one genuine tap = one counted click").toBe(1);
    expect(row?.viewCount, "the visit was counted as a view").toBeGreaterThan(0);

    // And it is visible in the dashboard UI.
    const vendorPage = await browser.newPage({
      storageState: await seed.vendor.storageState(),
    });
    await vendorPage.goto("/dashboard");
    await expect(vendorPage.getByText("Latest WhatsApp clicks")).toBeVisible();
    await expect(vendorPage.getByText(product.name).first()).toBeVisible();
    // The M4 rollup card shares this page.
    await expect(vendorPage.getByText("Last 7 days")).toBeVisible();
    await vendorPage.close();
  });

  test("the storefront is reachable by its permanent link", async ({ page }) => {
    const seed = await seedStorefront({
      whatsappE164: `+${PHONE}`,
      products: [{ name: "E2E Storefront Tote", priceMinor: 1850000 }],
    });
    const product = seed.products[0];
    await page.goto(`/store/${seed.storeSlug}`);

    await expect(page.getByRole("heading", { level: 1, name: seed.storeName })).toBeVisible();
    const card = page.locator(`a[href="/product/${product.slug}"]`).first();
    await expect(card).toBeVisible();
    await expect(card).toContainText(product.name);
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

  // A built preview has no development magic-link response. Use a known
  // fixture on an isolated, production-mode target instead of measuring Vite's
  // unbundled modules and HMR traffic.
  const existingSlug = process.env.E2E_PERF_PRODUCT_SLUG;
  const seed = existingSlug
    ? null
    : await seedStorefront({
        whatsappE164: `+${PHONE}`,
        products: [{ name: "E2E Perf Tote", priceMinor: 1850000 }],
      });
  const slug = existingSlug ?? seed!.products[0].slug;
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

  try {
    const response = await page.goto(`/product/${encodeURIComponent(slug)}`, {
      waitUntil: "commit",
    });
    expect(response?.ok(), "the fixture listing exists on the target").toBe(true);
    await page.waitForFunction(() => (window as unknown as { __lcp: number }).__lcp > 0);
    // End the observation when a real buyer can see the heading and act on the
    // listing. Do not block on fonts, telemetry or unrelated resources.
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByRole("link", { name: /order on whatsapp/i })).toBeVisible();
    const lcp = await page.evaluate(() => (window as unknown as { __lcp: number }).__lcp);
    console.log(`[LCP] product page under simulated slow 3G: ${Math.round(lcp)} ms`);
  } finally {
    await seed?.vendor.dispose();
  }
});
