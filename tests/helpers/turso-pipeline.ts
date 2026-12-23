import type { DatabaseSync, SQLInputValue } from "node:sqlite";

type Arg = { type: string; value?: string | number };
type Cond = { type: string; step?: number; cond?: Cond };
type Stmt = { sql: string; args?: Arg[] };
export type PipelineRequest = {
  type: string;
  stmt?: Stmt;
  batch?: { steps: { condition?: Cond; stmt: Stmt }[] };
};

const decode = (arg: Arg): SQLInputValue =>
  arg.type === "null" ? null : arg.type === "integer" ? Number(arg.value) : arg.value!;

const encode = (value: unknown) => {
  if (value === null) return { type: "null" };
  if (typeof value !== "number") return { type: "text", value: String(value) };
  return Number.isInteger(value)
    ? { type: "integer", value: String(value) }
    : { type: "float", value };
};

/**
 * Turso's `POST /v2/pipeline` in front of a real SQLite connection. `onStatement`
 * hears each statement that runs.
 */
export function answerPipeline(
  db: DatabaseSync,
  requests: PipelineRequest[],
  onStatement: (sql: string) => void = () => {},
): Response {
  const changes = () => (db.prepare("SELECT total_changes() AS n").get() as { n: number }).n;

  function run({ sql, args = [] }: Stmt) {
    const before = changes();
    const statement = db.prepare(sql);
    const cols = statement.columns().map(({ name }) => ({ name }));
    // Read by position: a join returns two columns with the same name.
    statement.setReturnArrays(true);
    const rows = (statement.all(...args.map(decode)) as unknown as unknown[][]).map((row) =>
      row.map(encode),
    );
    onStatement(sql);
    return { cols, rows, affected_row_count: changes() - before, last_insert_rowid: "0" };
  }

  function answer(request: PipelineRequest): object {
    if (request.stmt) return { result: run(request.stmt) };
    if (!request.batch) return {};
    const step_results: unknown[] = [];
    const step_errors: unknown[] = [];
    const holds = (cond?: Cond): boolean =>
      !cond || (cond.type === "not" ? !holds(cond.cond) : Boolean(step_results[cond.step!]));
    for (const [i, { condition, stmt }] of request.batch.steps.entries()) {
      step_results[i] = step_errors[i] = null;
      if (!holds(condition)) continue;
      try {
        step_results[i] = run(stmt);
      } catch (error) {
        step_errors[i] = { message: (error as Error).message };
      }
    }
    return { result: { step_results, step_errors } };
  }

  return Response.json({
    results: requests.map((request) => {
      try {
        return { type: "ok", response: { type: request.type, ...answer(request) } };
      } catch (error) {
        return { type: "error", error: { message: (error as Error).message } };
      }
    }),
  });
}
