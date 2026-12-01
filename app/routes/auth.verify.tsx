import { redirect } from "react-router";
import type { LoaderFunctionArgs } from "react-router";
import { cloudflareContext } from "../cloudflare";
import { getDb } from "~/lib/db";
import { bootstrapAdminEmail } from "~/lib/config";
import { consumeMagicLink, upsertUserByEmail } from "~/modules/auth/magic-link";
import { createSession, serializeSessionCookie } from "~/modules/auth/session";

/**
 * One-time magic-link landing: consume token → establish session → dashboard.
 */
export async function loader({ request, context }: LoaderFunctionArgs) {
  const { env } = context.get(cloudflareContext);
  const url = new URL(request.url);
  const token = url.searchParams.get("token");
  const secure = url.protocol === "https:";
  const fail = (reason: string) => redirect(`/login?error=${reason}`);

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
  return new Response(null, { status: 302, headers });
}

export default function VerifyPlaceholder() {
  return null;
}
