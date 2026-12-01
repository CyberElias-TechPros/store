#!/usr/bin/env bash
# Shared D1 helpers for the backup scripts.
#
# Counting rows one table at a time needs a single wrangler invocation, because
# the obvious one-query version does not work on D1:
#
#   SELECT 'a', COUNT(*) FROM a UNION ALL SELECT 'b', COUNT(*) FROM b …
#   → "too many terms in compound SELECT: SQLITE_ERROR"
#
# A multi-statement `--file` returns one result set per statement, in order, so
# that is what this uses. Keeping it in one place matters: the backup and the
# restore rehearsal must count identically or the comparison between them means
# nothing.

# d1_counts <db> <local|remote> <table-csv> <out.json> [persist-to]
d1_counts() {
  local db="$1" mode="$2" tables="$3" out="$4" persist="${5:-}"
  local work sqlfile
  work=$(mktemp -d)
  sqlfile="$work/counts.sql"

  python3 -c '
import sys
tables = sys.argv[1].split(",")
with open(sys.argv[2], "w") as fh:
    for t in tables:
        fh.write(f"SELECT COUNT(*) AS n FROM \"{t}\";\n")
' "$tables" "$sqlfile"

  local extra=()
  [[ -n "$persist" ]] && extra=(--persist-to "$persist")

  npx wrangler d1 execute "$db" "--$mode" --json "${extra[@]}" --file "$sqlfile" \
    | python3 -c '
import json, sys
tables = sys.argv[1].split(",")
out = sys.argv[2]
sets = json.load(sys.stdin)
if len(sets) != len(tables):
    sys.exit(f"expected {len(tables)} result sets, got {len(sets)}: {sets[:1]}")
counts = {}
for table, result in zip(tables, sets):
    rows = result.get("results") or []
    counts[table] = int(rows[0]["n"]) if rows else 0
json.dump(counts, open(out, "w"), indent=2, sort_keys=True)
' "$tables" "$out"

  local rc=$?
  # Deleting products exercises the FTS delete trigger, and index corruption is
  # silent until somebody searches. integrity-check produces no rows on success
  # and errors otherwise, so it runs as its own statement: a corrupt index must
  # not abort the deletes above, and the deletes must not leave one behind.
  local fts
  fts=$(npx wrangler d1 execute "$db" "--$mode" "${extra[@]}" \
        --command "INSERT INTO products_fts(products_fts) VALUES('integrity-check')" 2>&1)
  if printf '%s' "$fts" | grep -q "SQLITE_CORRUPT"; then
    echo "  search index CORRUPT — rebuilding from products (it is derived data)" >&2
    npx wrangler d1 execute "$db" "--$mode" "${extra[@]}" \
      --command "INSERT INTO products_fts(products_fts) VALUES('rebuild')" >/dev/null 2>&1
    fts=$(npx wrangler d1 execute "$db" "--$mode" "${extra[@]}" \
          --command "INSERT INTO products_fts(products_fts) VALUES('integrity-check')" 2>&1)
    printf '%s' "$fts" | grep -q "SQLITE_CORRUPT" && { echo "  rebuild did not fix the index" >&2; rc=1; }
  fi

  rm -rf "$work"
  return $rc
}

