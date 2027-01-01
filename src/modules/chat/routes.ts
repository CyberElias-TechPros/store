/**
 * In-platform messaging API, behind the `platform_chat` flag.
 *
 * Every route re-checks the flag rather than trusting the page that linked
 * here: an operator who turns the feature off must take it away everywhere, and
 * a stale browser tab holding an open thread should get a 404 rather than keep
 * posting into a conversation the platform has stopped supporting.
 */

import { Hono } from "hono";
import { getDb } from "~/lib/db";
import { ApiError, fail, ok } from "~/lib/http";
import { requireUserFromRequest } from "~/modules/auth/guards";
import { readFlag } from "~/modules/platform/flags";
import { listMessages, listThreadsForBuyer, openThread, sendMessage } from "./service";

export const chatRoutes = new Hono<{ Bindings: CloudflareEnvironment }>()
  .use("*", async (c, next) => {
    const db = getDb(c.env);
    if (!(await readFlag(db, "platform_chat"))) {
      // 404, not 403: the feature not existing and the caller not being allowed
      // to use it look the same from outside, and saying "disabled" would
      // advertise a switch the internet has no business knowing about.
      throw new ApiError(404, "NOT_FOUND", "Not found.");
    }
    await next();
  })

  /** The buyer's threads, most recent first. */
  .get("/threads", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);
    const threads = await listThreadsForBuyer(db, user.id);
    return c.json(ok({ threads }));
  })

  /**
   * Open (or resume) a thread about one listing.
   *
   * The buyer's first message creates the thread, so a question is never
   * collected without the means to ask it.
   */
  .post("/threads", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);
    const body = (await c.req.json().catch(() => null)) as { productId?: unknown } | null;
    const productId = String(body?.productId ?? "");
    if (!productId) throw new ApiError(400, "VALIDATION_ERROR", "Which listing?");
    const thread = await openThread(db, user.id, productId);
    if (!thread) {
      throw new ApiError(404, "NOT_FOUND", "That listing is not open to messages.");
    }
    return c.json(ok({ thread }), 201);
  })

  /** One thread's messages. Reading them marks the other side's as read. */
  .get("/threads/:id", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);
    const messages = await listMessages(db, c.req.param("id"), user.id);
    return c.json(ok({ messages }));
  })

  .post("/threads/:id/messages", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);
    const body = (await c.req.json().catch(() => null)) as { body?: unknown } | null;
    const text = String(body?.body ?? "");
    const result = await sendMessage(db, c.req.param("id"), user.id, text);
    if (!result.ok) throw new ApiError(400, "VALIDATION_ERROR", result.reason);
    return c.json(ok({ sent: true }), 201);
  })

  .onError((err, c) => {
    if (err instanceof ApiError) return c.json(fail(err.code, err.message), err.status as 400);
    console.error("Chat API error:", err);
    return c.json(fail("INTERNAL", "Something went wrong."), 500);
  });
