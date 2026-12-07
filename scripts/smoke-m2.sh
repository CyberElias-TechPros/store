#!/usr/bin/env bash
# M2 end-to-end smoke test against the local dev server (NOT part of CI).
# Usage: bash scripts/smoke-m2.sh
set -uo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/dev-magic-link.sh"
BASE="${BASE:-http://127.0.0.1:5173}"
JAR_A="$(mktemp)"; JAR_B="$(mktemp)"
EMAIL_A="smoke-m2-a+$(date +%s)@example.com"
EMAIL_B="smoke-m2-b+$(date +%s)@example.com"
# Product slugs are globally unique (/product/:slug), so name products per run.
RUN=$(date +%s%N)
PNAME="Smoke Leather Tote $RUN"
PSLUG_EXPECTED="smoke-leather-tote-$RUN"
pass=0; fail=0
check() { # check <label> <expected> <actual>
  if [[ "$2" == "$3" ]]; then echo "PASS  $1"; pass=$((pass+1));
  else echo "FAIL  $1 (expected '$2', got '$3')"; fail=$((fail+1)); fi
}
contains() { # contains <label> <haystack> <needle>
  if [[ "$2" == *"$3"* ]]; then echo "PASS  $1"; pass=$((pass+1));
  else echo "FAIL  $1 (missing '$3')"; fail=$((fail+1)); fi
}
jqv() { # jqv <path-expression>, e.g. "['data']['product']['slug']"
  python3 -c "
import sys, json
try:
    d = json.load(sys.stdin)
except Exception:
    print('None'); sys.exit(0)
try:
    v = eval('d' + sys.argv[1])
except Exception:
    print('None'); sys.exit(0)
if isinstance(v, bool):
    print('true' if v else 'false')
elif v is None:
    print('None')
else:
    print(v)
" "$1" 2>/dev/null; }

login() { # login <email> <jar>  — redeem devLink with browser confirmation
  local email="$1" jar="$2" body link
  body=$(curl -s -X POST "$BASE/api/v1/auth/magic-link" -H 'Content-Type: application/json' \
    -d "{\"email\":\"$email\"}")
  link=$(printf '%s' "$body" | jqv "['data']['devLink']")
  redeem_dev_magic_link "$BASE" "$link" -o /dev/null -c "$jar"
}
whoami() { curl -s -b "$1" "$BASE/api/v1/auth/me" | jqv "['data']['user']['id']"; }

echo "== login both users =="
login "$EMAIL_A" "$JAR_A"
login "$EMAIL_B" "$JAR_B"
check "A session established" "ok" "$(whoami "$JAR_A" | grep -q . && [[ "$(whoami "$JAR_A")" != "None" ]] && echo ok)"
check "B session established" "ok" "$(whoami "$JAR_B" | grep -q . && [[ "$(whoami "$JAR_B")" != "None" ]] && echo ok)"
check "/auth/me without cookie has no user" "None" "$(curl -s "$BASE/api/v1/auth/me" | jqv "['data']['user']['id']")"

echo "== store for A =="
CAT_ID=$(curl -s "$BASE/api/v1/categories" | jqv "['data']['categories'][0]['id']")
[[ -n "$CAT_ID" && "$CAT_ID" != "None" ]] && check "categories available" "ok" "ok" || check "categories available" "ok" "missing"

SLUG="smoke-m2-$(date +%s)"
STORE_ID=$(curl -s -b "$JAR_A" "$BASE/api/v1/stores/mine" | jqv "['data']['stores'][0]['id']")
if [[ -z "$STORE_ID" || "$STORE_ID" == "None" ]]; then
  STORE_ID=$(curl -s -X POST "$BASE/api/v1/stores" -b "$JAR_A" -H 'Content-Type: application/json' \
    -d "{\"businessName\":\"Smoke M2 Store\",\"slug\":\"$SLUG\",\"whatsappE164\":\"+2348012345678\",\"city\":\"Lagos\",\"categoryId\":\"$CAT_ID\"}" \
    | jqv "['data']['store']['id']")
fi
[[ -n "$STORE_ID" && "$STORE_ID" != "None" ]] && check "A has a store" "ok" "ok" || check "A has a store" "ok" "missing"
STORE_SLUG=$(curl -s -b "$JAR_A" "$BASE/api/v1/stores/mine" | jqv "['data']['stores'][0]['slug']")

echo "== product image upload (3 variants) =="
head -c 4096 /dev/urandom > /tmp/pix-thumb.webp
head -c 8192 /dev/urandom > /tmp/pix-medium.webp
head -c 16384 /dev/urandom > /tmp/pix-large.webp
UP=$(curl -s -X POST "$BASE/api/v1/media/product-images" -b "$JAR_A" \
  -F "thumb=@/tmp/pix-thumb.webp;type=image/webp" \
  -F "medium=@/tmp/pix-medium.webp;type=image/webp" \
  -F "large=@/tmp/pix-large.webp;type=image/webp")
BASE_KEY=$(printf '%s' "$UP" | jqv "['data']['baseKey']")
contains "upload returns products/ baseKey" "$BASE_KEY" "products/"
check "thumb variant served" "200" "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/media/$BASE_KEY-thumb.webp")"
check "medium variant served" "200" "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/media/$BASE_KEY-medium.webp")"
check "large variant served" "200" "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/media/$BASE_KEY-large.webp")"
check "variant content-type" "image/webp" "$(curl -s -o /dev/null -w '%{content_type}' "$BASE/media/$BASE_KEY-thumb.webp")"
check "upload requires auth" "401" "$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/api/v1/media/product-images" -F "thumb=@/tmp/pix-thumb.webp;type=image/webp")"
check "missing variant rejected" "400" "$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/api/v1/media/product-images" -b "$JAR_A" -F "thumb=@/tmp/pix-thumb.webp;type=image/webp")"

