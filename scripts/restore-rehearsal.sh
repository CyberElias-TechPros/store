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
#   4. schema        — the DDL is byte-identical to the live database
#   5. a known row   — one product survives with all its fields intact
#   6. search        — the FTS5 index rebuilds from the restored products and
#                      answers the same MATCH query as the source. This is the
#                      step that makes the "skip the virtual table" backup
#                      strategy safe rather than merely convenient.
#   7. integrity     — PRAGMA integrity_check plus FTS5's own integrity-check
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

pass=0; fail=0
check() { if [[ "$2" == "$3" ]]; then echo "PASS  $1"; pass=$((pass+1)); else echo "FAIL  $1 (expected '$2', got '$3')"; fail=$((fail+1)); fi; }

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
echo "== 6. schema is byte-identical to the live database =="
SCHEMA_SQL="SELECT COALESCE(group_concat(sql, char(10)), '') AS ddl FROM (SELECT sql FROM sqlite_master WHERE type IN ('table','index','trigger') AND name NOT LIKE 'sqlite_%' AND sql IS NOT NULL ORDER BY name)"
src_ddl=$(npx wrangler d1 execute "$DB" --local --json --command "$SCHEMA_SQL" 2>/dev/null \
  | python3 -c "import hashlib,json,sys;print(hashlib.sha256(json.load(sys.stdin)[0]['results'][0]['ddl'].encode()).hexdigest()[:16])")
dst_ddl=$(npx wrangler d1 execute "$DB" --local --persist-to "$SCRATCH" --json --command "$SCHEMA_SQL" 2>/dev/null \
  | python3 -c "import hashlib,json,sys;print(hashlib.sha256(json.load(sys.stdin)[0]['results'][0]['ddl'].encode()).hexdigest()[:16])")
check "DDL hash: source == restored" "$src_ddl" "$dst_ddl"

echo
echo "== 7. a known row survived intact =="
ROW_SQL="SELECT id || '|' || slug || '|' || name || '|' || price_minor AS r FROM products ORDER BY created_at DESC LIMIT 1"
src_row=$(npx wrangler d1 execute "$DB" --local --json --command "$ROW_SQL" 2>/dev/null | python3 -c "import json,sys;print(json.load(sys.stdin)[0]['results'][0]['r'])")
dst_row=$(npx wrangler d1 execute "$DB" --local --persist-to "$SCRATCH" --json --command "$ROW_SQL" 2>/dev/null | python3 -c "import json,sys;print(json.load(sys.stdin)[0]['results'][0]['r'])")
check "newest product is identical" "$src_row" "$dst_row"
echo "    $dst_row" | cut -c1-100

echo
echo "== 8. search survives: the FTS index rebuilt itself from products =="
FTS_SQL="SELECT (SELECT COUNT(*) FROM products_fts) AS indexed, (SELECT COUNT(*) FROM products_fts WHERE products_fts MATCH 'ankara') AS matched"
src_fts=$(npx wrangler d1 execute "$DB" --local --json --command "$FTS_SQL" 2>/dev/null | python3 -c "import json,sys;r=json.load(sys.stdin)[0]['results'][0];print(f\"{r['indexed']}/{r['matched']}\")")
dst_fts=$(npx wrangler d1 execute "$DB" --local --persist-to "$SCRATCH" --json --command "$FTS_SQL" 2>/dev/null | python3 -c "import json,sys;r=json.load(sys.stdin)[0]['results'][0];print(f\"{r['indexed']}/{r['matched']}\")")
check "indexed rows / MATCH hits are the same" "$src_fts" "$dst_fts"
echo "    source $src_fts · restored $dst_fts (indexed/matched)"

echo
echo "== 9. indexes and referential integrity =="
# `PRAGMA integrity_check` is not authorized on D1 (SQLITE_AUTH), so integrity is
# checked the way that actually matters here: are the indexes back, are the
# UNIQUE constraints enforced again, and is any row orphaned by the restore?
IDX_SQL="SELECT COUNT(*) AS n FROM sqlite_master WHERE type='index' AND sql IS NOT NULL AND name NOT LIKE 'sqlite_%'"
src_idx=$(npx wrangler d1 execute "$DB" --local --json --command "$IDX_SQL" 2>/dev/null | python3 -c "import json,sys;print(json.load(sys.stdin)[0]['results'][0]['n'])")
dst_idx=$(npx wrangler d1 execute "$DB" --local --persist-to "$SCRATCH" --json --command "$IDX_SQL" 2>/dev/null | python3 -c "import json,sys;print(json.load(sys.stdin)[0]['results'][0]['n'])")
check "index count: source == restored" "$src_idx" "$dst_idx"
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
echo "restore-rehearsal: $pass passed, $fail failed"
echo "======================================"
[[ "$fail" -eq 0 ]]
