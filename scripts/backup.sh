#!/usr/bin/env bash
# Nightly D1 backup: export → compress → encrypt → checksum → manifest → prune.
#
#   BACKUP_PASSPHRASE=… scripts/backup.sh             # local DB (dev/rehearsal)
#   BACKUP_PASSPHRASE=… MODE=remote scripts/backup.sh # deployed D1 database
#
# Run by cron or by .github/workflows/backup.yml. Any failure exits non-zero and
# prints to stderr — that is the alert. A backup that silently produced nothing
# is worse than no backup, because it is discovered at restore time.
#
# ── Why this exports table by table ───────────────────────────────────────────
# `wrangler d1 export <db>` fails outright on this database:
#
#   D1 Export error: cannot export databases with Virtual Tables (fts5)
#
# M4 added `products_fts` (FTS5) for search, which makes the one-shot export —
# and so Cloudflare's own backup path — unusable. Found by rehearsing a restore,
# which is the only time you want to find it.
#
# So this script enumerates the real tables, exports each with `--table`, and
# *skips* the FTS virtual table and its shadow tables. That is not a gap: the
# index is derived data, reconstructible from `products` by running
# migrations/0002_products_fts.sql, which ends in
# `INSERT INTO products_fts(products_fts) VALUES('rebuild')`. The dump carries
# that migration with it, the manifest records what was skipped, and
# scripts/restore-rehearsal.sh proves the recipe actually works.
set -euo pipefail

DB="${DB:-store-dev}"
MODE="${MODE:-local}"
OUT_DIR="${OUT_DIR:-backups}"
RETAIN="${RETAIN:-14}"
FTS_MIGRATION="${FTS_MIGRATION:-migrations/0002_products_fts.sql}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# shellcheck source=scripts/lib/d1.sh
source "$ROOT/scripts/lib/d1.sh"

if [[ -z "${BACKUP_PASSPHRASE:-}" ]]; then
  echo "BACKUP_PASSPHRASE is not set. Refusing to write an unencrypted dump." >&2
  exit 2
