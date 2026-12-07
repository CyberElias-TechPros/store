#!/usr/bin/env bash
# M5 end-to-end smoke test: abuse reports, the moderation console, hiding a
# product and watching it leave every public route, the audit trail, /healthz.
#
# Two base URLs on purpose:
#   AUTH_BASE  (dev server, :5173)  — real magic-link sign-in and the vendor API.
#                                     Production MODE hides devLink, and reading a
#                                     token back out of D1 is impossible (only the
#                                     sha256 hash is stored), so auth happens here.
#   BASE       (production build, :5199) — every assertion about what a buyer sees.
# Both share one local D1 (.wrangler/state/v3/d1), so an action taken through one
# is visible to the other. That is the point: moderation is exercised against the
# built artefact, not the dev server.
#
# Requires local D1 access (admin promotion + assertion queries shell out to
# `wrangler d1 execute --local`). Not part of CI.
set -uo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/dev-magic-link.sh"
BASE="${BASE:-http://127.0.0.1:5199}"
AUTH_BASE="${AUTH_BASE:-http://127.0.0.1:5173}"
JAR_VENDOR="$(mktemp)"; JAR_SHOPPER="$(mktemp)"
TS=$(date +%s%N)
EMAIL_VENDOR="m5-vendor-$TS@example.com"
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
login() { local body link; body=$(curl -s -X POST "$AUTH_BASE/api/v1/auth/magic-link" -H 'Content-Type: application/json' -d "{\"email\":\"$1\"}"); link=$(printf '%s' "$body" | jqv "['data']['devLink']"); if [[ "$link" == "None" || -z "$link" ]]; then echo "  (no devLink — is AUTH_BASE a dev server?)" >&2; return 1; fi; redeem_dev_magic_link "$AUTH_BASE" "$link" -o /dev/null -c "$2"; }
status() { curl -s -o /dev/null -w '%{http_code}' -A "$BROWSER_UA" "$1"; }
status_b() { curl -s -o /dev/null -w '%{http_code}' -A "$BROWSER_UA" -b "$2" "$1"; }
page()   { curl -s -A "$BROWSER_UA" "$1" | sed 's/<!-- -->//g'; }
d1()     { npx wrangler d1 execute store-dev --local --json --command "$1" 2>/dev/null; }
d1v()    { d1 "$1" | jqv "[0]['results'][0]['$2']"; }

EMAIL_OTHER="m5-other-$TS@example.com"

echo "== setup: two vendors, one store, one published product =="
login "$EMAIL_VENDOR" "$JAR_VENDOR" || { echo "login failed"; exit 1; }
login "$EMAIL_OTHER" "$JAR_SHOPPER" || { echo "second login failed"; exit 1; }
CAT_ID=$(curl -s "$AUTH_BASE/api/v1/categories" | jqv "['data']['categories'][0]['id']")
[[ "$CAT_ID" != "None" ]] && check "categories seeded" ok ok || check "categories seeded" ok missing

STORE_SLUG="m5-store-$TS"
STORE_BODY=$(curl -s -X POST "$AUTH_BASE/api/v1/stores" -b "$JAR_VENDOR" -H 'Content-Type: application/json' \
  -d "{\"businessName\":\"M5 Moderation Store\",\"slug\":\"$STORE_SLUG\",\"whatsappE164\":\"+2348012345678\",\"city\":\"Lagos\",\"categoryId\":\"$CAT_ID\"}")
SID=$(printf '%s' "$STORE_BODY" | jqv "['data']['store']['id']")
[[ "$SID" == "None" ]] && echo "  store response: $STORE_BODY"
[[ "$SID" != "None" ]] && check "store created" ok ok || check "store created" ok missing
MID=$(d1v "SELECT merchant_id FROM stores WHERE id='$SID'" "merchant_id")

# A distinctive nonsense token in the name makes search assertions unambiguous:
# nothing else in the catalogue can match it.
NAME="Zorbington Fake Designer Handbag $TS"
PRODUCT_BODY=$(curl -s -X POST "$AUTH_BASE/api/v1/products" -b "$JAR_VENDOR" -H 'Content-Type: application/json' \
  -d "{\"name\":\"$NAME\",\"priceMinor\":45000,\"categoryId\":\"$CAT_ID\",\"stockStatus\":\"in_stock\",\"status\":\"published\",\"description\":\"Deliberately abusive listing used by smoke-m5.\"}")
