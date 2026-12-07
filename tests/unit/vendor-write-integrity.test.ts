import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { opsRoutes } from "~/modules/ops/routes";
import { runDailyRollup } from "~/modules/analytics/rollup";
import { productRoutes } from "~/modules/products/routes";
import { applyEnforcement } from "~/modules/moderation/service";
import { storeRoutes } from "~/modules/stores/routes";
import { createAppeal, decideAppeal } from "~/modules/moderation/appeals";
import { createSession } from "~/modules/auth/session";
import { getDb } from "~/lib/db";
import {
  applyReferralCode,
  boostProduct,
  claimDailyCheckin,
  ensureReferralCode,
  rewardReferrerForStoreOpened,
} from "~/modules/monetization/points";
import { monetizationRoutes } from "~/modules/monetization/routes";
import { createProductSchema } from "~/modules/products/schema";
import { createProduct, duplicateProduct, patchProduct } from "~/modules/products/service";
import { getPublishedProductBySlug } from "~/modules/storefront/service";
import { openTursoDatabase } from "../../server/shims/d1-libsql";
import { openPreviewDatabase } from "../../server/shims/d1-sqlite";

const owner = "00000000-0000-4000-8000-000000000001";
const other = "00000000-0000-4000-8000-000000000002";
const third = "00000000-0000-4000-8000-000000000003";
const productId = owner;
const draftInput = createProductSchema.parse({
  name: "Synthetic blue test bag",
  priceMinor: 10000,
  status: "draft",
  images: [`products/${owner}`],
});
const key = "10000000-0000-4000-8000-000000000001";