fi
if [[ ${#BACKUP_PASSPHRASE} -lt 12 ]]; then
  echo "BACKUP_PASSPHRASE is ${#BACKUP_PASSPHRASE} characters; use at least 12." >&2
  exit 2
fi
case "$MODE" in
  local|remote) ;;
  *) echo "MODE must be 'local' or 'remote' (got '$MODE')" >&2; exit 2 ;;
esac
[[ -f "$FTS_MIGRATION" ]] || { echo "missing $FTS_MIGRATION" >&2; exit 2; }

mkdir -p "$OUT_DIR"
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
BASE="$OUT_DIR/${DB}-${STAMP}"
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT

echo "==> enumerating tables ($DB, $MODE)"
d1_list_tables "$DB" "$MODE" "$WORK/keep" "$WORK/skip"
TABLES=$(cat "$WORK/keep"); SKIPPED=$(cat "$WORK/skip")
[[ -n "$TABLES" ]] || { echo "no tables found — aborting" >&2; exit 1; }
IFS=',' read -ra TABLE_LIST <<<"$TABLES"
echo "    keeping ${#TABLE_LIST[@]} tables; skipping FTS: ${SKIPPED:-none}"

echo "==> row counts at export time"
d1_counts "$DB" "$MODE" "$TABLES" "$WORK/counts.json"

echo "==> exporting each table"
: > "$WORK/dump.sql"
for t in "${TABLE_LIST[@]}"; do
  npx wrangler d1 export "$DB" "--$MODE" --table "$t" --output "$WORK/$t.sql" >/dev/null
  bytes=$(wc -c < "$WORK/$t.sql")
  [[ "$bytes" -gt 0 ]] || { echo "export of $t produced an empty file" >&2; exit 1; }
  {
    echo "-- table: $t ($bytes bytes)"
    cat "$WORK/$t.sql"
    echo
  } >> "$WORK/dump.sql"
done
# `--table` exports a table's CREATE and its rows but NOT its indexes. Without
# this step a restored database has no query plans (every read becomes a scan)
# and — much worse — no UNIQUE indexes, so it would silently accept a second
# account with the same email, a second store on the same slug and a replayed
# enquiry token. Found by the DDL-hash check in restore-rehearsal.sh.
# A fingerprint of the whole schema — tables, indexes and triggers, hashed in one
# deterministic order. The manifest carries it so a restore can prove it rebuilt
# the same schema *without* needing the source database to still be in the state
# it was in when the backup ran. Comparing a restored database against a live one
# only works while nothing has changed since, which is exactly the assumption a
# rehearsal should not make (see restore-rehearsal.sh §6).
echo "==> schema fingerprint"
SCHEMA_SQL="SELECT COALESCE(group_concat(sql, char(10)), '') AS ddl FROM (SELECT sql FROM sqlite_master WHERE type IN ('table','index','trigger') AND name NOT LIKE 'sqlite_%' AND sql IS NOT NULL ORDER BY name)"
npx wrangler d1 execute "$DB" "--$MODE" --json --command "$SCHEMA_SQL" > "$WORK/schema.json"
python3 - "$WORK/schema.json" "$WORK/ddl_hash" <<'DDL'
import hashlib, json, sys
ddl = json.load(open(sys.argv[1]))[0]["results"][0]["ddl"]
open(sys.argv[2], "w").write(hashlib.sha256(ddl.encode()).hexdigest()[:16])
DDL
echo "    ddl_sha256 $(cat "$WORK/ddl_hash")"

echo "==> index DDL"
npx wrangler d1 execute "$DB" "--$MODE" --json \
  --command "SELECT name, sql FROM sqlite_master WHERE type='index' AND sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY name" \
  > "$WORK/indexes.json"
python3 "$ROOT/scripts/lib/index-ddl.py" "$WORK/indexes.json" "$WORK/indexes.sql" "$WORK/index_count"
INDEX_COUNT=$(cat "$WORK/index_count")
[[ "$INDEX_COUNT" -gt 0 ]] || { echo "no indexes found — the dump would restore without constraints" >&2; exit 1; }
{
  echo
  echo "-- indexes ($INDEX_COUNT). Per-table export omits these; they carry both the"
  echo "-- query plans and the UNIQUE constraints the app relies on."
  cat "$WORK/indexes.sql"
} >> "$WORK/dump.sql"
echo "    $INDEX_COUNT indexes appended"

# The FTS rebuild ships inside the backup rather than living in someone's head:
# whoever restores this must not have to go looking for how search comes back.
{
  echo "-- derived search index, rebuilt from products (skipped above: $SKIPPED)"
  echo "-- source: $FTS_MIGRATION"
  cat "$FTS_MIGRATION"
} >> "$WORK/dump.sql"
RAW_BYTES=$(wc -c < "$WORK/dump.sql")

echo "==> compressing + encrypting (AES-256-CBC, PBKDF2, 200k iterations)"
gzip -9 -c "$WORK/dump.sql" > "$WORK/dump.sql.gz"
openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt \
  -in "$WORK/dump.sql.gz" -out "$BASE.sql.gz.enc" -pass env:BACKUP_PASSPHRASE
sha256sum "$BASE.sql.gz.enc" | awk '{print $1}' > "$BASE.sha256"

python3 - "$BASE.manifest.json" "$DB" "$MODE" "$STAMP" "$RAW_BYTES" "$BASE.sql.gz.enc" \
  "$WORK/counts.json" "$SKIPPED" "$FTS_MIGRATION" "$WORK/index_count" "$WORK/ddl_hash" <<'PY'
import json, os, subprocess, sys
out, db, mode, stamp, raw, enc, counts, skipped, fts = sys.argv[1:10]
sha = subprocess.run(["sha256sum", enc], capture_output=True, text=True).stdout.split()[0]
json.dump({
    "database": db,
    "mode": mode,
    "created_utc": stamp,
    "exported_sql_bytes": int(raw),
    "encrypted_bytes": os.path.getsize(enc),
    "sha256": sha,
    "cipher": "aes-256-cbc/pbkdf2/200000",
    "tables": json.load(open(counts)),
    "index_count": int(open(sys.argv[10]).read().strip()),
    "ddl_sha256": open(sys.argv[11]).read().strip(),
    "skipped_virtual_tables": [t for t in skipped.split(",") if t],
    "rebuild": f"the dump ends with {fts}, which recreates products_fts and runs an FTS5 'rebuild'",
}, open(out, "w"), indent=2, sort_keys=True)
PY

echo "==> pruning: keeping the newest $RETAIN"
mapfile -t OLD < <(ls -1t "$OUT_DIR"/${DB}-*.sql.gz.enc 2>/dev/null | tail -n +$((RETAIN + 1)))
for f in "${OLD[@]:-}"; do
  [[ -n "$f" ]] || continue
  stem="${f%.sql.gz.enc}"
  rm -f "$f" "$stem.sha256" "$stem.manifest.json"
  echo "    pruned $(basename "$stem")"
done

echo
echo "backup written: $BASE.sql.gz.enc ($(wc -c < "$BASE.sql.gz.enc") bytes, $RAW_BYTES bytes of SQL)"
echo "sha256:         $(cat "$BASE.sha256")"
echo "rows:           $(python3 -c "
import json; t = json.load(open('$BASE.manifest.json'))['tables']
print(f'{len(t)} tables, {sum(t.values())} rows')")"
echo
echo "Copy $BASE.* off this machine (Google Drive / rclone / another disk). A backup"
echo "on the same disk as the database is not a backup. Then rehearse the restore:"
echo "  BACKUP_PASSPHRASE=… scripts/restore-rehearsal.sh"
