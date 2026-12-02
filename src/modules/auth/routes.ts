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
import { verifyTurnstile } from "./turnstile";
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

    const turnstileOk = await verifyTurnstile(
      c.env.TURNSTILE_SECRET_KEY,
      parsed.data.turnstileToken,
    );
    if (!turnstileOk) {
      throw new ApiError(400, "TURNSTILE_FAILED", "Captcha verification failed. Please retry.");
    }

    const db = getDb(c.env);
    const url = new URL(c.req.url);
    const mailer = createEmailSender(c.env);
    const result = await requestMagicLink(db, parsed.data.email, url.origin, mailer, {
      // Dev links are only exposed outside production builds.
      exposeDevLink: import.meta.env.MODE !== "production",
    });

    if (!result.ok) {
      throw new ApiError(502, "EMAIL_SEND_FAILED", "Could not send the email. Try again shortly.");
    }

    return c.json(ok({ sent: true, ...(result.devLink ? { devLink: result.devLink } : {}) }));
  })

  /** Current session (cookie or bearer — the Android app uses the latter). */
  .get("/me", async (c) => {
    const db = getDb(c.env);
    const user = await getUserForSession(db, sessionTokenFromRequest(c.req.raw));
    return c.json(ok({ user }));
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
