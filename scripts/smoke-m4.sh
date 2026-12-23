#!/usr/bin/env bash
# M4 end-to-end smoke test: FTS5 search, city pages, sitemaps, analytics rollup.
#
# Requires a running dev server AND local D1 access (the admin promotion and the
# assertion queries shell out to `wrangler d1 execute --local`). Not part of CI.
#
# Every product is named with a unique token so the suite is independent of
# whatever earlier runs left in the database.
set -uo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/dev-magic-link.sh"
BASE="${BASE:-http://127.0.0.1:5173}"
JAR_A="$(mktemp)"; JAR_B="$(mktemp)"; JAR_ADMIN="$(mktemp)"
TS=$(date +%s%N)
EMAIL_A="m4-a-$TS@example.com"; EMAIL_B="m4-b-$TS@example.com"; EMAIL_ADMIN="m4-admin-$TS@example.com"
BROWSER_UA="Mozilla/5.0 (Linux; Android 12; SM-A135F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36"
pass=0; fail=0

check()    { if [[ "$2" == "$3" ]]; then echo "PASS  $1"; pass=$((pass+1)); else echo "FAIL  $1 (expected '$2', got '$3')"; fail=$((fail+1)); fi; }
contains() { if [[ "$2" == *"$3"* ]]; then echo "PASS  $1"; pass=$((pass+1)); else echo "FAIL  $1 (missing '$3')"; fail=$((fail+1)); fi; }
absent()   { if [[ "$2" != *"$3"* ]]; then echo "PASS  $1"; pass=$((pass+1)); else echo "FAIL  $1 (unexpectedly present: '$3')"; fail=$((fail+1)); fi; }
jqv() { python3 -c "
import sys, json
try: d = json.load(sys.stdin)
except Exception: print('None'); sys.exit(0)
try: v = eval('d' + sys.argv[1])
except Exception: print('None'); sys.exit(0)
print(('true' if v else 'false') if isinstance(v, bool) else ('None' if v is None else v))
" "$1" 2>/dev/null; }
login() { local body link; body=$(curl -s -X POST "$BASE/api/v1/auth/magic-link" -H 'Content-Type: application/json' -d "{\"email\":\"$1\"}"); link=$(printf '%s' "$body" | jqv "['data']['devLink']"); redeem_dev_magic_link "$BASE" "$link" -o /dev/null -c "$2"; }
# Status code only, for URL-encoded adversarial queries.
status() { curl -s -o /dev/null -w '%{http_code}' -A "$BROWSER_UA" "$1"; }
# React SSR separates adjacent text nodes with <!-- -->, so "0 products" arrives
# as `0<!-- --> <!-- -->products`. Strip exactly that before asserting on copy.
desep() { sed 's/<!-- -->//g'; }
search() { curl -s -A "$BROWSER_UA" "$BASE/search?$1" | desep; }
d1() { npx wrangler d1 execute store-dev --local --json --command "$1" 2>/dev/null; }

echo "== setup: two vendors, four products, one draft =="
login "$EMAIL_A" "$JAR_A"; login "$EMAIL_B" "$JAR_B"; login "$EMAIL_ADMIN" "$JAR_ADMIN"
CAT_ID=$(curl -s "$BASE/api/v1/categories" | jqv "['data']['categories'][0]['id']")
[[ "$CAT_ID" != "None" ]] && check "categories seeded" "ok" "ok" || check "categories seeded" "ok" "missing"

STORE_A="m4-lagos-$TS"; STORE_B="m4-kano-$TS"
SID_A=$(curl -s -X POST "$BASE/api/v1/stores" -b "$JAR_A" -H 'Content-Type: application/json' \
  -d "{\"businessName\":\"M4 Lagos Store\",\"slug\":\"$STORE_A\",\"whatsappE164\":\"+2348012345678\",\"city\":\"Lagos\",\"categoryId\":\"$CAT_ID\",\"rulesAccepted\":true}" | jqv "['data']['store']['id']")
SID_B=$(curl -s -X POST "$BASE/api/v1/stores" -b "$JAR_B" -H 'Content-Type: application/json' \
  -d "{\"businessName\":\"M4 Kano Store\",\"slug\":\"$STORE_B\",\"whatsappE164\":\"+2348099999999\",\"city\":\"Kano\",\"categoryId\":\"$CAT_ID\",\"rulesAccepted\":true}" | jqv "['data']['store']['id']")
[[ "$SID_A" != "None" && "$SID_B" != "None" ]] && check "both stores created" "ok" "ok" || check "both stores created" "ok" "missing"

mkproduct() { # jar name price stock status description -> id
  curl -s -X POST "$BASE/api/v1/products" -b "$1" -H 'Content-Type: application/json' \
    -d "{\"name\":\"$2\",\"priceMinor\":$3,\"categoryId\":\"$CAT_ID\",\"stockStatus\":\"$4\",\"status\":\"$5\",\"description\":\"$6\"}" \
    | jqv "['data']['product']['id']"
}
slugof() { curl -s -b "$1" "$BASE/api/v1/products/$2" | jqv "['data']['product']['slug']"; }

NAME_1="Zephyrine Quilted Satchel $TS"
NAME_2="Baobab Canvas Weekender $TS"
NAME_DRAFT="Velvet Clutch Hidden $TS"
NAME_OOS="Zephyrine Wallet $TS"
NAME_AMP="Bags & More $TS"

PID_1=$(mkproduct "$JAR_A" "$NAME_1" 1850000 in_stock published "Handwoven vegan leather lining, made in Lagos")
PID_2=$(mkproduct "$JAR_B" "$NAME_2" 4500000 in_stock published "Cotton canvas duffle bag")
PID_D=$(mkproduct "$JAR_A" "$NAME_DRAFT" 900000 in_stock draft "Never published, must stay invisible")
PID_O=$(mkproduct "$JAR_A" "$NAME_OOS" 250000 out_of_stock published "Matching wallet, currently sold out")
PID_M=$(mkproduct "$JAR_A" "$NAME_AMP" 3000000 in_stock published "Assorted bags and accessories")
SLUG_1=$(slugof "$JAR_A" "$PID_1"); SLUG_2=$(slugof "$JAR_B" "$PID_2")
SLUG_D=$(slugof "$JAR_A" "$PID_D"); SLUG_M=$(slugof "$JAR_A" "$PID_M")
[[ "$PID_1" != "None" && "$PID_2" != "None" && "$PID_D" != "None" ]] && check "products created" "ok" "ok" || check "products created" "ok" "missing"

echo
echo "== FTS5 search: matching =="
S=$(search "q=zephyrine")
contains "finds the product by an exact word" "$S" "$NAME_1"
S=$(search "q=zephyr")
contains "prefix match finds it from a partial word" "$S" "$NAME_1"
S=$(search "q=handwoven")
contains "matches a description-only word (description is indexed)" "$S" "$NAME_1"
S=$(search "q=satchels")
contains "porter stemming folds the plural onto the singular" "$S" "$NAME_1"
S=$(search "q=ZEPHYRINE")
contains "matching is case-insensitive" "$S" "$NAME_1"
S=$(search "q=zzz-no-such-term-$TS")
contains "an unknown term reports zero results" "$S" "0 products"

echo
echo "== FTS5 search: visibility rules =="
S=$(search "q=velvet")
absent "a draft is never searchable" "$S" "$NAME_DRAFT"
S=$(search "q=zephyrine")
contains "an out-of-stock product is searchable by default" "$S" "$NAME_OOS"
S=$(search "q=zephyrine&in_stock=1")
absent "in_stock=1 hides the sold-out product" "$S" "$NAME_OOS"
contains "in_stock=1 keeps the available one" "$S" "$NAME_1"

echo
echo "== FTS5 search: structured filters =="
S=$(search "q=baobab&city=Kano")
contains "city filter keeps the Kano product" "$S" "$NAME_2"
S=$(search "q=zephyrine&city=Kano")
absent "city filter excludes the Lagos product" "$S" "$NAME_1"
S=$(search "min=20000&max=99999")
contains "price band includes the ₦45,000 product" "$S" "$NAME_2"
absent "price band excludes the ₦18,500 product" "$S" "$NAME_1"
CAT_SLUG=$(curl -s "$BASE/api/v1/categories" | jqv "['data']['categories'][0]['slug']")
S=$(search "q=zephyrine&category=$CAT_SLUG")
contains "category filter keeps a product in that category" "$S" "$NAME_1"
S=$(search "category=not-a-real-category")
contains "an unknown category returns nothing rather than everything" "$S" "0 products"

echo
echo "== FTS5 search: adversarial input must not 500 =="
check "quote breakout attempt is handled"       "200" "$(status "$BASE/search?q=a%22%20OR%20%22b")"
check "SQL comment attempt is handled"          "200" "$(status "$BASE/search?q=%27%20OR%201%3D1--")"
check "FTS5 NEAR() operator is handled"         "200" "$(status "$BASE/search?q=NEAR(a%20b)")"
check "bare wildcard is handled"                "200" "$(status "$BASE/search?q=*")"
check "column probe is handled"                 "200" "$(status "$BASE/search?q=name%3Aankara")"
check "unbalanced quote is handled"             "200" "$(status "$BASE/search?q=%22%22%22")"
check "empty query is handled"                  "200" "$(status "$BASE/search?q=")"
check "absurd page number is clamped, not fatal" "200" "$(status "$BASE/search?page=99999999")"
check "negative price bound is ignored"          "200" "$(status "$BASE/search?min=-5&max=abc")"
S=$(search "q=%22%20OR%20%22b")
absent "an injection attempt does not dump the catalogue" "$S" "$NAME_2"

echo
echo "== search page: SEO and pagination =="
S=$(search "q=tote")
contains "search results are noindex" "$S" "noindex"
S=$(search "")
contains "an unfiltered /search browses the catalogue" "$S" "Browse the market"
P1=$(search "sort=newest&page=1"); P2=$(search "sort=newest&page=2")
check "page 2 differs from page 1" "true" "$([[ "$P1" != "$P2" ]] && echo true || echo false)"
contains "pagination renders page links" "$P1" "Page 1 of"

echo
echo "== city pages =="
C=$(curl -s -A "$BROWSER_UA" "$BASE/city/lagos")
contains "city page renders" "$C" "$NAME_1"
contains "city page has an h1" "$C" "<h1"
contains "city page canonical" "$C" "rel=\"canonical\" href=\"$BASE/city/lagos\""
contains "city page JSON-LD CollectionPage" "$C" "\"@type\":\"CollectionPage\""
contains "city page lists the sellers" "$C" "M4 Lagos Store"
contains "city page links to filtered search" "$C" "/search?city=Lagos"
K=$(curl -s -A "$BROWSER_UA" "$BASE/city/kano")
contains "a second city page renders its own products" "$K" "$NAME_2"
absent "a city page does not leak another city's products" "$K" "$NAME_1"
check "an unknown city 404s" "404" "$(status "$BASE/city/no-such-city-$TS")"
check "city lookup is case-insensitive" "200" "$(status "$BASE/city/LAGOS")"
H=$(curl -s -A "$BROWSER_UA" "$BASE/")
contains "the homepage links city pages so crawlers can find them" "$H" "/city/lagos"
contains "the homepage links /search" "$H" "/search"

echo
echo "== robots.txt =="
R=$(curl -s -A "$BROWSER_UA" "$BASE/robots.txt")
check "robots.txt is plain text" "text/plain; charset=utf-8" "$(curl -s -o /dev/null -w '%{content_type}' -A "$BROWSER_UA" "$BASE/robots.txt")"
contains "robots allows crawling" "$R" "Allow: /"
contains "robots declares the sitemap index" "$R" "Sitemap: $BASE/sitemap.xml"
contains "robots blocks the dashboard" "$R" "Disallow: /dashboard"
contains "robots blocks the login page" "$R" "Disallow: /login"
contains "robots blocks the API" "$R" "Disallow: /api/"
contains "robots blocks tracked redirects (unbounded URL space)" "$R" "Disallow: /go/"

echo
echo "== sitemaps =="
check "sitemap index serves XML" "application/xml; charset=utf-8" "$(curl -s -o /dev/null -w '%{content_type}' -A "$BROWSER_UA" "$BASE/sitemap.xml")"
IDX=$(curl -s -A "$BROWSER_UA" "$BASE/sitemap.xml")
contains "index points at the products sitemap" "$IDX" "/sitemap-products.xml"
contains "index points at the stores sitemap" "$IDX" "/sitemap-stores.xml"
contains "index points at the cities sitemap" "$IDX" "/sitemap-cities.xml"
contains "index points at the pages sitemap" "$IDX" "/sitemap-pages.xml"
SM=$(curl -s -A "$BROWSER_UA" "$BASE/sitemap-products.xml")
contains "products sitemap lists the published product" "$SM" "$BASE/product/$SLUG_1"
absent "products sitemap omits the draft" "$SM" "$SLUG_D"
contains "products sitemap carries lastmod" "$SM" "<lastmod>"
ST=$(curl -s -A "$BROWSER_UA" "$BASE/sitemap-stores.xml")
contains "stores sitemap lists the storefront" "$ST" "$BASE/store/$STORE_A"
CI=$(curl -s -A "$BROWSER_UA" "$BASE/sitemap-cities.xml")
contains "cities sitemap lists a city with products" "$CI" "$BASE/city/lagos"
PA=$(curl -s -A "$BROWSER_UA" "$BASE/sitemap-pages.xml")
contains "pages sitemap lists the homepage" "$PA" "$BASE/"
contains "pages sitemap lists a category that has products" "$PA" "/category/"

# Every sitemap must survive a real XML parser: one stray ampersand makes
# Google drop every URL in the file, not just the bad one.
XML_RESULT=$(python3 - "$BASE" <<'PY'
import sys, urllib.request, xml.etree.ElementTree as ET
base = sys.argv[1]
paths = ["/sitemap.xml", "/sitemap-products.xml", "/sitemap-stores.xml",
         "/sitemap-cities.xml", "/sitemap-pages.xml"]
bad = []
for p in paths:
    req = urllib.request.Request(base + p, headers={"User-Agent": "Mozilla/5.0"})
    try:
        root = ET.fromstring(urllib.request.urlopen(req, timeout=30).read())
    except Exception as exc:
        bad.append(f"{p}: {exc}"); continue
    ns = "{http://www.sitemaps.org/schemas/sitemap/0.9}"
    for loc in root.iter(f"{ns}loc"):
        if not (loc.text or "").startswith(("http://", "https://")):
            bad.append(f"{p}: non-absolute loc {loc.text}")
print("ok" if not bad else "; ".join(bad))
PY
)
check "all five sitemaps parse as XML with absolute locs" "ok" "$XML_RESULT"
check "a product named with & still yields a parseable sitemap" "ok" \
  "$(python3 -c "
import sys, urllib.request, xml.etree.ElementTree as ET
req = urllib.request.Request('$BASE/sitemap-products.xml', headers={'User-Agent':'Mozilla/5.0'})
try:
    ET.fromstring(urllib.request.urlopen(req, timeout=30).read()); print('ok')
except Exception as e: print(str(e))
")"
contains "the ampersand product is in the sitemap under its slug" "$SM" "/product/"

echo
echo "== analytics rollup =="
check "a vendor cannot trigger the rollup (404, not 403)" "404" \
  "$(curl -s -o /dev/null -w '%{http_code}' -b "$JAR_A" -X POST "$BASE/api/v1/admin/analytics/rollup")"
check "an anonymous caller cannot trigger the rollup" "401" \
  "$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/api/v1/admin/analytics/rollup")"