echo "== create product =="
CREATE=$(curl -s -X POST "$BASE/api/v1/products" -b "$JAR_A" -H 'Content-Type: application/json' \
  -d "{\"name\":\"$PNAME\",\"priceMinor\":3500000,\"categoryId\":\"$CAT_ID\",\"stockStatus\":\"in_stock\",\"status\":\"published\",\"images\":[\"$BASE_KEY\"]}")
PID=$(printf '%s' "$CREATE" | jqv "['data']['product']['id']")
PSLUG=$(printf '%s' "$CREATE" | jqv "['data']['product']['slug']")
check "product slug derived" "$PSLUG_EXPECTED" "$PSLUG"
[[ -n "$PID" && "$PID" != "None" ]] && check "product id returned" "ok" "ok" || check "product id returned" "ok" "missing"

echo "== duplicate product (slug dedupe + draft status) =="
DUP=$(curl -s -X POST "$BASE/api/v1/products/$PID/duplicate" -b "$JAR_A")
DID=$(printf '%s' "$DUP" | jqv "['data']['product']['id']")
DSLUG=$(printf '%s' "$DUP" | jqv "['data']['product']['slug']")
check "duplicate slug deduped" "$PSLUG_EXPECTED-2" "$DSLUG"
DUPROW=$(curl -s -b "$JAR_A" "$BASE/api/v1/products/$DID")
check "duplicate starts as draft" "draft" "$(printf '%s' "$DUPROW" | jqv "['data']['product']['status']")"
check "duplicate copies price" "3500000" "$(printf '%s' "$DUPROW" | jqv "['data']['product']['priceMinor']")"
check "duplicate copies category" "$CAT_ID" "$(printf '%s' "$DUPROW" | jqv "['data']['product']['categoryId']")"
check "duplicate copies image" "$BASE_KEY" "$(printf '%s' "$DUPROW" | jqv "['data']['product']['images'][0]")"

echo "== list / get =="
MINE=$(curl -s -b "$JAR_A" "$BASE/api/v1/products/mine")
contains "mine lists the product" "$MINE" "$PNAME"
check "GET product" "$PSLUG_EXPECTED" "$(curl -s -b "$JAR_A" "$BASE/api/v1/products/$PID" | jqv "['data']['product']['slug']")"

