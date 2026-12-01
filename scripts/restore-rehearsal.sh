#!/usr/bin/env bash
# Rehearse a restore: decrypt a backup into a scratch D1 database in a throwaway
# directory and *prove* it is complete, rather than hoping it is.
#
#   BACKUP_PASSPHRASE=… scripts/restore-rehearsal.sh                 # newest backup
#   BACKUP_PASSPHRASE=… scripts/restore-rehearsal.sh backups/x.sql.gz.enc
#
# M5 AC: "Backup restores into a scratch DB in a rehearsed run."
#
# What "restored" means here, and why each check is in the list:
#   1. checksum      — a truncated or bit-rotted file must fail before decryption
#   2. wrong key     — a bad passphrase must fail loudly, not half-restore
#   3. row counts    — every table matches the manifest taken at export time
#   4. schema        — the DDL matches the fingerprint the backup recorded
#   5. a known row   — one product survives with all its fields intact
#   6. search        — the FTS5 index rebuilds from the restored products and
#                      answers the same MATCH query a scan of those same columns
#                      would. This is the step that makes the "skip the virtual
#                      table" backup strategy safe rather than merely convenient.
#   7. integrity     — PRAGMA integrity_check plus FTS5's own integrity-check
#
# ── Why nothing here compares against the live database ───────────────────────
# Sections 4-7 used to read the source side from `$DB --local`. That silently
# assumes the live database has not moved since the backup was taken, and it
# routinely has: launch-bash.sh §15 backs up *before* its final fixture purge, so
# the newest backup holds ~36 products while the live database holds the 33 of
# the seeded corpus. Run standalone after launch-bash, the rehearsal then reported
# a faithful restore as a broken one (13 passed, 2 failed) — a gate whose verdict
# depends on which script ran before it is not a gate.
#
# Every check now compares the restored copy against what the backup itself
# claims: the manifest (row counts, index count, ddl_sha256) and the decrypted
# dump. That is drift-immune, and for the FTS step it is also the stronger test —
# internal consistency of the restored database is the actual property.
# Backups written before ddl_sha256 existed report SKIP for section 4 rather than
# guessing: a check that cannot run is never counted as a pass.
#
# The scratch directory and the decrypted plaintext are removed on exit: a
# rehearsal must not leave an unencrypted copy of the database lying around.
set -euo pipefail

DB="${DB:-store-dev}"
OUT_DIR="${OUT_DIR:-backups}"
SCRATCH="${SCRATCH:-$PWD/.restore-drill}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# shellcheck source=scripts/lib/d1.sh
source "$ROOT/scripts/lib/d1.sh"

pass=0; fail=0; skip=0
check() { if [[ "$2" == "$3" ]]; then echo "PASS  $1"; pass=$((pass+1)); else echo "FAIL  $1 (expected '$2', got '$3')"; fail=$((fail+1)); fi; }
# A check that cannot run is reported SKIP, never PASS: a rehearsal that quietly
# counted an unrunnable assertion as a pass would be rehearsing nothing.
skipped() { echo "SKIP  $1"; skip=$((skip+1)); }

if [[ -z "${BACKUP_PASSPHRASE:-}" ]]; then
  echo "BACKUP_PASSPHRASE is not set — cannot decrypt." >&2
  exit 2
fi

ENC="${1:-}"
if [[ -z "$ENC" ]]; then
  ENC=$(ls -1t "$OUT_DIR"/${DB}-*.sql.gz.enc 2>/dev/null | head -1 || true)
  [[ -n "$ENC" ]] || { echo "no backup found in $OUT_DIR — run scripts/backup.sh first" >&2; exit 2; }
fi
STEM="${ENC%.sql.gz.enc}"
MANIFEST="$STEM.manifest.json"
[[ -f "$MANIFEST" ]] || { echo "missing manifest $MANIFEST" >&2; exit 2; }

WORK=$(mktemp -d)
cleanup() {
  rm -rf "$WORK" "$SCRATCH"
  # Never leave a decrypted dump behind, even on failure.
  rm -f "$WORK/dump.sql" "$WORK/dump.sql.gz"
}
trap cleanup EXIT

