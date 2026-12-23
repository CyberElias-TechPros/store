/**
 * A local Turso: the `/v2/pipeline` endpoint over a throwaway SQLite file with
 * every migration and the demo data. For running the production Worker, which
 * has no D1 binding, on a laptop or in CI. Never production.
 *
 *   node scripts/turso-stand-in.ts [port]
 */
import { readdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { answerPipeline } from "../tests/helpers/turso-pipeline.ts";

const db = new DatabaseSync(":memory:");
for (const folder of ["migrations", "database/seed"]) {
  for (const file of readdirSync(folder).sort()) {
    if (file.endsWith(".sql")) db.exec(readFileSync(`${folder}/${file}`, "utf8"));
  }
}

const port = Number(process.argv[2] ?? 8899);
createServer(async (request, response) => {
  let body = "";
  for await (const chunk of request) body += chunk;
  const reply = answerPipeline(db, JSON.parse(body).requests);
  response.setHeader("Content-Type", "application/json");
  response.end(await reply.text());
}).listen(port, "127.0.0.1", () => console.log(`Turso stand-in on http://127.0.0.1:${port}`));
