/**
 * Send the store owner a Firebase Cloud Messaging push the moment a real
 * enquiry lands, without the Admin SDK.
 *
 * The Admin SDK needs Node built-ins (gRPC, fs, a long-lived service-account
 * file) and cannot run on Workers, which is where the `/go/whatsapp` redirect
 * executes. The FCM v1 API is ordinary HTTPS, though: exchange a short-lived
 * service-account JWT for an OAuth token from Google, then `POST` the message
 * to `fcm.googleapis.com`. The only signing primitive is a service-account
 * key, which is a plain PKCS#8 PEM — `jose` + Web Crypto sign the auth JWT and
 * no secret beyond the key ever leaves the worker.
 *
 * Deliberately fire-and-forget: an enquiry is worth a missed push, and a push
 * failure must never 302 the buyer to a dead end. Every failure is logged and
 * swallowed, never thrown back to the redirect path.
 */

import { eq } from "drizzle-orm";
import { SignJWT, importPKCS8 } from "jose";
import type { Database } from "~/lib/db";
import { fcmTokens, merchants, stores } from "~/lib/db/schema";

/**
 * Read through a narrow structural cast, not by hand-editing the generated
 * `Env`: `wrangler types` would clobber a manual addition, and the same
 * approach is already taken in `modules/auth/firebase.ts`.
 */
type FcmEnv = {
  /** PKCS#8 service-account private key (`-----BEGIN PRIVATE KEY-----`). */
  FIREBASE_ADMIN_PRIVATE_KEY?: string;
  /** The Firebase project id, e.g. `bizz-name-ng`. */
  FIREBASE_PROJECT_ID?: string;
  /**
   * The service-account email that signs the auth JWT (`iss`). Firebase names
   * these `<random>@<project>.iam.gserviceaccount.com`; set it when it differs
   * from the convention derived below.
   */
  FIREBASE_ADMIN_CLIENT_EMAIL?: string;
};

/** Matches `modules/auth/firebase.ts`'s default so the two never disagree. */
const DEFAULT_FIREBASE_PROJECT_ID = "bizz-name-ng";

/**
 * The FCM v1 auth scope. The token is exchanged with a tight lifetime so a
 * leaked bearer is a short window, not a long one; 30 min is enough for a
 * handful of pushes without a refresh round-trip.
 */
const FCM_TOKEN_TTL_SEC = 30 * 60;

/** The Google endpoint the service-account JWT is exchanged for a bearer at. */
const OAUTH_TOKEN_URL = "https://oauth2.googleapis.com/token";
const FCM_SEND_URL = (project: string) =>
  `https://fcm.googleapis.com/v1/projects/${project}/messages:send`;
const FCM_SCOPE = "https://www.googleapis.com/auth/firebase.messaging";

/**
 * The auth bearer, cached per (key, project) so the redirect path pays for the
 * Google round-trip at most once a half-hour. A workerd isolate has a single
 * process, so a plain module-level `let` is all the caching this needs.
 */
let oauthCache: { token: string; expiresAt: number } | null = null;

/**
 * Turn whatever shape the key arrived in into real PEM.
 *
 * Every hosting dashboard has the same two obstacles, and this function exists
 * because an environment variable cannot hold a multi-line value comfortably:
 *
 *   1. `firebase-adminsdk-….json` stores the key with the newlines **escaped**
 *      as the two characters `\` and `n`, so a straight copy is one long line
 *      that `importPKCS8` rejects as malformed.
 *   2. Some dashboards (Vercel included) let you paste real newlines — but then
 *      the value often arrives with surrounding quotes, or with the whole thing
 *      base64-encoded.
 *
 * So all three forms are accepted: escaped `\n`, real newlines, optional
 * surrounding quotes, and an optional base64 body. Being liberal here is not
 * sloppiness — the failure mode of being strict is a push that silently never
 * sends, which nobody can debug from the outside.
 */