# d1_list_tables <db> <local|remote> <out-keep> <out-skipped> [persist-to]
# Splits real tables from FTS5 virtual tables and their shadow tables. The
# shadow tables (_data, _idx, _config, _docsize, _content) are rebuilt by the
# virtual table itself, so backing them up would be both impossible (wrangler
# refuses to export them) and pointless.
d1_list_tables() {
  local db="$1" mode="$2" keep_out="$3" skip_out="$4" persist="${5:-}"
  local work extra=()
  work=$(mktemp -d)
  [[ -n "$persist" ]] && extra=(--persist-to "$persist")

  npx wrangler d1 execute "$db" "--$mode" --json "${extra[@]}" \
    --command "SELECT name, sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name" \
    > "$work/tables.json"

  python3 -c '
import json, re, sys
rows = json.load(open(sys.argv[1]))[0]["results"]
virtual = [r["name"] for r in rows
           if (r.get("sql") or "").upper().lstrip().startswith("CREATE VIRTUAL TABLE")]
def is_shadow(name):
    return any(re.match(rf"^{re.escape(v)}_(content|data|idx|docsize|config)$", name)
               for v in virtual)
keep = [r["name"] for r in rows if r["name"] not in virtual and not is_shadow(r["name"])]
skip = [r["name"] for r in rows if r["name"] in virtual or is_shadow(r["name"])]

# Order parents before children. D1 enforces foreign keys and `PRAGMA
# foreign_keys=OFF` does not survive between statements, so importing an
# alphabetical dump dies on the first child row whose parent table is not
# created yet ("no such table: main.stores"). Topological sort (Kahn) over the
# REFERENCES clauses in the exported DDL; a cycle falls back to alphabetical
# rather than hanging, since SQLite tolerates mutual FKs at CREATE time.
sql_by_name = {r["name"]: (r.get("sql") or "") for r in rows}
deps = {
    n: {p for p in re.findall(r"REFERENCES\s+[^A-Za-z_]*(\w+)", sql_by_name[n], re.I)
        if p in keep and p != n}
    for n in keep
}
ordered, remaining = [], dict(deps)
while remaining:
    done = set(ordered)
    ready = sorted(n for n, d in remaining.items() if not (d - done)) or sorted(remaining)
    for n in ready:
        ordered.append(n)
        remaining.pop(n)

open(sys.argv[2], "w").write(",".join(ordered))
open(sys.argv[3], "w").write(",".join(skip))
' "$work/tables.json" "$keep_out" "$skip_out"

  local rc=$?
  # Deleting products exercises the FTS delete trigger, and index corruption is
  # silent until somebody searches. integrity-check produces no rows on success
  # and errors otherwise, so it runs as its own statement: a corrupt index must
  # not abort the deletes above, and the deletes must not leave one behind.
  local fts
  fts=$(npx wrangler d1 execute "$db" "--$mode" "${extra[@]}" \
        --command "INSERT INTO products_fts(products_fts) VALUES('integrity-check')" 2>&1)
  if printf '%s' "$fts" | grep -q "SQLITE_CORRUPT"; then
    echo "  search index CORRUPT — rebuilding from products (it is derived data)" >&2
    npx wrangler d1 execute "$db" "--$mode" "${extra[@]}" \
      --command "INSERT INTO products_fts(products_fts) VALUES('rebuild')" >/dev/null 2>&1
    fts=$(npx wrangler d1 execute "$db" "--$mode" "${extra[@]}" \
          --command "INSERT INTO products_fts(products_fts) VALUES('integrity-check')" 2>&1)
    printf '%s' "$fts" | grep -q "SQLITE_CORRUPT" && { echo "  rebuild did not fix the index" >&2; rc=1; }
  fi

  rm -rf "$work"
  return $rc
}

