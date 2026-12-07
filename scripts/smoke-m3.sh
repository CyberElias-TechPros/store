#!/usr/bin/env bash
# M3 end-to-end smoke test: public storefront + tracked WhatsApp engine.
# Verifies the milestone AC: a stranger lands on a product page, taps
# WhatsApp, and the vendor's chat opens with name + price + URL prefilled;
# the click is counted and shows up in the vendor dashboard.
# Requires a running dev server. Not part of CI.
set -uo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/dev-magic-link.sh"
BASE="${BASE:-http://127.0.0.1:5173}"
JAR_A="$(mktemp)"; JAR_B="$(mktemp)"
TS=$(date +%s%N)
EMAIL_A="m3-a-$TS@example.com"; EMAIL_B="m3-b-$TS@example.com"
PHONE_A="2348012345678"
BROWSER_UA="Mozilla/5.0 (Linux; Android 12; SM-A135F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36"
pass=0; fail=0
check() { if [[ "$2" == "$3" ]]; then echo "PASS  $1"; pass=$((pass+1)); else echo "FAIL  $1 (expected '$2', got '$3')"; fail=$((fail+1)); fi; }
contains() { if [[ "$2" == *"$3"* ]]; then echo "PASS  $1"; pass=$((pass+1)); else echo "FAIL  $1 (missing '$3')"; fail=$((fail+1)); fi; }
absent() { if [[ "$2" != *"$3"* ]]; then echo "PASS  $1"; pass=$((pass+1)); else echo "FAIL  $1 (unexpectedly present: '$3')"; fail=$((fail+1)); fi; }
jqv() { python3 -c "
import sys, json
try: d = json.load(sys.stdin)
except Exception: print('None'); sys.exit(0)
try: v = eval('d' + sys.argv[1])
except Exception: print('None'); sys.exit(0)
print(('true' if v else 'false') if isinstance(v, bool) else ('None' if v is None else v))
" "$1" 2>/dev/null; }
login() { local body link; body=$(curl -s -X POST "$BASE/api/v1/auth/magic-link" -H 'Content-Type: application/json' -d "{\"email\":\"$1\"}"); link=$(printf '%s' "$body" | jqv "['data']['devLink']"); redeem_dev_magic_link "$BASE" "$link" -o /dev/null -c "$2"; }
counters() { curl -s -b "$JAR_A" "$BASE/api/v1/products/$PID" | jqv "['data']['product']['$1']"; }

echo "== setup: vendor A with a published product =="
login "$EMAIL_A" "$JAR_A"; login "$EMAIL_B" "$JAR_B"
CAT_ID=$(curl -s "$BASE/api/v1/categories" | jqv "['data']['categories'][0]['id']")
CAT_SLUG=$(curl -s "$BASE/api/v1/categories" | jqv "['data']['categories'][0]['slug']")
[[ "$CAT_ID" != "None" ]] && check "categories seeded" "ok" "ok" || check "categories seeded" "ok" "missing"

STORE_SLUG="m3-store-$TS"
STORE_ID=$(curl -s -X POST "$BASE/api/v1/stores" -b "$JAR_A" -H 'Content-Type: application/json' \
  -d "{\"businessName\":\"M3 Smoke Store\",\"slug\":\"$STORE_SLUG\",\"whatsappE164\":\"+$PHONE_A\",\"city\":\"Lagos\",\"categoryId\":\"$CAT_ID\"}" \
  | jqv "['data']['store']['id']")
[[ "$STORE_ID" != "None" ]] && check "store created" "ok" "ok" || check "store created" "ok" "missing"

STORE_BIO="Handmade bags in Lagos, delivered nationwide."
check "store bio saved" "true" "$(curl -s -X PATCH "$BASE/api/v1/stores/$STORE_ID" -b "$JAR_A" \
  -H 'Content-Type: application/json' -d "{\"description\":\"$STORE_BIO\"}" | jqv "['data']['updated']")"

head -c 2048 /dev/urandom > /tmp/m3-thumb.webp
head -c 60000 /dev/urandom > /tmp/m3-medium.webp
head -c 90000 /dev/urandom > /tmp/m3-large.webp
BASE_KEY=$(curl -s -X POST "$BASE/api/v1/media/product-images" -b "$JAR_A" \
  -F "thumb=@/tmp/m3-thumb.webp;type=image/webp" -F "medium=@/tmp/m3-medium.webp;type=image/webp" -F "large=@/tmp/m3-large.webp;type=image/webp" \
  | jqv "['data']['baseKey']")

PRODUCT_NAME="Ankara Tote $TS"
PID=$(curl -s -X POST "$BASE/api/v1/products" -b "$JAR_A" -H 'Content-Type: application/json' \
  -d "{\"name\":\"$PRODUCT_NAME\",\"priceMinor\":1850000,\"categoryId\":\"$CAT_ID\",\"stockStatus\":\"in_stock\",\"status\":\"published\",\"description\":\"Handmade in Lagos.\",\"images\":[\"$BASE_KEY\"]}" \
  | jqv "['data']['product']['id']")
PSLUG=$(curl -s -b "$JAR_A" "$BASE/api/v1/products/$PID" | jqv "['data']['product']['slug']")
[[ "$PID" != "None" ]] && check "product published ($PSLUG)" "ok" "ok" || check "product published" "ok" "missing"

echo "== public product page (SSR + SEO) =="
PDP=$(curl -s -A "$BROWSER_UA" -H "Sec-Fetch-Dest: document" "$BASE/product/$PSLUG")
check "PDP status 200" "200" "$(curl -s -o /dev/null -w '%{http_code}' -A "$BROWSER_UA" "$BASE/product/$PSLUG")"
contains "PDP shows product name" "$PDP" "$PRODUCT_NAME"
contains "PDP shows formatted price" "$PDP" "18,500"
contains "PDP shows Order on WhatsApp CTA" "$PDP" "Order on WhatsApp"
contains "PDP links the tracked redirect" "$PDP" "/go/whatsapp/"
contains "PDP shows stock state" "$PDP" "In stock"
contains "PDP renders medium variant (LCP)" "$PDP" "$BASE_KEY-medium.webp"
contains "PDP canonical tag" "$PDP" "rel=\"canonical\" href=\"$BASE/product/$PSLUG\""
contains "PDP og:title" "$PDP" "og:title"
contains "PDP og:image" "$PDP" "og:image"
contains "PDP twitter card" "$PDP" "twitter:card"
contains "PDP JSON-LD Product" "$PDP" "\"@type\":\"Product\""
contains "PDP JSON-LD price" "$PDP" "\"price\":\"18500.00\""
contains "PDP JSON-LD availability" "$PDP" "schema.org/InStock"
contains "PDP LCP preload hoisted" "$PDP" "rel=\"preload\" as=\"image\""
contains "PDP links its store" "$PDP" "/store/$STORE_SLUG"
contains "PDP links its category" "$PDP" "/category/$CAT_SLUG"

echo "== the AC: tap WhatsApp -> wa.me with prefilled text =="
WA_TOKEN=$(printf '%s' "$PDP" | python3 -c "
import sys, re
m = re.search(r'/go/whatsapp/([A-Za-z0-9._-]+)', sys.stdin.read())
print(m.group(1) if m else '')
")
[[ -n "$WA_TOKEN" ]] && check "token extracted from page" "ok" "ok" || check "token extracted from page" "ok" "missing"

CLICK=$(curl -s -o /dev/null -w '%{http_code}|%{redirect_url}' -A "$BROWSER_UA" \
  -H "Referer: https://web.whatsapp.com/" "$BASE/go/whatsapp/$WA_TOKEN")
check "click returns 302" "302" "${CLICK%%|*}"
LOCATION="${CLICK#*|}"
check "redirects to wa.me" "https://wa.me/$PHONE_A" "$(printf '%s' "$LOCATION" | cut -d'?' -f1)"
TEXT=$(printf '%s' "$LOCATION" | python3 -c "
import sys, urllib.parse
u = urllib.parse.urlparse(sys.stdin.read().strip())
print(urllib.parse.parse_qs(u.query).get('text', [''])[0])
")
contains "prefilled text has product name" "$TEXT" "$PRODUCT_NAME"
contains "prefilled text has price" "$TEXT" "₦18,500"
contains "prefilled text has product URL" "$TEXT" "$BASE/product/$PSLUG"
contains "prefilled text greets" "$TEXT" "Hello! I found this on"
contains "prefilled text asks availability" "$TEXT" "Is it still available?"

echo "== click is counted exactly once =="
check "wa_clicks = 1 after one click" "1" "$(counters waClicks)"
REPLAY=$(curl -s -o /dev/null -w '%{http_code}' -A "$BROWSER_UA" "$BASE/go/whatsapp/$WA_TOKEN")
check "replayed token still redirects" "302" "$REPLAY"
check "replay does not double-count" "1" "$(counters waClicks)"

PDP2=$(curl -s -A "$BROWSER_UA" "$BASE/product/$PSLUG")
TOKEN2=$(printf '%s' "$PDP2" | python3 -c "
import sys, re
m = re.search(r'/go/whatsapp/([A-Za-z0-9._-]+)', sys.stdin.read())
print(m.group(1) if m else '')
")
[[ "$TOKEN2" != "$WA_TOKEN" ]] && check "fresh render mints a new token" "ok" "ok" || check "fresh render mints a new token" "ok" "same token"
curl -s -o /dev/null -A "$BROWSER_UA" "$BASE/go/whatsapp/$TOKEN2"
check "second genuine click counts" "2" "$(counters waClicks)"

echo "== forged / stale tokens fail closed =="
check "garbage token -> 404 (not 500)" "404" "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/go/whatsapp/not-a-real-token")"
check "empty token -> 404" "404" "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/go/whatsapp/x")"
FORGED=$(printf '%s' "$WA_TOKEN" | python3 -c "
import sys
t = sys.stdin.read().strip()
head, _, sig = t.rpartition('.')
zeros = '0' * len(sig)
print(head + '.' + zeros)
")
check "tampered signature -> 404" "404" "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/go/whatsapp/$FORGED")"
# Flip the first hex digit so the id really changes (uuidv7 ids often start with 0).
SWAPPED=$(printf '%s' "$WA_TOKEN" | python3 -c "
import sys
t = sys.stdin.read().strip()
first = t[0]
replacement = '1' if first == '0' else '0'
print(replacement + t[1:])
")
[[ "$SWAPPED" != "$WA_TOKEN" ]] && check "token mutation is not a no-op" "ok" "ok" || check "token mutation is not a no-op" "ok" "identical"
check "tampered product id -> 404" "404" "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/go/whatsapp/$SWAPPED")"
check "forged token did not count" "2" "$(counters waClicks)"

echo "== view counting is bot- and prefetch-safe =="
VIEWS_BEFORE=$(counters viewCount)
curl -s -o /dev/null -A "$BROWSER_UA" -H "Sec-Fetch-Dest: document" "$BASE/product/$PSLUG"
VIEWS_AFTER_DOC=$(counters viewCount)
[[ "$VIEWS_AFTER_DOC" -gt "$VIEWS_BEFORE" ]] && check "document view counts" "ok" "ok" || check "document view counts" "ok" "no increment ($VIEWS_BEFORE -> $VIEWS_AFTER_DOC)"
curl -s -o /dev/null -A "Googlebot/2.1 (+http://www.google.com/bot.html)" -H "Sec-Fetch-Dest: document" "$BASE/product/$PSLUG"
curl -s -o /dev/null -A "WhatsApp/2.23.20" -H "Sec-Fetch-Dest: document" "$BASE/product/$PSLUG"
curl -s -o /dev/null -A "curl/8.4.0" "$BASE/product/$PSLUG"
check "crawlers/previews/clients do not count" "$VIEWS_AFTER_DOC" "$(counters viewCount)"
curl -s -o /dev/null -A "$BROWSER_UA" -H "Sec-Fetch-Dest: empty" "$BASE/product/$PSLUG"
check "router prefetch does not count" "$VIEWS_AFTER_DOC" "$(counters viewCount)"

echo "== bots are redirected but never counted as clicks =="
CLICKS_BEFORE=$(counters waClicks)
PDP3=$(curl -s -A "$BROWSER_UA" "$BASE/product/$PSLUG")
TOKEN3=$(printf '%s' "$PDP3" | python3 -c "
import sys, re
m = re.search(r'/go/whatsapp/([A-Za-z0-9._-]+)', sys.stdin.read())
print(m.group(1) if m else '')
")
check "googlebot still reaches wa.me" "302" "$(curl -s -o /dev/null -w '%{http_code}' -A 'Googlebot/2.1' "$BASE/go/whatsapp/$TOKEN3")"
check "googlebot click not counted" "$CLICKS_BEFORE" "$(counters waClicks)"

echo "== vendor dashboard surfaces the clicks (AC) =="
DASH=$(curl -s -b "$JAR_A" "$BASE/dashboard")
contains "dashboard shows click panel" "$DASH" "Latest WhatsApp clicks"
contains "dashboard names the product" "$DASH" "$PRODUCT_NAME"
contains "dashboard records referrer host" "$DASH" "web.whatsapp.com"
contains "dashboard shows real view count" "$DASH" "Product views"
contains "dashboard shows real click count" "$DASH" "WhatsApp clicks"
check "other vendor sees no clicks" "0" "$(curl -s -b "$JAR_B" "$BASE/dashboard" | grep -c 'Latest WhatsApp clicks')"

echo "== public storefront =="
STORE_PAGE=$(curl -s -A "$BROWSER_UA" "$BASE/store/$STORE_SLUG")
check "storefront 200" "200" "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/store/$STORE_SLUG")"
contains "storefront shows title" "$STORE_PAGE" "M3 Smoke Store"
contains "storefront shows city" "$STORE_PAGE" "Lagos"
contains "storefront shows bio" "$STORE_PAGE" "$STORE_BIO"
contains "storefront lists the product" "$STORE_PAGE" "$PRODUCT_NAME"
contains "storefront links the product" "$STORE_PAGE" "/product/$PSLUG"
contains "storefront has WhatsApp CTA" "$STORE_PAGE" "wa.me/$PHONE_A"
contains "storefront has share sheet" "$STORE_PAGE" "Share"
contains "storefront canonical" "$STORE_PAGE" "rel=\"canonical\" href=\"$BASE/store/$STORE_SLUG\""
contains "storefront JSON-LD Store" "$STORE_PAGE" "\"@type\":\"Store\""

echo "== homepage discovery =="
# Not called HOME: that variable is exported, so assigning the homepage HTML to
# it silently poisons every child process this script starts afterwards — npm
# resolves its cache and log directory against $HOME and dies with "Log files
# were not written due to an error writing to the directory: /repo/<!DOCTYPE
# html>…", which is what made the cleanup step below fail while every assertion
# above it passed.
HOME_PAGE=$(curl -s -A "$BROWSER_UA" "$BASE/")
check "homepage 200" "200" "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/")"
contains "homepage has search form" "$HOME_PAGE" "name=\"q\""
contains "homepage has city select" "$HOME_PAGE" "name=\"city\""
contains "homepage lists Lagos as a city" "$HOME_PAGE" ">Lagos<"
contains "homepage has category chips from DB" "$HOME_PAGE" "/category/$CAT_SLUG"
contains "homepage shows recent products" "$HOME_PAGE" "$PRODUCT_NAME"
contains "homepage canonical" "$HOME_PAGE" "rel=\"canonical\" href=\"$BASE/\""
absent "homepage is indexable" "$HOME_PAGE" "noindex"

SEARCH=$(curl -s -A "$BROWSER_UA" "$BASE/?q=Ankara+Tote")
contains "search finds the product" "$SEARCH" "$PRODUCT_NAME"
NOHIT=$(curl -s -A "$BROWSER_UA" "$BASE/?q=zzz-no-such-thing-$TS")
absent "failed search hides products" "$NOHIT" "$PRODUCT_NAME"
contains "failed search offers a way out" "$NOHIT" "No matches"
contains "filtered search is noindex" "$NOHIT" "noindex"
contains "city filter works" "$(curl -s -A "$BROWSER_UA" "$BASE/?city=Lagos")" "$PRODUCT_NAME"
absent "wrong city filter excludes it" "$(curl -s -A "$BROWSER_UA" "$BASE/?city=Kano")" "$PRODUCT_NAME"

echo "== category grid =="
CATPAGE=$(curl -s -A "$BROWSER_UA" "$BASE/category/$CAT_SLUG")
check "category page 200" "200" "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/category/$CAT_SLUG")"
contains "category lists the product" "$CATPAGE" "$PRODUCT_NAME"
contains "category canonical" "$CATPAGE" "rel=\"canonical\" href=\"$BASE/category/$CAT_SLUG\""
check "unknown category -> 404" "404" "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/category/not-a-category-$TS")"

