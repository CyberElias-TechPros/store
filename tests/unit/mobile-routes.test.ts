import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { api } from "~/api/app";
import { openPreviewDatabase } from "../../server/shims/d1-sqlite";
import { openPreviewBucket } from "../../server/shims/r2-fs";

/**
 * The mobile API end to end, against the real Hono app and the preview SQLite
 * database (migrated + demo-seeded), with no network: the mailer is the
 * console sender and the magic link comes back as `devLink` because the test
 * runs outside production mode. What this pins is the contract the Android
 * app is written against: envelope shape, absolute URLs, bearer sessions.
 */

const ORIGIN = "https://bizz.name.ng";
let dir: string;
let env: CloudflareEnvironment;
const ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext;

type Envelope<T> =
  { success: true; data: T } | { success: false; error: { code: string; message: string } };

async function call<T>(
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
) {
  const request = new Request(`${ORIGIN}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      "User-Agent": "okhttp/4.12.0",
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const response = await api.fetch(request, env, ctx);
  const json = (await response.json()) as Envelope<T>;
  return { status: response.status, json };
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "mobile-api-"));
  env = {
    TOKEN_SIGNING_KEY: "test-signing-key-0123456789abcdef",
    DB: await openPreviewDatabase(join(dir, "store.db")),
    MEDIA: openPreviewBucket(join(dir, "media")),
  } as unknown as CloudflareEnvironment;
});

afterAll(() => {
  // Cleanup must not mask a failing assertion, so both closers swallow their
  // own errors — but deliberately, with a comment, not with an empty block.
  const db = env.DB as { close?: () => void };
  try {
    db.close?.();
  } catch {
    // Already closed, or the preview shim does not own the handle.
  }
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  } catch {
    // Best effort: a temp directory the OS will reclaim.
  }
});

describe("GET /api/v1/mobile/bootstrap", () => {
  it("returns categories, cities and totals in one envelope", async () => {
    const { status, json } = await call<{
      brand: { name: string; domain: string };
      categories: Array<{ slug: string; name: string; productCount: number }>;
      cities: Array<{ slug: string; city: string; productCount: number }>;
      stats: { publishedProducts: number; publishedStores: number };
    }>("GET", "/api/v1/mobile/bootstrap");
    expect(status).toBe(200);
    expect(json.success).toBe(true);
    if (!json.success) return;
    expect(json.data.brand).toEqual({ name: "Bizz", domain: "bizz.name.ng" });
    expect(json.data.categories.length).toBeGreaterThanOrEqual(10);
    expect(json.data.cities.some((c) => c.slug === "lagos")).toBe(true);
    expect(json.data.stats.publishedProducts).toBeGreaterThan(0);
  });
});

describe("GET /api/v1/mobile/products", () => {
  it("lists published products with absolute image URLs and store summaries", async () => {
    const { status, json } = await call<{
      items: Array<{
        id: string;
        slug: string;
        priceLabel: string;
        image: { thumb: string | null };
        store: { slug: string };
      }>;
      total: number;
      page: number;
      pageCount: number;
    }>("GET", "/api/v1/mobile/products?city=Lagos&sort=newest");
    expect(status).toBe(200);
    if (!json.success) throw new Error(json.error.message);
    expect(json.data.items.length).toBeGreaterThan(0);
    expect(json.data.items.length).toBeLessThanOrEqual(24);
    for (const item of json.data.items) {
      expect(item.priceLabel).toMatch(/₦/);
      expect(item.store.slug).toBeTruthy();
      if (item.image.thumb !== null)
        expect(item.image.thumb).toMatch(/^https:\/\/bizz\.name\.ng\/media\//);
    }
  });

  it("applies the same filters as the web search (in_stock, category, text)", async () => {
    const all = await call<{ total: number }>("GET", "/api/v1/mobile/products");
    const inStock = await call<{ total: number }>("GET", "/api/v1/mobile/products?in_stock=1");
    const fashion = await call<{ total: number }>(
      "GET",
      "/api/v1/mobile/products?category=fashion",
    );
    expect(all.json.success && inStock.json.success && fashion.json.success).toBe(true);
    if (!(all.json.success && inStock.json.success && fashion.json.success)) return;
    expect(inStock.json.data.total).toBeLessThan(all.json.data.total);
    expect(fashion.json.data.total).toBeGreaterThan(0);
  });
});

describe("GET /api/v1/mobile/products/:slug", () => {
  it("returns the detail with a tracked WhatsApp link and related items", async () => {
    const list = await call<{ items: Array<{ slug: string }> }>("GET", "/api/v1/mobile/products");
    if (!list.json.success) throw new Error(list.json.error.message);
    const slug = list.json.data.items[0].slug;

    const { status, json } = await call<{
      product: {
        slug: string;
        webUrl: string;
        whatsapp: { url: string | null; tracked: boolean };
        store: { slug: string; whatsappE164: string; productCount: number };
        images: unknown[];
      };
      related: unknown[];
    }>("GET", `/api/v1/mobile/products/${slug}`);
    expect(status).toBe(200);
    if (!json.success) throw new Error(json.error.message);
    expect(json.data.product.slug).toBe(slug);
    expect(json.data.product.webUrl).toBe(`https://bizz.name.ng/product/${slug}`);
    expect(json.data.product.whatsapp.tracked).toBe(true);
    expect(json.data.product.whatsapp.url).toMatch(
      /^https:\/\/bizz\.name\.ng\/go\/whatsapp\/[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.android\.[0-9a-f]{32}$/,
    );
    expect(json.data.product.store.whatsappE164).toMatch(/^\+234/);
  });

  it("404s with the error envelope for an unknown slug", async () => {
    const { status, json } = await call("GET", "/api/v1/mobile/products/does-not-exist");
    expect(status).toBe(404);
    expect(json).toEqual({
      success: false,
      error: { code: "NOT_FOUND", message: expect.any(String) },
    });
  });
});