PID=$(printf '%s' "$PRODUCT_BODY" | jqv "['data']['product']['id']")
[[ "$PID" == "None" ]] && echo "  product response: $PRODUCT_BODY"
[[ "$PID" != "None" ]] && check "product published" ok ok || check "product published" ok missing
SLUG_BODY=$(curl -s -b "$JAR_VENDOR" "$AUTH_BASE/api/v1/products/$PID")
SLUG=$(printf '%s' "$SLUG_BODY" | jqv "['data']['product']['slug']")
[[ "$SLUG" == "None" ]] && echo "  slug response: $SLUG_BODY"
CAT_SLUG=$(d1v "SELECT slug FROM categories WHERE id='$CAT_ID'" "slug")
echo "  product: $PID  slug: $SLUG"

# Promote the vendor to admin the way an operator would (the console is
# admin-only; a real deployment promotes by SQL against a database you control).
d1 "UPDATE users SET role='admin' WHERE email='$EMAIL_VENDOR'" >/dev/null
check "admin role granted" "admin" "$(d1v "SELECT role FROM users WHERE email='$EMAIL_VENDOR'" "role")"

echo
echo "== before: the listing is public everywhere =="
check "product page 200"            "200" "$(status "$BASE/product/$SLUG")"
contains "homepage lists it"        "$(page "$BASE/")"                                   "$NAME"
contains "search finds it"          "$(page "$BASE/search?q=zorbington")"                "$NAME"
contains "category page lists it"   "$(page "$BASE/category/$CAT_SLUG")"                 "$NAME"
contains "store page lists it"      "$(page "$BASE/store/$STORE_SLUG")"                  "$NAME"
contains "sitemap-products has it"  "$(curl -s "$BASE/sitemap-products.xml")"            "/product/$SLUG"
contains "pdp links the report form" "$(page "$BASE/product/$SLUG")"                     "/report/$SLUG"
# Regressions this suite exists to keep caught: a name whose slug base is >=49
# characters used to 500 POST /products (D1 rejects long LIKE patterns), and a
# long `?q=` used to 500 the category page for the same reason.
contains "long name still produced a slug" "$SLUG" "zorbington"
LONG_Q=$(python3 -c "print('z'*60)")
check "long category filter 200s" "200" "$(status "$BASE/category/$CAT_SLUG?q=$LONG_Q")"
check "long category filter matches" "$NAME" "$(page "$BASE/category/$CAT_SLUG?q=zorbington" | grep -oE "$NAME" | head -1)"

echo
echo "== a shopper files an abuse report (no sign-in) =="
REPORT_POST=$(curl -s -o /dev/null -w '%{http_code}' -A "$BROWSER_UA" -X POST "$BASE/report/$SLUG" \
  --data-urlencode "reason=counterfeit" --data-urlencode "note=Says it is authentic but the price is a giveaway. $TS")
check "report POST redirects" "302" "$REPORT_POST"
RID=$(d1v "SELECT id FROM reports WHERE target_id='$PID' ORDER BY created_at DESC LIMIT 1" "id")
[[ "$RID" != "None" ]] && check "report row written" ok ok || check "report row written" ok missing
check "report is open"      "open"        "$(d1v "SELECT status FROM reports WHERE id='$RID'" "status")"
check "reason recorded"     "counterfeit" "$(d1v "SELECT reason FROM reports WHERE id='$RID'" "reason")"
contains "note recorded"    "$(d1v "SELECT note FROM reports WHERE id='$RID'" "note")" "giveaway"

# Duplicate reports collapse: a second identical report must not create a row.
curl -s -o /dev/null -A "$BROWSER_UA" -X POST "$BASE/report/$SLUG" --data-urlencode "reason=counterfeit"
check "duplicate report collapsed" "1" "$(d1v "SELECT COUNT(*) AS n FROM reports WHERE target_id='$PID' AND reason='counterfeit'" "n")"
# A different reason is a different claim, so it does get its own row.
curl -s -o /dev/null -A "$BROWSER_UA" -X POST "$BASE/report/$SLUG" --data-urlencode "reason=scam-or-fraud"
check "distinct reason kept" "2" "$(d1v "SELECT COUNT(*) AS n FROM reports WHERE target_id='$PID'" "n")"
# Reporting an invented listing must 404, not create junk.
check "report of unknown slug 404s" "404" "$(status "$BASE/report/no-such-product-$TS")"

