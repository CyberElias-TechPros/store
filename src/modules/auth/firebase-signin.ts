/**
 * Turning a verified Firebase identity into a Bizz session.
 *
 * Two callers need this and they must agree exactly:
 *
 *   - `POST /api/v1/mobile/auth/firebase`, which answers the Android app with a
 *     bearer token in JSON;
 *   - `POST /api/v1/auth/firebase`, which answers the *browser* with the same
 *     session in an HttpOnly cookie, because the web cannot keep a bearer token
 *     anywhere that survives a page load without exposing it to scripts.
 *
 * The difference between them is the shape of the reply, nothing else. If the
 * account-linking rules lived in both routes they would drift, and the drift
 * would be invisible until a vendor signed in on the web and got a second,
 * empty account. So the rules live here once.
 */

import { eq } from "drizzle-orm";
import type { Database } from "~/lib/db";
import { users } from "~/lib/db/schema";
import { sha256Hex } from "~/lib/crypto";
import { ApiError } from "~/lib/http";
import { upsertUserByEmail } from "./magic-link";
import { createSession } from "./session";
import type { FirebaseIdentity } from "./firebase";

export type FirebaseSignIn = {
  /** Raw session token. The caller decides whether that becomes a cookie or JSON. */
  token: string;
  expiresAt: Date;
  user: NonNullable<Awaited<ReturnType<typeof upsertUserByEmail>>>;
};

/**
 * Resolve a *verified* identity to a session, or throw an `ApiError`.
 *
 * The verification itself happens before this is called — this function trusts
 * the `FirebaseIdentity` it is given, which is why it lives beside the verifier
 * and not on a request path of its own.
 *
 * `bootstrapAdminEmail` is passed in rather than read from the environment here:
 * the two callers sit behind different env shapes (`CloudflareEnvironment` vs a
 * Hono context), and a default of `null` is the safe one — it can never grant
 * admin, only fail to.
 */
export async function signInWithFirebaseIdentity(
  db: Database,
  identity: FirebaseIdentity,
  opts: { userAgent?: string | null; bootstrapAdminEmail?: string | null } = {},
): Promise<FirebaseSignIn> {
  // Google and Firebase both hand back verified addresses. An unverified
  // password sign-up has not proven it owns the mailbox, so it must not be
  // allowed to claim an existing account — only to create a fresh one.
  if (!identity.emailVerified) {
    const existing = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, identity.email))
      .limit(1);
    if (existing.length > 0) {
      throw new ApiError(
        403,
        "FIREBASE_UNVERIFIED",
        "Verify your email address before signing in to this account.",
      );
    }
  }

  const user = await upsertUserByEmail(db, identity.email, {
    bootstrapAdminEmail: opts.bootstrapAdminEmail ?? null,
  });
  if (!user) throw new ApiError(403, "SUSPENDED", "This account is suspended.");

  const session = await createSession(db, user.id, {
    userAgentHash: opts.userAgent ? await sha256Hex(opts.userAgent) : undefined,
  });

  return { token: session.token, expiresAt: session.expiresAt, user };
}