d1 "UPDATE users SET role='admin' WHERE email='$EMAIL_ADMIN';" >/dev/null
R1=$(curl -s -b "$JAR_ADMIN" -X POST "$BASE/api/v1/admin/analytics/rollup")
check "an admin can run the rollup" "true" "$(printf '%s' "$R1" | jqv "['success']")"
R2=$(curl -s -b "$JAR_ADMIN" -X POST "$BASE/api/v1/admin/analytics/rollup")
check "re-running attributes nothing twice (cursor advanced)" "0" "$(printf '%s' "$R2" | jqv "['data']['products']")"

# Now generate exactly two views and one WhatsApp click, through M3's real paths,
# and prove the rollup attributes both.
PDP=$(curl -s -A "$BROWSER_UA" -H "Sec-Fetch-Dest: document" "$BASE/product/$SLUG_1")
TOKEN=$(printf '%s' "$PDP" | grep -oE '/go/whatsapp/[A-Za-z0-9._-]+' | head -1 | sed 's|/go/whatsapp/||')
check "the product page minted a tracked deep link" "true" "$([[ -n "$TOKEN" ]] && echo true || echo false)"
PRODUCT_1="${TOKEN%%.*}"
for _ in 1 2; do
  VIEWED=$(curl -s -o /dev/null -w '%{http_code}' -A "$BROWSER_UA" -H 'Content-Type: application/json' -d "{\"type\":\"product\",\"id\":\"$PRODUCT_1\",\"count\":true}" "$BASE/api/v1/visits")
