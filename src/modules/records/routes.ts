import { Hono } from "hono";
import { getDb } from "~/lib/db";
import { ok } from "~/lib/http";
import { requireUserFromRequest } from "~/modules/auth/guards";
import {
  createReceipt,
  getReceiptByToken,
  listReceipts,
  normaliseItems,
  receiptsToCsv,
  voidReceipt,
} from "./service";

/**
 * Receipts.
 *
 * Reads for the vendor are authenticated; the public read is by unguessable
 * token only. The CSV is a document download, so it sets a filename rather than
 * returning JSON — that is the one route here whose caller is a spreadsheet.
 */
export const recordRoutes = new Hono<{ Bindings: CloudflareEnvironment }>()
  .get("/receipts", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);
    const storeId = c.req.query("store") ?? undefined;
    const items = await listReceipts(db, user.id, { storeId });
    return c.json(ok({ items }));
  })

  .post("/receipts", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);
    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) {
      return c.json(
        { success: false, error: { code: "VALIDATION_ERROR", message: "Send a JSON body." } },
        400,
      );
    }
    const storeId = typeof body.storeId === "string" ? body.storeId : "";
    if (!storeId) {
      return c.json(
        { success: false, error: { code: "VALIDATION_ERROR", message: "A storeId is required." } },
        400,
      );
    }
    const created = await createReceipt(db, {
      userId: user.id,
      storeId,
      buyerName: typeof body.buyerName === "string" ? body.buyerName : null,
      buyerPhone: typeof body.buyerPhone === "string" ? body.buyerPhone : null,
      items: normaliseItems(body.items),
      deliveryMinor: Number(body.deliveryMinor ?? 0) || 0,
      note: typeof body.note === "string" ? body.note : null,
    });
    const origin = new URL(c.req.url).origin;
    return c.json(
      ok({
        ...created,
        url: `${origin}/receipt/${created.publicToken}`,
        whatsappText: `Here is your receipt from Bizz: ${origin}/receipt/${created.publicToken}`,
      }),
    );
  })

  .post("/receipts/:id/void", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);
    await voidReceipt(db, user.id, c.req.param("id"));
    return c.json(ok({ voided: true }));
  })

  /** The bookkeeper's view: every receipt as CSV. */
  .get("/receipts/export.csv", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);
    const rows = await listReceipts(db, user.id, { storeId: c.req.query("store") ?? undefined });
    const csv = receiptsToCsv(rows);
    return new Response(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="bizz-records-${new Date()
          .toISOString()
          .slice(0, 10)}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  })

  /** Public, by token. No auth: this is the link the buyer was sent. */
  .get("/public/receipts/:token", async (c) => {
    const db = getDb(c.env);
    const receipt = await getReceiptByToken(db, c.req.param("token"));
    if (!receipt) {
      return c.json(
        { success: false, error: { code: "NOT_FOUND", message: "No such receipt." } },
        404,
      );
    }
    return c.json(ok(receipt));
  });