echo
echo "== the moderation queue (admin, production build) =="
QUEUE=$(curl -s -A "$BROWSER_UA" -b "$JAR_VENDOR" "$BASE/dashboard/reports")
contains "queue shows the listing"  "$QUEUE" "$NAME"
contains "queue shows the reason"   "$QUEUE" "Looks counterfeit"
contains "queue shows target state" "$QUEUE" "product: published"
check "non-admin vendor gets 404"   "404" "$(status_b "$BASE/dashboard/reports" "$JAR_SHOPPER")"
check "anonymous gets redirected"    "302" "$(curl -s -o /dev/null -w '%{http_code}' -A "$BROWSER_UA" "$BASE/dashboard/reports")"

# Read the hidden inputs back out of the queue HTML and post the real form.
read -r FORM_RID FORM_TID FORM_TTYPE <<<"$(python3 - "$QUEUE" <<'PY'
import re, sys
html = sys.argv[1]
block = html[html.index('name="reportId"'):]
def field(name):
    m = re.search(r'name="%s" value="([^"]*)"' % name, block)
    return m.group(1) if m else ""
print(field("reportId"), field("targetId"), field("targetType"))
PY
)"
[[ -n "$FORM_RID" ]] && check "queue form carries reportId" ok ok || check "queue form carries reportId" ok missing
contains "queue form targets the index route" "$QUEUE" 'action="?index"'
check "posting to the bare path is 405 (RR index-route rule)" "405" \
  "$(curl -s -o /dev/null -w '%{http_code}' -A "$BROWSER_UA" -b "$JAR_VENDOR" -X POST "$BASE/dashboard/reports" --data-urlencode "reportId=$FORM_RID")"

echo
echo "== admin hides the abusive product =="
DECISION="Counterfeit listing, report $TS confirmed by price and photos."
HIDE_CODE=$(curl -s -o /dev/null -w '%{http_code}' -A "$BROWSER_UA" -b "$JAR_VENDOR" -X POST "$BASE/dashboard/reports?index" \
  --data-urlencode "reportId=$FORM_RID" --data-urlencode "targetId=$FORM_TID" \
  --data-urlencode "targetType=$FORM_TTYPE" --data-urlencode "intent=hide" \
  --data-urlencode "reasonText=$DECISION")
check "hide POST redirects" "302" "$HIDE_CODE"
check "products.status = hidden" "hidden" "$(d1v "SELECT status FROM products WHERE id='$PID'" "status")"
check "reported report resolved" "resolved" "$(d1v "SELECT status FROM reports WHERE id='$FORM_RID'" "status")"
check "resolved_at set"          "true" "$(python3 -c "
v='$(d1v "SELECT resolved_at FROM reports WHERE id='$FORM_RID'" "resolved_at")'
print('true' if v not in ('None','') else 'false')")"

echo
echo "== after: gone from every public route (no cache purge needed) =="
check "product page 404"           "404" "$(status "$BASE/product/$SLUG")"
absent  "homepage no longer lists it"    "$(page "$BASE/")"                            "$NAME"
absent  "search no longer finds it"      "$(page "$BASE/search?q=zorbington")"         "$NAME"
check "search says nothing matched"      "Nothing matched" "$(page "$BASE/search?q=zorbington" | grep -oE 'Nothing matched' | head -1)"
absent  "category page dropped it"       "$(page "$BASE/category/$CAT_SLUG")"          "$NAME"
absent  "store page dropped it"          "$(page "$BASE/store/$STORE_SLUG")"           "$NAME"
absent  "sitemap dropped it"             "$(curl -s "$BASE/sitemap-products.xml")"     "/product/$SLUG"
absent  "city page dropped it"           "$(page "$BASE/city/lagos")"                  "$NAME"
check "report page 404s too"             "404" "$(status "$BASE/report/$SLUG")"
# The only cached public responses are robots/sitemaps (s-maxage=3600), and both
# are generated per request, so the edge can hold a hidden URL for at most an hour.
contains "sitemap cache-control"   "$(curl -s -D - -o /dev/null "$BASE/sitemap-products.xml")" "s-maxage=3600"

