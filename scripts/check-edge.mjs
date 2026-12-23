/**
 * Is the edge Worker (docs/edge-worker.md) answering on the live site?
 *
 *   node scripts/check-edge.mjs [--views-only] [origin]
 *
 * Changes nothing: the visit is sent with `count: false`, and the tap with a
 * user agent the site treats as a bot, so neither is counted.
 */
const args = process.argv.slice(2);
const viewsOnly = args.includes("--views-only");
const site = (args.find((arg) => !arg.startsWith("--")) ?? "https://bizz.name.ng").replace(
  /\/$/,
  "",
);
const headers = { "User-Agent": "bizz-edge-monitor/1.0" };

const get = (path, init) =>
  fetch(site + path, { redirect: "manual", ...init, headers: { ...headers, ...init?.headers } });
const fromEdge = (response) => response.headers.get("x-bizz-edge") === "1";

async function visits() {
  const response = await get("/api/v1/visits", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type: "store", id: crypto.randomUUID(), count: false }),
  });
  if (!response.ok) return `view counts answered ${response.status}`;
  if (!fromEdge(response)) {
    return "view counts are still answered by Vercel: is the route for /api/v1/visits in Cloudflare?";
  }
}

async function taps() {
  const home = await (await get("/")).text();
  const product = /href="(\/product\/[^"?#]+)/.exec(home)?.[1];
  if (!product) return "found no product on the home page to test a tap with";
  const link = /href="(\/go\/whatsapp\/[^"?#]+)/.exec(await (await get(product)).text())?.[1];
  if (!link) return `${product} has no tracked WhatsApp link`;
  const response = await get(link);
  if (response.status !== 302 || !response.headers.get("location")?.startsWith("https://wa.me/")) {
    return `a WhatsApp tap answered ${response.status} instead of opening the chat`;
  }
  if (!fromEdge(response)) {
    return "WhatsApp taps work but are still answered by Vercel: the route for /go/whatsapp/* is missing, or TOKEN_SIGNING_KEY differs from Vercel's";
  }
}

// A new deployment can take a little while to reach every Cloudflare location.
async function check(name, run) {
  for (let attempt = 1; ; attempt++) {
    const problem = await run().catch((error) => `${name}: ${error}`);
    if (!problem) return console.log(`ok: ${name} answered at the edge`);
    if (attempt === 5) {
      console.log(`${process.env.GITHUB_ACTIONS ? "::error::" : "FAIL: "}${problem}`);
      process.exitCode = 1;
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 5000));
  }
}

await check("view counts", visits);
if (!viewsOnly) await check("WhatsApp taps", taps);
