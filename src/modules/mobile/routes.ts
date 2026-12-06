import { Hono } from "hono";
import { BRAND_DOMAIN, BRAND_NAME, SUPPORT_EMAIL } from "~/lib/brand";
import { bootstrapAdminEmail } from "~/lib/config";
import { sha256Hex } from "~/lib/crypto";
import { getDb } from "~/lib/db";
import { fcmTokens } from "~/lib/db/schema";
import { uuidv7 } from "~/lib/domain/ids";
import { formatMoney } from "~/lib/domain/money";
import { ApiError, badRequest, fail, notFound, ok } from "~/lib/http";
import { CATEGORY_GROUPS } from "~/modules/listings/kinds";
import { requireUserFromRequest, sessionTokenFromRequest } from "~/modules/auth/guards";
import { createEmailSender } from "~/modules/auth/mailer";
import {
  APP_VERIFY_PATH,
  consumeMagicLink,
  requestMagicLink,
  upsertUserByEmail,
} from "~/modules/auth/magic-link";
import {
  fcmRegisterSchema,
  firebaseExchangeSchema,
  requestMagicLinkSchema,
  verifyMagicLinkSchema,
} from "~/modules/auth/schema";
import {
  FirebaseTokenError,
  verifyFirebaseIdToken,
  type FirebaseIdentity,
} from "~/modules/auth/firebase";
import { signInWithFirebaseIdentity } from "~/modules/auth/firebase-signin";
import { createSession, listStoresForUser, revokeSession } from "~/modules/auth/session";
import { buildWaMeUrl, buildWhatsAppMessage } from "~/modules/enquiries/message";
import { mintNonce, mintTrackedLink } from "~/modules/enquiries/token";
import { parseSearchFilters } from "~/modules/search/query";
import { searchProducts } from "~/modules/search/service";
import { checkIpLimit, checkLimit } from "~/modules/security/rate-limit";
import {
  findCityPage,
  listCitiesWithProducts,
  listStoresInCity,
} from "~/modules/storefront/cities";
import {
  bumpProductView,
  bumpStoreView,
  countStoreProducts,
  getMarketplaceStats,
  getPublishedProductById,
  getPublishedProductBySlug,
  getPublishedStoreBySlug,
  getVendorTotals,
  listCategoriesWithCounts,
  listPublishedProducts,
} from "~/modules/storefront/service";
import { listStorefrontVariants } from "~/modules/products/service";
import { listVendorRequests } from "~/modules/enquiries/service";
import { createReport, REPORT_REASONS } from "~/modules/moderation/service";
import { z } from "zod";

/** The report form's body — the same reasons the website offers. */
const reportSchema = z.object({
  targetType: z.enum(["product", "store"]),
  targetId: z.string().min(1).max(64),
  reason: z.enum(REPORT_REASONS),
  note: z.string().trim().max(1_000).optional().nullable(),
});
import {
  absoluteUrl,
  productWebUrl,
  storeWebUrl,
  toProductCard,
  toProductDetail,
  toProductPage,
  toStoreDetail,
  type ApiStoreCard,
} from "./serialize";

/**
 * JSON for the native Android app (`android/`), mounted at `/api/v1/mobile`.
 *
 * Two things make this different from the web storefront routes:
 *
 * 1. **Self-contained payloads.** Every image and link is absolute
 *    (`https://bizz.name.ng/...`), because the app has no server render to
 *    resolve `/media/...` for it. See `./serialize.ts`.
 *
 * 2. **Bearer sessions.** The app cannot receive an HttpOnly cookie, so the
 *    magic-link email lands on `/verify/app` (an App Link the app claims) and
 *    the app exchanges the one-time token for a session token via
 *    `POST /auth/exchange`, sent thereafter as `Authorization: Bearer …`.
 *    `requireUserFromRequest` accepts both transports, which is why the
 *    existing vendor endpoints (`/api/v1/products/*`, `/api/v1/stores/*`,
 *    `/api/v1/media/*`) work from the app unchanged.
 *
 * Public reads are the same queries the web pages run — `searchProducts`,
 * `listPublishedProducts`, `getPublishedProductBySlug` — so the app can never
 * show a draft, a hidden item or a suspended store the website would not.
 */

const RATE_LIMITED_MESSAGE = "Too many attempts. Wait a few minutes and retry.";

/** Same 429 shape as the web auth routes (envelope + Retry-After). */
function rateLimited(retryAfter: number): Response {
  return new Response(JSON.stringify(fail("RATE_LIMITED", RATE_LIMITED_MESSAGE)), {
    status: 429,
    headers: { "Content-Type": "application/json", "Retry-After": String(retryAfter) },
  });
}