export function normalizePem(raw: string): string {
  let value = (raw ?? "").trim();
  if (!value) return "";

  // 1. One layer of surrounding quotes. In the service-account JSON the value
  //    is quoted; pasted from there it arrives with the quotes still on.
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    value = value.slice(1, -1).trim();
  }

  // 2. Escaped newlines → real ones. Deliberately *after* unquoting: the JSON
  //    form is `"....\n...."`, and unescaping before stripping the quotes
  //    leaves a stray quote glued to the armour.
  value = value.replace(/\\r\\n/g, "\n").replace(/\\n/g, "\n");
  if (value.includes("BEGIN")) return value;

  // 3. No armour. Either base64 of a whole PEM (which carries its own
  //    BEGIN/END) or a bare body that needs re-armouring.
  if (/^[A-Za-z0-9+/=\s]{64,}$/.test(value)) {
    const compact = value.replace(/\s+/g, "");
    const wrap = (body: string) => (body.match(/.{1,64}/g) ?? []).join("\n");
    try {
      const decoded = Buffer.from(compact, "base64").toString("utf8");
      if (decoded.includes("BEGIN")) return decoded.replace(/\\n/g, "\n");
      return `-----BEGIN PRIVATE KEY-----\n${wrap(decoded.replace(/\s+/g, ""))}\n-----END PRIVATE KEY-----\n`;
    } catch {
      return `-----BEGIN PRIVATE KEY-----\n${wrap(compact)}\n-----END PRIVATE KEY-----\n`;
    }
  }

  return value;
}

/**
 * Build the service-account auth JWT and hand it to Google for a bearer.
 *
 * RS256 because a service account is a self-signed key pair Google recognises
 * by the email it names; no client secret, no refresh token, nothing to keep.
 */
async function fetchOAuthBearer(env: FcmEnv, projectId: string): Promise<string> {
  const now = Date.now();
  if (oauthCache && oauthCache.expiresAt > now + 5_000) return oauthCache.token;

  const privatePem = normalizePem(env.FIREBASE_ADMIN_PRIVATE_KEY ?? "");
  if (!privatePem) {
    throw new Error("FIREBASE_ADMIN_PRIVATE_KEY is not set.");
  }

  // A Firebase service-account email looks like
  // `<anything>@<project>.iam.gserviceaccount.com`. Without the key JSON here we
  // cannot recover the random prefix, so the convention is a fixed, stable
  // name; override it with FIREBASE_ADMIN_CLIENT_EMAIL when you know it.
  const clientEmail =
    (env.FIREBASE_ADMIN_CLIENT_EMAIL ?? "").trim() ||
    `fcm-sender@${projectId}.iam.gserviceaccount.com`;

  // Standard claims are set in the constructor payload (not the fluent
  // `set*` methods, which this jose version does not expose), so a service
  // account JWT is built in one step. `scope` rides along as a claim.
  const token = await new SignJWT({
    iss: clientEmail,
    aud: OAUTH_TOKEN_URL,
    iat: Math.floor(now / 1000),
    exp: Math.floor(now / 1000) + FCM_TOKEN_TTL_SEC,
    scope: FCM_SCOPE,
  })
    .setProtectedHeader({ alg: "RS256" })
    .sign(await importPKCS8(privatePem, "RS256"));

  const response = await fetch(OAUTH_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: token,
    }),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`OAuth token exchange failed (${response.status}): ${detail.slice(0, 200)}`);
  }

  const body = (await response.json()) as { access_token?: string; expires_in?: number };
  if (!body.access_token) throw new Error("OAuth response had no access_token.");

  oauthCache = {
    token: body.access_token,
    // A short local margin so we never race the wall-clock expiry mid-send.
    expiresAt: now + Math.min(body.expires_in ?? 3600, FCM_TOKEN_TTL_SEC) * 1000,
  };
  return oauthCache.token;
}

/**
 * Find every registered FCM token for the user who owns `storeId`.
 *
 * The chain is `stores.id → merchants.id → merchants.ownerUserId → fcm_tokens.userId`,
 * because a token belongs to a person, not a store, and a vendor's whole shop
 * is addressed on the phones they actually sign in with.
 */
async function tokensForStore(db: Database, storeId: string): Promise<string[]> {
  const rows = await db
    .select({ token: fcmTokens.token })
    .from(fcmTokens)
    .innerJoin(merchants, eq(fcmTokens.userId, merchants.ownerUserId))
    .innerJoin(stores, eq(merchants.id, stores.merchantId))
    .where(eq(stores.id, storeId));
  return rows.map((row) => row.token);
}

