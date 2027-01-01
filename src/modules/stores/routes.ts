import { appealInputSchema, createAppeal, latestAppealStatus } from "~/modules/moderation/appeals";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { readFlag } from "~/modules/platform/flags";
import { z } from "zod";
import { getDb } from "~/lib/db";
import { stores } from "~/lib/db/schema";
import { fail, ok } from "~/lib/http";
import { ApiError } from "~/lib/http";
import { requireOwnedStore, requireUserFromRequest } from "~/modules/auth/guards";
import { listStoresForUser } from "~/modules/auth/session";
import { checkSlugSchema, createStoreSchema, e164Schema } from "./schema";
import { rewardReferrerForStoreOpened } from "~/modules/monetization/points";
import { checkSlugAvailability, createStoreForUser } from "./service";
import { resolveStoreLocation } from "~/modules/locations/service";
import {
  applyChannelPatch,
  parseChannelPatch,
  channelValueSchemas,
  type ChannelKind,
} from "~/modules/channels";
import { CHANNEL_KINDS } from "~/modules/channels";

/**
 * The optional channel block a PATCH may carry. Each known kind maps to a
 * value (string) or null (clear). Unknown keys are dropped so a typo never
 * 500s; a value that fails its kind's schema 400s with that field named.
 */
export type ChannelPatchBody = Partial<Record<ChannelKind, string | null>>;

export async function validateChannelPatch(body: ChannelPatchBody): Promise<
  | {
      ok: true;
    }
  | { ok: false; field: string; message: string }
> {
  for (const [kind, raw] of Object.entries(body)) {
    const k = kind as ChannelKind;
    if (!(CHANNEL_KINDS as readonly string[]).includes(k)) continue;
    if (raw == null || raw === "") continue; // null/empty = clear, nothing to validate
    const result = await channelValueSchemas[k].safeParseAsync(raw);
    if (!result.success) {
      const issue = result.error.issues[0];
      return { ok: false, field: `channels.${k}`, message: issue?.message ?? "Invalid value" };
    }
  }
  return { ok: true };
}

