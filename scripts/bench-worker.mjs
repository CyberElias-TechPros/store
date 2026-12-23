#!/usr/bin/env node
/**
 * CPU per request of the built production Worker, on demo data, against the free
 * plan's 10 ms. Reads workerd's own CPU clock, so database waits do not count.
 * Linux only.
 *
 *   npm run build:worker && node scripts/bench-worker.mjs [requests] [path...]
 *
 * "again" is a visit to a page whose data has not changed; "drawn" is one whose
 * HTML has to be made (server/drawn-pages.ts), and "cold" is the first page of a
 * Worker that has just started (workers/warm-up.ts). `--max=<ms>` fails when "again"
 * averages more than that.
 */
import { execFileSync, spawn } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { convertV4MiniflareOptions, Miniflare } from "miniflare";

const flags = process.argv.slice(2).filter((arg) => arg.startsWith("--"));
const args = process.argv.slice(2).filter((arg) => !arg.startsWith("--"));
const max = Number(flags.find((flag) => flag.startsWith("--max="))?.slice(6) ?? 0);
const count = Number(args[0] ?? 200);
const paths =
  args.length > 1
    ? args.slice(1)
    : [
        "/",
        "/product/ankara-tote-bag",
        "/store/mary-fashion",
        "/category/fashion",
        "/search",
        "/search?q=bag",
        "/guides",
        "/terms",
        "/login",
        "/product/not-a-product",
        "/product/ankara-tote-bag.data",
        "/store/mary-fashion.data",
        "/api/v1/mobile/bootstrap",
        "/sitemap-products.xml",
        "/healthz",
        "/api/v1/none",
      ];

const DATABASE_PORT = 8899;
const database = spawn("node", ["scripts/turso-stand-in.ts", String(DATABASE_PORT)], {
  stdio: ["ignore", "pipe", "ignore"],
});
await new Promise((resolve) => database.stdout.once("data", resolve));

// The Worker alone in one workerd: `wrangler dev` adds proxies whose CPU would
// be counted too.
const config = JSON.parse(readFileSync("build/server/wrangler.json", "utf8"));
const files = readdirSync("build/server", { recursive: true })
  .map(String)
  .filter((file) => file.endsWith(".js"));
const startWorker = () =>
  new Miniflare(
    convertV4MiniflareOptions({
      inspectorPort: 0,
      workers: [
        {
          name: "bench",
          modulesRoot: "build/server",
          modules: ["index.js", ...files.filter((file) => file !== "index.js")].map((path) => ({
            type: "ESModule",
            path: `build/server/${path}`,
          })),
          compatibilityDate: config.compatibility_date,
          compatibilityFlags: config.compatibility_flags,
          bindings: {
            ...config.vars,
            TURSO_DATABASE_URL: `http://127.0.0.1:${DATABASE_PORT}`,
            TURSO_AUTH_TOKEN: "local",
            TOKEN_SIGNING_KEY: "local-only-signing-key-of-32-characters",
          },
          r2Buckets: ["MEDIA"],
        },
      ],
    }),
  );
let worker = startWorker();
let origin = await worker.ready;

/** Milliseconds of CPU used so far by the workerd running our Worker. */
const tick = 1000 / Number(execFileSync("getconf", ["CLK_TCK"]).toString());
function workerPids() {
  return readdirSync("/proc").filter((pid) => {
    try {
      const [, name, parent] = /\((.+)\) \S (\d+)/.exec(readFileSync(`/proc/${pid}/stat`, "utf8"));
      // Ours only: one left behind by another run would be counted too.
      return name === "workerd" && Number(parent) === process.pid;
    } catch {
      return false;
    }
  });
}
function cpu() {
  return workerPids().reduce((total, pid) => {
    const fields = readFileSync(`/proc/${pid}/stat`, "utf8").split(") ")[1].split(" ");
    return total + (Number(fields[11]) + Number(fields[12])) * tick;
  }, 0);
}

const get = async (path) => {
  const response = await fetch(new URL(path, origin), { redirect: "manual" });
  return { status: response.status, bytes: (await response.arrayBuffer()).byteLength };
};

async function measure(nextPath) {
  for (let i = 0; i < 30; i++) await get(nextPath());
  const start = cpu();
  let last;
  for (let i = 0; i < count; i++) last = await get(nextPath());
  return { each: (cpu() - start) / count, last };
}

/** The first page after starting. The clock ticks every 10 ms, so average a few. */
async function measureCold(path) {
  const times = 5;
  let total = 0;
  for (let i = 0; i < times; i++) {
    await worker.dispose();
    worker = startWorker();
    origin = await worker.ready;
    await get("/api/v1/none");
    const start = cpu();
    await get(path);
    total += cpu() - start;
  }
  return total / times;
}

/** `--profile`: which functions the time goes to, by V8's own sampling. */
async function profile(path) {
  const socket = new WebSocket(new URL("/core:user:bench", await worker.getInspectorURL()));
  await new Promise((resolve) => socket.addEventListener("open", resolve));
  let id = 0;
  const call = (method, params) =>
    new Promise((resolve) => {
      const mine = ++id;
      socket.addEventListener("message", function hear({ data }) {
        const message = JSON.parse(data);
        if (message.id !== mine) return;
        socket.removeEventListener("message", hear);
        resolve(message.result);
      });
      socket.send(JSON.stringify({ id: mine, method, params }));
    });
  await call("Profiler.enable");
  await call("Profiler.setSamplingInterval", { interval: 200 });
  await call("Profiler.start");
  for (let i = 0; i < count; i++) await get(path);
  const { profile } = await call("Profiler.stop");
  socket.close();
  const self = new Map();
  profile.samples.forEach((node, i) =>
    self.set(node, (self.get(node) ?? 0) + profile.timeDeltas[i] / 1000 / count),
  );
  const byName = new Map();
  let total = 0;
  for (const { id, callFrame } of profile.nodes) {
    const name = `${callFrame.functionName || "(anonymous)"} ${callFrame.url.split("/").pop()}:${callFrame.lineNumber + 1}`;
    if (/^\((?:idle|root)\)/.test(name)) continue;
    total += self.get(id) ?? 0;
    byName.set(name, (byName.get(name) ?? 0) + (self.get(id) ?? 0));
  }
  console.log(`   ${total.toFixed(2)} ms in V8`);
  for (const [name, ms] of [...byName].sort((a, b) => b[1] - a[1]).slice(0, 25)) {
    console.log(`     ${ms.toFixed(2)}  ${name}`);
  }
}

let failed = false;
try {
  // Starting workerd itself is in this, so the Worker's own share is smaller.
  console.log(`starting up ${cpu().toFixed(0)} ms, of the 1000 allowed\n`);
  console.log("  again    drawn    cold");
  for (const path of paths) {
    const again = await measure(() => path);
    // A parameter no page reads: the same work, but HTML nobody has drawn yet.
    let n = 0;
    const drawn = await measure(() => `${path}${path.includes("?") ? "&" : "?"}bench=${n++}`);
    const cold = await measureCold(path);
    const over = max > 0 && again.each > max;
    failed ||= over;
    console.log(
      `${again.each.toFixed(1).padStart(4)} ms  ${drawn.each.toFixed(1).padStart(4)} ms  ${cold.toFixed(0).padStart(3)} ms  ` +
        `${again.last.status}  ${String(again.last.bytes).padStart(7)} B  ${path}${over ? "  TOO MUCH" : ""}`,
    );
    if (flags.includes("--profile")) await profile(path);
  }
} finally {
  await worker.dispose();
  database.kill();
}
process.exit(failed ? 1 : 0);
