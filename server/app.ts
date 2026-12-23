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
import { flushPurge, isScannerProbe, withPublicCache } from "./public-cache";
import { classifyBootstrapFailure } from "./bootstrap-failure";
import { deployedRevision } from "../src/lib/build-info";

const requestHandler = createRequestHandler(build, import.meta.env.MODE);
const isProduction = import.meta.env.MODE === "production";

export default async function handler(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const { pathname } = url;
  if (isScannerProbe(pathname)) {
    return withSecurityHeaders(new Response("Not found", { status: 404 }), url, isProduction);
  }
  let env: CloudflareEnvironment;
  try {
    env = await previewEnv();
  } catch (error) {
    const reason = classifyBootstrapFailure(error);
    console.error(JSON.stringify({ event: "database_bootstrap_failure", reason }));
    const checks = {
      status: "down",
      reason,
      revision: deployedRevision(),
      checks: { database: false },
    };
    const body =
      pathname === "/healthz"
        ? checks
        : {
            success: false,
            error: {
              code: "SERVICE_UNAVAILABLE",
              message: "Bizz is temporarily unavailable. Please try again shortly.",
            },
          };
    const init = {
      status: 503,
      headers: { "Cache-Control": "no-store", "Retry-After": "60" },
    };
    const response =
      pathname === "/healthz" || pathname === "/api" || pathname.startsWith("/api/")
        ? Response.json(body, init)
        : new Response(
            '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Bizz temporarily unavailable</title><main><h1>Bizz is temporarily unavailable</h1><p>Please try again shortly.</p><p><a href="/">Try Bizz again</a></p></main></html>',
            {
              ...init,
              headers: { ...init.headers, "Content-Type": "text/html; charset=utf-8" },
            },
          );
    return withSecurityHeaders(response, url, isProduction);
  }

  if (pathname === "/api" || pathname.startsWith("/api/")) {
    return finish(request, url, await api.fetch(request, env, previewContext));
  }

  const routerContext = new RouterContextProvider();
  routerContext.set(cloudflareContext, { env, ctx: previewContext });
  return finish(request, url, await requestHandler(request, routerContext));
}

/** The last step for every app response: purge what it changed, cache what it may, stamp headers. */
async function finish(request: Request, url: URL, response: Response): Promise<Response> {
  await flushPurge((work) => previewContext.waitUntil(work));
  return withSecurityHeaders(withPublicCache(request, url, response), url, isProduction);
}
