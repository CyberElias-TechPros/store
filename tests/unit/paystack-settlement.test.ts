import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { settlePaystackTransaction } from "~/modules/monetization/paystack";
import { openPreviewDatabase } from "../../server/shims/d1-sqlite";

const owner = "00000000-0000-4000-8000-000000000001";
let dir: string;
let db: D1Database;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "paystack-test-"));
  db = (await openPreviewDatabase(join(dir, "store.db"))) as D1Database;
});
afterAll(() => rmSync(dir, { force: true, recursive: true }));

async function seed(reference: string) {
  await db
    .prepare(
      `INSERT INTO payment_transactions (id, user_id, reference, amount_minor, currency, kind, meta_json, created_at, updated_at)
    VALUES (?, ?, ?, 50000, 'NGN', 'points', '{"points":25}', '', '')`,
    )
    .bind(reference, owner, reference)
    .run();
  return { reference, status: "success", currency: "NGN", amount: 50000 };
}
const balance = () =>
  db
    .prepare("SELECT points_balance FROM users WHERE id = ?")
    .bind(owner)
    .first<number>("points_balance");
const ledger = (reference: string) =>
  db
    .prepare("SELECT count(*) AS n FROM points_ledger WHERE ref_id = ?")
    .bind(reference)
    .first<number>("n");

it("credits a verified point purchase once even when verify and webhook overlap", async () => {
  const charge = await seed("bizzpay_overlap");
  const start = (await balance())!;
  expect(await settlePaystackTransaction(db, { ...charge, amount: 1 })).toMatchObject({
    ok: false,
  });
  expect(await settlePaystackTransaction(db, charge, "not-the-owner")).toMatchObject({ ok: false });
  expect(await ledger(charge.reference)).toBe(0);
  const results = await Promise.all([
    settlePaystackTransaction(db, charge, owner),
    settlePaystackTransaction(db, charge),
  ]);
  expect(results.filter((result) => result.ok && !result.alreadySettled)).toHaveLength(1);
  expect(await balance()).toBe(start + 25);
  expect(await ledger(charge.reference)).toBe(1);
  expect(await settlePaystackTransaction(db, charge)).toEqual({ ok: true, alreadySettled: true });
});

it("rolls back a partial grant so the next delivery can retry safely", async () => {
  const charge = await seed("bizzpay_retry");
  const start = (await balance())!;
  await db.exec(
    `CREATE TRIGGER stop_paystack_update BEFORE UPDATE OF points_balance ON users BEGIN SELECT RAISE(ABORT, 'test settlement failure'); END;`,
  );
  try {
    await expect(settlePaystackTransaction(db, charge)).rejects.toThrow("test settlement failure");
    expect(await ledger(charge.reference)).toBe(0);
    expect(await balance()).toBe(start);
    expect(
      await db
        .prepare("SELECT status FROM payment_transactions WHERE reference = ?")
        .bind(charge.reference)
        .first("status"),
    ).toBe("pending");
  } finally {
    await db.exec("DROP TRIGGER stop_paystack_update");
  }
  expect(await settlePaystackTransaction(db, charge)).toEqual({ ok: true });
  expect(await ledger(charge.reference)).toBe(1);
});