echo "== patch: stock toggle + unpublish/republish =="
check "toggle stock out" "true" "$(curl -s -X PATCH "$BASE/api/v1/products/$PID" -b "$JAR_A" -H 'Content-Type: application/json' -d '{"stockStatus":"out_of_stock"}' | jqv "['data']['updated']")"
check "stock now out_of_stock" "out_of_stock" "$(curl -s -b "$JAR_A" "$BASE/api/v1/products/$PID" | jqv "['data']['product']['stockStatus']")"
curl -s -o /dev/null -X PATCH "$BASE/api/v1/products/$PID" -b "$JAR_A" -H 'Content-Type: application/json' -d '{"stockStatus":"in_stock"}'
curl -s -o /dev/null -X PATCH "$BASE/api/v1/products/$PID" -b "$JAR_A" -H 'Content-Type: application/json' -d '{"status":"draft"}'
check "unpublished → draft" "draft" "$(curl -s -b "$JAR_A" "$BASE/api/v1/products/$PID" | jqv "['data']['product']['status']")"
curl -s -o /dev/null -X PATCH "$BASE/api/v1/products/$PID" -b "$JAR_A" -H 'Content-Type: application/json' -d '{"status":"published"}'
check "republished" "published" "$(curl -s -b "$JAR_A" "$BASE/api/v1/products/$PID" | jqv "['data']['product']['status']")"
check "price update persists" "4200000" "$(curl -s -X PATCH "$BASE/api/v1/products/$PID" -b "$JAR_A" -H 'Content-Type: application/json' -d '{"priceMinor":4200000}' >/dev/null; curl -s -b "$JAR_A" "$BASE/api/v1/products/$PID" | jqv "['data']['product']['priceMinor']")"
check "hidden status rejected" "400" "$(curl -s -o /dev/null -w '%{http_code}' -X PATCH "$BASE/api/v1/products/$PID" -b "$JAR_A" -H 'Content-Type: application/json' -d '{"status":"hidden"}')"
check "bad price rejected" "400" "$(curl -s -o /dev/null -w '%{http_code}' -X PATCH "$BASE/api/v1/products/$PID" -b "$JAR_A" -H 'Content-Type: application/json' -d '{"priceMinor":-5}')"
check "empty patch rejected" "400" "$(curl -s -o /dev/null -w '%{http_code}' -X PATCH "$BASE/api/v1/products/$PID" -b "$JAR_A" -H 'Content-Type: application/json' -d '{}')"
check "image replace clears row" "[]" "$(curl -s -X PATCH "$BASE/api/v1/products/$PID" -b "$JAR_A" -H 'Content-Type: application/json' -d '{"images":[]}' >/dev/null; curl -s -b "$JAR_A" "$BASE/api/v1/products/$PID" | jqv "['data']['product']['images']")"
curl -s -o /dev/null -X PATCH "$BASE/api/v1/products/$PID" -b "$JAR_A" -H 'Content-Type: application/json' -d "{\"images\":[\"$BASE_KEY\"]}"
contains "image re-added" "$(curl -s -b "$JAR_A" "$BASE/api/v1/products/$PID" | jqv "['data']['product']['images']")" "$BASE_KEY"

echo "== slug edge cases =="
EMOJI=$(curl -s -X POST "$BASE/api/v1/products" -b "$JAR_A" -H 'Content-Type: application/json' \
  -d '{"name":"🔥🔥","priceMinor":1000,"stockStatus":"in_stock","status":"published"}')
ESLUG=$(printf '%s' "$EMOJI" | jqv "['data']['product']['slug']")
[[ "$ESLUG" == product* ]] && check "emoji-only name falls back to 'product'" "ok" "ok" || check "emoji-only name falls back to 'product'" "product*" "$ESLUG"
EMOJI2=$(curl -s -X POST "$BASE/api/v1/products" -b "$JAR_A" -H 'Content-Type: application/json' \
  -d '{"name":"🔥🔥","priceMinor":1000,"stockStatus":"in_stock","status":"published"}')
ESLUG2=$(printf '%s' "$EMOJI2" | jqv "['data']['product']['slug']")
[[ "$ESLUG2" == product-* && "$ESLUG2" != "$ESLUG" ]] && check "second emoji-only name dedupes" "ok" "ok" || check "second emoji-only name dedupes" "product-N != $ESLUG" "$ESLUG2"
check "short name rejected" "400" "$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/api/v1/products" -b "$JAR_A" -H 'Content-Type: application/json' -d '{"name":"x","priceMinor":1000}')"

echo "== tenant isolation (B must not see A's product) =="
check "B GET A product → 404" "404" "$(curl -s -o /dev/null -w '%{http_code}' -b "$JAR_B" "$BASE/api/v1/products/$PID")"
check "B PATCH A product → 404" "404" "$(curl -s -o /dev/null -w '%{http_code}' -X PATCH "$BASE/api/v1/products/$PID" -b "$JAR_B" -H 'Content-Type: application/json' -d '{"priceMinor":1}')"
check "B duplicate A product → 404" "404" "$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/api/v1/products/$PID/duplicate" -b "$JAR_B")"
check "B mine is empty" "[]" "$(curl -s -b "$JAR_B" "$BASE/api/v1/products/mine" | jqv "['data']['products']")"
check "no-auth create → 401" "401" "$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/api/v1/products" -H 'Content-Type: application/json' -d '{"name":"x","priceMinor":100}')"
check "no-auth list → 401" "401" "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/api/v1/products/mine")"