# d1_purge_fixtures <db> <local|remote> <email-like> <store-slug-like> <out.json> [persist-to]
#
# Removes one run's smoke-test rows in foreign-key order and reports what is
# left, so the caller can assert on it. A plain `DELETE FROM users WHERE …`
# fails on D1 with SQLITE_CONSTRAINT_FOREIGNKEY, because merchants.owner_user_id
# and audit_logs.actor_user_id reference users WITHOUT ON DELETE CASCADE — and
# `2>/dev/null` on the wrangler call hides that failure completely, which is how
# three suites quietly grew the local corpus by ~7 users a run.
#
# Order matters and is derived from the REFERENCES clauses in src/lib/db/schema.ts:
#   users ← user_sessions (cascade), merchants (restrict), audit_logs (restrict)
#   merchants ← stores (restrict)
#   stores ← products (cascade), daily_stats (cascade), reports (set null)
#   products ← product_images, stats_cursors (cascade), reports (set null)
# `reports` is deleted explicitly: ON DELETE SET NULL would otherwise leave
# report rows pointing at nothing, which is worse than a failed delete.
d1_purge_fixtures() {
  local db="$1" mode="$2" email_like="$3" store_like="$4" out="$5" persist="${6:-}"
  local work sqlfile extra=()
  work=$(mktemp -d)
  sqlfile="$work/purge.sql"
  [[ -n "$persist" ]] && extra=(--persist-to "$persist")
  # Remove the previous result first. Without this, a purge that fails (D1
  # rejects a LIKE pattern over ~50 characters with "LIKE or GLOB pattern too
  # complex") leaves the caller grading its assertions against the last
  # successful run's counts — which read as PASS.
  rm -f "$out"

  python3 -c '
import sys
email, store = sys.argv[1], sys.argv[2]
owning_users = f"(SELECT id FROM users WHERE email LIKE \x27{email}\x27)"
mine = f"(SELECT id FROM stores WHERE slug LIKE \x27{store}\x27 OR merchant_id IN (SELECT id FROM merchants WHERE owner_user_id IN {owning_users}))"
# No DELETE FROM products_fts. It is an external-content FTS5 table and
# migration 0002 attaches an AFTER DELETE trigger (products_fts_ad) that issues
# the required 'delete' command with the OLD values. Removing postings by hand
# first makes the trigger remove them a second time, which corrupts the shadow
# index: every later query then dies with SQLITE_CORRUPT_VTAB. Deleting the
# products rows is enough -- the index follows.
stmts = [
    # enquiries.product_id and enquiries.store_id are ON DELETE SET NULL, on
    # purpose: a click that happened stays in the analytics record after the
    # listing is gone. That also means attribution is destroyed the moment the
    # products go, so these two deletes must come first or the clicks from this
    # run are left behind as unattributable rows forever.
    f"DELETE FROM enquiries WHERE store_id IN {mine} OR product_id IN (SELECT id FROM products WHERE store_id IN {mine});",
    f"DELETE FROM reports WHERE target_id IN (SELECT id FROM products WHERE store_id IN {mine});",
    f"DELETE FROM reports WHERE target_id IN {mine};",
    f"DELETE FROM products WHERE store_id IN {mine};",
    f"DELETE FROM stores WHERE id IN {mine};",
    f"DELETE FROM merchants WHERE owner_user_id IN {owning_users};",
    f"DELETE FROM audit_logs WHERE actor_user_id IN {owning_users};",
    f"DELETE FROM user_sessions WHERE user_id IN {owning_users};",
    f"DELETE FROM magic_links WHERE email LIKE \x27{email}\x27;",
    f"DELETE FROM users WHERE email LIKE \x27{email}\x27;",
    f"SELECT COUNT(*) AS n FROM users WHERE email LIKE \x27{email}\x27;",
    f"SELECT COUNT(*) AS n FROM merchants WHERE owner_user_id NOT IN (SELECT id FROM users);",
    f"SELECT COUNT(*) AS n FROM stores WHERE merchant_id NOT IN (SELECT id FROM merchants);",
    # Informational, NOT assertable as 0: reports.target_id is polymorphic
    # (product OR store) so it carries no foreign key at all, and a report
    # outlives its target by design. moderation/service.ts renders those as
    # "(deleted listing)" rather than dropping them from the queue.
    f"SELECT COUNT(*) AS n FROM reports WHERE target_id NOT IN (SELECT id FROM products) AND target_id NOT IN (SELECT id FROM stores);",
]
open(sys.argv[3], "w").write("\n".join(stmts) + "\n")
' "$email_like" "$store_like" "$sqlfile"

  npx wrangler d1 execute "$db" "--$mode" --json "${extra[@]}" --file "$sqlfile" \
    > "$work/result.json"
  local rc=$?

  python3 -c '
import json, sys
d = json.load(open(sys.argv[1]))
if isinstance(d, dict) and d.get("error"):
    text = d["error"]["text"]
    sys.exit("purge failed: " + text)
sets = [s for s in d if isinstance(s, dict) and s.get("results")]
names = ["fixture_users", "orphan_merchants", "orphan_stores", "dangling_report_targets"]
if len(sets) != len(names):
    sys.exit(f"expected {len(names)} count sets, got {len(sets)}")
out = {}
for name, s in zip(names, sets):
    rows = s["results"]
    out[name] = int(rows[0]["n"]) if rows else -1
json.dump(out, open(sys.argv[2], "w"), indent=2, sort_keys=True)
for k, v in sorted(out.items()):
    print(f"  {k}: {v}")
' "$work/result.json" "$out" || rc=1

  # Deleting products exercises the FTS delete trigger, and index corruption is
  # silent until somebody searches. integrity-check produces no rows on success
  # and errors otherwise, so it runs as its own statement: a corrupt index must
  # not abort the deletes above, and the deletes must not leave one behind.
  local fts
  fts=$(npx wrangler d1 execute "$db" "--$mode" "${extra[@]}" \
        --command "INSERT INTO products_fts(products_fts) VALUES('integrity-check')" 2>&1)
  if printf '%s' "$fts" | grep -q "SQLITE_CORRUPT"; then
    echo "  search index CORRUPT — rebuilding from products (it is derived data)" >&2
    npx wrangler d1 execute "$db" "--$mode" "${extra[@]}" \
      --command "INSERT INTO products_fts(products_fts) VALUES('rebuild')" >/dev/null 2>&1
    fts=$(npx wrangler d1 execute "$db" "--$mode" "${extra[@]}" \
          --command "INSERT INTO products_fts(products_fts) VALUES('integrity-check')" 2>&1)
    printf '%s' "$fts" | grep -q "SQLITE_CORRUPT" && { echo "  rebuild did not fix the index" >&2; rc=1; }
  fi

  rm -rf "$work"
  return $rc
}
