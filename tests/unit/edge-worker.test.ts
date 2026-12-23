import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient, type Client, type InValue } from "@libsql/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@vercel/functions", () => ({ dangerouslyDeleteByTag: vi.fn() }));

import { api } from "~/api/app";
import { SHARED_NONCE, signEnquiryToken } from "~/modules/enquiries/token";
import { serializeEnquiryCookie } from "~/modules/reviews/service";
import { changesPublicPages } from "../../server/public-cache";
import { openTursoDatabase } from "../../server/shims/d1-libsql";
import edge, { type EdgeEnv } from "../../workers/edge/index";

const SITE = "https://bizz.name.ng";
const TURSO = "https://bizz-test.turso.io";
const PRODUCT = "00000000-0000-4000-8000-000000000001";
const STORE = "00000000-0000-4000-8000-000000000021";
const SECRET = "test-signing-key-that-is-long-enough";
const ENV: EdgeEnv = {
  TURSO_DATABASE_URL: "libsql://bizz-test.turso.io",
  TURSO_AUTH_TOKEN: "token",
  TOKEN_SIGNING_KEY: SECRET,
};
const PHONE = "Mozilla/5.0 (Linux; Android 14) Chrome/130 Mobile";

let dir: string;
let d1: D1Database;
let turso: Client;
let tursoUp = true;
/** Requests that reached Vercel, and every statement sent to Turso. */
let vercel: Request[] = [];
let statements: string[] = [];

type Arg = { type: string; value?: string | number };
const decode = (arg: Arg): InValue =>
  arg.type === "null" ? null : arg.type === "integer" ? Number(arg.value) : arg.value!;
const encode = (value: unknown) =>
  value === null
    ? { type: "null" }
    : typeof value === "number"
      ? Number.isInteger(value)
        ? { type: "integer", value: String(value) }
        : { type: "float", value }
      : { type: "text", value: String(value) };

/** Turso's `/v2/pipeline`, in front of a real libSQL file. */
async function pipeline(request: Request): Promise<Response> {
  if (!tursoUp) return new Response("busy", { status: 503 });
  expect(request.headers.get("Authorization")).toBe("Bearer token");
  const { requests } = (await request.json()) as {
    requests: { type: string; stmt?: { sql: string; args: Arg[] } }[];
  };
  const results = [];
  for (const { stmt } of requests) {
    if (!stmt) {
      results.push({ type: "ok", response: { type: "close" } });
      continue;
    }
    statements.push(stmt.sql);
    const set = await turso.execute({ sql: stmt.sql, args: stmt.args.map(decode) });
    const cols = set.columns.map((name) => ({ name }));
    const rows = set.rows.map((row) => set.columns.map((_, i) => encode(row[i])));
    results.push({ type: "ok", response: { type: "execute", result: { cols, rows } } });
  }
  return Response.json({ results });
}

async function send(path: string, init: RequestInit = {}, env: EdgeEnv = ENV): Promise<Response> {
  const pending: Promise<unknown>[] = [];
  const headers = { "User-Agent": PHONE, ...(init.headers as Record<string, string>) };
  const response = await edge.fetch(new Request(SITE + path, { ...init, headers }), env, {
    waitUntil: (work: Promise<unknown>) => pending.push(work),
    passThroughOnException: () => {},
  } as unknown as ExecutionContext);
  await Promise.all(pending);
  return response;
}
const visit = (body: object, headers: Record<string, string> = {}, env?: EdgeEnv) =>
  send("/api/v1/visits", { method: "POST", body: JSON.stringify(body), headers }, env);
const value = async (sql: string, ...args: InValue[]) =>
  (await turso.execute({ sql, args })).rows[0]![0];