echo
echo "== audit trail =="
AUDIT=$(curl -s -A "$BROWSER_UA" -b "$JAR_VENDOR" "$BASE/dashboard/audit")
contains "audit records the action"  "$AUDIT" "product.hide"
contains "audit records the actor"   "$AUDIT" "$EMAIL_VENDOR"
contains "audit records the reason"  "$AUDIT" "Counterfeit listing"
contains "audit names the listing"   "$AUDIT" "$NAME"
AUDIT_ROWS=$(d1v "SELECT COUNT(*) AS n FROM audit_logs WHERE target='$PID'" "n")
check "one audit row per action" "1" "$AUDIT_ROWS"

echo
echo "== false positive: publish it again =="
PUB_CODE=$(curl -s -o /dev/null -w '%{http_code}' -A "$BROWSER_UA" -b "$JAR_VENDOR" -X POST "$BASE/dashboard/reports?index" \
  --data-urlencode "reportId=$FORM_RID" --data-urlencode "targetId=$FORM_TID" \
  --data-urlencode "targetType=$FORM_TTYPE" --data-urlencode "intent=publish" \
  --data-urlencode "reasonText=Vendor appealed with a receipt; reinstated.")
check "publish POST redirects" "302" "$PUB_CODE"
check "product page 200 again"  "200" "$(status "$BASE/product/$SLUG")"
contains "sitemap has it again" "$(curl -s "$BASE/sitemap-products.xml")" "/product/$SLUG"
contains "search finds it again" "$(page "$BASE/search?q=zorbington")" "$NAME"
check "two audit rows now" "2" "$(d1v "SELECT COUNT(*) AS n FROM audit_logs WHERE target='$PID'" "n")"

echo
echo "== store-level enforcement =="
SUSPEND=$(curl -s -o /dev/null -w '%{http_code}' -A "$BROWSER_UA" -b "$JAR_VENDOR" -X POST "$BASE/dashboard/reports?index" \
  --data-urlencode "reportId=$FORM_RID" --data-urlencode "targetId=$SID" \
  --data-urlencode "targetType=store" --data-urlencode "intent=suspend" \
  --data-urlencode "reasonText=Whole store is fraudulent.")
check "suspend POST redirects" "302" "$SUSPEND"
check "stores.status = suspended" "suspended" "$(d1v "SELECT status FROM stores WHERE id='$SID'" "status")"
check "store page 404" "404" "$(status "$BASE/store/$STORE_SLUG")"
check "its products 404 too" "404" "$(status "$BASE/product/$SLUG")"
absent "search hides suspended store" "$(page "$BASE/search?q=zorbington")" "$NAME"
REINSTATE=$(curl -s -o /dev/null -w '%{http_code}' -A "$BROWSER_UA" -b "$JAR_VENDOR" -X POST "$BASE/dashboard/reports?index" \
  --data-urlencode "reportId=$FORM_RID" --data-urlencode "targetId=$SID" \
  --data-urlencode "targetType=store" --data-urlencode "intent=reinstate")
check "reinstate POST redirects" "302" "$REINSTATE"
check "store page back" "200" "$(status "$BASE/store/$STORE_SLUG")"
check "product page back" "200" "$(status "$BASE/product/$SLUG")"

echo
echo "== /healthz =="
HEALTH=$(curl -s -A "$BROWSER_UA" "$BASE/healthz")
HEALTH_CODE=$(curl -s -o /dev/null -w '%{http_code}' "$BASE/healthz")
check "healthz 200" "200" "$HEALTH_CODE"
contains "healthz reports mode"    "$HEALTH" '"mode":"production"'
contains "healthz checks database" "$HEALTH" '"database":true'
check "healthz is not indexable" "Disallow: /healthz" "$(curl -s "$BASE/robots.txt" | grep -oE 'Disallow: /healthz')"

