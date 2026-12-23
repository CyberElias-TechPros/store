/** The parts of `./node.ts` that are plain functions, so they can be tested. */

const TYPES: Record<string, string> = {
  ".css": "text/css; charset=utf-8",
  ".gz": "application/gzip",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json",
  ".mjs": "text/javascript; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
  ".wasm": "application/wasm",
  ".webmanifest": "application/manifest+json",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

export function staticHeaders(pathname: string, extension: string): Record<string, string> {
  return {
    "Content-Type": TYPES[extension] ?? "application/octet-stream",
    // Names under /assets/ contain a hash of the content.
    "Cache-Control": pathname.startsWith("/assets/")
      ? "public, max-age=31536000, immutable"
      : "public, max-age=3600",
  };
}

/** Same rule as `vercel.json`: the media host serves photos, not this process. */
export function mediaRedirect(url: URL): Response | null {
  const path = /^\/media\/((?:logos|products)\/.+)$/.exec(url.pathname)?.[1];
  if (!path || url.hostname !== "bizz.name.ng") return null;
  return new Response(null, {
    status: 307,
    headers: { Location: `https://media.bizz.name.ng/${path}${url.search}` },
  });
}

const COMPRESSIBLE = /^(?:text\/|image\/svg)|json|javascript|xml|x-script/;

/** Free traffic is limited, and text shrinks to a fraction of its size. */
export function compressed(request: Request, response: Response): Response {
  const type = response.headers.get("Content-Type") ?? "";
  if (!response.body || !COMPRESSIBLE.test(type)) return response;
  if (response.headers.has("Content-Encoding")) return response;
  const headers = new Headers(response.headers);
  headers.append("Vary", "Accept-Encoding");
  const init = { status: response.status, statusText: response.statusText, headers };
  if (request.method === "HEAD" || !/\bgzip\b/.test(request.headers.get("Accept-Encoding") ?? "")) {
    return new Response(response.body, init);
  }
  headers.set("Content-Encoding", "gzip");
  headers.delete("Content-Length");
  return new Response(response.body.pipeThrough(new CompressionStream("gzip")), init);
}

/** Changes at 00:17 UTC, the time of the schedule in `vercel.json`. */
export function dailyJobDay(now: Date): string {
  return new Date(now.getTime() - 17 * 60_000).toISOString().slice(0, 10);
}
