import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { destructiveStatements, stripSqlComments } from "../../scripts/migration-safety.mjs";

/**
 * Migrations are applied during the Vercel build, with nobody watching, while the
 * previous release still answers requests against the same schema. So the guard
 * that decides what may be applied automatically is load-bearing: if it lets a
 * `DROP COLUMN` through, the old release starts erroring mid-deploy; if it is too
 * strict, every ordinary migration stops shipping.
 */
describe("the automatic-migration guard", () => {
  it("ignores destructive words in comments, which is how migrations document themselves", () => {
    const sql = [
      "-- We are never going to DROP TABLE stores here; see docs/production-database.md.",
      "/* DELETE FROM would lose a seller's history. */",
      "ALTER TABLE `stores` ADD COLUMN `return_days` integer;",
    ].join("\n");
    expect(stripSqlComments(sql)).not.toMatch(/drop table/i);
    expect(destructiveStatements(sql)).toEqual([]);
  });

  it("refuses the statements that lose data or break the release already serving", () => {
    expect(destructiveStatements("DROP TABLE `notifications`;")).toEqual(["DROP TABLE"]);
    expect(destructiveStatements("ALTER TABLE `stores` DROP COLUMN `return_days`;")).toEqual([
      "DROP COLUMN",
    ]);
    expect(destructiveStatements("ALTER TABLE `stores` RENAME TO `shops`;")).toEqual(["RENAME TO"]);
    expect(destructiveStatements("DELETE FROM `products` WHERE 1;")).toEqual(["DELETE FROM"]);
    expect(destructiveStatements("ALTER TABLE a RENAME COLUMN b TO c;")).toEqual(["RENAME COLUMN"]);
  });

  it("reports each kind once, however many times it appears", () => {
    expect(destructiveStatements("DROP TABLE a; DROP TABLE b; DROP TABLE c;")).toEqual([
      "DROP TABLE",
    ]);
  });

  it("lets the ordinary shape of a migration through", () => {
    const sql = [
      "CREATE TABLE IF NOT EXISTS `requests` (`id` text PRIMARY KEY);",
      "CREATE INDEX IF NOT EXISTS `requests_created` ON `requests` (`id`);",
      "ALTER TABLE `products` ADD COLUMN `wholesale_min` integer;",
    ].join("\n");
    expect(destructiveStatements(sql)).toEqual([]);
  });

  it("holds for every migration in the repository, not just the fixtures above", () => {
    const dir = join(process.cwd(), "migrations");
    const files = readdirSync(dir).filter((file) => file.endsWith(".sql"));
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      expect({
        file,
        unsafe: destructiveStatements(readFileSync(join(dir, file), "utf8")),
      }).toEqual({
        file,
        unsafe: [],
      });
    }
  });
});
