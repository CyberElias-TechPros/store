#!/usr/bin/env bash
# M4 AC measurement: "Search returns correct results for a 500-product seed set
# in < 150ms p95."
#
# Seeds 500 products straight into local D1, then measures the search route
# end-to-end over HTTP *and* the raw SQLite query time D1 reports, so the number
# can be read two ways. Cleaned up afterwards, so repeated runs are comparable.
#
# Caveat worth stating out loud: this is a local workerd + SQLite measurement.
# Production D1 latency and edge cache behaviour differ, so treat the HTTP
# figure as "the cost of my query and my rendering", not as a production SLO.
set -uo pipefail
# Defaults to the production build (npm run build && npx vite preview --port 5199).
# Measuring the dev server would mostly measure Vite's on-the-fly SSR transform:
# the same route costs ~2x there, and /robots.txt alone costs 13ms vs 2ms.
BASE="${BASE:-http://127.0.0.1:5199}"
UA="Mozilla/5.0 (Linux; Android 12; SM-A135F) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36"
COUNT=500
MARK="perf500"
RUN=$(date +%s)
SQL_FILE="/tmp/$MARK-seed.sql"
TIMES=()

d1() { npx wrangler d1 execute store-dev --local --json --command "$1" 2>/dev/null; }

STORE_ID=$(d1 "SELECT id FROM stores WHERE status='published' LIMIT 1;" \
  | python3 -c "import sys,json,re; m=re.search(r'\"id\": \"([^\"]+)\"', sys.stdin.read()); print(m.group(1) if m else '')")
if [[ -z "$STORE_ID" ]]; then
  echo "No published store in the local database — run scripts/smoke-m3.sh once first." >&2
  exit 1
fi
# Clear any corpus a previous run left behind: the ids are deterministic, so a
# stale seed turns the INSERT into a UNIQUE constraint failure and every later
# assertion silently measures the wrong data.
npx wrangler d1 execute store-dev --local --command "DELETE FROM products WHERE slug LIKE '$MARK-%';" >/dev/null 2>&1
echo "Seeding $COUNT products onto store $STORE_ID"

python3 - "$SQL_FILE" "$STORE_ID" "$COUNT" "$MARK" <<'PY'
import sys, random, hashlib
path, store_id, count, mark = sys.argv[1], sys.argv[2], int(sys.argv[3]), sys.argv[4]
random.seed(42)  # same corpus every run, so numbers are comparable
adj = ["Ankara", "Adire", "Velvet", "Canvas", "Leather", "Beaded", "Woven", "Embroidered",
       "Indigo", "Kente", "Crochet", "Denim", "Silk", "Raffia", "Quilted"]
noun = ["Tote", "Satchel", "Clutch", "Weekender", "Backpack", "Handbag", "Pouch", "Duffle",
        "Shopper", "Sling", "Bucket", "Wallet", "Bum", "Tote", "Bag"]
city = ["Lagos", "Abuja", "Kano", "Ibadan", "Port Harcourt", "Enugu", "Benin", "Kaduna"]
material = ["cotton canvas", "vegan leather", "handwoven raffia", "recycled denim",
            "silky satin", "goat leather", "waxed cotton"]

rows = []
for i in range(count):
    a, n, c, m = random.choice(adj), random.choice(noun), random.choice(city), random.choice(material)
    name = f"{a} {n} {mark} {i}"
    # Deterministic hex id, prefixed so cleanup can find exactly these rows.
    pid = hashlib.sha256(f"{mark}-{i}".encode()).hexdigest()[:32]
    slug = f"{mark}-{i}-{a.lower()}-{n.lower()}"
    price = random.randint(1500, 250000) * 100
    stock = "in_stock" if i % 7 else "out_of_stock"
    desc = f"Handmade in {c} from {m}. Fits a 14 inch laptop. Ships nationwide in 2 to 4 days."
    ts = 1796000000000 + i * 60000
    esc = lambda s: s.replace("'", "''")
    rows.append(
        f"('{pid}','{store_id}','{esc(name)}','{slug}',{price},'NGN','{stock}','published',"
        f"0,0,'{esc(desc)}',{ts},{ts},{ts})"
    )

# D1 rejects a single statement over ~100 KB with SQLITE_TOOBIG, and 500 rows is
# about 150 KB -- so the seed is chunked into separate INSERT statements.
COLUMNS = ("INSERT INTO products (id, store_id, name, slug, price_minor, currency, stock_status,"
           " status, view_count, wa_clicks, description, published_at, created_at, updated_at) VALUES\n")
CHUNK = 100
with open(path, "w") as fh:
    for i in range(0, len(rows), CHUNK):
        fh.write(COLUMNS + ",\n".join(rows[i:i + CHUNK]) + ";\n")
print(f"wrote {count} rows in {(len(rows) + CHUNK - 1) // CHUNK} statements to {path}")
PY

npx wrangler d1 execute store-dev --local --file="$SQL_FILE" 2>&1 | grep -iE "executed successfully|ERROR" | head -3

TOTAL=$(d1 "SELECT count(*) AS n FROM products WHERE slug LIKE '$MARK-%';" \
  | python3 -c "import sys,re; m=re.search(r'\"n\": (\d+)', sys.stdin.read()); print(m.group(1) if m else 0)")
