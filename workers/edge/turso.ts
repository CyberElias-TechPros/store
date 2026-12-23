import { drizzle } from "drizzle-orm/d1";
import type { Database } from "~/lib/db";
import * as schema from "~/lib/db/schema";

/**
 * Just enough of the D1 interface to run the site's queries against Turso over
 * its HTTP API, one `fetch` per call.
 *
 * The Vercel shim (`server/shims/d1-libsql.ts`) does the same with
 * `@libsql/client`; that client, the migrations and the CDN purge it carries are
 * weight this Worker's 10 ms of CPU cannot afford. Only ever run a write here
 * that `changesPublicPages` ignores: nothing here can purge Vercel's cache.
 */

/** Slower than this and the request is better off on Vercel. */
const TIMEOUT_MS = 5000;

type HranaValue =
  { type: "null" } | { type: "integer" | "text"; value: string } | { type: "float"; value: number };

type PipelineReply = {
  results: Array<
    | { type: "ok"; response: { result?: { cols: { name: string }[]; rows: HranaValue[][] } } }
    | { type: "error"; error: { message: string } }
  >;
};

type Statement = { sql: string; params: unknown[] };

function encode(value: unknown): HranaValue {
  if (value === null || value === undefined) return { type: "null" };
  if (typeof value === "boolean") return { type: "integer", value: value ? "1" : "0" };
  if (typeof value === "number") {
    return Number.isInteger(value)
      ? { type: "integer", value: String(value) }
      : { type: "float", value };
  }
  if (typeof value === "string") return { type: "text", value };
  throw new TypeError(`Cannot bind a ${typeof value}.`);
}

function decode(value: HranaValue): unknown {
  if (value.type === "null") return null;
  return value.type === "integer" ? Number(value.value) : value.value;
}

export function openTurso(url: string, authToken: string): Database {
  const endpoint = `${url.replace(/^libsql:/, "https:").replace(/\/+$/, "")}/v2/pipeline`;

  /** One request; the statements run in order. Unlike D1, not a transaction. */
  async function execute(statements: Statement[]) {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { Authorization: `Bearer ${authToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        requests: [
          ...statements.map(({ sql, params }) => ({
            type: "execute",
            stmt: { sql, args: params.map(encode) },
          })),
          { type: "close" },
        ],
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`Turso answered ${response.status}.`);
    const { results } = (await response.json()) as PipelineReply;
    return statements.map((_, i) => {
      const reply = results[i];
      if (reply?.type !== "ok" || !reply.response.result) {
        throw new Error(reply?.type === "error" ? reply.error.message : "Turso sent no result.");
      }
      const { cols, rows } = reply.response.result;
      return { columns: cols.map((col) => col.name), rows: rows.map((row) => row.map(decode)) };
    });
  }

  const toResult = ({ columns, rows }: { columns: string[]; rows: unknown[][] }) => ({
    success: true,
    results: rows.map((row) => Object.fromEntries(row.map((value, i) => [columns[i], value]))),
  });

  const statement = (sql: string, params: unknown[] = []) => ({
    sql,
    params,
    bind: (...values: unknown[]) => statement(sql, values),
    raw: async () => (await execute([{ sql, params }]))[0]!.rows,
    run: async () => toResult((await execute([{ sql, params }]))[0]!),
    all: async () => toResult((await execute([{ sql, params }]))[0]!),
  });

  const d1 = {
    prepare: (sql: string) => statement(sql),
    batch: async (statements: Statement[]) => (await execute(statements)).map(toResult),
  };
  return drizzle(d1 as unknown as D1Database, { schema });
}
