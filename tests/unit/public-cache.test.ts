import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const purgeTag = vi.hoisted(() => vi.fn(async (_tag: string) => {}));
vi.mock("@vercel/functions", () => ({ dangerouslyDeleteByTag: purgeTag }));

import { getDb, type Database } from "~/lib/db";
import { applyEnforcement } from "~/modules/moderation/service";
import { bumpProductView, bumpStoreView } from "~/modules/storefront/service";
import { resolveWhatsAppRedirect } from "~/modules/enquiries/service";
import { resolveChannelRedirect } from "~/modules/channels/redirect";
import { SHARED_NONCE, signEnquiryToken } from "~/modules/enquiries/token";
import { viewRoutes } from "~/modules/storefront/view-routes";
import { serializeEnquiryCookie } from "~/modules/reviews/service";
import { withVisit } from "~/ui/page-visit";
import { openTursoDatabase } from "../../server/shims/d1-libsql";
import {
  changesPublicPages,
  flushPurge,
  isCacheableRequest,
  isScannerProbe,
  withPublicCache,
} from "../../server/public-cache";

const ORIGIN = "https://bizz.name.ng";
const PRODUCT = "00000000-0000-4000-8000-000000000001";
const STORE = "00000000-0000-4000-8000-000000000021";
const SECRET = "test-signing-key-that-is-long-enough";

const page = (path: string, init: RequestInit = {}, response: ResponseInit = {}) => {
  const request = new Request(ORIGIN + path, init);
  return withPublicCache(request, new URL(request.url), new Response("body", response));
};
const cached = (path: string, init?: RequestInit, response?: ResponseInit) =>
  page(path, init, response).headers.has("Vercel-CDN-Cache-Control");

describe("which responses the CDN may keep", () => {
  it("keeps pages that are the same for everyone, and their data requests", () => {
    for (const path of [
      "/",
      "/_.data",
      "/?page=2",
      "/search",
      "/product/ankara-tote-bag",
      "/product/ankara-tote-bag.data",
      "/store/mary-fashion/",
      "/city/lagos",
      "/verify/mary-fashion",
      "/terms",
      "/api/v1/mobile/products/ankara-tote-bag",
    ]) {
      expect(cached(path), path).toBe(true);
    }
  });

  it("never keeps a page that belongs to one person", () => {
    for (const path of [
      "/dashboard",
      "/dashboard/products.data",
      "/login",
      "/enquiries",
      "/requests/some-private-token",
      "/booking/token",
      "/receipt/token",
      "/verify/app",
      "/verify/app.data",
      "/auth/verify",
      "/go/whatsapp/token",
      "/report/ankara-tote-bag",
      "/healthz",
      "/api/v1/auth/me",
      "/api/v1/mobile/auth/me",
      "/api/v1/mobile/vendor/requests",
      "/api/v1/products/mine",
    ]) {
      expect(cached(path), path).toBe(false);
    }
  });

  it("does not keep writes, signed-in API reads, cookies or errors", () => {
    expect(cached("/", { method: "POST" })).toBe(false);
    expect(cached("/api/v1/mobile/bootstrap", { headers: { Authorization: "Bearer x" } })).toBe(
      false,
    );
    expect(cached("/", {}, { headers: { "Set-Cookie": "a=b" } })).toBe(false);
    expect(cached("/", {}, { headers: { "Cache-Control": "no-store" } })).toBe(false);
    expect(cached("/", {}, { status: 500 })).toBe(false);
    expect(cached("/", {}, { status: 503 })).toBe(false);
  });

  it("lets typed searches through so repeat demand is still logged", () => {
    const url = new URL(`${ORIGIN}/search?q=bag`);
    expect(isCacheableRequest(new Request(url), url)).toBe(false);
  });

  it("makes browsers revalidate, and tags sitemaps without changing their lifetime", () => {
    const html = page("/");
    expect(html.headers.get("Cache-Control")).toBe("public, max-age=0, must-revalidate");
    expect(html.headers.get("Vercel-Cache-Tag")).toBe("catalogue");

    const policy = "public, max-age=300, s-maxage=3600";
    const sitemap = page("/sitemap-products.xml", {}, { headers: { "Cache-Control": policy } });
    expect(sitemap.headers.get("Cache-Control")).toBe(policy);
    expect(sitemap.headers.get("Vercel-Cache-Tag")).toBe("catalogue");
  });

  it("keeps the request board briefly, because entries expire without a write", () => {
    expect(page("/requests.data").headers.get("Vercel-CDN-Cache-Control")).toBe("max-age=300");
  });

  it("keeps the route manifest every new visitor asks for", () => {
    const headers = { "Cache-Control": "public, max-age=31536000, immutable" };
    expect(cached("/__manifest?paths=%2F&version=1", {}, { headers })).toBe(true);
    expect(cached("/__manifest", {}, { status: 400 })).toBe(false);
  });

  it("can be switched off", () => {
    vi.stubEnv("PUBLIC_CDN_CACHE", "off");
    expect(cached("/")).toBe(false);
    vi.unstubAllEnvs();
  });

  it("answers scanners early without catching real pages", () => {
    for (const path of ["/wp-login.php", "/.env", "/.git/config", "/wp-admin/setup"]) {
      expect(isScannerProbe(path), path).toBe(true);
    }
    for (const path of ["/", "/product/php-t-shirt", "/robots.txt", "/.well-known/assetlinks.json"])
      expect(isScannerProbe(path), path).toBe(false);
  });
});

