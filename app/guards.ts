import type { LoaderFunctionArgs } from "react-router";
import { redirectDocument } from "react-router";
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
  if (!user) throw redirectDocument("/login");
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

/**
 * Admin console gate (M5).
 *
 * A vendor asking for `/dashboard/reports` gets a 404, not a 403: the existence
 * of a moderation console is not information a non-admin needs, and a 403 would
 * confirm it. Each console route calls this itself rather than relying on a
 * parent layout, because React Router runs matched loaders in parallel — a
 * parent's redirect does not stop a child's loader from executing.
 */
export async function requireAdminConsole(args: {
  request: Request;
  context: LoaderFunctionArgs["context"];
}) {
  const { env, db, user } = await requireDashboardUser(args as LoaderFunctionArgs);
  if (user.role !== "admin") throw new Response("Not found", { status: 404 });
  return { env, db, user };
}