export const mobileRoutes = new Hono<{ Bindings: CloudflareEnvironment }>()
  /**
   * Everything the home screen needs in one round trip: categories with
   * reachable product counts, cities with counts, and the marketplace totals.
   */
  .get("/bootstrap", async (c) => {
    const db = getDb(c.env);
    const [categories, cities, stats] = await Promise.all([
      listCategoriesWithCounts(db),
      listCitiesWithProducts(db),
      getMarketplaceStats(db),
    ]);
    return c.json(
      ok({
        brand: { name: BRAND_NAME, domain: BRAND_DOMAIN },
        supportEmail: c.env.SUPPORT_EMAIL ?? SUPPORT_EMAIL,
        categories: categories.map((category) => ({
          id: category.id,
          slug: category.slug,
          name: category.name,
          productCount: category.productCount,
          kind: category.kind,
          group: { slug: category.groupSlug, name: category.groupName },
        })),
        /** The sections categories sit under, in display order. */
        groups: CATEGORY_GROUPS,
        cities,
        stats,
      }),
    );
  })

  /** Search + filters, same parser and FTS5 engine as `/search` on the web. */
  .get("/products", async (c) => {
    const db = getDb(c.env);
    const url = new URL(c.req.url);
    const page = await searchProducts(db, parseSearchFilters(url.searchParams));
    return c.json(ok(toProductPage(url.origin, page)));
  })

  .get("/products/:slug", async (c) => {
    const db = getDb(c.env);
    const origin = new URL(c.req.url).origin;
    const product = await getPublishedProductBySlug(db, c.req.param("slug"));
    if (!product) throw notFound("Product not found.");

    const store = await getPublishedStoreBySlug(db, product.storeSlug);
    const [storeProductCount, related, variants] = await Promise.all([
      store ? countStoreProducts(db, store.id) : Promise.resolve(0),
      listPublishedProducts(db, {
        storeId: product.storeId,
        excludeProductId: product.id,
        limit: 8,
      }),
      // The same reader the website uses — a size sold out on one client is
      // sold out on both, because there is only one answer.
      listStorefrontVariants(db, product.id),
    ]);

    // Same tracked click-to-chat link the product page mints; the app opens it
    // in a Custom Tab, which 302s to WhatsApp and attributes the enquiry.
    const webUrl = productWebUrl(origin, product.slug);
    const tracked = await mintTrackedLink(c.env, { productId: product.id, nonce: mintNonce() });
    const whatsappUrl = tracked.tracked
      ? absoluteUrl(origin, tracked.href)
      : buildWaMeUrl(
          product.storeWhatsappE164,
          buildWhatsAppMessage({
            productName: product.name,
            priceLabel: formatMoney(product.priceMinor, product.currency),
            productUrl: webUrl,
          }),
        );

    return c.json(
      ok({
        product: toProductDetail(origin, product, store, {
          storeProductCount,
          whatsappUrl,
          whatsappTracked: tracked.tracked,
          variants,
        }),
        related: related.map((item) => toProductCard(origin, item)),
      }),
    );
  })

  /** Count a product open from the app, as the product page loader does on the web. */
  .post("/products/:id/view", async (c) => {
    const db = getDb(c.env);
    const product = await getPublishedProductById(db, c.req.param("id"));
    if (!product) throw notFound("Product not found.");
    await bumpProductView(db, product.productId);
    await bumpStoreView(db, product.storeId);
    return c.json(ok({ counted: true }));
  })

  /**
   * Report a listing or a shop, from the app.
   *
   * Unauthenticated on purpose, exactly like the web form: a buyer who has just
   * seen something counterfeit should not have to make an account before they
   * can say so, and requiring one loses precisely the reports that matter. The
   * protections are the ones the web form already uses — a per-IP limit, and
   * `createReport` de-duplicating the same reason against the same target, so
   * one annoyed person cannot bury a seller.
   *
   * A repeat report returns `created: false` with the original id rather than
   * an error: the reporter did their part, and telling them "you already
   * reported this" invites them to try again.
   */
  .post("/reports", async (c) => {
    const db = getDb(c.env);
    const limit = checkIpLimit("reportPerIp", c.req.raw);
    if (!limit.ok) return rateLimited(limit.retryAfter);

    const body = await c.req.json().catch(() => null);
    const parsed = reportSchema.safeParse(body);
    if (!parsed.success) {
      throw badRequest("Pick a reason and say what is wrong.");
    }
    const result = await createReport(db, parsed.data);
    return c.json(ok(result), result.created ? 201 : 200);
  })

  .get("/stores/:slug", async (c) => {
    const db = getDb(c.env);
    const origin = new URL(c.req.url).origin;
    const store = await getPublishedStoreBySlug(db, c.req.param("slug"));
    if (!store) throw notFound("Store not found.");
    const [products, productCount] = await Promise.all([
      listPublishedProducts(db, { storeId: store.id, limit: 48 }),
      countStoreProducts(db, store.id),
    ]);
    return c.json(
      ok({
        store: toStoreDetail(origin, store, productCount),
        products: products.map((item) => toProductCard(origin, item)),
      }),
    );
  })

  .get("/cities/:slug", async (c) => {
    const db = getDb(c.env);
    const origin = new URL(c.req.url).origin;
    const page = await findCityPage(db, await listCitiesWithProducts(db), c.req.param("slug"));
    const city = page?.summary ?? null;
    if (!city) throw notFound("City not found.");
    const [stores, products] = await Promise.all([
      listStoresInCity(db, city),
      listPublishedProducts(db, { cityId: city.cityId, city: city.city, limit: 24 }),
    ]);
    const storeCards: ApiStoreCard[] = stores.map((s) => ({
      slug: s.slug,
      title: s.title,
      address: null,
      city: city.city,
      state: null,
      country: "NG",
      postalCode: null,
      logoUrl: absoluteUrl(origin, s.logoKey ? `/media/${s.logoKey}` : null),
      productCount: s.productCount,
      webUrl: storeWebUrl(origin, s.slug),
    }));
    return c.json(
      ok({
        city,
        stores: storeCards,
        products: products.map((item) => toProductCard(origin, item)),
      }),
    );
  })

  /**
   * Request a sign-in email for the app. Deliberately no Turnstile: there is
   * no Android widget for it, the login factor is the inbox itself, and the
   * per-address limit (3/hour) is what actually stops mail-bombing. The per-IP
   * limits bound SMTP cost exactly as on the web route.
   */
  .post("/auth/magic-link", async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = requestMagicLinkSchema.safeParse(body);
    if (!parsed.success) throw badRequest(parsed.error.issues[0]?.message ?? "Invalid email.");

    const email = parsed.data.email.trim().toLowerCase();
    for (const decision of [
      checkLimit("magicLinkPerEmail", email),
      checkIpLimit("magicLinkPerIp", c.req.raw),
      checkIpLimit("mobileAuthPerIp", c.req.raw),
    ]) {
      if (!decision.ok) return rateLimited(decision.retryAfter);
    }

    const db = getDb(c.env);
    const result = await requestMagicLink(
      db,
      email,
      new URL(c.req.url).origin,
      createEmailSender(c.env, { origin: new URL(c.req.url).origin }),
      {
        exposeDevLink: import.meta.env.MODE !== "production",
        verifyPath: APP_VERIFY_PATH,
      },
    );
    if (!result.ok) {
      throw new ApiError(502, "EMAIL_SEND_FAILED", "Could not send the email. Try again shortly.");
    }
    return c.json(
      ok({
        sent: true,
        verifyPath: APP_VERIFY_PATH,
        ...(result.devLink ? { devLink: result.devLink } : {}),
      }),
    );
  })

  /**
   * Turn the emailed one-time token into a session token the app keeps.
   * Equivalent of the web's `/auth/verify`, minus the cookie and the redirect.
   */
  .post("/auth/exchange", async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = verifyMagicLinkSchema.safeParse(body);
    if (!parsed.success) throw badRequest("Invalid sign-in token.");

    const limit = checkIpLimit("mobileAuthPerIp", c.req.raw);
    if (!limit.ok) return rateLimited(limit.retryAfter);

    const db = getDb(c.env);
    const result = await consumeMagicLink(db, parsed.data.token);
    if (!result.ok) {
      throw new ApiError(
        400,
        `LINK_${result.reason}`,
        "This sign-in link is invalid, expired or already used. Request a new one.",
      );
    }

    const user = await upsertUserByEmail(db, result.email, {
      bootstrapAdminEmail: bootstrapAdminEmail(c.env),
    });
    if (!user) throw new ApiError(403, "SUSPENDED", "This account is suspended.");

    const userAgent = c.req.header("User-Agent");
    const session = await createSession(db, user.id, {
      userAgentHash: userAgent ? await sha256Hex(userAgent) : undefined,
    });
    return c.json(
      ok({
        sessionToken: session.token,
        expiresAt: session.expiresAt.toISOString(),
        user,
      }),
    );
  })

  /**
   * Sign in with a Firebase ID token — the app's email/password and Google
   * Sign-In path.
   *
   * The app hands Firebase the credential and gets an ID token; this route
   * proves that token came from our project and turns it into the same 30-day
   * session the magic link issues. Deliberately *not* a parallel auth system:
   * one `users` row, one session table, one set of guards.
   */
  .post("/auth/firebase", async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = firebaseExchangeSchema.safeParse(body);
    if (!parsed.success) throw badRequest("Invalid sign-in token.");

    const limit = checkIpLimit("mobileAuthPerIp", c.req.raw);
    if (!limit.ok) return rateLimited(limit.retryAfter);

    let identity: FirebaseIdentity;
    try {
      identity = await verifyFirebaseIdToken(parsed.data.idToken, c.env);
    } catch (error) {
      if (error instanceof FirebaseTokenError) {
        // 401 for a bad token, 403 only when the token is valid but unusable —
        // so the app can tell "sign in again" from "this account needs work".
        const status = error.code === "NO_EMAIL" || error.code === "UNVERIFIED" ? 403 : 401;
        throw new ApiError(status, `FIREBASE_${error.code}`, error.message);
      }
      console.error("Firebase token verification failed:", error);
      throw new ApiError(401, "FIREBASE_INVALID", "Invalid sign-in token.");
    }

    // The linking rules live in `auth/firebase-signin` because the web fills the
    // same session into a cookie — see `/api/v1/auth/firebase`.
    const db = getDb(c.env);
    const session = await signInWithFirebaseIdentity(db, identity, {
      userAgent: c.req.header("User-Agent"),
      bootstrapAdminEmail: bootstrapAdminEmail(c.env),
    });
    return c.json(
      ok({
        sessionToken: session.token,
        expiresAt: session.expiresAt.toISOString(),
        user: session.user,
      }),
    );
  })

  /** The vendor's own summary: profile, stores, dashboard totals. */
  .get("/auth/me", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);
    const [stores, totals] = await Promise.all([
      listStoresForUser(db, user.id),
      getVendorTotals(db, user.id),
    ]);
    return c.json(ok({ user, stores, totals }));
  })

  /**
   * Register (or refresh) this device's FCM token.
   *
   * The app calls this on first launch and whenever Firebase rotates the
   * token. Until now it hit a 404 the app swallowed with `runCatching`, so the
   * only symptom was silence — this is the endpoint that makes the FCM work on
   * the client meaningful.
   *
   * ── ownership ─────────────────────────────────────────────────────────────
   * A token identifies an *install*, not a person. The same phone is signed out
   * of one shop and into another, and a vendor keeps an old token around after
   * re-registering. So registering a token *takes it away from its previous
   * owner*: the upsert re-points the row's `user_id` at the caller. If
   * uniqueness were scoped to (user_id, token) instead, a second phone would
   * not collide, a second row would appear, and the old owner would keep being
   * pushed notifications for the new owner's enquiries on a phone they no
   * longer control. That is the one bug worth spending two statements on.
   *
   * Deliberately *not* cleaned up on `/auth/logout`: the FCM token belongs to
   * the install and survives sign-out, so deleting it there would silently
   * kill push until the next cold start re-registered it.
   */
  /**
   * The vendor's inbox, for the app.
   *
   * Same reader as the dashboard's Requests page, so the two clients agree
   * about what a request is. The reply URL is minted per row and points at the
   * vendor's own WhatsApp number with the item named in the message — the app
   * just opens it, which is the whole interaction.
   */
  .get("/vendor/requests", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);
    const days = Number.parseInt(c.req.query("days") ?? "14", 10);
    const requests = await listVendorRequests(db, user.id, {
      // Clamped rather than trusted: a hand-edited ?days=100000 would ask D1
      // for the vendor's entire history on every screen open.
      days: Number.isFinite(days) ? Math.min(90, Math.max(1, days)) : 14,
    });
    return c.json(
      ok({
        requests: requests.map((request) => ({
          ...request,
          createdAt: request.createdAt.toISOString(),
        })),
      }),
    );
  })

  .post("/fcm/register", async (c) => {
    const db = getDb(c.env);
    const user = await requireUserFromRequest(db, c.req.raw);

    const body = await c.req.json().catch(() => null);
    const parsed = fcmRegisterSchema.safeParse(body);
    if (!parsed.success) throw badRequest("Invalid registration token.");

    // Per user, not per IP: the endpoint is authenticated, and a shared-NAT
    // market would otherwise throttle a whole cybercafé of vendors together.
    const limit = checkLimit("fcmRegisterPerUser", user.id);
    if (!limit.ok) return rateLimited(limit.retryAfter);

    const token = parsed.data.token;
    await db
      .insert(fcmTokens)
      .values({ id: uuidv7(), userId: user.id, token })
      .onConflictDoUpdate({
        // Conflict on the token alone, whoever held it: re-homing the install
        // is the point, so the row keeps its id and first-registered time.
        target: fcmTokens.token,
        set: { userId: user.id },
      });

    return c.json(ok({ registered: true }));
  })

  .post("/auth/logout", async (c) => {
    const db = getDb(c.env);
    await revokeSession(db, sessionTokenFromRequest(c.req.raw));
    return c.json(ok({ loggedOut: true }));
  })

  .onError((err, c) => {
    if (err instanceof ApiError) {
      return c.json(fail(err.code, err.message), err.status as 400);
    }
    console.error("Mobile API error:", err);
    return c.json(fail("INTERNAL", "Something went wrong."), 500);
  });