/**
 * Push "New Bizz Enquiry!" to the store owner's devices.
 *
 * Never throws: a missing key, no registered devices, an OAuth failure or a
 * `mismatched-inbox`/`NOT_FOUND` from FCM are all logged and dropped. The
 * redirect that earned this enquiry must go out regardless.
 */
export async function sendEnquiryPush(
  db: Database,
  env: unknown,
  storeId: string,
  productName: string,
): Promise<void> {
  const project =
    (env as FcmEnv | undefined)?.FIREBASE_PROJECT_ID?.trim() || DEFAULT_FIREBASE_PROJECT_ID;

  try {
    const tokens = await tokensForStore(db, storeId);
    if (tokens.length === 0) {
      // No one has a device registered, so there is simply nobody to reach.
      return;
    }

    const bearer = await fetchOAuthBearer(env as FcmEnv, project);

    const response = await fetch(FCM_SEND_URL(project), {
      method: "POST",
      headers: {
        Authorization: `Bearer ${bearer}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        // `notification` renders the system push; `data` carries the payload
        // the app's `BizzFirebaseMessagingService` decodes to deep-link into
        // the store. One send reaches every device at once.
        notification: {
          title: "New Bizz Enquiry!",
          body: `New chat about '${productName}'`,
        },
        data: {
          store_id: storeId,
          product_name: productName,
        },
        tokens,
      }),
    });

    if (!response.ok) {
      // FCM answers 400 (a token is bad), 401/403 (the key or scope is wrong)
      // and 404 (project/endpoint typo). None of them are actionable inline;
      // the log is where a misconfigured deployment becomes visible.
      const detail = await response.text().catch(() => "");
      console.error(
        `[fcm] push to store ${storeId} failed (${response.status}): ${detail.slice(0, 300)}`,
      );
      return;
    }

    const body = (await response.json().catch(() => ({}))) as {
      messageIds?: string[];
      failureCount?: number;
    };
    if (body.failureCount) {
      // Individual tokens (a revoked install, an uninstalled app) fail while
      // the rest land. Worth a log, not a crash.
      console.warn(`[fcm] ${body.failureCount} of ${tokens.length} tokens failed for ${storeId}`);
    }
  } catch (error) {
    console.error(`[fcm] push to store ${storeId} threw:`, error);
  }
}

/**
 * The generic form of the push above: a message to one *person*, not to a
 * store's owner.
 *
 * The notification spine (`modules/notifications`) needs to reach a buyer about
 * a restock and a vendor about a booking, and neither has a store to look up by.
 * The transport is identical, so this shares the bearer cache and the token
 * table instead of growing a second copy of the OAuth dance.
 *
 * Never throws, for the same reason: a push is the least reliable channel in the
 * system and must not be able to fail the write that produced it.
 */
export async function sendUserPush(
  db: Database,
  env: unknown,
  userId: string,
  payload: { title: string; body?: string; data?: Record<string, string> },
): Promise<void> {
  const project =
    (env as FcmEnv | undefined)?.FIREBASE_PROJECT_ID?.trim() || DEFAULT_FIREBASE_PROJECT_ID;

  try {
    const rows = await db
      .select({ token: fcmTokens.token })
      .from(fcmTokens)
      .where(eq(fcmTokens.userId, userId));
    const tokens = rows.map((row) => row.token);
    if (tokens.length === 0) return;

    const bearer = await fetchOAuthBearer(env as FcmEnv, project);
    const response = await fetch(FCM_SEND_URL(project), {
      method: "POST",
      headers: {
        Authorization: `Bearer ${bearer}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        notification: { title: payload.title, body: payload.body ?? undefined },
        // Values must be strings; the Android client treats `href` as a route.
        data: payload.data ?? {},
        tokens,
      }),
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      console.error(
        `[fcm] push to user ${userId} failed (${response.status}): ${detail.slice(0, 300)}`,
      );
    }
  } catch (error) {
    console.error(`[fcm] push to user ${userId} threw:`, error);
  }
}