const views = async (table: "products" | "stores", id: string) =>
  Number(await value(`SELECT view_count FROM ${table} WHERE id = ?`, id));

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "bizz-edge-"));
  const url = `file:${join(dir, "store.db")}`;
  d1 = (await openTursoDatabase(url, undefined)) as D1Database;
  await d1.exec(readFileSync("database/seed/002-storefront.sql", "utf8"));
  turso = createClient({ url });
});
afterAll(() => {
  turso.close();
  rmSync(dir, { recursive: true, force: true });
});
beforeEach(() => {
  tursoUp = true;
  vercel = [];
  statements = [];
  vi.stubGlobal("fetch", async (input: Request | string, init?: RequestInit) => {
    const request = new Request(input, init) as Request;
    if (request.url.startsWith(TURSO)) return pipeline(request);
    vercel.push(request.clone() as Request);
    if (new URL(request.url).pathname.startsWith("/api/")) {
      return api.fetch(request, { DB: d1 } as CloudflareEnvironment);
    }
    return new Response("from Vercel");
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("view counts at the edge", () => {
  it("counts product and store visits without calling Vercel", async () => {
    const before = [await views("products", PRODUCT), await views("stores", STORE)];
    const response = await visit({ type: "product", id: PRODUCT, count: true });
    await visit({ type: "store", id: STORE, count: true });
    await visit({ type: "product", id: PRODUCT, count: false });
    await visit({ type: "product", id: PRODUCT, count: true }, { "User-Agent": "Googlebot/2.1" });

    expect(await response.json()).toEqual({ success: true, data: { reviewEligibility: null } });
    expect(response.headers.get("X-Bizz-Edge")).toBe("1");
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("X-Frame-Options")).toBe("DENY");
    expect([await views("products", PRODUCT), await views("stores", STORE)]).toEqual(
      before.map((n) => n + 1),
    );
    expect(vercel).toHaveLength(0);
  });
});

describe("WhatsApp taps at the edge", () => {
  const link = async (secret = SECRET) =>
    `/go/whatsapp/${await signEnquiryToken({ productId: PRODUCT, nonce: SHARED_NONCE }, secret)}`;
  const tapped = async () =>
    Number(await value("SELECT wa_clicks FROM products WHERE id = ?", PRODUCT));
  const alerts = async () =>
    Number(await value("SELECT COUNT(*) FROM notifications WHERE kind = 'enquiry'"));

  it("opens the chat, counts it once, alerts the seller once and lets the buyer review", async () => {
    const before = [await tapped(), await alerts()];
    const path = `${await link()}?n=visitor-one&qty=2`;
    const response = await send(path);

    expect(response.status).toBe(302);
    const chat = new URL(response.headers.get("Location")!);
    expect(chat.host).toBe("wa.me");
    expect(chat.searchParams.get("text")).toContain(`${SITE}/product/`);
    expect(chat.searchParams.get("text")).toContain("₦");
    const cookie = response.headers.get("Set-Cookie")!.split(";")[0]!;
    expect(cookie).toBe(serializeEnquiryCookie([PRODUCT], { secure: true }).split(";")[0]);
    expect(vercel.map((request) => new URL(request.url).pathname)).toEqual([
      "/api/v1/enquiries/announce",
    ]);

    // Tapping again opens the same chat, and only the first tap reached Vercel.
    const key = ((await vercel[0]!.json()) as { key: string }).key;
    const again = await send(path);
    expect(again.headers.get("Location")).toBe(response.headers.get("Location"));
    expect(vercel).toHaveLength(1);
    // Nor does repeating the alert ring the bell twice.
    await api.request(
      "/api/v1/enquiries/announce",
      { method: "POST", body: JSON.stringify({ key }) },
      { DB: d1 } as CloudflareEnvironment,
    );
    expect([await tapped(), await alerts()]).toEqual(before.map((n) => n + 1));

    const reply = await visit({ type: "product", id: PRODUCT, count: false }, { cookie });
    expect(await reply.json()).toMatchObject({ data: { reviewEligibility: { eligible: true } } });
  });

  it("redirects a link preview without counting it", async () => {
    const before = await tapped();
    const response = await send(await link(), { headers: { "User-Agent": "WhatsApp/2.24" } });
    expect(response.status).toBe(302);
    expect(response.headers.has("Set-Cookie")).toBe(false);
    expect(await tapped()).toBe(before);
    expect(vercel).toHaveLength(0);
  });

  it("hands a tap to Vercel when it cannot verify the link or reach the database", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const path = `${await link()}?n=visitor-two`;
    const handedOver = async (send: () => Promise<Response>) => {
      vercel = [];
      const response = await send();
      expect(await response.text()).toBe("from Vercel");
      expect(response.headers.has("X-Bizz-Edge")).toBe(false);
      return vercel[0]!.url;
    };

    expect(await handedOver(() => send(path, {}, { ...ENV, TOKEN_SIGNING_KEY: undefined }))).toBe(
      SITE + path,
    );
    expect(await handedOver(() => send(path, {}, {}))).toBe(SITE + path);
    const other = await link("a-different-key-than-vercel-has");
    expect(await handedOver(() => send(other))).toBe(SITE + other);
    tursoUp = false;
    expect(await handedOver(() => send(path))).toBe(SITE + path);
    quiet.mockRestore();
  });
});

it("still counts a visit, on Vercel, when the edge cannot reach the database", async () => {
  const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
  tursoUp = false;
  const before = await views("products", PRODUCT);
  const response = await visit({ type: "product", id: PRODUCT, count: true });
  expect(response.status).toBe(200);
  expect(response.headers.has("X-Bizz-Edge")).toBe(false);
  expect(await views("products", PRODUCT)).toBe(before + 1);
  quiet.mockRestore();
});

it("never writes anything a cached page shows, because it cannot purge Vercel's cache", async () => {
  await visit({ type: "product", id: PRODUCT, count: true });
  await visit({ type: "store", id: STORE, count: true });
  const token = await signEnquiryToken({ productId: PRODUCT, nonce: SHARED_NONCE }, SECRET);
  await send(`/go/whatsapp/${token}?n=visitor-three`);
  expect(statements.filter((sql) => /^(insert|update)/i.test(sql))).toHaveLength(5);
  expect(statements.filter(changesPublicPages)).toEqual([]);
});

it("will not announce a made-up or old enquiry", async () => {
  const announce = (key: unknown) =>
    api.request("/api/v1/enquiries/announce", { method: "POST", body: JSON.stringify({ key }) }, {
      DB: d1,
    } as CloudflareEnvironment);
  const count = () => value("SELECT COUNT(*) FROM notifications");
  await turso.execute({
    sql: "INSERT INTO enquiries (id, token, product_id, store_id, channel, created_at) VALUES ('old', 'old-key', ?, ?, 'whatsapp', ?)",
    args: [PRODUCT, STORE, Date.now() - 60 * 60 * 1000],
  });
  const before = await count();
  expect((await announce("old-key")).status).toBe(200);
  expect((await announce("made-up")).status).toBe(200);
  expect((await announce(42)).status).toBe(400);
  expect(await count()).toBe(before);
});