export const patchStoreSchema = z
  .object({
    title: z.string().trim().min(2).max(100),
    description: z.string().trim().max(1000).nullable(),
    /** Location: a canonical `cityId` wins; `city` text is resolved against the
     *  same places; `null` city clears it. The state follows the city. */
    cityId: z.number().int().positive().nullable(),
    stateId: z.number().int().positive().nullable(),
    city: z.string().trim().min(2).max(80).nullable(),
    state: z.string().trim().max(80).nullable(),
    address: z.string().trim().max(300).nullable(),
    whatsappE164: e164Schema,
    logoKey: z.string().min(1).max(300).nullable(),
    deliveryTerms: z.string().trim().max(400).nullable(),
    paymentTerms: z.string().trim().max(400).nullable(),
    /**
     * Whether this store accepts payment on delivery (migration 0027).
     *
     * Three states, and they must stay distinct: null means the vendor has not
     * said, true means they accept it, false means they do not. A shop that
     * never filled the field in must not be published as *refusing* payment on
     * delivery — the same rule that governs the structured delivery fields
     * above: publish only what the seller declared.
     */
    payOnDelivery: z.boolean().nullable(),
    /**
     * When the shop is open, in the vendor's own words (migration 0028).
     * Prose, not a schedule — see the column's comment. Null clears it.
     */
    tradingHours: z.string().trim().max(300).nullable(),
    /**
     * A pasted map link (migration 0028). Must be an http(s) URL: the value is
     * rendered as an `href`, so a `javascript:` string here would be a stored
     * XSS on the vendor's own store page.
     */
    mapUrl: z
      .string()
      .trim()
      .max(500)
      .refine((value) => /^https?:\/\//i.test(value), "Use a full https:// link")
      .nullable(),
    /**
     * Structured delivery. Each is independent and nullable, and null means
     * "the vendor has not said" — which is different from "free" and from
     * "nowhere", and is why the summary function refuses to invent a line.
     */
    deliversTo: z.enum(["nationwide", "local", "pickup"]).nullable(),
    deliveryFeeMinor: z.number().int().min(0).max(100_000_000).nullable(),
    deliveryEtaDays: z.number().int().min(0).max(90).nullable(),
    deliveryAreas: z.string().trim().max(200).nullable(),
    /** NULL = never asked, 0 = no returns, N = a window in days. */
    returnDays: z.number().int().min(0).max(90).nullable(),
    /**
     * Opt-in to KingsChat notifications: the vendor pastes their KingsChat user
     * id, and the platform messages them when an enquiry arrives. Null clears
     * it. Deliberately not a phone number and not an email — the id is what the
     * send API addresses, and asking for anything else would be asking the
     * vendor to trust us with an identifier that does not even work.
     */
    kingschatUserId: z
      .string()
      .trim()
      .min(3)
      .max(64)
      .regex(/^[A-Za-z0-9._-]+$/, "KingsChat user ids are letters, numbers, dots, dashes")
      .nullable(),
    /**
     * The vendor's own number, published as a `tel:` link (#26). Null clears it.
     *
     * Held to E.164 for the same reason the WhatsApp number is: a bare
     * "0803…" is not a number a phone can dial, and the storefront renders this
     * straight into a `href`, so an unvalidated value would be a link that fails
     * in the buyer's hand.
     */
    phoneE164: z
      .string()
      .trim()
      .regex(/^\+[1-9]\d{7,14}$/, "Enter the number in international format, e.g. +2348031234567")
      .nullable(),
    /**
     * How this vendor takes payment (#43). A statement about the shop rendered
     * on the store page — never a checkout step, because Bizz does not hold
     * money. `unknown` is the default and renders nothing.
     */
    paymentMethods: z.enum(["unknown", "cash", "transfer", "cash_or_transfer"]).optional(),
    /**
     * Optional contact channels (email, Telegram, phone, Instagram, Facebook,
     * website). Each kind maps to the vendor's value (string) or null to clear
     * it. Validated per-kind after the patch parses — see
     * `validateChannelPatch`. WhatsApp is never here: it is the spine column.
     */
    channels: z.record(z.string(), z.union([z.string(), z.null()])).optional(),
  })
  .partial();

export const storeRoutes = new Hono<{ Bindings: CloudflareEnvironment }>()
  .post("/check-slug", async (c) => {
    const db = getDb(c.env);
    const parsed = checkSlugSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) throw new ApiError(400, "VALIDATION_ERROR", "Invalid slug.");
    const result = await checkSlugAvailability(db, parsed.data.slug);
    return c.json(ok(result));
  })

  .post("/", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);
    const parsed = createStoreSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        issue ? `${issue.path.join(".")}: ${issue.message}` : "Invalid store data.",
      );
    }
    // Whether this vendor may hold a second store (#13). Read at the point of
    // creation rather than cached on the request: an admin who switches it off
    // should stop new duplicates immediately, not after a deploy.
    const allowMultipleStores = await readFlag(db, "multiple_stores");
    const store = await createStoreForUser(db, user, parsed.data, allowMultipleStores);
    // The referral card promises the referrer +100 pts "when they open a
    // store" — this is where that store comes into existence. A points
    // hiccup must never undo a successful store creation, so it is not
    // allowed to fail the request.
    await rewardReferrerForStoreOpened(c.env.DB, user.id).catch(() => undefined);
    return c.json(ok({ store }), 201);
  })

  .get("/mine", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);
    const stores = await listStoresForUser(db, user.id);
    return c.json(ok({ stores }));
  })

  .get("/:id/appeal", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);
    const store = await requireOwnedStore(db, user.id, c.req.param("id"));
    const appealStatus = await latestAppealStatus(db, store.id, "store", store.id);
    return c.json(ok({ storeStatus: store.status, appealStatus }));
  })

  .post("/:id/appeal", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);
    const store = await requireOwnedStore(db, user.id, c.req.param("id"));
    const parsed = appealInputSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success)
      throw new ApiError(400, "VALIDATION_ERROR", "Explain the appeal in 20–2,000 characters.");
    const appeal = await createAppeal(db, {
      storeId: store.id,
      targetType: "store",
      targetId: store.id,
      message: parsed.data.message,
    });
    return c.json(ok({ appeal }), 201);
  })

  /** Update store settings (tenant-guarded — exercises requireOwnedStore). */
  .patch("/:id", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);
    const store = await requireOwnedStore(db, user.id, c.req.param("id"));
    const parsed = patchStoreSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        issue ? `${issue.path.join(".")}: ${issue.message}` : "Invalid store data.",
      );
    }
    if (Object.keys(parsed.data).length === 0) {
      throw new ApiError(400, "EMPTY_PATCH", "Nothing to update.");
    }
    const { cityId, stateId, city, state, channels, ...rest } = parsed.data;
    const patch: Partial<typeof stores.$inferInsert> = { ...rest };
    if (
      cityId !== undefined ||
      stateId !== undefined ||
      city !== undefined ||
      state !== undefined
    ) {
      const [current] = await db
        .select({
          country: stores.country,
          city: stores.city,
          state: stores.state,
          stateId: stores.stateId,
        })
        .from(stores)
        .where(eq(stores.id, store.id))
        .limit(1);
      const location = await resolveStoreLocation(db, {
        country: current?.country ?? "NG",
        cityId: cityId ?? null,
        // A picked city wins. Typed text (or null, to clear) replaces the old
        // text; a patch that only touches the state keeps the city it had.
        city: cityId != null ? null : city === undefined ? (current?.city ?? null) : city,
        stateId: stateId !== undefined ? stateId : (current?.stateId ?? null),
        state: state === undefined ? (current?.state ?? null) : state,
      });
      patch.city = location.city;
      patch.state = location.state;
      patch.cityId = location.cityId;
      patch.stateId = location.stateId;
    }
    // The channel block is validated *before* anything is written, so a bad
    // value leaves the store (and its channels) untouched rather than half
    // updated. Empty channel patches (all keys null/absent) are a no-op.
    if (channels) {
      const channelResult = await validateChannelPatch(channels);
      if (!channelResult.ok) {
        throw new ApiError(
          400,
          "VALIDATION_ERROR",
          `${channelResult.field}: ${channelResult.message}`,
        );
      }
      const channelPatch = parseChannelPatch(channels);
      if (Object.keys(channelPatch).length > 0) {
        await applyChannelPatch(db, store.id, channelPatch);
      }
    }
    await db.update(stores).set(patch).where(eq(stores.id, store.id));
    return c.json(ok({ updated: true }));
  })

  .onError((err, c) => {
    if (err instanceof ApiError) {
      return c.json(fail(err.code, err.message), err.status as 400);
    }
    console.error("Stores API error:", err);
    return c.json(fail("INTERNAL", "Something went wrong."), 500);
  });