describe("which writes empty the cache", () => {
  it("purges for tables it has never heard of", () => {
    expect(changesPublicPages('insert into "brand_new_table" ("id") values (?)')).toBe(true);
    expect(changesPublicPages("INSERT OR IGNORE INTO cities VALUES (?)")).toBe(true);
    expect(changesPublicPages('delete from "product_images" where "id" = ?')).toBe(true);
  });

  it("ignores reads, private tables and bare counters, but not a counter with company", () => {
    expect(changesPublicPages('select "id" from "products"')).toBe(false);
    expect(changesPublicPages('insert into "user_sessions" ("id") values (?)')).toBe(false);
    expect(
      changesPublicPages(
        'update "products" set "view_count" = "products"."view_count" + 1 where "products"."id" = ?',
      ),
    ).toBe(false);
    expect(
      changesPublicPages('update "products" set "view_count" = ?, "status" = ? where "id" = ?'),
    ).toBe(true);
  });
});

describe("purging against a real libSQL database", () => {
  let dir: string;
  let d1: D1Database;
  let db: Database;

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "bizz-public-cache-"));
    d1 = (await openTursoDatabase(`file:${join(dir, "store.db")}`, undefined)) as D1Database;
    await d1.exec(readFileSync("database/seed/002-storefront.sql", "utf8"));
    db = getDb({ DB: d1 });
    await flushPurge(() => {});
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  afterEach(() => {
    purgeTag.mockReset();
    vi.useRealTimers();
  });

  const purges = async (work: () => Promise<unknown>) => {
    purgeTag.mockClear();
    await work();
    await flushPurge(() => {});
    return purgeTag.mock.calls.length;
  };
  const clicks = () =>
    d1.prepare("SELECT wa_clicks FROM products WHERE id = ?").bind(PRODUCT).first("wa_clicks");

  it("has deleted the page by the time a moderator hears that a listing is hidden", async () => {
    const act = (
      action: "product.hide" | "product.publish" | "store.suspend" | "store.reinstate",
    ) =>
      applyEnforcement(db, {
        action,
        targetId: action.startsWith("store") ? STORE : PRODUCT,
        actorUserId: null,
      });
    for (const action of [
      "product.hide",
      "product.publish",
      "store.suspend",
      "store.reinstate",
    ] as const) {
      expect(await purges(() => act(action)), action).toBe(1);
    }
    expect(purgeTag).toHaveBeenCalledWith("catalogue");
  });

  it("does not purge for visits, which would undo the cache on every page view", async () => {
    expect(
      await purges(async () => {
        await bumpProductView(db, PRODUCT);
        await bumpStoreView(db, STORE);
      }),
    ).toBe(0);
  });

  it("purges again shortly after, for a page that was rendering during the write", async () => {
    const deferred: Promise<unknown>[] = [];
    await applyEnforcement(db, { action: "product.hide", targetId: PRODUCT, actorUserId: null });
    vi.useFakeTimers();
    await flushPurge((work) => deferred.push(work));
    expect(purgeTag).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(3000);
    await Promise.all(deferred);
    expect(purgeTag).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
    await applyEnforcement(db, { action: "product.publish", targetId: PRODUCT, actorUserId: null });
  });

  it("retries a failed purge and never fails the write because of it", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    purgeTag.mockRejectedValue(new Error("429"));
    await bumpProductView(db, PRODUCT);
    await applyEnforcement(db, { action: "product.publish", targetId: PRODUCT, actorUserId: null });
    await expect(flushPurge(() => {})).resolves.toBeUndefined();
    expect(purgeTag).toHaveBeenCalledTimes(3);
    quiet.mockRestore();
  });

  it("counts each visitor once from one shared link", async () => {
    const token = await signEnquiryToken({ productId: PRODUCT, nonce: SHARED_NONCE }, SECRET);
    const click = (clickNonce: string | null) =>
      resolveWhatsAppRedirect(db, {
        token,
        clickNonce,
        secret: SECRET,
        origin: ORIGIN,
        referrerHost: null,
        count: true,
      });
    const before = Number(await clicks());
    expect((await click("visitor-one")).counted).toBe(true);
    expect((await click("visitor-one")).counted).toBe(false);
    expect((await click("visitor-two")).counted).toBe(true);
    // No JavaScript, and a nonce that is not one: both still count as a click.
    expect((await click(null)).counted).toBe(true);
    expect((await click("<script>")).counted).toBe(true);
    expect(Number(await clicks())).toBe(before + 4);
  });

  it("counts an email and a WhatsApp chat from the same visit separately", async () => {
    await d1
      .prepare(
        "INSERT INTO store_channels (id, store_id, kind, value, active, created_at, updated_at) VALUES ('c1', ?, 'email', 'a@b.test', 1, 0, 0)",
      )
      .bind(STORE)
      .run();
    const token = await signEnquiryToken({ productId: PRODUCT, nonce: SHARED_NONCE }, SECRET);
    const click = {
      token,
      clickNonce: "one-visit",
      secret: SECRET,
      origin: ORIGIN,
      referrerHost: null,
      count: true,
    };
    expect((await resolveWhatsAppRedirect(db, click)).counted).toBe(true);
    expect((await resolveChannelRedirect(db, click, "email")).counted).toBe(true);
  });

  it("counts a visit, ignores bots, and tells an enquirer they may review", async () => {
    const visit = (body: object, headers: Record<string, string> = {}) =>
      viewRoutes.request("/visits", { method: "POST", body: JSON.stringify(body), headers }, {
        DB: d1,
      } as CloudflareEnvironment);
    const views = () =>
      d1.prepare("SELECT view_count FROM products WHERE id = ?").bind(PRODUCT).first("view_count");
    const start = Number(await views());

    const first = await visit({ type: "product", id: PRODUCT, count: true });
    expect(await first.json()).toMatchObject({ data: { reviewEligibility: null } });
    await visit({ type: "product", id: PRODUCT, count: false });
    await visit({ type: "product", id: PRODUCT, count: true }, { "User-Agent": "Googlebot/2.1" });
    expect(Number(await views())).toBe(start + 1);

    const cookie = serializeEnquiryCookie([PRODUCT], { secure: true }).split(";")[0];
    const enquirer = await visit({ type: "product", id: PRODUCT, count: false }, { cookie });
    expect(await enquirer.json()).toMatchObject({
      data: { reviewEligibility: { eligible: true } },
    });

    expect((await visit({ type: "user", id: PRODUCT, count: true })).status).toBe(400);
  });
});

describe("withVisit", () => {
  it("keeps the shopper's choices and records where they came from", () => {
    expect(withVisit("/go/whatsapp/t?variant=XL&qty=2", "nonce", "search")).toBe(
      "/go/whatsapp/t?variant=XL&qty=2&n=nonce&src=search",
    );
    expect(withVisit("/go/email/t", "nonce", "unknown")).toBe("/go/email/t?n=nonce");
  });
});
