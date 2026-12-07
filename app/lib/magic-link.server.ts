import { redirectDocument } from "react-router";
import { getDb } from "~/lib/db";
import { bootstrapAdminEmail } from "~/lib/config";
import { consumeMagicLink, upsertUserByEmail } from "~/modules/auth/magic-link";
import { createSession, serializeSessionCookie } from "~/modules/auth/session";
import { applyReferralCode } from "~/modules/monetization/points";
import { clearReferralCookie, readReferralCookie } from "~/modules/monetization/referral-cookie";

/** Exchange a Bizz one-time link for a browser session. */
export async function finishBrowserMagicLink(
  request: Request,
  env: CloudflareEnvironment,
  token: string | null,
  status: 302 | 303,
): Promise<Response> {
  const secure = new URL(request.url).protocol === "https:";
  const headers = new Headers({ "Cache-Control": "no-store" });
  const fail = (reason: string) => redirectDocument(`/login?error=${reason}`, { status, headers });

  if (!token) return fail("missing");

  const db = getDb(env);
  const result = await consumeMagicLink(db, token);
  if (!result.ok) return fail(result.reason.toLowerCase());

  const user = await upsertUserByEmail(db, result.email, {
    bootstrapAdminEmail: bootstrapAdminEmail(env),
  });
  if (!user) return fail("suspended");

  const { token: sessionToken } = await createSession(db, user.id);
  headers.append("Set-Cookie", serializeSessionCookie(sessionToken, { secure }));

  // Redeem the invite code parked by `/login?ref=`. `applyReferralCode` is the
  // judge of whether it counts (unknown code, own code, already referred): its
  // refusals are not sign-in failures, so they are swallowed and the cookie is
  // cleared either way — a stale code must not be retried on every sign-in.
  const referralCode = readReferralCookie(request.headers.get("cookie"));
  if (referralCode) {
    await applyReferralCode(env.DB, user.id, referralCode).catch(() => undefined);
    headers.append("Set-Cookie", clearReferralCookie({ secure }));
  }
  return redirectDocument("/dashboard", { status, headers });
}