echo "== unpublished work is never public =="
DRAFT_ID=$(curl -s -X POST "$BASE/api/v1/products" -b "$JAR_A" -H 'Content-Type: application/json' \
  -d "{\"name\":\"Secret Draft $TS\",\"priceMinor\":500,\"status\":\"draft\"}" | jqv "['data']['product']['id']")
DSLAG=$(curl -s -b "$JAR_A" "$BASE/api/v1/products/$DRAFT_ID" | jqv "['data']['product']['slug']")
check "draft product page -> 404" "404" "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/product/$DSLAG")"
check "unknown product -> 404" "404" "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/product/nope-$TS")"
curl -s -o /dev/null -X PATCH "$BASE/api/v1/products/$PID" -b "$JAR_A" -H 'Content-Type: application/json' -d '{"status":"draft"}'
check "unpublished product disappears" "404" "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/product/$PSLUG")"
check "its WhatsApp link dies too" "404" "$(curl -s -o /dev/null -w '%{http_code}' -A "$BROWSER_UA" "$BASE/go/whatsapp/$TOKEN2")"
curl -s -o /dev/null -X PATCH "$BASE/api/v1/products/$PID" -b "$JAR_A" -H 'Content-Type: application/json' -d '{"status":"published"}'
check "republished product is public again" "200" "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/product/$PSLUG")"

