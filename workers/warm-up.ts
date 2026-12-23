/**
 * Practice pages, drawn while the Worker starts.
 *
 * The first page a Worker draws costs about ten times the next one, because V8
 * compiles each function when it is first called. Cloudflare starts a new Worker
 * after any quiet spell, so on a small shop that is many of the visits, and the
 * free plan gives a visit 10 ms. Starting up has its own allowance, one second.
 *
 * Nothing here reaches a real database or a visitor.
 */
import { forgetDrawnPages } from "../server/drawn-pages";

type Answer = (
  request: Request,
  env: CloudflareEnvironment,
  ctx: ExecutionContext,
) => Promise<Response>;

/** Between them these call nearly everything a public page does. */
const PAGES = ["/", "/product/x", "/store/x", "/category/x", "/search?q=x", "/terms", "/login"];

/** Every column of every row reads "1": enough for a page to draw itself. */
const row = new Proxy([], {
  get: (target, key) =>
    typeof key === "string" && /^\d+$/.test(key) ? "1" : Reflect.get(target, key),
});
const nothing = { results: [], success: true, meta: {} };
function prepare(sql: string) {
  // "1" is no use as a channel's kind or a reviewer's rating.
  const rows = /from "(?:store_channels|product_reviews)"/.test(sql) ? [] : [row];
  const statement = {
    bind: () => statement,
    all: async () => nothing,
    run: async () => nothing,
    first: async () => null,
    raw: async () => rows,
  };
  return statement;
}
const practiceDatabase = {
  prepare,
  batch: async (statements: unknown[]) => statements.map(() => nothing),
};

/**
 * Cloudflare refuses a body on a `Response` before the first request. This one
 * keeps the body to itself.
 */
class StartupResponse extends Response {
  readonly #content: unknown;

  constructor(content?: BodyInit | null, init?: ResponseInit) {
    super(null, init);
    this.#content = content;
  }

  override async arrayBuffer(): Promise<ArrayBuffer> {
    if (!(this.#content instanceof ReadableStream)) return new ArrayBuffer(0);
    const reader = (this.#content as ReadableStream<Uint8Array>).getReader();
    const chunks: Uint8Array[] = [];
    for (let next = await reader.read(); !next.done; next = await reader.read()) {
      chunks.push(next.value);
    }
    return Uint8Array.from(chunks.flatMap((chunk) => [...chunk])).buffer;
  }
}

/** Resolves to the pages that did not draw, for the log. It never rejects. */
export async function warmUp(answer: Answer): Promise<string[]> {
  const { setTimeout, clearTimeout, Response, caches } = globalThis;
  // Timers are refused too. React asks for "soon"; the rest are time limits.
  globalThis.setTimeout = ((work: () => void, delay = 0) => {
    if (delay === 0) queueMicrotask(work);
    return 0;
  }) as unknown as typeof setTimeout;
  globalThis.clearTimeout = () => {};
  globalThis.Response = StartupResponse;
  Object.assign(globalThis, { caches: undefined });

  const failed: string[] = [];
  try {
    const env = { DB: practiceDatabase, TOKEN_SIGNING_KEY: "practice".repeat(4) };
    const ctx = { waitUntil() {}, passThroughOnException() {} };
    for (const path of PAGES) {
      try {
        const { status } = await answer(
          new Request(`https://practice.invalid${path}`),
          env as unknown as CloudflareEnvironment,
          ctx as unknown as ExecutionContext,
        );
        if (status !== 200) failed.push(`${path} ${status}`);
      } catch (error) {
        failed.push(`${path} ${String(error)}`);
      }
    }
  } finally {
    Object.assign(globalThis, { setTimeout, clearTimeout, Response, caches });
    forgetDrawnPages();
  }
  return failed;
}
