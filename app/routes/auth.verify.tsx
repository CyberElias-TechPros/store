import { redirect, redirectDocument } from "react-router";
import type { LoaderFunctionArgs } from "react-router";
import { cloudflareContext } from "../cloudflare";
import { getDb } from "~/lib/db";
import { bootstrapAdminEmail } from "~/lib/config";
import { consumeMagicLink, upsertUserByEmail } from "~/modules/auth/magic-link";
import { createSession, serializeSessionCookie } from "~/modules/auth/session";
import { applyReferralCode } from "~/modules/monetization/points";
import { clearReferralCookie, readReferralCookie } from "~/modules/monetization/referral-cookie";

/**
 * One-time magic-link landing: consume token → establish session → dashboard.
 */
export async function loader({ request, context }: LoaderFunctionArgs) {
  const { env } = context.get(cloudflareContext);
  const url = new URL(request.url);
  const token = url.searchParams.get("token");
  const secure = url.protocol === "https:";
  const fail = (reason: string) => redirectDocument(`/login?error=${reason}`);

  if (!token) return fail("missing");

  const db = getDb(env);
  const result = await consumeMagicLink(db, token);
  if (!result.ok) return fail(result.reason.toLowerCase());

  const user = await upsertUserByEmail(db, result.email, {
    bootstrapAdminEmail: bootstrapAdminEmail(env),
  });
  if (!user) return fail("suspended");

  const { token: sessionToken } = await createSession(db, user.id);
  const response = redirect("/dashboard");
  const headers = new Headers(response.headers);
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
  return new Response(null, { status: 302, headers });
}

export default function VerifyPlaceholder() {
  return null;
}