echo "seeded rows: $TOTAL"
INDEXED=$(d1 "SELECT count(*) AS n FROM products_fts WHERE products_fts MATCH '\"$MARK\"*';" \
  | python3 -c "import sys,re; m=re.search(r'\"n\": (\d+)', sys.stdin.read()); print(m.group(1) if m else 0)")
echo "rows matched in the FTS index: $INDEXED (trigger-maintained, no rebuild)"

echo
echo "== correctness on the seeded corpus =="
check() { if [[ "$2" == "$3" ]]; then echo "PASS  $1"; else echo "FAIL  $1 (expected '$2', got '$3')"; fi; }
gt() { if (( $1 > $2 )); then echo 1; else echo 0; fi; }
# The result count the page reports — asserting on it is sturdier than grepping
# for a product card, and it is what the AC actually cares about.
count_results() { curl -s -A "$UA" "$BASE/search?$1" | grep -oE '[0-9]+ products' | head -1 | grep -oE '^[0-9]+'; }

ALL=$(count_results "q=$MARK")
check "every seeded product is findable" "$COUNT" "$ALL"

DESC_ONLY=$(count_results "q=laptop")
check "a word that appears only in descriptions still matches" "1" "$(gt "${DESC_ONLY:-0}" 0)"

# Asserted on the count, not on the HTML: the page echoes the query back in its
# heading and search box, so grepping for the name matches even with no results.
#
# The expected count is computed, not hard-coded, because prefix matching is
# deliberate: "42"* also matches 420-429. That widening is the point of prefix
# search ("ankara go" finds "Ankara Gown"), and asserting it here keeps it from
# becoming an accident later.
EXPECTED_42=$(python3 -c "print(len([i for i in range($COUNT) if str(i).startswith('42')]))")
check "a name+number query matches every prefix-compatible product" "$EXPECTED_42" "$(count_results "q=$MARK+42")"

IN_STOCK=$(count_results "q=$MARK&in_stock=1")
check "in_stock narrows the set" "1" "$([[ ${IN_STOCK:-0} -gt 0 && ${IN_STOCK:-0} -lt $COUNT ]] && echo 1 || echo 0)"

BANDED=$(count_results "q=$MARK&min=5000&max=150000")
check "a price band narrows the set" "1" "$([[ ${BANDED:-0} -gt 0 && ${BANDED:-0} -lt $COUNT ]] && echo 1 || echo 0)"

PREFIX=$(count_results "q=perf5")
check "prefix matching finds all 500 from a partial word" "$COUNT" "$PREFIX"

echo
echo "== HTTP timing over 40 varied searches =="
QUERIES=("q=$MARK+7" "q=ankara+tote" "q=velvet" "q=leather+weekender" "q=clutch&in_stock=1"
         "q=adire&min=5000&max=150000" "q=beaded+bag&city=Lagos" "q=woven" "q=indigo+satchel"
         "q=denim&sort=price_asc" "q=kente" "q=crochet+pouch" "q=silk&sort=newest" "q=raffia+tote"
         "q=quilted+bucket" "q=embroidered&in_stock=1" "q=handmade" "q=laptop" "q=ships+nationwide"
         "q=$MARK+499")
for i in $(seq 1 2); do
  for query in "${QUERIES[@]}"; do
    start=$(date +%s%N)
    curl -s -A "$UA" -o /dev/null "$BASE/search?$query"
    end=$(date +%s%N)
    TIMES+=($(( (end - start) / 1000000 )))
  done
done

python3 - "${TIMES[@]}" <<'PY'
import sys
ms = sorted(int(x) for x in sys.argv[1:])
def pct(p):
    return ms[min(len(ms) - 1, int(round((p / 100) * (len(ms) - 1))))]
print(f"samples : {len(ms)}")
print(f"min     : {ms[0]} ms")
print(f"median  : {pct(50)} ms")
print(f"p95     : {pct(95)} ms")
print(f"max     : {ms[-1]} ms")
print(f"AC (< 150ms p95): {'PASS' if pct(95) < 150 else 'FAIL'}")
PY

echo
echo "== raw SQLite time for the search query itself =="
d1 "SELECT p.id, p.name, bm25(products_fts) AS rank FROM products_fts JOIN products p ON p.rowid = products_fts.rowid WHERE products_fts MATCH '\"ankara\"* \"tote\"*' ORDER BY rank LIMIT 24;" \
  | python3 -c "
import sys, json, re
txt = sys.stdin.read()
d = re.search(r'\"duration\": ([0-9.]+)', txt)
n = len(re.findall(r'\"id\":', txt))
print(f'rows returned: {n}')
print(f'D1 reported duration: {d.group(1) if d else \"?\"} ms')
"

echo
echo "== cleanup =="
npx wrangler d1 execute store-dev --local --command "DELETE FROM products WHERE slug LIKE '$MARK-%';" 2>&1 | grep -iE "executed successfully|ERROR" | head -1
LEFT=$(d1 "SELECT count(*) AS n FROM products_fts WHERE products_fts MATCH '\"$MARK\"*';" \
  | python3 -c "import sys,re; m=re.search(r'\"n\": (\d+)', sys.stdin.read()); print(m.group(1) if m else '?')")
echo "index rows left after delete: $LEFT (0 proves the delete trigger fired)"
rm -f "$SQL_FILE"