echo "== product slugs are globally unique (README /product/:slug) =="
B_STORE="m3-b-$TS"
B_CAT=$(curl -s -X POST "$BASE/api/v1/stores" -b "$JAR_B" -H 'Content-Type: application/json' \
  -d "{\"businessName\":\"M3 Rival Store\",\"slug\":\"$B_STORE\",\"whatsappE164\":\"+2348099998888\",\"city\":\"Abuja\",\"categoryId\":\"$CAT_ID\"}" | jqv "['data']['store']['id']")
[[ "$B_CAT" != "None" ]] && check "vendor B store created" "ok" "ok" || check "vendor B store created" "ok" "missing"
B_SLUG=$(curl -s -X POST "$BASE/api/v1/products" -b "$JAR_B" -H 'Content-Type: application/json' \
  -d "{\"name\":\"$PRODUCT_NAME\",\"priceMinor\":2000,\"status\":\"published\"}" | jqv "['data']['product']['slug']")
[[ "$B_SLUG" != "$PSLUG" ]] && check "same name in another store gets a distinct URL" "ok" "ok" || check "same name in another store gets a distinct URL" "ok" "collision: $B_SLUG"
check "second vendor's product is publicly reachable" "200" "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/product/$B_SLUG")"
contains "second vendor's page shows its own price" "$(curl -s -A "$BROWSER_UA" "$BASE/product/$B_SLUG")" "20"


echo
echo "== cleanup =="
# Every run used to leave its users, merchants and stores behind, so the local
# corpus grew a few rows per run and the search/bundle measurements quietly
# drifted. d1_purge_fixtures deletes in foreign-key order (merchants and
# audit_logs reference users WITHOUT cascade, so a plain user delete fails) and
# then proves the search index survived it.
source "$(dirname "$0")/lib/d1.sh"
PURGE_JSON=$(mktemp)
d1_purge_fixtures store-dev local "m3-%" "m3-%" "$PURGE_JSON"
purgev() { python3 -c "import json,sys; print(json.load(open(sys.argv[1])).get(sys.argv[2],-1))" "$PURGE_JSON" "$1"; }
check "this run's accounts are gone"   "0" "$(purgev fixture_users)"
check "no merchants left without an owner" "0" "$(purgev orphan_merchants)"
check "no stores left without a merchant"  "0" "$(purgev orphan_stores)"
rm -f "$PURGE_JSON"

echo
echo "==================== $pass passed, $fail failed ===================="
rm -f "$JAR_A" "$JAR_B" /tmp/m3-*.webp
[[ $fail -eq 0 ]]