describe("mobile sign-in flow", () => {
  it("requests a link to /verify/app, exchanges it for a bearer session, then logs out", async () => {
    const requested = await call<{ sent: boolean; verifyPath: string; devLink?: string }>(
      "POST",
      "/api/v1/mobile/auth/magic-link",
      { email: "Vendor@Example.com" },
    );
    expect(requested.status).toBe(200);
    if (!requested.json.success) throw new Error(requested.json.error.message);
    expect(requested.json.data.sent).toBe(true);
    expect(requested.json.data.verifyPath).toBe("/verify/app");
    expect(requested.json.data.devLink).toMatch(
      /^https:\/\/bizz\.name\.ng\/verify\/app\?token=[A-Za-z0-9_-]{40,}$/,
    );

    const token = new URL(requested.json.data.devLink!).searchParams.get("token")!;

    // Before exchanging: no session, so /auth/me is 401 — and a bad token is rejected.
    expect((await call("GET", "/api/v1/mobile/auth/me")).status).toBe(401);
    const bad = await call("POST", "/api/v1/mobile/auth/exchange", { token: "0".repeat(64) });
    expect(bad.status).toBe(400);
    expect(bad.json.success).toBe(false);
    if (!bad.json.success) expect(bad.json.error.code).toBe("LINK_INVALID");

    const exchanged = await call<{
      sessionToken: string;
      expiresAt: string;
      user: { email: string; role: string };
    }>("POST", "/api/v1/mobile/auth/exchange", { token });
    expect(exchanged.status).toBe(200);
    if (!exchanged.json.success) throw new Error(exchanged.json.error.message);
    expect(exchanged.json.data.sessionToken).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    expect(exchanged.json.data.user.email).toBe("vendor@example.com");
    const bearer = { Authorization: `Bearer ${exchanged.json.data.sessionToken}` };

    const me = await call<{
      user: { email: string };
      stores: unknown[];
      totals: { productCount: number };
    }>("GET", "/api/v1/mobile/auth/me", undefined, bearer);
    expect(me.status).toBe(200);
    if (!me.json.success) throw new Error(me.json.error.message);
    expect(me.json.data.user.email).toBe("vendor@example.com");
    expect(typeof me.json.data.totals.productCount).toBe("number");
    expect(Array.isArray(me.json.data.stores)).toBe(true);

    // The existing vendor endpoints accept the same bearer token.
    const mine = await call<{ products: unknown[] }>(
      "GET",
      "/api/v1/products/mine",
      undefined,
      bearer,
    );
    expect(mine.status).toBe(200);

    // Tokens are single use: a replay of the magic-link token fails.
    const replay = await call("POST", "/api/v1/mobile/auth/exchange", { token });
    expect(replay.status).toBe(400);

    const out = await call("POST", "/api/v1/mobile/auth/logout", undefined, bearer);
    expect(out.status).toBe(200);
    expect((await call("GET", "/api/v1/mobile/auth/me", undefined, bearer)).status).toBe(401);
  });

  it("rejects an invalid email and a malformed body with 400", async () => {
    expect((await call("POST", "/api/v1/mobile/auth/magic-link", { email: "nope" })).status).toBe(
      400,
    );
    expect((await call("POST", "/api/v1/mobile/auth/magic-link", {})).status).toBe(400);
  });
});

describe("stores and cities", () => {
  it("returns a store with its products, and a city with its stores", async () => {
    const store = await call<{
      store: { slug: string; webUrl: string; productCount: number };
      products: unknown[];
    }>("GET", "/api/v1/mobile/stores/mary-fashion");
    expect(store.status).toBe(200);
    if (!store.json.success) throw new Error(store.json.error.message);
    expect(store.json.data.store.webUrl).toBe("https://bizz.name.ng/store/mary-fashion");
    expect(store.json.data.products.length).toBe(store.json.data.store.productCount);

    const city = await call<{
      city: { slug: string; city: string };
      stores: unknown[];
      products: unknown[];
    }>("GET", "/api/v1/mobile/cities/lagos");
    expect(city.status).toBe(200);
    if (!city.json.success) throw new Error(city.json.error.message);
    expect(city.json.data.city.city).toMatch(/lagos/i);
    expect(city.json.data.stores.length).toBeGreaterThan(0);

    expect((await call("GET", "/api/v1/mobile/cities/atlantis")).status).toBe(404);
    expect((await call("GET", "/api/v1/mobile/stores/nope-nope")).status).toBe(404);
  });
});
