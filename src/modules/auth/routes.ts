import { Hono } from "hono";
import { getDb } from "~/lib/db";
import { ApiError, fail, ok, badRequest } from "~/lib/http";
import { requestMagicLinkSchema } from "./schema";
import { createEmailSender } from "./mailer";
import { requestMagicLink } from "./magic-link";
import {
  clearSessionCookie,
  createSession,
  getUserForSession,
  revokeSession,
  serializeSessionCookie,
} from "./session";
import { sessionTokenFromRequest } from "./guards";
import { FirebaseTokenError, verifyFirebaseIdToken, type FirebaseIdentity } from "./firebase";
import { signInWithFirebaseIdentity } from "./firebase-signin";
import { firebaseExchangeSchema } from "./schema";
import { bootstrapAdminEmail } from "~/lib/config";
import { checkIpLimit, checkLimit } from "~/modules/security/rate-limit";

type Vars = { user: NonNullable<Awaited<ReturnType<typeof getUserForSession>>> };

export const authRoutes = new Hono<{ Bindings: CloudflareEnvironment; Variables: Vars }>()
  /** Public config for the login page (Turnstile site key, dev-mode flag). */
  .get("/config", (c) => {
    return c.json(
      ok({
        turnstileSiteKey: c.env.TURNSTILE_SITE_KEY ?? null,
        devLinks: import.meta.env.MODE !== "production",
      }),
    );
  })

  /** Request a magic link. */
  .post("/magic-link", async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = requestMagicLinkSchema.safeParse(body);
    if (!parsed.success) {
      throw badRequest(parsed.error.issues[0]?.message ?? "Invalid email.");
    }

    // Rate limit before doing any work: each request otherwise costs an SMTP
    // round trip and a database write, and an unthrottled endpoint here is a
    // mail-bomb aimed at whoever's address the caller typed in.
    const email = parsed.data.email.trim().toLowerCase();
    for (const decision of [
      // Per address: the limit that actually protects a person from being
      // mail-bombed. Always applied.
      checkLimit("magicLinkPerEmail", email),
      // Per IP: SMTP cost control. Skipped when the request carries no
      // trustworthy IP, so IP-less clients do not share one bucket.
      checkIpLimit("magicLinkPerIp", c.req.raw),
    ]) {
      if (!decision.ok) {
        return c.json(
          fail("RATE_LIMITED", "Too many sign-in links requested. Wait a few minutes and retry."),
          429,
          { "Retry-After": String(decision.retryAfter) },
        );
      }
    }

    // No CAPTCHA here either — see the note in `app/routes/login.tsx`. The
    // Android app calls this twin with `{ email }` and nothing else (its
    // `MagicLinkRequest` has one field), so a configured secret made every
    // mobile sign-in answer TURNSTILE_FAILED. The rate limits above are the
    // defence, and they are the same ones the app has always relied on.

    const db = getDb(c.env);
    const url = new URL(c.req.url);
    const mailer = createEmailSender(c.env, { origin: new URL(c.req.url).origin });
    const result = await requestMagicLink(db, parsed.data.email, url.origin, mailer, {
      // Dev links are only exposed outside production builds.
      exposeDevLink: import.meta.env.MODE !== "production",
    });

    if (!result.ok) {
      throw new ApiError(502, "EMAIL_SEND_FAILED", "Could not send the email. Try again shortly.");
    }

    return c.json(ok({ sent: true, ...(result.devLink ? { devLink: result.devLink } : {}) }));
  })

  /**
   * Firebase sign-in **for the browser**.
   *
   * The Android app calls the twin of this at `/api/v1/mobile/auth/firebase`
   * and keeps the returned token in its own storage. A website cannot do that:
   * a token in `localStorage` is readable by any script that gets injected, so
   * the browser gets the session in an **HttpOnly** cookie that JavaScript
   * cannot read at all, and gets no token in the body.
   *
   * Everything else — which providers are trusted, how an email maps to an
   * existing account, when an unverified address is refused — is the same code
   * the app runs, imported rather than re-implemented, because two copies of
   * an account-linking rule is how people end up with two accounts.
   */
  .post("/firebase", async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = firebaseExchangeSchema.safeParse(body);
    if (!parsed.success) throw badRequest("Invalid sign-in token.");

    // Same bucket as the app: this is a credential-verification endpoint, and
    // the cost of guessing at it should not depend on which client is asking.
    const limit = checkIpLimit("mobileAuthPerIp", c.req.raw);
    if (!limit.ok) {
      return c.json(fail("RATE_LIMITED", "Too many attempts. Wait a few minutes and retry."), 429, {
        "Retry-After": String(limit.retryAfter),
      });
    }

    let identity: FirebaseIdentity;
    try {
      identity = await verifyFirebaseIdToken(parsed.data.idToken, c.env);
    } catch (error) {
      if (error instanceof FirebaseTokenError) {
        // 401 for a token we do not trust, 403 only when the token is genuine
        // but the account cannot be used yet — so the page can tell "try again"
        // apart from "go and verify your address".
        const status = error.code === "NO_EMAIL" || error.code === "UNVERIFIED" ? 403 : 401;
        throw new ApiError(status, `FIREBASE_${error.code}`, error.message);
      }
      console.error("Firebase token verification failed:", error);
      throw new ApiError(401, "FIREBASE_INVALID", "Invalid sign-in token.");
    }

    const db = getDb(c.env);
    const session = await signInWithFirebaseIdentity(db, identity, {
      userAgent: c.req.header("User-Agent"),
      bootstrapAdminEmail: bootstrapAdminEmail(c.env),
    });

    const secure = new URL(c.req.url).protocol === "https:";
    // The token is deliberately absent from the response body: the only copy
    // lives in an HttpOnly cookie, which is what makes an XSS here unable to
    // steal a session.
    return c.json(ok({ user: session.user, expiresAt: session.expiresAt.toISOString() }), 200, {
      "Set-Cookie": serializeSessionCookie(session.token, { secure }),
      "Cache-Control": "no-store",
    });
  })

  /** Current session (cookie or bearer — the Android app uses the latter). */
  .get("/me", async (c) => {
    const db = getDb(c.env);
    const user = await getUserForSession(db, sessionTokenFromRequest(c.req.raw));
    return c.json(ok({ user }), 200, { "Cache-Control": "no-store" });
  })

  /** Logout (revokes the session and clears the cookie). */
  .post("/logout", async (c) => {
    const db = getDb(c.env);
    await revokeSession(db, sessionTokenFromRequest(c.req.raw));
    const secure = new URL(c.req.url).protocol === "https:";
    return c.json(ok({ loggedOut: true }), 200, {
      "Set-Cookie": clearSessionCookie({ secure }),
    });
  })

  .onError((err, c) => {
    if (err instanceof ApiError) {
      return c.json(fail(err.code, err.message), err.status as 400);
    }
    console.error("API error:", err);
    return c.json(fail("INTERNAL", "Something went wrong."), 500);
  });

export { createSession, serializeSessionCookie };
