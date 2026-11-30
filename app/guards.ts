import type { LoaderFunctionArgs } from "react-router";
import { redirect } from "react-router";
import { cloudflareContext } from "./cloudflare";
import { getDb } from "~/lib/db";
import type { Database } from "~/lib/db";
import { ApiError } from "~/lib/http";
import { getUserForSession, parseSessionCookie } from "~/modules/auth/session";
import type { AuthUser } from "~/modules/auth/session";

export type DashboardContext = {
  env: CloudflareEnvironment;
  db: Database;
  user: AuthUser;
};

/** Server-side auth gate for dashboard route loaders. */
export async function requireDashboardUser({
  request,
  context,
}: LoaderFunctionArgs): Promise<DashboardContext> {
  const { env } = context.get(cloudflareContext);
  const db = getDb(env);
  const token = parseSessionCookie(request.headers.get("Cookie"));
  const user = await getUserForSession(db, token);
  if (!user) throw redirect("/login");
  return { env, db, user };
}

/**
 * Run a loader body, converting domain ApiErrors into real HTTP responses.
 * Without this a 404 ApiError thrown from a service surfaces as a 500.
 */
export async function guardLoader<T>(body: () => Promise<T>): Promise<T> {
  try {
    return await body();
  } catch (err) {
    if (err instanceof ApiError) {
      throw new Response(err.message, { status: err.status, statusText: err.code });
    }
    throw err;
  }
}
