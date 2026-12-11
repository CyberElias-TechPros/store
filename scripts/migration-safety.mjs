/**
 * Which statements in a migration can lose data, or break the release that is
 * still serving while the new one starts.
 *
 * Migrations in this repository are applied during the Vercel build, which means
 * they run without a human in the loop — so the guard has to be mechanical. The
 * rule the guard enforces is the one the deployment needs: **a migration may add,
 * it may not remove**, because the previous release is still answering requests
 * against the same schema while the new build runs.
 *
 * `DROP TABLE`, `DROP COLUMN`, `RENAME` and `DELETE FROM` are refused. Dropping an
 * index is not refused: it costs a query plan, not data, and the old release keeps
 * working. An operator applies a refused migration deliberately, with a backup,
 * by passing `--allow-destructive`.
 *
 * Comments are stripped before scanning, so a migration may discuss `DROP TABLE`
 * in prose — as several here do — without arming the guard.
 */

const DESTRUCTIVE = [
  [/\bdrop\s+table\b/i, "DROP TABLE"],
  [/\bdrop\s+column\b/i, "DROP COLUMN"],
  [/\brename\s+to\b/i, "RENAME TO"],
  [/\brename\s+column\b/i, "RENAME COLUMN"],
  [/\bdelete\s+from\b/i, "DELETE FROM"],
];

/** SQL with `--` line comments and `/* … *\/` blocks removed. */
export function stripSqlComments(sql) {
  return sql.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/--[^\n]*/g, " ");
}

/**
 * Labels for the destructive statements in one migration file. An empty array
 * means the file only adds. Order follows `DESTRUCTIVE`, and duplicates are
 * removed, so a file that drops two tables reports `["DROP TABLE"]` once.
 */
export function destructiveStatements(sql) {
  const body = stripSqlComments(sql);
  return [
    ...new Set(DESTRUCTIVE.filter(([pattern]) => pattern.test(body)).map(([, label]) => label)),
  ];
}