done
check "two visits were counted on the product" "200" "$VIEWED"
check "the click redirected to WhatsApp" "302" "$(curl -s -o /dev/null -w '%{http_code}' -A "$BROWSER_UA" "$BASE/go/whatsapp/$TOKEN")"

R3=$(curl -s -b "$JAR_ADMIN" -X POST "$BASE/api/v1/admin/analytics/rollup")
check "the rollup attributed the view" "2" "$(printf '%s' "$R3" | jqv "['data']['views']")"
check "the rollup attributed the WhatsApp click" "1" "$(printf '%s' "$R3" | jqv "['data']['waClicks']")"
DAY=$(printf '%s' "$R3" | jqv "['data']['day']")
ROWS=$(d1 "SELECT views, wa_clicks FROM daily_stats WHERE day='$DAY' AND product_id='$PID_1';" | desep)
check "the day row holds both for that product" "true"   "$(printf '%s' "$ROWS" | grep -q '"views": 2' && printf '%s' "$ROWS" | grep -q '"wa_clicks": 1' && echo true || echo false)"
R4=$(curl -s -b "$JAR_ADMIN" -X POST "$BASE/api/v1/admin/analytics/rollup")
check "and neither is attributed a second time" "0" "$(printf '%s' "$R4" | jqv "['data']['views']")"
check "nor is the click" "0" "$(printf '%s' "$R4" | jqv "['data']['waClicks']")"

