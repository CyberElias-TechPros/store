import { AsyncLocalStorage } from "node:async_hooks";
import { drizzle } from "drizzle-orm/d1";
import type { Database } from "~/lib/db";
import * as schema from "~/lib/db/schema";

/**
 * The D1 interface over Turso's HTTP API. It lets a Worker use the production
 * database through the same `env.DB` as everything else.
 *
 * The Vercel shim (`server/shims/d1-libsql.ts`) does the same with
 * `@libsql/client`, which spends an extra round trip on every new client and
 * cannot share one between a Worker's requests.
 */

type HranaValue =
  | { type: "null" }
  | { type: "integer" | "text"; value: string }
  | { type: "float"; value: number }
  | { type: "blob"; base64: string };

type HranaResult = {
  cols: { name: string }[];
  rows: HranaValue[][];
  affected_row_count?: number;
  last_insert_rowid?: string | null;
};
type HranaError = { message: string };
type HranaBatch = {
  step_results: (HranaResult | null)[];
  step_errors: (HranaError | null)[];
};

type PipelineReply = {
  results: Array<
    | { type: "ok"; response: { result?: HranaResult | HranaBatch } }
    | { type: "error"; error: HranaError }
  >;
};

type Statement = { sql: string; params: unknown[] };

type Waiting = {
  request: object;
  resolve: (result: HranaResult | HranaBatch) => void;
  reject: (error: unknown) => void;
};

/** One visitor's request: what it has asked the database but not sent yet. */
const visit = new AsyncLocalStorage<{ waiting: Waiting[] }>();

/**
 * Inside `work`, statements issued at the same moment share one `fetch`. A page
 * asks about ten things at once, and each separate request costs CPU to build
 * and read as well as a connection.
 *
 * Per visitor, because a Worker may not finish one request's work from another.
 */
export function sharingRoundTrips<T>(work: () => T): T {
  return visit.run({ waiting: [] }, work);
}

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
  switch (value.type) {
    case "null":
      return null;
    case "integer":
      return Number(value.value);
    case "blob":
      throw new TypeError("Blob columns are not supported.");
    default:
      return value.value;
  }
}

const toStmt = ({ sql, params }: Statement) => ({ sql, args: params.map(encode) });
const toRows = ({ rows }: HranaResult) => rows.map((row) => row.map(decode));

function toResult(result: HranaResult) {
  const changes = result.affected_row_count ?? 0;
  return {
    success: true,
    results: toRows(result).map((row) =>
      Object.fromEntries(row.map((value, i) => [result.cols[i]!.name, value])),
    ),
    meta: {
      changes,
      changed_db: changes > 0,
      last_row_id: Number(result.last_insert_rowid ?? 0),
    },
  };
}

/** `timeoutMs`: give up on the database after this long. */
export function tursoD1(url: string, authToken: string, timeoutMs = 15_000): D1Database {
  const endpoint = `${url.replace(/^libsql:/, "https:").replace(/\/+$/, "")}/v2/pipeline`;

  async function post(requests: object[]): Promise<PipelineReply["results"]> {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { Authorization: `Bearer ${authToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ requests: [...requests, { type: "close" }] }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) throw new Error(`Turso answered ${response.status}.`);
    return ((await response.json()) as PipelineReply).results;
  }

  function resultOf(reply: PipelineReply["results"][number] | undefined) {
    if (reply?.type !== "ok" || !reply.response.result) {
      throw new Error(reply?.type === "error" ? reply.error.message : "Turso sent no result.");
    }
    return reply.response.result;
  }

  async function flush(waiting: Waiting[]) {
    try {
      const replies = await post(waiting.map(({ request }) => request));
      waiting.forEach(({ resolve, reject }, i) => {
        // One statement's error is its own; the others in the trip still count.
        try {
          resolve(resultOf(replies[i]));
        } catch (error) {
          reject(error);
        }
      });
    } catch (error) {
      for (const { reject } of waiting) reject(error);
    }
  }

  async function send(request: object): Promise<HranaResult | HranaBatch> {
    const current = visit.getStore();
    if (!current) return resultOf((await post([request]))[0]);
    return new Promise((resolve, reject) => {
      current.waiting.push({ request, resolve, reject });
      if (current.waiting.length > 1) return;
      // After every microtask of this turn, so a whole `Promise.all` is in it.
      setTimeout(() => void flush(current.waiting.splice(0)), 0);
    });
  }

  const execute = async (statement: Statement) =>
    (await send({ type: "execute", stmt: toStmt(statement) })) as HranaResult;

  /** All or nothing, like D1's: each step runs only if the one before it worked. */
  async function batch(statements: Statement[]) {
    if (statements.length === 0) return [];
    const commit = statements.length + 1;
    const { step_results, step_errors } = (await send({
      type: "batch",
      batch: {
        steps: [
          { stmt: { sql: "BEGIN IMMEDIATE" } },
          ...statements.map((statement, i) => ({
            condition: { type: "ok", step: i },
            stmt: toStmt(statement),
          })),
          { condition: { type: "ok", step: commit - 1 }, stmt: { sql: "COMMIT" } },
          {
            condition: { type: "not", cond: { type: "ok", step: commit } },
            stmt: { sql: "ROLLBACK" },
          },
        ],
      },
    })) as HranaBatch;
    if (!step_results[commit]) {
      // The first error is the cause. A failed ROLLBACK after it is noise.
      throw new Error(step_errors.find(Boolean)?.message ?? "The transaction did not commit.");
    }
    return step_results.slice(1, commit).map((result) => toResult(result!));
  }

  const prepare = (sql: string, params: unknown[] = []) => ({
    sql,
    params,
    bind: (...values: unknown[]) => prepare(sql, values),
    raw: async () => toRows(await execute({ sql, params })),
    run: async () => toResult(await execute({ sql, params })),
    all: async () => toResult(await execute({ sql, params })),
    first: async (column?: string) => {
      const row = toResult(await execute({ sql, params })).results[0];
      if (!row) return null;
      return column === undefined ? row : row[column];
    },
  });

  return { prepare: (sql: string) => prepare(sql), batch } as unknown as D1Database;
}

/** For the edge Worker, which would rather hand a request to Vercel than wait. */
export function openTurso(url: string, authToken: string): Database {
  return drizzle(tursoD1(url, authToken, 5000), { schema });
}
