import { eq } from "drizzle-orm";
import type { Database } from "~/lib/db";
import { userSessions, users, merchants, stores } from "~/lib/db/schema";
import { randomToken, sha256Hex } from "~/lib/crypto";

/** Session cookie name. */
export const SESSION_COOKIE = "store_session";
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

export type AuthUser = {
  id: string;
  email: string;
  role: "vendor" | "admin";
};

/** Create a session; returns the raw token for the cookie (DB stores its hash). */
export async function createSession(
  db: Database,
  userId: string,
  opts: { userAgentHash?: string } = {},
): Promise<{ token: string; expiresAt: Date }> {
  const token = randomToken();
  const id = await sha256Hex(token);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await db.insert(userSessions).values({
    id,
    userId,
    expiresAt,
    userAgentHash: opts.userAgentHash ?? null,
  });
  return { token, expiresAt };
}

/** Resolve the authenticated user for a session token, or null. */
export async function getUserForSession(
  db: Database,
  token: string | null,
): Promise<AuthUser | null> {
  if (!token) return null;
  const id = await sha256Hex(token);
  const rows = await db
    .select({
      userId: users.id,
      email: users.email,
      role: users.role,
      status: users.status,
      expiresAt: userSessions.expiresAt,
      revokedAt: userSessions.revokedAt,
    })
    .from(userSessions)
    .innerJoin(users, eq(userSessions.userId, users.id))
    .where(eq(userSessions.id, id))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  if (row.revokedAt !== null) return null;
  if (row.expiresAt.getTime() <= Date.now()) return null;
  if (row.status !== "active") return null;
  return { id: row.userId, email: row.email, role: row.role };
}

export async function revokeSession(db: Database, token: string | null): Promise<void> {
  if (!token) return;
  const id = await sha256Hex(token);
  await db.update(userSessions).set({ revokedAt: new Date() }).where(eq(userSessions.id, id));
}

export function parseSessionCookie(header: string | null | undefined): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === SESSION_COOKIE) {
      const value = rest.join("=");
      return value ? decodeURIComponent(value) : null;
    }
  }
  return null;
}

export function serializeSessionCookie(
  token: string,
  opts: { secure: boolean; maxAgeSeconds?: number },
): string {
  const maxAge = opts.maxAgeSeconds ?? Math.floor(SESSION_TTL_MS / 1000);
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAge}`,
  ];
  if (opts.secure) parts.push("Secure");
  return parts.join("; ");
}

export function clearSessionCookie(opts: { secure: boolean }): string {
  return serializeSessionCookie("", { ...opts, maxAgeSeconds: 0 });
}

/** Stores owned by a user (via merchant ownership). */
export async function listStoresForUser(db: Database, userId: string) {
  return db
    .select({
      id: stores.id,
      slug: stores.slug,
      title: stores.title,
      city: stores.city,
      cityId: stores.cityId,
      state: stores.state,
      stateId: stores.stateId,
      country: stores.country,
      whatsappE164: stores.whatsappE164,
      currency: stores.currency,
      status: stores.status,
      logoKey: stores.logoKey,
      description: stores.description,
      deliveryTerms: stores.deliveryTerms,
      paymentTerms: stores.paymentTerms,
      // Structured merchant terms. Read by the product page's JSON-LD and by
      // the readiness report; null means "never asked", which is not the same
      // as "free delivery" or "no returns".
      deliversTo: stores.deliversTo,
      deliveryFeeMinor: stores.deliveryFeeMinor,
      deliveryEtaDays: stores.deliveryEtaDays,
      returnDays: stores.returnDays,
      kingschatUserId: stores.kingschatUserId,
      createdAt: stores.createdAt,
    })
    .from(stores)
    .innerJoin(merchants, eq(stores.merchantId, merchants.id))
    .where(eq(merchants.ownerUserId, userId));
}

export async function getMerchantForUser(db: Database, userId: string) {
  const rows = await db.select().from(merchants).where(eq(merchants.ownerUserId, userId)).limit(1);
  return rows[0] ?? null;
}