echo "== store settings PATCH =="
check "settings patch ok" "true" "$(curl -s -X PATCH "$BASE/api/v1/stores/$STORE_ID" -b "$JAR_A" -H 'Content-Type: application/json' -d '{"city":"Abuja","description":"Handmade bags, Lagos & Abuja."}' | jqv "['data']['updated']")"
UPDATED=$(curl -s -b "$JAR_A" "$BASE/api/v1/stores/mine")
contains "city updated" "$UPDATED" "Abuja"
# description is not in the /stores/mine projection — verify through the settings page SSR
contains "description persisted" "$(curl -s -b "$JAR_A" "$BASE/dashboard/settings")" "Handmade bags"
check "bad whatsapp rejected" "400" "$(curl -s -o /dev/null -w '%{http_code}' -X PATCH "$BASE/api/v1/stores/$STORE_ID" -b "$JAR_A" -H 'Content-Type: application/json' -d '{"whatsappE164":"12345"}')"
check "B cannot patch A store" "404" "$(curl -s -o /dev/null -w '%{http_code}' -X PATCH "$BASE/api/v1/stores/$STORE_ID" -b "$JAR_B" -H 'Content-Type: application/json' -d '{"city":"Kano"}')"

echo "== dashboard SSR =="
PROD_PAGE=$(curl -s -b "$JAR_A" "$BASE/dashboard/products")
contains "products page SSR 200" "$(curl -s -o /dev/null -w '%{http_code}' -b "$JAR_A" "$BASE/dashboard/products")" "200"
contains "products page shows product name" "$PROD_PAGE" "$PNAME"
contains "products page shows price" "$PROD_PAGE" "42,000"
NEW_PAGE=$(curl -s -o /dev/null -w '%{http_code}' -b "$JAR_A" "$BASE/dashboard/products/new")
check "new product page SSR 200" "200" "$NEW_PAGE"
EDIT_PAGE=$(curl -s -b "$JAR_A" "$BASE/dashboard/products/$PID")
check "edit page SSR 200" "200" "$(curl -s -o /dev/null -w '%{http_code}' -b "$JAR_A" "$BASE/dashboard/products/$PID")"
contains "edit page prefilled" "$EDIT_PAGE" "$PNAME"
SETTINGS_PAGE=$(curl -s -b "$JAR_A" "$BASE/dashboard/settings")
check "settings page SSR 200" "200" "$(curl -s -o /dev/null -w '%{http_code}' -b "$JAR_A" "$BASE/dashboard/settings")"
contains "settings shows share link" "$SETTINGS_PAGE" "/store/"
contains "settings shows whatsapp" "$SETTINGS_PAGE" "2348012345678"
DASH=$(curl -s -b "$JAR_A" "$BASE/dashboard")
contains "overview counts products" "$DASH" "Products"
check "B edit page of A product → 404 page" "404" "$(curl -s -o /dev/null -w '%{http_code}' -b "$JAR_B" "$BASE/dashboard/products/$PID")"
check "no-auth products page → login" "302" "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/dashboard/products")"


echo
echo "== cleanup =="
# Every run used to leave its users, merchants and stores behind, so the local
# corpus grew a few rows per run and the search/bundle measurements quietly
# drifted. d1_purge_fixtures deletes in foreign-key order (merchants and
# audit_logs reference users WITHOUT cascade, so a plain user delete fails) and
# then proves the search index survived it.
source "$(dirname "$0")/lib/d1.sh"
PURGE_JSON=$(mktemp)
d1_purge_fixtures store-dev local "smoke-m2-%" "smoke-m2-%" "$PURGE_JSON"
purgev() { python3 -c "import json,sys; print(json.load(open(sys.argv[1])).get(sys.argv[2],-1))" "$PURGE_JSON" "$1"; }
check "this run's accounts are gone"   "0" "$(purgev fixture_users)"
check "no merchants left without an owner" "0" "$(purgev orphan_merchants)"
check "no stores left without a merchant"  "0" "$(purgev orphan_stores)"
rm -f "$PURGE_JSON"

echo
echo "==================== $pass passed, $fail failed ===================="
rm -f "$JAR_A" "$JAR_B" /tmp/pix-*.webp
[[ $fail -eq 0 ]]