echo
echo "== misconfiguration is survivable (the bug that 500ed every product page) =="
# A preview worker started without TOKEN_SIGNING_KEY must still serve product
# pages, with an untracked wa.me CTA rather than a 500.
NOKEY_PORT="${NOKEY_PORT:-5299}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BUILT_VARS="$ROOT/build/server/.dev.vars"
# `vite preview` reads build/server/.dev.vars (the build copies it there), so
# unsetting the env var alone would not remove the secret.
[[ -f "$BUILT_VARS" ]] && mv "$BUILT_VARS" "$BUILT_VARS.m5bak"
( cd "$ROOT" && env -u TOKEN_SIGNING_KEY npx vite preview --port "$NOKEY_PORT" --host 127.0.0.1 --strictPort --bypass-lock >/tmp/m5-nokey.log 2>&1 & echo $! > /tmp/m5-nokey.pid )
for _ in $(seq 1 60); do [[ "$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$NOKEY_PORT/healthz")" == "200" ]] && break; sleep 0.5; done
NOKEY_CODE=$(status "http://127.0.0.1:$NOKEY_PORT/product/$SLUG")
NOKEY_HTML=$(page "http://127.0.0.1:$NOKEY_PORT/product/$SLUG")
check "product page still 200 without the secret" "200" "$NOKEY_CODE"
contains "CTA degrades to direct wa.me" "$NOKEY_HTML" "https://wa.me/2348012345678"
absent  "no tracked link served"        "$NOKEY_HTML" "/go/whatsapp/"
check "healthz says degraded" "degraded" "$(curl -s "http://127.0.0.1:$NOKEY_PORT/healthz" | jqv "['status']")"
check "healthz flags tracking off" "false" "$(curl -s "http://127.0.0.1:$NOKEY_PORT/healthz" | python3 -c "import sys,json;print(str(json.load(sys.stdin)['checks']['whatsappTracking']).lower())")"
contains "the fallback is logged loudly" "$(tr -d '\0' < /tmp/m5-nokey.log)" "TOKEN_SIGNING_KEY must be set"
kill "$(cat /tmp/m5-nokey.pid)" 2>/dev/null; pkill -P "$(cat /tmp/m5-nokey.pid)" 2>/dev/null
sleep 1
[[ -f "$BUILT_VARS.m5bak" ]] && mv "$BUILT_VARS.m5bak" "$BUILT_VARS"
check "build/server/.dev.vars is gitignored" "0" "$(cd "$ROOT" && git check-ignore -q build/server/.dev.vars; echo $?)"

echo
echo "== cleanup =="
d1 "DELETE FROM audit_logs WHERE target IN ('$PID','$SID')" >/dev/null
d1 "DELETE FROM reports WHERE target_id IN ('$PID','$SID')" >/dev/null
# products_fts has an AFTER DELETE trigger; deleting from the virtual table by
# hand double-removes postings and corrupts the index (SQLITE_CORRUPT_VTAB).
d1 "DELETE FROM products WHERE id='$PID'" >/dev/null
d1 "DELETE FROM stores WHERE id='$SID'" >/dev/null
[[ -n "$MID" && "$MID" != "None" ]] && d1 "DELETE FROM merchants WHERE id='$MID'" >/dev/null
d1 "DELETE FROM user_sessions WHERE user_id IN (SELECT id FROM users WHERE email IN ('$EMAIL_VENDOR','$EMAIL_OTHER'))" >/dev/null
d1 "DELETE FROM magic_links WHERE email IN ('$EMAIL_VENDOR','$EMAIL_OTHER')" >/dev/null
d1 "DELETE FROM users WHERE email IN ('$EMAIL_VENDOR','$EMAIL_OTHER')" >/dev/null
check "product removed" "None" "$(d1v "SELECT id FROM products WHERE id='$PID'" "id")"
check "reports removed" "0" "$(d1v "SELECT COUNT(*) AS n FROM reports WHERE target_id='$PID'" "n")"
check "audit removed" "0" "$(d1v "SELECT COUNT(*) AS n FROM audit_logs WHERE target='$PID'" "n")"
rm -f "$JAR_VENDOR" "$JAR_SHOPPER" /tmp/m5-nokey.pid

echo
echo "======================================"
echo "smoke-m5: $pass passed, $fail failed"
echo "======================================"
[[ "$fail" -eq 0 ]]
