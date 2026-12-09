import { expect, test } from "@playwright/test";
import { dismissDownloadPromo, seedStorefront } from "./helpers";

/**
 * M4: search, city pages and the crawler-facing surface.
 *
 * The curl suite (scripts/smoke-m4.sh) covers far more ground; this spec covers
 * what only a browser can — submitting the real GET forms, and proving the
 * filters still work for a shopper with JavaScript disabled.
 */

/** Distinctive enough that no other seeded product can match it. */
const WORD = "Zephyrquill";

async function seedCatalogue() {
  return seedStorefront({
    city: "Lagos",
    products: [
      { name: `${WORD} Tote`, priceMinor: 1850000, description: "Handwoven cotton, fits a laptop" },
      { name: `${WORD} Clutch`, priceMinor: 900000, stockStatus: "out_of_stock" },
      { name: `${WORD} Draft`, priceMinor: 500000, status: "draft" },
    ],
  });
}

test.describe("Search", () => {
  test.beforeEach(async ({ page }) => {
    await dismissDownloadPromo(page);
  });

  test("the homepage search box finds published products and never drafts", async ({ page }) => {
    const seed = await seedCatalogue();
    const [tote, clutch, draft] = seed.products;

    await page.goto("/");
    await page.getByLabel("Search products").fill(WORD);
    await page.getByRole("button", { name: "Search" }).click();

    // The homepage keeps its own ?q= URL — it is a supported, indexed entry
    // point, and now runs on the same engine as /search.
    await expect(page).toHaveURL(/\?q=Zephyrquill/i);
    await expect(page.getByText(tote.name).first()).toBeVisible();
    await expect(page.getByText(clutch.name).first()).toBeVisible();
    await expect(page.getByText(draft.name)).toHaveCount(0);
  });

  test("the search page filters by availability", async ({ page }) => {
    const seed = await seedCatalogue();
    const [tote, clutch] = seed.products;

    await page.goto("/search");
    await page.getByLabel("Search products").fill(WORD);
    await page.getByRole("button", { name: "Search" }).click();

    await expect(page.getByText(tote.name).first()).toBeVisible();
    await expect(page.getByText(clutch.name).first()).toBeVisible();

    // A plain GET form: this must work without JavaScript.
    await page.getByLabel("Available only").check();
    await page.getByRole("button", { name: "Search" }).click();

    await expect(page).toHaveURL(/in_stock=1/);
    await expect(page.getByText(tote.name).first()).toBeVisible();
    await expect(page.getByText(clutch.name), "sold-out product is filtered out").toHaveCount(0);
  });

  test("a punctuation-only query browses instead of erroring", async ({ page }) => {
    await seedCatalogue();
    // Nothing tokenisable survives, so the MATCH expression would be empty —
    // a SQLite syntax error if it were ever sent. The builder returns null and
    // the route falls back to browsing the catalogue.
    await page.goto("/search?q=%21%21%21");
    await expect(page.getByRole("heading", { level: 1, name: "Browse the market" })).toBeVisible();
  });

  test("hostile query syntax renders a page rather than a 500", async ({ page }) => {
    await seedCatalogue();
    // FTS5 operators, quote breakouts and SQL comments all arrive here from a
    // search box. Whatever they mean, the answer is a page, not an error.
    for (const hostile of [
      "%22%29%20OR%20%28%22",
      "%27%20OR%201%3D1--",
      "NEAR%28a%20b%29",
      "name%3Aankara",
      "%22%22%22",
    ]) {
      const response = await page.goto(`/search?q=${hostile}`);
      expect(response?.status(), hostile).toBe(200);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    }
  });

  test("search results stay out of the index", async ({ page }) => {
    await seedCatalogue();
    await page.goto(`/search?q=${WORD}`);
    const robots = await page.locator('meta[name="robots"]').getAttribute("content");
    expect(robots, "filter combinations must not compete with product pages").toContain("noindex");
  });
});

test.describe("Crawler-facing surface", () => {
  test("robots.txt points at the sitemaps and blocks private space", async ({ request }) => {
    await seedCatalogue();
    const response = await request.get("/robots.txt");
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toContain("text/plain");

    const body = await response.text();
    expect(body).toContain("Sitemap:");
    expect(body).toContain("/sitemap.xml");
    expect(body).toContain("Disallow: /dashboard");
    expect(body).toContain("Disallow: /go/");
  });

  test("the sitemap lists published products and omits drafts", async ({ request }) => {
    const seed = await seedCatalogue();
    const [tote, , draft] = seed.products;

    const index = await request.get("/sitemap.xml");
    expect(index.status()).toBe(200);
    expect(index.headers()["content-type"]).toContain("xml");
    expect(await index.text()).toContain("<sitemapindex");

    const products = await request.get("/sitemap-products.xml");
    const body = await products.text();
    expect(body, "published product is discoverable").toContain(`/product/${tote.slug}`);
    expect(body, "a draft must never be handed to a crawler").not.toContain(
      `/product/${draft.slug}`,
    );
    expect(body).toContain("<lastmod>");
  });
});

test.describe("City pages", () => {
  test("a city with products renders and links to filtered search", async ({ page }) => {
    const seed = await seedCatalogue();

    await page.goto("/city/lagos");
    await expect(page.getByRole("heading", { level: 1, name: "Lagos" })).toBeVisible();
    await expect(page.getByText(seed.products[0].name).first()).toBeVisible();
    await expect(
      page.getByRole("link", { name: /filter & search/i }),
      "the city page hands off to /search with the city preselected",
    ).toHaveAttribute("href", /\/search\?city=Lagos/);
  });

  test("a city with nothing published 404s rather than rendering a thin page", async ({ page }) => {
    await seedCatalogue();
    const response = await page.goto(`/city/no-such-city-${Date.now()}`);
    expect(response?.status()).toBe(404);
  });
});
