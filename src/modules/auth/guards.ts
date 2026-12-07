import { eq } from "drizzle-orm";
import type { Database } from "~/lib/db";
import { merchants, stores } from "~/lib/db/schema";
import { notFound, unauthorized } from "~/lib/http";
import type { AuthUser } from "./session";
import { getUserForSession, parseSessionCookie } from "./session";

/**
 * `Authorization: Bearer <token>` — the session token as the Android app sends
 * it (it gets the token from `POST /api/v1/mobile/auth/exchange` and has no
 * cookie jar). Same 30-day session row as the cookie; only the transport
 * differs. Strictly `Bearer <token>` — anything else is "no credential".
 */
export function parseBearerToken(header: string | null | undefined): string | null {
  const value = header?.trim();
  if (!value) return null;
  const match = /^Bearer\s+(\S+)$/i.exec(value);
  return match ? match[1] : null;
}

/** Session token from the cookie first, then the bearer header. */
export function sessionTokenFromRequest(request: Request): string | null {
  return (
    parseSessionCookie(request.headers.get("Cookie")) ??
    parseBearerToken(request.headers.get("Authorization"))
  );
}

/**
 * Tenant isolation (plan §6.4): a store row is accessible only to the user
 * who owns its merchant. Never trust client-supplied ids alone.
 */

/** Pure ownership check (unit-tested). */
export function canAccessStore(
  row: { ownerUserId: string } | null | undefined,
  userId: string,
): boolean {
  return row != null && row.ownerUserId === userId;
}

/** Resolve a store + ownership for a user, or throw 404 (no existence leak). */
export async function requireOwnedStore(db: Database, userId: string, storeId: string) {
  const rows = await db
    .select({
      id: stores.id,
      status: stores.status,
      merchantId: stores.merchantId,
      ownerUserId: merchants.ownerUserId,
    })
    .from(stores)
    .innerJoin(merchants, eq(stores.merchantId, merchants.id))
    .where(eq(stores.id, storeId))
    .limit(1);
  if (!canAccessStore(rows[0], userId)) {
    throw notFound("Store not found.");
  }
  return rows[0];
}

/** Hono-style guard: resolve user from the session cookie or bearer token, or throw 401. */
export async function requireUserFromRequest(db: Database, request: Request): Promise<AuthUser> {
  const user = await getUserForSession(db, sessionTokenFromRequest(request));
  if (!user) throw unauthorized();
  return user;
}

/** Admin gate. */
export function requireAdmin(user: AuthUser): AuthUser {
  if (user.role !== "admin") throw notFound("Not found.");
  return user;
}

/** Is the given email allowed to request links? (placeholder for allowlists) */
export function isEmailAllowed(_email: string): boolean {
  return true;
}