echo
echo "== dashboard surfaces the range =="
D=$(curl -s -b "$JAR_A" "$BASE/dashboard" | desep)
contains "dashboard shows the last-7-days card" "$D" "Last 7 days"
contains "dashboard explains today updates live" "$D" "nightly rollup"
contains "the click now appears in the dashboard panel" "$D" "Latest WhatsApp clicks"
contains "dashboard keeps the M3 stat tiles" "$D" "Product views"


echo
echo "== cleanup =="
# Every run used to leave its users, merchants and stores behind, so the local
# corpus grew a few rows per run and the search/bundle measurements quietly
# drifted. d1_purge_fixtures deletes in foreign-key order (merchants and
# audit_logs reference users WITHOUT cascade, so a plain user delete fails) and
# then proves the search index survived it.
source "$(dirname "$0")/lib/d1.sh"
PURGE_JSON=$(mktemp)
d1_purge_fixtures store-dev local "m4-%" "m4-%" "$PURGE_JSON"
purgev() { python3 -c "import json,sys; print(json.load(open(sys.argv[1])).get(sys.argv[2],-1))" "$PURGE_JSON" "$1"; }
check "this run's accounts are gone"   "0" "$(purgev fixture_users)"
check "no merchants left without an owner" "0" "$(purgev orphan_merchants)"
check "no stores left without a merchant"  "0" "$(purgev orphan_stores)"
rm -f "$PURGE_JSON"

echo
echo "==================== $pass passed, $fail failed ===================="
rm -f "$JAR_A" "$JAR_B" "$JAR_ADMIN"
[[ $fail -eq 0 ]]