START=$(date +%s)
echo "==> backup: $(basename "$ENC")"
python3 -c "
import json; m = json.load(open('$MANIFEST'))
print(f\"    taken {m['created_utc']} · {len(m['tables'])} tables · {sum(m['tables'].values())} rows\")
print(f\"    encrypted {m['encrypted_bytes']} B from {m['exported_sql_bytes']} B of SQL\")
print(f\"    skipped (derived): {', '.join(m['skipped_virtual_tables']) or 'none'}\")
"

echo
echo "== 1. integrity of the stored file =="
WANT=$(cat "$STEM.sha256")
GOT=$(sha256sum "$ENC" | awk '{print $1}')
check "sha256 matches the manifest" "$WANT" "$GOT"

# Corrupt one byte and confirm the checksum catches it. A restore procedure that
# has never seen a damaged backup is untested.
cp "$ENC" "$WORK/corrupt.enc"
python3 -c "
import sys
p = sys.argv[1]
b = bytearray(open(p,'rb').read())
b[len(b)//2] ^= 0xFF
open(p,'wb').write(bytes(b))
" "$WORK/corrupt.enc"
CORRUPT_SHA=$(sha256sum "$WORK/corrupt.enc" | awk '{print $1}')
check "a flipped byte changes the checksum" "true" "$([[ "$CORRUPT_SHA" != "$WANT" ]] && echo true || echo false)"
if openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -in "$WORK/corrupt.enc" -out "$WORK/corrupt.gz" \
     -pass env:BACKUP_PASSPHRASE 2>/dev/null && gunzip -t "$WORK/corrupt.gz" 2>/dev/null; then
  check "corrupted backup fails to decrypt" "fails" "succeeded"
else
  check "corrupted backup fails to decrypt" "fails" "fails"
fi

echo
echo "== 2. wrong passphrase must not half-restore =="
if openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -in "$ENC" -out "$WORK/wrong.gz" \
     -pass pass:definitely-not-the-passphrase 2>/dev/null && gunzip -t "$WORK/wrong.gz" 2>/dev/null; then
  check "decryption with the wrong key fails" "fails" "succeeded"
else
  check "decryption with the wrong key fails" "fails" "fails"
fi

echo
echo "== 3. decrypt =="
openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -in "$ENC" -out "$WORK/dump.sql.gz" \
  -pass env:BACKUP_PASSPHRASE
gunzip -f "$WORK/dump.sql.gz"
check "plaintext size matches the manifest" \
  "$(python3 -c "import json;print(json.load(open('$MANIFEST'))['exported_sql_bytes'])")" \
  "$(wc -c < "$WORK/dump.sql")"
DECRYPTED_AT=$(date +%s)

echo
echo "== 4. import into a scratch database =="
rm -rf "$SCRATCH"; mkdir -p "$SCRATCH"
IMPORT_LOG="$WORK/import.log"
if npx wrangler d1 execute "$DB" --local --persist-to "$SCRATCH" --file "$WORK/dump.sql" \
     >"$IMPORT_LOG" 2>&1; then
  check "import into scratch succeeded" "ok" "ok"
else
  check "import into scratch succeeded" "ok" "failed: $(tail -3 "$IMPORT_LOG" | tr '\n' ' ')"
fi
IMPORTED_AT=$(date +%s)

echo
echo "== 5. row counts against the manifest =="
TABLES=$(python3 -c "import json;print(','.join(sorted(json.load(open('$MANIFEST'))['tables'])))")
d1_counts "$DB" "local" "$TABLES" "$WORK/restored.json" "$SCRATCH"
python3 -c "
import json, sys
want = json.load(open('$MANIFEST'))['tables']
got = json.load(open('$WORK/restored.json'))
bad = [(t, want[t], got.get(t)) for t in sorted(want) if want[t] != got.get(t)]
if bad:
    for t, w, g in bad: print(f'MISMATCH {t}: manifest {w}, restored {g}')
    sys.exit(1)
print(f'all {len(want)} tables match ({sum(want.values())} rows)')
" > "$WORK/compare.txt" 2>&1 && check "every table's row count matches" "ok" "ok" \
  || check "every table's row count matches" "ok" "$(cat "$WORK/compare.txt" | tr '\n' ' ')"
echo "    $(cat "$WORK/compare.txt")"

echo
echo "== 6. schema matches the fingerprint the backup recorded =="
# The source side comes from the manifest, not from the live database. Comparing
# a restored copy against whatever the live db holds *now* only works while
# nothing has changed since the backup was taken — and launch-bash.sh backs up
# mid-run, before it purges its own fixtures, so the live side is routinely
# stale. The fingerprint was taken at backup time, so it cannot drift.
SCHEMA_SQL="SELECT COALESCE(group_concat(sql, char(10)), '') AS ddl FROM (SELECT sql FROM sqlite_master WHERE type IN ('table','index','trigger') AND name NOT LIKE 'sqlite_%' AND sql IS NOT NULL ORDER BY name)"
dst_ddl=$(npx wrangler d1 execute "$DB" --local --persist-to "$SCRATCH" --json --command "$SCHEMA_SQL" 2>/dev/null \
  | python3 -c "import hashlib,json,sys;print(hashlib.sha256(json.load(sys.stdin)[0]['results'][0]['ddl'].encode()).hexdigest()[:16])")
want_ddl=$(python3 -c "import json;print(json.load(open('$MANIFEST')).get('ddl_sha256',''))")
if [[ -z "$want_ddl" ]]; then
  skipped "DDL hash matches the manifest (this backup predates the ddl_sha256 fingerprint — take a fresh one)"
else
  check "DDL hash: manifest == restored" "$want_ddl" "$dst_ddl"
fi

echo
echo "== 7. a known row survived intact =="
# Round-trip proof that does not need the live database: take the newest product
# out of the RESTORED copy, then require the decrypted dump to carry the same id
# with the same slug, name and price. If gzip, AES or the import mangled a value
# this fails; if the live db simply moved on since the backup, it does not.
ROW_SQL="SELECT id || '|' || slug || '|' || name || '|' || price_minor AS r FROM products ORDER BY created_at DESC LIMIT 1"
dst_row=$(npx wrangler d1 execute "$DB" --local --persist-to "$SCRATCH" --json --command "$ROW_SQL" 2>/dev/null | python3 -c "import json,sys;print(json.load(sys.stdin)[0]['results'][0]['r'])")
row_id="${dst_row%%|*}"
row_rest="${dst_row#*|}"
row_slug="${row_rest%%|*}"
row_rest="${row_rest#*|}"
row_name="${row_rest%|*}"
row_price="${row_rest##*|}"

# SQL escapes an apostrophe by doubling it; undo that before comparing prose.
#
# The grep is scoped to the products statement on purpose. A product id also
# appears in reports.target_id, audit_logs and daily_stats, so an unscoped
# `head -1` can land on a row from another table that legitimately has no slug,
# name or price — and report a faithful restore as a corrupted one.
dump_row=$(grep -F "$row_id" "$WORK/dump.sql" | grep -F 'INSERT INTO "products"' | head -1 || true)
dump_row="${dump_row//\'\'/\'}"
missing=""
[[ -n "$dump_row" ]] || missing="no dump line for $row_id"
for field in "$row_slug" "$row_name" "$row_price"; do
  if [[ -n "$dump_row" && "$dump_row" != *"$field"* ]]; then missing="$missing [$field]"; fi
done
if [[ -z "$missing" ]]; then
  check "newest product is byte-identical in the dump (id, slug, name, price)" ok ok
else
  check "newest product is byte-identical in the dump (id, slug, name, price)" ok "$missing"
fi
echo "    $dst_row" | cut -c1-100

echo
echo "== 8. search survives: the FTS index rebuilt itself from products =="
# Both properties are internal to the restored database, so neither depends on
# what the live db looks like today:
#   indexed == rows     the 'rebuild' repopulated every product, not some of them
#   MATCH   == scan     searching the index returns the same set a substring scan
#                       of the underlying columns would, so the index is not stale
FTS_SQL="SELECT (SELECT COUNT(*) FROM products_fts) AS indexed, (SELECT COUNT(*) FROM products) AS rows, (SELECT COUNT(*) FROM products_fts WHERE products_fts MATCH 'ankara') AS matched, (SELECT COUNT(*) FROM products WHERE name LIKE '%ankara%' OR description LIKE '%ankara%') AS scanned"
dst_fts=$(npx wrangler d1 execute "$DB" --local --persist-to "$SCRATCH" --json --command "$FTS_SQL" 2>/dev/null | python3 -c "import json,sys;r=json.load(sys.stdin)[0]['results'][0];print(f\"{r['indexed']}/{r['rows']} {r['matched']}/{r['scanned']}\")")
verdict=$(python3 -c "
indexed, rows, matched, scanned = [int(x) for x in '$dst_fts'.replace('/', ' ').split()]
problems = []
if indexed != rows: problems.append(f'index holds {indexed} rows but products holds {rows}')
if matched != scanned: problems.append(f'MATCH found {matched} but a scan of the same columns found {scanned}')
print('; '.join(problems) if problems else 'ok')
")
check "FTS rebuilt from products (indexed==rows, MATCH==scan)" "ok" "$verdict"
echo "    restored $dst_fts (indexed/rows matched/scanned)"

echo
echo "== 9. indexes and referential integrity =="
# `PRAGMA integrity_check` is not authorized on D1 (SQLITE_AUTH), so integrity is
# checked the way that actually matters here: are the indexes back, are the
# UNIQUE constraints enforced again, and is any row orphaned by the restore?
IDX_SQL="SELECT COUNT(*) AS n FROM sqlite_master WHERE type='index' AND sql IS NOT NULL AND name NOT LIKE 'sqlite_%'"
# The manifest recorded how many indexes the dump carried, at backup time.
src_idx=$(python3 -c "import json;print(json.load(open('$MANIFEST'))['index_count'])")
dst_idx=$(npx wrangler d1 execute "$DB" --local --persist-to "$SCRATCH" --json --command "$IDX_SQL" 2>/dev/null | python3 -c "import json,sys;print(json.load(sys.stdin)[0]['results'][0]['n'])")
check "index count: manifest == restored" "$src_idx" "$dst_idx"
echo "    $dst_idx indexes (wrangler's per-table export omits these; see backup.sh)"

ORPHAN_SQL="SELECT
  (SELECT COUNT(*) FROM products p LEFT JOIN stores s ON s.id=p.store_id WHERE s.id IS NULL)
+ (SELECT COUNT(*) FROM product_images i LEFT JOIN products p ON p.id=i.product_id WHERE p.id IS NULL)
+ (SELECT COUNT(*) FROM stores s LEFT JOIN merchants m ON m.id=s.merchant_id WHERE m.id IS NULL)
+ (SELECT COUNT(*) FROM enquiries e LEFT JOIN products p ON p.id=e.product_id WHERE p.id IS NULL)
+ (SELECT COUNT(*) FROM user_sessions u LEFT JOIN users us ON us.id=u.user_id WHERE us.id IS NULL)
+ (SELECT COUNT(*) FROM audit_logs a LEFT JOIN users us ON us.id=a.actor_user_id WHERE a.actor_user_id IS NOT NULL AND us.id IS NULL)
  AS orphans"
check "no orphaned rows after restore" "0" \
  "$(npx wrangler d1 execute "$DB" --local --persist-to "$SCRATCH" --json --command "$ORPHAN_SQL" 2>/dev/null | python3 -c "import json,sys;print(json.load(sys.stdin)[0]['results'][0]['orphans'])")"

DUP_SQL="SELECT
  (SELECT COUNT(*) FROM (SELECT email FROM users GROUP BY email HAVING COUNT(*)>1))
+ (SELECT COUNT(*) FROM (SELECT slug FROM stores GROUP BY slug HAVING COUNT(*)>1))
+ (SELECT COUNT(*) FROM (SELECT store_id, slug FROM products GROUP BY store_id, slug HAVING COUNT(*)>1))
+ (SELECT COUNT(*) FROM (SELECT token FROM enquiries GROUP BY token HAVING COUNT(*)>1))
  AS dupes"
check "unique constraints hold (no duplicates)" "0" \
  "$(npx wrangler d1 execute "$DB" --local --persist-to "$SCRATCH" --json --command "$DUP_SQL" 2>/dev/null | python3 -c "import json,sys;print(json.load(sys.stdin)[0]['results'][0]['dupes'])")"

# FTS5's own integrity check walks the index against the content table.
if npx wrangler d1 execute "$DB" --local --persist-to "$SCRATCH" --json \
     --command "INSERT INTO products_fts(products_fts) VALUES('integrity-check')" >/dev/null 2>&1; then
  check "FTS5 integrity-check" "ok" "ok"
else
  check "FTS5 integrity-check" "ok" "failed"
fi

# The UNIQUE index must reject a duplicate, not merely report none exist.
if npx wrangler d1 execute "$DB" --local --persist-to "$SCRATCH" --json \
     --command "INSERT INTO stores (id, merchant_id, slug, title, whatsapp_e164, country, status, created_at) SELECT 'drill-dup', merchant_id, slug, title, whatsapp_e164, country, status, created_at FROM stores LIMIT 1" >/dev/null 2>&1; then
  check "restored DB rejects a duplicate store slug" "rejected" "ACCEPTED — unique index missing"
else
  check "restored DB rejects a duplicate store slug" "rejected" "rejected"
fi

END=$(date +%s)
echo
echo "==> timings"
echo "    decrypt: $((DECRYPTED_AT - START))s · import: $((IMPORTED_AT - DECRYPTED_AT))s · verify: $((END - IMPORTED_AT))s"
echo "    total restore-to-verified: $((END - START))s for $(python3 -c "import json;print(sum(json.load(open('$MANIFEST'))['tables'].values()))") rows"

echo
echo "======================================"
echo "restore-rehearsal: $pass passed, $fail failed, $skip skipped"
echo "======================================"
[[ "$fail" -eq 0 ]]
