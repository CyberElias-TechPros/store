import { Hono } from "hono";
import { getDb } from "~/lib/db";
import { ok } from "~/lib/http";
import { requireUserFromRequest } from "~/modules/auth/guards";
import {
  getNotificationPrefs,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  setNotificationPrefs,
  unreadNotificationCount,
} from "./service";
import { listSavedItems, removeSavedItem, saveItem } from "~/modules/watch/service";
import { parseSearchFilters } from "~/modules/search/query";
import {
  describeSavedSearch,
  listSavedSearches,
  removeSavedSearch,
  saveSearch,
} from "~/modules/search/saved-searches";

/**
 * Notifications, preferences and saved items.
 *
 * All authenticated: a notification is always about a person, and there is no
 * public read. Saved items live here too because they are the same promise
 * ("we will tell you") seen from the shopper's side.
 */
export const notificationRoutes = new Hono<{ Bindings: CloudflareEnvironment }>()
  .get("/notifications", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);
    const unreadOnly = c.req.query("unread") === "1";
    const limit = Number.parseInt(c.req.query("limit") ?? "30", 10);
    const [items, unread] = await Promise.all([
      listNotifications(db, user.id, { unreadOnly, limit: Number.isFinite(limit) ? limit : 30 }),
      unreadNotificationCount(db, user.id),
    ]);
    return c.json(ok({ items, unread }));
  })

  .post("/notifications/:id/read", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);
    const changed = await markNotificationRead(db, user.id, c.req.param("id"));
    return c.json(ok({ changed, unread: await unreadNotificationCount(db, user.id) }));
  })

  .post("/notifications/read-all", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);
    const changed = await markAllNotificationsRead(db, user.id);
    return c.json(ok({ changed, unread: 0 }));
  })

  .get("/notifications/preferences", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);
    return c.json(ok(await getNotificationPrefs(db, user.id)));
  })

  .put("/notifications/preferences", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);
    const body = (await c.req.json().catch(() => null)) as {
      email?: unknown;
      push?: unknown;
    } | null;
    if (!body) return c.json(ok(await getNotificationPrefs(db, user.id)));
    await setNotificationPrefs(db, user.id, {
      email: typeof body.email === "boolean" ? body.email : undefined,
      push: typeof body.push === "boolean" ? body.push : undefined,
    });
    return c.json(ok(await getNotificationPrefs(db, user.id)));
  })

  // ── Saved items ("notify me", without SMS) ────────────────────────────────
  .get("/saved", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);
    return c.json(ok({ items: await listSavedItems(db, user.id) }));
  })

  .post("/saved", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);
    const body = (await c.req.json().catch(() => null)) as {
      productId?: unknown;
      notifyOnRestock?: unknown;
    } | null;
    const productId = typeof body?.productId === "string" ? body.productId : "";
    if (!productId) return c.json(ok({ saved: false, reason: "A productId is required." }), 400);
    const saved = await saveItem(db, {
      userId: user.id,
      productId,
      notifyOnRestock: body?.notifyOnRestock !== false,
    });
    return c.json(ok({ saved: true, id: saved.id }));
  })

  .delete("/saved/:productId", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);
    await removeSavedItem(db, user.id, c.req.param("productId"));
    return c.json(ok({ saved: false }));
  })

  // ── Saved searches ("tell me when something new matches") ─────────────────
  .get("/saved-searches", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);
    const items = await listSavedSearches(db, user.id);
    return c.json(
      ok({
        items: items.map((item) => ({ ...item, labels: describeSavedSearch(item) })),
      }),
    );
  })

  .post("/saved-searches", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);
    // The filters arrive as the same URL search parameters the search page
    // uses, so the buyer saves exactly what they were looking at — and the
    // parser validates them on the way in, which is the only place a stored
    // value can become SQL.
    const body = (await c.req.json().catch(() => null)) as { params?: unknown } | null;
    const params = new URLSearchParams(
      typeof body?.params === "string" ? body.params : new URLSearchParams(),
    );
    const filters = parseSearchFilters(params);
    if (!filters.q && !filters.category && !filters.city && filters.condition === null) {
      return c.json(ok({ saved: false, reason: "Add a search term or a filter first." }), 400);
    }
    const saved = await saveSearch(db, user.id, filters);
    return c.json(ok({ saved: true, ...saved }));
  })

  .delete("/saved-searches/:id", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);
    await removeSavedSearch(db, user.id, c.req.param("id"));
    return c.json(ok({ saved: false }));
  });
