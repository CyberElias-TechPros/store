/**
 * The app as one ordinary, always-on Node server (`npm run build:node`,
 * `npm start`). Used on Render's free plan: docs/free-hosting.md.
 *
 * Requests go to the same handler as on Vercel (`./app.ts`). This file adds what
 * Vercel provides around it: static files, compression, the photo redirect and
 * the daily job.
 */

import { readdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join } from "node:path";
import { createRequestListener } from "@remix-run/node-fetch-server";
import { getDb } from "~/lib/db";
import { runDailyJob } from "~/modules/ops/routes";
import { withSecurityHeaders } from "~/modules/security/apply-headers";
import handler from "./app";
import { previewEnv } from "./env";
import { compressed, dailyJobDay, mediaRedirect, staticHeaders } from "./node-http";

const CLIENT_DIR = join(process.cwd(), "build/client");

/** Every public file, listed once: a request can only ever name one of these. */
const files = new Set(
  readdirSync(CLIENT_DIR, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && !entry.name.startsWith("."))
    .map((entry) => join(entry.parentPath, entry.name).slice(CLIENT_DIR.length)),
);

async function respond(request: Request): Promise<Response> {
  const url = new URL(request.url);
  // Render asks every few seconds, so this must not touch the database.
  if (url.pathname === "/livez") return new Response("ok");

  if (files.has(url.pathname) && (request.method === "GET" || request.method === "HEAD")) {
    const body = await readFile(join(CLIENT_DIR, url.pathname));
    return withSecurityHeaders(
      new Response(body, { headers: staticHeaders(url.pathname, extname(url.pathname)) }),
      url,
      true,
    );
  }
  return mediaRedirect(url) ?? (await handler(request));
}

const server = createServer(
  createRequestListener(async (request) => compressed(request, await respond(request)), {
    // Render ends HTTPS in front of this process and always serves over it.
    protocol: process.env.RENDER === "true" ? "https:" : undefined,
    onError(error) {
      console.error("Unhandled request error:", error);
      return new Response("Something went wrong.", { status: 500 });
    },
  }),
);

/** Once at start, to catch up after a restart, then daily at 00:17 UTC. Safe to repeat. */
let jobDay = "";
async function dailyJob() {
  const today = dailyJobDay(new Date());
  if (today === jobDay) return;
  jobDay = today;
  try {
    await runDailyJob(getDb(await previewEnv()));
  } catch (error) {
    jobDay = "";
    console.error("Daily job failed; it will be retried:", error);
  }
}

/**
 * A free Render service sleeps after 15 minutes without visitors. The next one
 * then waits about a minute, and search engines are told to stay away. A request
 * to its own public address keeps it running.
 */
async function stayAwake() {
  const address = process.env.RENDER_EXTERNAL_URL;
  if (!address) return;
  try {
    await fetch(`${address}/livez`, { signal: AbortSignal.timeout(30_000) });
  } catch (error) {
    console.warn("Keep-awake request failed:", error);
  }
}

// Before listening: a release that cannot reach its database, or whose
// migrations are missing, fails to start and the running one stays in place.
try {
  await previewEnv();
} catch (error) {
  console.error("Cannot start without the database:", error);
  process.exit(1);
}

// Longer than the proxy in front keeps a connection, so it never reuses one that
// this side has just closed (which visitors would see as a 502).
server.keepAliveTimeout = 120_000;
server.headersTimeout = 125_000;

const port = Number(process.env.PORT) || 3000;
server.listen(port, "0.0.0.0", () => console.info(`Listening on ${port}`));

void dailyJob();
setInterval(() => {
  void stayAwake();
  void dailyJob();
}, 10 * 60_000).unref();

// A new release: finish the requests in progress, then leave.
process.on("SIGTERM", () => {
  server.close(() => process.exit(0));
  server.closeIdleConnections();
});
