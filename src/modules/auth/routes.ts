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
  parseSessionCookie,
  revokeSession,
  serializeSessionCookie,
} from "./session";
import { verifyTurnstile } from "./turnstile";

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

  /** Current session. */
  .get("/me", async (c) => {
    const db = getDb(c.env);
    const token = parseSessionCookie(c.req.header("Cookie"));
    const user = await getUserForSession(db, token);
    return c.json(ok({ user }));
  })

  /** Logout (revokes the session and clears the cookie). */
  .post("/logout", async (c) => {
    const db = getDb(c.env);
    const token = parseSessionCookie(c.req.header("Cookie"));
    await revokeSession(db, token);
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
