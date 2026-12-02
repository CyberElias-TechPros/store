/**
 * Vercel server entrypoint — the Vercel counterpart of `workers/app.ts`.
 *
 * Selected via `build.rollupOptions.input` in `vite.config.ts` when the build
 * target is Vercel (see `npm run build:vercel`). The request flow is identical
 * to the Worker's so the two deployments cannot behave differently:
 *
 *   /api/*        → the Hono REST API (`src/api/app.ts`)
 *   anything else → the React Router server handler, with `cloudflareContext`
 *                   carrying `{ env, ctx }` from `./env` instead of the runtime.
 *
 * Everything — HTML, JSON, images, redirects — leaves through
 * `withSecurityHeaders`, exactly as on Cloudflare.
 */

import { createRequestHandler, RouterContextProvider } from "react-router";
import * as build from "virtual:react-router/server-build";
import { api } from "~/api/app";
import { withSecurityHeaders } from "~/modules/security/apply-headers";
import { cloudflareContext } from "../app/cloudflare";
import { previewContext, previewEnv } from "./env";

const requestHandler = createRequestHandler(build, import.meta.env.MODE);
const isProduction = import.meta.env.MODE === "production";

export default async function handler(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const { pathname } = url;
  const env = await previewEnv();

  if (pathname === "/api" || pathname.startsWith("/api/")) {
    return withSecurityHeaders(await api.fetch(request, env, previewContext), url, isProduction);
  }

  const routerContext = new RouterContextProvider();
  routerContext.set(cloudflareContext, { env, ctx: previewContext });
  return withSecurityHeaders(await requestHandler(request, routerContext), url, isProduction);
}