describe.each(["SQLite", "libSQL"])("vendor write integrity: %s", (engine) => {
  let dir: string;
  let db: D1Database;
  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "bizz-vendor-integrity-"));
    const file = join(dir, "store.db");
    if (engine === "SQLite") db = (await openPreviewDatabase(file)) as D1Database;
    else {
      db = (await openTursoDatabase(`file:${file}`, undefined)) as D1Database;
      await db.exec(readFileSync("database/seed/002-storefront.sql", "utf8"));
    }
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  const balance = (user: string) =>
    db
      .prepare("SELECT points_balance FROM users WHERE id = ?")
      .bind(user)
      .first<number>("points_balance");
  const receipts = (reason: string) =>
    db
      .prepare("SELECT count(*) AS n FROM points_ledger WHERE reason = ?")
      .bind(reason)
      .first<number>("n");

  it("does not double-count overlapping rollups and records a zero-traffic heartbeat", async () => {
    const dbAccess = getDb({ DB: db });
    const now = new Date("2026-12-01T00:17:00Z");
    const initial = await db
      .prepare("SELECT SUM(view_count) AS views FROM products")
      .first<number>("views");
    const results = await Promise.all([
      runDailyRollup(dbAccess, now),
      runDailyRollup(dbAccess, now),
    ]);
    expect(results.reduce((total, run) => total + run.views, 0)).toBe(initial);
    expect(await db.prepare("SELECT SUM(views) AS n FROM daily_stats").first("n")).toBe(initial);
    await db
      .prepare("UPDATE products SET wa_clicks=wa_clicks+1, view_count=view_count-1 WHERE id=?")
      .bind(productId)
      .run();
    const tomorrow = new Date("2026-12-02T00:17:00Z");
    expect(await runDailyRollup(dbAccess, tomorrow)).toMatchObject({ views: 0, waClicks: 1 });
    await db
      .prepare("UPDATE products SET view_count=view_count+1 WHERE id=?")
      .bind(productId)
      .run();
    const later = new Date("2026-12-03T00:17:00Z");
    expect(await runDailyRollup(dbAccess, later)).toMatchObject({ views: 0, waClicks: 0 });
    expect(
      await db.prepare("SELECT last_run_ms FROM analytics_rollup_health").first("last_run_ms"),
    ).toBe(later.getTime());
  });

  it("requires a cron secret before running a deployment-triggered rollup", async () => {
    const env = { DB: db, CRON_SECRET: "fixture-very-long-rollup-secret" } as CloudflareEnvironment;
    const request = (authorization?: string) =>
      opsRoutes.request(
        "/cron/daily-rollup",
        { headers: authorization ? { authorization } : {} },
        env,
      );
    expect((await request()).status).toBe(401);
    expect((await request("Bearer incorrect")).status).toBe(401);
    const result = await request(`Bearer ${env.CRON_SECRET}`);
    expect(result.status).toBe(200);
    expect(result.headers.get("Cache-Control")).toBe("no-store");
    expect(await result.json()).toMatchObject({ success: true, data: { products: 0 } });
  });

  it("rolls back day claims on a ledger/balance write failure and only credits one retry", async () => {
    const before = await balance(owner);
    await db.exec(
      "CREATE TRIGGER stop_daily BEFORE UPDATE OF points_balance ON users BEGIN SELECT RAISE(ABORT, 'balance write failed'); END;",
    );
    try {
      await expect(claimDailyCheckin(db, owner)).rejects.toThrow();
      expect(await receipts("daily_checkin")).toBe(0);
      expect(await balance(owner)).toBe(before);
    } finally {
      await db.exec("DROP TRIGGER stop_daily");
    }
    const results = await Promise.all(
      Array.from({ length: 4 }, () => claimDailyCheckin(db, owner)),
    );
    expect(results.filter((r) => r.claimed)).toHaveLength(1);
    expect(await balance(owner)).toBe(before! + 10);
  });

  it("returns a real referral code and applies both rewards once, including store-open retries", async () => {
    const codes = await Promise.all(Array.from({ length: 4 }, () => ensureReferralCode(db, owner)));
    expect(new Set(codes).size).toBe(1);
    const code = codes[0]!;
    const start = (await balance(owner))!;
    const inviteeStart = (await balance(other))!;
    await db.exec(
      "CREATE TRIGGER stop_referral BEFORE INSERT ON points_ledger WHEN NEW.reason = 'referral_signup' BEGIN SELECT RAISE(ABORT, 'referral write failed'); END;",
    );
    try {
      await expect(applyReferralCode(db, other, code)).rejects.toThrow();
      expect(await receipts("referral_welcome")).toBe(0);
      expect(await balance(other)).toBe(inviteeStart);
    } finally {
      await db.exec("DROP TRIGGER stop_referral");
    }
    expect(await applyReferralCode(db, owner, code)).toMatchObject({ ok: false });
    const attempts = await Promise.all(
      Array.from({ length: 3 }, () => applyReferralCode(db, other, code)),
    );
    expect(attempts.filter((r) => r.ok)).toHaveLength(1);
    expect(await balance(owner)).toBe(start + 50);
    expect(await balance(other)).toBe(inviteeStart + 50);
    const results = await Promise.all(
      Array.from({ length: 3 }, () => rewardReferrerForStoreOpened(db, other)),
    );
    expect(results.reduce((total, row) => total + row.awarded, 0)).toBe(100);
    expect(await balance(owner)).toBe(start + 150);
  });

  it("does not charge for a failed, unauthorized, unpublished or duplicate boost", async () => {
    await db.prepare("UPDATE users SET points_balance = 200 WHERE id = ?").bind(owner).run();
    expect(await boostProduct(db, third, productId, "featured")).toMatchObject({ ok: false });
    await db.prepare("UPDATE products SET status='draft' WHERE id=?").bind(productId).run();
    expect(await boostProduct(db, owner, productId, "featured")).toMatchObject({
      ok: false,
      error: expect.stringContaining("Publish"),
    });
    await db.prepare("UPDATE products SET status='published' WHERE id=?").bind(productId).run();
    await db.exec(
      "CREATE TRIGGER stop_boost BEFORE INSERT ON points_ledger WHEN NEW.reason = 'boost_featured' BEGIN SELECT RAISE(ABORT, 'boost ledger failed'); END;",
    );
    try {
      await expect(boostProduct(db, owner, productId, "featured")).rejects.toThrow();
      expect(await balance(owner)).toBe(200);
      expect(await db.prepare("SELECT count(*) AS n FROM product_boosts").first("n")).toBe(0);
    } finally {
      await db.exec("DROP TRIGGER stop_boost");
    }
    const results = await Promise.all(
      Array.from({ length: 3 }, () => boostProduct(db, owner, productId, "featured")),
    );
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(await receipts("boost_featured")).toBe(1);
    expect(await balance(owner)).toBe(150);
  });

  it("replays a listing save and its photos once, with tenant-isolated keys", async () => {
    const service = getDb({ DB: db });
    await db.exec(
      "CREATE TRIGGER stop_photos BEFORE INSERT ON product_images BEGIN SELECT RAISE(ABORT, 'photo write failed'); END;",
    );
    try {
      await expect(createProduct(service, other, draftInput, key)).rejects.toThrow();
      expect(
        await db.prepare("SELECT id FROM products WHERE creation_key = ?").bind(key).first(),
      ).toBeNull();
    } finally {
      await db.exec("DROP TRIGGER stop_photos");
    }
    const [first, retry] = await Promise.all([
      createProduct(service, other, draftInput, key),
      createProduct(service, other, draftInput, key),
    ]);
    expect(retry).toEqual(first);
    await expect(
      createProduct(
        service,
        other,
        { ...draftInput, name: "Edited after the response was lost" },
        key,
      ),
    ).rejects.toMatchObject({ status: 409, code: "LISTING_SAVE_CONFLICT" });
    expect(
      await db
        .prepare("SELECT count(*) AS n FROM product_images WHERE product_id=?")
        .bind(first.id)
        .first("n"),
    ).toBe(1);
    expect(await getPublishedProductBySlug(service, first.slug)).toBeNull();
    expect(
      (
        await createProduct(
          service,
          third,
          { ...draftInput, name: "Synthetic second store bag" },
          key,
        )
      ).id,
    ).not.toBe(first.id);
  });

  it("allows correcting hidden copy but refuses to change visibility or duplicate", async () => {
    const service = getDb({ DB: db });
    await db.prepare("UPDATE products SET status='hidden' WHERE id=?").bind(productId).run();
    await expect(
      patchProduct(service, owner, productId, { status: "draft" }),
    ).rejects.toMatchObject({ code: "MODERATION_LOCKED" });
    await expect(
      patchProduct(service, owner, productId, { status: "published" }),
    ).rejects.toMatchObject({ code: "MODERATION_LOCKED" });
    await expect(duplicateProduct(service, owner, productId)).rejects.toMatchObject({
      code: "MODERATION_LOCKED",
    });
    await patchProduct(service, owner, productId, { name: "Updated factual description" });
    expect(
      await db.prepare("SELECT status FROM products WHERE id=?").bind(productId).first("status"),
    ).toBe("hidden");
    expect(await getPublishedProductBySlug(service, "leather-handbag-123")).toBeNull();
  });
  it("keeps native appeals owner-only, deduplicated and atomic with the audit trail", async () => {
    const service = getDb({ DB: db });
    await db.prepare("UPDATE products SET status = 'hidden' WHERE id = ?").bind(productId).run();
    const [seller, outsider] = await Promise.all([
      createSession(service, owner),
      createSession(service, other),
    ]);
    const fetch = (path: string, token?: string, method = "GET") =>
      productRoutes.request(
        path,
        {
          method,
          headers: {
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
            "Content-Type": "application/json",
          },
          body:
            method === "POST"
              ? JSON.stringify({
                  message: "Please check this synthetic appeal evidence carefully.",
                })
              : undefined,
        },
        { DB: db } as CloudflareEnvironment,
      );
    const detail = `/${productId}`;
    const path = `${detail}/appeal`;
    expect((await fetch(detail)).status).toBe(401);
    expect((await fetch(path, outsider.token, "POST")).status).toBe(404);
    expect((await fetch(detail, outsider.token)).status).toBe(404);
    await db.exec(
      "CREATE TRIGGER stop_appeal BEFORE INSERT ON audit_logs WHEN NEW.action = 'appeal.opened' BEGIN SELECT RAISE(ABORT, 'audit failed'); END;",
    );
    try {
      await expect(
        createAppeal(service, {
          storeId: "00000000-0000-4000-8000-000000000021",
          targetId: productId,
          targetType: "product",
          message: "Please check synthetic rollback evidence carefully.",
        }),
      ).rejects.toThrow("audit failed");
      expect(await (await fetch(detail, seller.token)).json()).toMatchObject({
        data: { appealStatus: null },
      });
    } finally {
      await db.exec("DROP TRIGGER stop_appeal");
    }
    const attempts = await Promise.all([
      fetch(path, seller.token, "POST"),
      fetch(path, seller.token, "POST"),
    ]);
    expect(attempts.map((r) => r.status).sort()).toEqual([201, 409]);
    const body = (await attempts.find((r) => r.status === 201)!.json()) as {
      data: { appeal: { id: string } };
    };
    expect(await (await fetch(detail, seller.token)).json()).toMatchObject({
      data: { appealStatus: "open" },
    });
    const appealId = body.data.appeal.id;
    const decisions = await Promise.allSettled([
      decideAppeal(service, { appealId, decision: "overturned", actorUserId: third }),
      decideAppeal(service, { appealId, decision: "overturned", actorUserId: third }),
    ]);
    expect(decisions.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await (await fetch(detail, seller.token)).json()).toMatchObject({
      data: { appealStatus: "overturned", product: { status: "published" } },
    });
    expect(
      await db
        .prepare("SELECT count(*) AS n FROM audit_logs WHERE target = ? AND action LIKE 'appeal.%'")
        .bind(productId)
        .first("n"),
    ).toBe(2);
  });
  it("lets the owner appeal a suspension without undoing newer enforcement", async () => {
    const access = getDb({ DB: db });
    const storeId = "00000000-0000-4000-8000-000000000021";
    await applyEnforcement(access, {
      action: "store.suspend",
      targetId: storeId,
      actorUserId: third,
    });
    const [seller, outsider] = await Promise.all([
      createSession(access, owner),
      createSession(access, other),
    ]);
    const call = (token: string, method: string) =>
      storeRoutes.request(
        `/${storeId}/appeal`,
        {
          method,
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body:
            method === "POST"
              ? JSON.stringify({ message: "Please review this synthetic store suspension appeal." })
              : undefined,
        },
        { DB: db } as CloudflareEnvironment,
      );
    expect((await call(outsider.token, "GET")).status).toBe(404);
    expect((await call(outsider.token, "POST")).status).toBe(404);
    expect(await (await call(seller.token, "GET")).json()).toMatchObject({
      data: { storeStatus: "suspended", appealStatus: null },
    });
    const created = await call(seller.token, "POST");
    expect(created.status).toBe(201);
    const {
      data: {
        appeal: { id: appealId },
      },
    } = (await created.json()) as { data: { appeal: { id: string } } };
    await applyEnforcement(access, {
      action: "store.suspend",
      targetId: storeId,
      actorUserId: third,
    });
    await db.prepare("UPDATE appeals SET created_at = 1 WHERE id = ?").bind(appealId).run();
    await expect(
      decideAppeal(access, { appealId, decision: "overturned", actorUserId: third }),
    ).rejects.toMatchObject({ code: "NEWER_ENFORCEMENT" });
    expect(await (await call(seller.token, "GET")).json()).toMatchObject({
      data: { storeStatus: "suspended", appealStatus: "open" },
    });
    await decideAppeal(access, { appealId, decision: "upheld", actorUserId: third });
    expect(await (await call(seller.token, "GET")).json()).toMatchObject({
      data: { storeStatus: "suspended", appealStatus: "upheld" },
    });
  });
});

it("retires client-reported ad awards without touching the database", async () => {
  const res = await monetizationRoutes.request("/reward-ad", { method: "POST" });
  expect(res.status).toBe(410);
  expect(await res.json()).toMatchObject({
    success: false,
    error: { code: "REWARDED_AD_UNAVAILABLE" },
  });
});
