#!/usr/bin/env bash
# M6 launch bug bash: README's 15 critical end-to-end scenarios, in README's order.
#
#   scripts/launch-bash.sh            # dev :5173 for auth/API, production preview :5199 for rendering
#
# README §"Critical end-to-end test scenarios" lists 15 journeys. Two of them
# cannot be automated as written and are handled honestly rather than skipped:
#
#   13. Subscription entitlement enforcement — v1 has no billing at all. The
#       storefront says "Free during launch", so there is no entitlement to
#       enforce. This section asserts that nothing is paywalled and that no
#       route invents a 402, which is the real v1 behaviour, and records the
#       scenario as out of scope until a plan tier exists.
#   15. Backup restoration — delegated to scripts/restore-rehearsal.sh, which
#       restores into a scratch database and verifies it. Needs
#       BACKUP_PASSPHRASE; without it this section reports SKIP rather than
#       passing, because a check that cannot run is not a check that passed.
#
# Requires a running dev server (magic links expose devLink only outside
# production MODE) and a production preview, both on the shared local D1.
# Not part of CI: it mutates a database, and a CI job that mutates a database
# cannot be trusted to clean up after itself.
set -uo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/dev-magic-link.sh"
BASE="${BASE:-http://127.0.0.1:5199}"           # production build
AUTH_BASE="${AUTH_BASE:-http://127.0.0.1:5173}" # dev server
TS=$(date +%s%N)
EMAIL_A="m6-a-$TS@example.com"
EMAIL_B="m6-b-$TS@example.com"
EMAIL_C="m6-c-$TS@example.com"
EMAIL_ADMIN="m6-admin-$TS@example.com"
SLUG_A="m6-store-$TS"
SLUG_B="m6-b-$TS"
SLUG_C="m6-c-$TS"
P1_NAME="M6 Ankara Weekender $TS"
P2_NAME="M6 Counterfeit Watch $TS"
JAR_A="$(mktemp)"; JAR_B="$(mktemp)"; JAR_C="$(mktemp)"; JAR_ADMIN="$(mktemp)"; JAR_SHOPPER="$(mktemp)"
UA="Mozilla/5.0 (Linux; Android 12; SM-A135F) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36"
pass=0; fail=0; skip=0

check()    { if [[ "$2" == "$3" ]]; then echo "PASS  $1"; pass=$((pass+1)); else echo "FAIL  $1 (expected '$2', got '$3')"; fail=$((fail+1)); fi; }
contains() { if [[ "$2" == *"$3"* ]]; then echo "PASS  $1"; pass=$((pass+1)); else echo "FAIL  $1 (missing '$3')"; fail=$((fail+1)); fi; }
absent()   { if [[ "$2" != *"$3"* ]]; then echo "PASS  $1"; pass=$((pass+1)); else echo "FAIL  $1 (unexpectedly present: '$3')"; fail=$((fail+1)); fi; }
skipped()  { echo "SKIP  $1"; skip=$((skip+1)); }
note()     { echo "NOTE  $1"; }
jqv() { python3 -c "
import sys, json
try: d = json.load(sys.stdin)
except Exception: print('None'); sys.exit(0)
try: v = eval('d' + sys.argv[1])
except Exception: print('None'); sys.exit(0)
print(('true' if v else 'false') if isinstance(v, bool) else ('None' if v is None else v))
" "$1" 2>/dev/null; }
login() { local body link; body=$(curl -s -X POST "$AUTH_BASE/api/v1/auth/magic-link" -H 'Content-Type: application/json' -d "{\"email\":\"$1\"}"); link=$(printf '%s' "$body" | jqv "['data']['devLink']"); if [[ "$link" == "None" || -z "$link" ]]; then echo "  login failed for $1: $(printf '%s' "$body" | head -c 160)" >&2; return 1; fi; redeem_dev_magic_link "$AUTH_BASE" "$link" -o /dev/null -c "$2"; printf '%s' "$link"; }
status()   { curl -s -o /dev/null -w '%{http_code}' -A "$UA" "$1"; }
status_b() { curl -s -o /dev/null -w '%{http_code}' -A "$UA" -b "$2" "$1"; }
page()     { curl -s -A "$UA" "$1" | sed 's/<!-- -->//g'; }
page_b()   { curl -s -A "$UA" -b "$2" "$1" | sed 's/<!-- -->//g'; }
d1()  { npx wrangler d1 execute store-dev --local --json --command "$1" 2>/dev/null; }
d1v() { d1 "$1" | jqv "[0]['results'][0]['$2']"; }
api() { curl -s -A "$UA" -b "$1" -X "$3" "$AUTH_BASE$2" -H 'Content-Type: application/json' ${4:+-d "$4"}; }

echo "############################################################"
echo "# M6 launch bug bash — README's 15 critical scenarios"
echo "# run marker: $TS"
echo "############################################################"

echo
echo "== 1. New merchant registration =="
LINK_A=$(login "$EMAIL_A" "$JAR_A") || { echo "cannot continue without a session"; exit 1; }
check "a brand-new email address can request a link" "true" "$(curl -s -X POST "$AUTH_BASE/api/v1/auth/magic-link" -H 'Content-Type: application/json' -d "{\"email\":\"m6-reg-$TS@example.com\"}" | jqv "['data']['sent']")"
ME=$(curl -s -b "$JAR_A" "$AUTH_BASE/api/v1/auth/me")
check "the link created a session" "true" "$(printf '%s' "$ME" | jqv "['success']")"
check "a new account is a vendor, not an admin" "vendor" "$(printf '%s' "$ME" | jqv "['data']['user']['role']")"
check "registration alone creates no store" "0" "$(d1v "SELECT COUNT(*) AS n FROM merchants WHERE owner_user_id IN (SELECT id FROM users WHERE email='$EMAIL_A')" "n")"
check "registration writes exactly one user row" "1" "$(d1v "SELECT COUNT(*) AS n FROM users WHERE email='$EMAIL_A'" "n")"
UID_A=$(d1v "SELECT id AS v FROM users WHERE email='$EMAIL_A'" "v")
[[ -n "$UID_A" && "$UID_A" != "None" ]] && check "the user id came back" ok ok || check "the user id came back" ok "missing — later assertions would pass vacuously"
# /me answers 200 with `user: null` rather than 401, so a client can render
# "sign in" without treating an anonymous visitor as an error.
check "an unregistered visitor is not signed in" "None" "$(curl -s -b "$JAR_SHOPPER" "$AUTH_BASE/api/v1/auth/me" | jqv "['data']['user']")"

# The setup screen is the first thing a new vendor sees, so it is asserted here —
# after §3 creates the store there is nothing left to set up and the route
# redirects. The address it promises is derived from the brand module, never typed.
DOMAIN_ONB=$(grep -oE 'BRAND_DOMAIN = "[^"]+"' src/lib/brand.ts | sed 's/.*"\(.*\)".*/\1/')
ONBOARD=$(page_b "$BASE/dashboard/onboarding" "$JAR_A")
check "a vendor with no store is shown the setup screen" "200" "$(status_b "$BASE/dashboard/onboarding" "$JAR_A")"
contains "the setup screen states the one goal of the session" "$ONBOARD" "a live link you can put in your Status tonight"
contains "the setup screen says progress in words, not dots" "$ONBOARD" "Step 1 of 2"
contains "and shows the address they are about to own" "$ONBOARD" "$DOMAIN_ONB/store/"
contains "the preview is built by the storefront's own message function" "$ONBOARD" "I found"
contains "and the Status text they will post" "$ONBOARD" "shop my products on"

echo
echo "== 2. Merchant account verification =="
# The magic link IS the verification: possession of the inbox proves the address.
contains "the link carried a token" "$LINK_A" "token="
check "the link was consumed" "1" "$(d1v "SELECT COUNT(*) AS n FROM magic_links WHERE email='$EMAIL_A' AND consumed_at IS NOT NULL" "n")"
TOKEN_PLAIN=$(printf '%s' "$LINK_A" | sed 's/.*token=//')
absent "only the hash is stored, never the token" "$(d1 "SELECT token_hash AS h FROM magic_links WHERE email='$EMAIL_A' LIMIT 1")" "$TOKEN_PLAIN"
rm -f "$JAR_SHOPPER"; JAR_SHOPPER="$(mktemp)"
redeem_dev_magic_link "$AUTH_BASE" "$LINK_A" -o /dev/null -c "$JAR_SHOPPER"
check "replaying a consumed link does not sign anyone in" "None" \
  "$(curl -s -b "$JAR_SHOPPER" "$AUTH_BASE/api/v1/auth/me" | jqv "['data']['user']")"
check "a tampered token is refused" "303" "$(redeem_dev_magic_link "$AUTH_BASE" "${LINK_A}x" -o /dev/null -w '%{http_code}')"
check "the tampered token signed nobody in" "None" "$(curl -s -b "$JAR_SHOPPER" "$AUTH_BASE/api/v1/auth/me" | jqv "['data']['user']")"

echo
echo "== 3. Store creation =="
CAT_ID=$(curl -s "$AUTH_BASE/api/v1/categories" | jqv "['data']['categories'][0]['id']")
SID_A=$(api "$JAR_A" "/api/v1/stores" POST "{\"businessName\":\"M6 Store $TS\",\"slug\":\"$SLUG_A\",\"whatsappE164\":\"+2348012345678\",\"city\":\"Lagos\",\"categoryId\":\"$CAT_ID\",\"rulesAccepted\":true}" | jqv "['data']['store']['id']")
[[ -n "$SID_A" && "$SID_A" != "None" ]] && check "a vendor can create a store" ok ok || { check "a vendor can create a store" ok "no id returned"; echo "cannot continue"; exit 1; }
check "a new store is published, not stuck in draft" "published" "$(d1v "SELECT status AS v FROM stores WHERE id='$SID_A'" "v")"
check "a vendor who already has a store is sent to the dashboard" "302" "$(status_b "$BASE/dashboard/onboarding" "$JAR_A")"
check "the storefront is publicly reachable" "200" "$(status "$BASE/store/$SLUG_A")"
DUP=$(api "$JAR_A" "/api/v1/stores" POST "{\"businessName\":\"M6 Dupe $TS\",\"slug\":\"$SLUG_A\",\"whatsappE164\":\"+2348012345678\",\"city\":\"Lagos\",\"categoryId\":\"$CAT_ID\",\"rulesAccepted\":true}")
check "a taken slug is refused, not silently suffixed" "false" "$(printf '%s' "$DUP" | jqv "['success']")"
check "the refusal says the store already exists" "STORE_EXISTS" "$(printf '%s' "$DUP" | jqv "['error']['code']")"
note "one store per merchant in v1, and stores carry no category_id column at all —"
note "the API accepts categoryId on store creation and ignores it. Asserting a"
note "category error here would be asserting a column that does not exist."
login "$EMAIL_B" "$JAR_B" >/dev/null || exit 1
SID_B=$(api "$JAR_B" "/api/v1/stores" POST "{\"businessName\":\"M6 Rival $TS\",\"slug\":\"$SLUG_B\",\"whatsappE164\":\"+2348099998888\",\"city\":\"Abuja\",\"categoryId\":\"$CAT_ID\",\"rulesAccepted\":true}" | jqv "['data']['store']['id']")
[[ -n "$SID_B" && "$SID_B" != "None" ]] && check "a second vendor can create their own store" ok ok || check "a second vendor can create their own store" ok "no id returned"

echo
echo "== 4. Product publication =="
CREATE=$(api "$JAR_A" "/api/v1/products" POST "{\"name\":\"$P1_NAME\",\"priceMinor\":3500000,\"categoryId\":\"$CAT_ID\",\"stockStatus\":\"in_stock\",\"status\":\"published\",\"description\":\"Handwoven ankara weekender with leather trim. $TS\"}")
PID=$(printf '%s' "$CREATE" | jqv "['data']['product']['id']")
PSLUG=$(printf '%s' "$CREATE" | jqv "['data']['product']['slug']")
[[ -n "$PID" && "$PID" != "None" ]] && check "a vendor can publish a product" ok ok || { check "a vendor can publish a product" ok "$(printf '%s' "$CREATE" | head -c 160)"; exit 1; }
check "the product page is live" "200" "$(status "$BASE/product/$PSLUG")"
contains "the page shows the price" "$(page "$BASE/product/$PSLUG")" "35,000"
contains "the sitemap lists it" "$(page "$BASE/sitemap-products.xml")" "/product/$PSLUG"
contains "search finds it by name" "$(page "$BASE/search?q=m6+ankara+weekender")" "$P1_NAME"
contains "the store page lists it" "$(page "$BASE/store/$SLUG_A")" "$P1_NAME"
BADCAT=$(api "$JAR_A" "/api/v1/products" POST "{\"name\":\"M6 Bad Category $TS\",\"description\":\"A listing with a deliberately unknown category slug.\",\"priceMinor\":1000,\"categoryId\":\"not-a-real-category\",\"stockStatus\":\"in_stock\",\"status\":\"published\"}")
check "an unknown category is a 400, not a 500 (M5 fix)" "CATEGORY_NOT_FOUND" "$(printf '%s' "$BADCAT" | jqv "['error']['code']")"
DRAFT=$(api "$JAR_A" "/api/v1/products" POST "{\"name\":\"M6 Draft Note $TS\",\"priceMinor\":50000,\"categoryId\":\"$CAT_ID\",\"stockStatus\":\"in_stock\",\"status\":\"draft\"}")
DSLUG=$(printf '%s' "$DRAFT" | jqv "['data']['product']['slug']")
check "a draft is not publicly reachable" "404" "$(status "$BASE/product/$DSLUG")"
absent "a draft is not in the sitemap" "$(page "$BASE/sitemap-products.xml")" "$DSLUG"
PID2=$(api "$JAR_A" "/api/v1/products" POST "{\"name\":\"$P2_NAME\",\"description\":\"A watch listed so the moderation and appeal loop has something to act on.\",\"priceMinor\":900000,\"categoryId\":\"$CAT_ID\",\"stockStatus\":\"in_stock\",\"status\":\"published\"}" | jqv "['data']['product']['id']")
PSLUG2=$(d1v "SELECT slug AS v FROM products WHERE id='$PID2'" "v")
[[ -n "$PID2" && "$PID2" != "None" ]] && check "a second product published (used by scenario 11)" ok ok || check "a second product published (used by scenario 11)" ok "no id returned"

echo
echo "== 5. Product editing =="
api "$JAR_A" "/api/v1/products/$PID" PATCH '{"priceMinor":4200000}' >/dev/null
contains "an edited price is what buyers see" "$(page "$BASE/product/$PSLUG")" "42,000"
check "the API agrees with the page" "4200000" "$(api "$JAR_A" "/api/v1/products/$PID" GET | jqv "['data']['product']['priceMinor']")"
api "$JAR_A" "/api/v1/products/$PID" PATCH "{\"name\":\"M6 Renamed Weekender $TS\"}" >/dev/null
check "renaming keeps the URL a vendor already printed on packaging" "200" "$(status "$BASE/product/$PSLUG")"
check "the slug did not move on rename" "$PSLUG" "$(d1v "SELECT slug AS v FROM products WHERE id='$PID'" "v")"
contains "the new name is rendered" "$(page "$BASE/product/$PSLUG")" "M6 Renamed Weekender"
absent "the old name is gone" "$(page "$BASE/product/$PSLUG")" "$P1_NAME"
contains "search follows the rename" "$(page "$BASE/search?q=m6+renamed+weekender")" "M6 Renamed Weekender"

echo
echo "== 6. Product archiving =="
api "$JAR_A" "/api/v1/products/$PID" PATCH '{"status":"draft"}' >/dev/null
check "an archived product 404s publicly" "404" "$(status "$BASE/product/$PSLUG")"
absent "archiving removes it from the sitemap" "$(page "$BASE/sitemap-products.xml")" "/product/$PSLUG"
absent "archiving removes it from search" "$(page "$BASE/search?q=m6+renamed+weekender")" "M6 Renamed Weekender"
absent "archiving removes it from the storefront" "$(page "$BASE/store/$SLUG_A")" "M6 Renamed Weekender"
check "the owner can still see it in their own list" "200" "$(status_b "$BASE/dashboard/products/$PID" "$JAR_A")"
api "$JAR_A" "/api/v1/products/$PID" PATCH '{"status":"published"}' >/dev/null
check "republishing brings the same URL back" "200" "$(status "$BASE/product/$PSLUG")"
contains "and the sitemap again" "$(page "$BASE/sitemap-products.xml")" "/product/$PSLUG"

echo
echo "== 7. Unauthorized product modification =="
check "vendor B cannot read A's product through the API" "404" "$(curl -s -o /dev/null -w '%{http_code}' -b "$JAR_B" "$AUTH_BASE/api/v1/products/$PID")"
check "vendor B cannot edit A's product" "404" "$(curl -s -o /dev/null -w '%{http_code}' -b "$JAR_B" -X PATCH "$AUTH_BASE/api/v1/products/$PID" -H 'Content-Type: application/json' -d '{"priceMinor":1}')"
check "an anonymous caller cannot edit it either" "401" "$(curl -s -o /dev/null -w '%{http_code}' -X PATCH "$AUTH_BASE/api/v1/products/$PID" -H 'Content-Type: application/json' -d '{"priceMinor":1}')"
check "the price survived both attempts" "4200000" "$(d1v "SELECT price_minor AS v FROM products WHERE id='$PID'" "v")"
absent "B's product list does not contain A's product" "$(api "$JAR_B" "/api/v1/products/mine" GET)" "$PID"
check "B cannot open A's product in the dashboard" "404" "$(status_b "$BASE/dashboard/products/$PID" "$JAR_B")"
check "B cannot duplicate A's product into their own store" "404" "$(curl -s -o /dev/null -w '%{http_code}' -b "$JAR_B" -X POST "$AUTH_BASE/api/v1/products/$PID/duplicate")"
check "mass assignment cannot promote a vendor to admin" "vendor" "$(api "$JAR_A" "/api/v1/products/$PID" PATCH '{"role":"admin"}' >/dev/null; d1v "SELECT role AS v FROM users WHERE id='$UID_A'" "v")"

echo
echo "== 8. Customer product discovery =="
PROD_PAGE=$(page "$BASE/product/$PSLUG")
contains "search by a partial word finds it" "$(page "$BASE/search?q=weekender")" "M6 Renamed Weekender"
CAT_SLUG=$(curl -s "$AUTH_BASE/api/v1/categories" | jqv "['data']['categories'][0]['slug']")
contains "the category page lists it" "$(page "$BASE/category/$CAT_SLUG")" "M6 Renamed Weekender"
contains "the city page lists it" "$(page "$BASE/city/lagos")" "M6 Renamed Weekender"
contains "JSON-LD describes it as a Product" "$PROD_PAGE" '"@type":"Product"'
contains "JSON-LD carries the price" "$PROD_PAGE" "42000"
contains "the canonical tag points at the product URL" "$PROD_PAGE" "rel=\"canonical\" href=\"$BASE/product/$PSLUG\""
contains "Open Graph title is set" "$PROD_PAGE" 'property="og:title"'
absent "a product page is indexable" "$PROD_PAGE" "noindex"
contains "search results are not indexable" "$(page "$BASE/search?q=weekender")" "noindex"
check "an unknown product 404s rather than rendering empty" "404" "$(status "$BASE/product/m6-nope-$TS")"
check "an unknown city 404s" "404" "$(status "$BASE/city/m6-nowhere-$TS")"

echo
echo "== 9. WhatsApp enquiry initiation =="
WA_HREF=$(printf '%s' "$PROD_PAGE" | python3 -c "
import re, sys
m = re.search(r'href=\"(/go/whatsapp/[^\"]+)\"', sys.stdin.read())
print(m.group(1) if m else '')
")
[[ -n "$WA_HREF" ]] && check "the product page carries a tracked WhatsApp link" ok ok || check "the product page carries a tracked WhatsApp link" ok "no /go/whatsapp/ href found"
BEFORE=$(d1v "SELECT wa_clicks AS v FROM products WHERE id='$PID'" "v")
LOC=$(curl -s -o /dev/null -w '%{redirect_url}' -A "$UA" "$BASE$WA_HREF")
CODE=$(curl -s -o /dev/null -w '%{http_code}' -A "$UA" "$BASE$WA_HREF")
check "the tracked link redirects" "302" "$CODE"
contains "it goes to wa.me" "$LOC" "wa.me"
contains "with the vendor's number" "$LOC" "2348012345678"
contains "and a prefilled message naming the product" "$(python3 -c "import urllib.parse,sys; print(urllib.parse.unquote(sys.argv[1]))" "$LOC")" "M6 Renamed Weekender"
AFTER=$(d1v "SELECT wa_clicks AS v FROM products WHERE id='$PID'" "v")
check "the click was counted once" "$((BEFORE+1))" "$AFTER"
check "an enquiry row was written" "1" "$(d1v "SELECT COUNT(*) AS n FROM enquiries WHERE product_id='$PID'" "n")"
curl -s -o /dev/null -A "$UA" "$BASE$WA_HREF" >/dev/null
check "a replay still redirects (the buyer gets through)" "302" "$(curl -s -o /dev/null -w '%{http_code}' -A "$UA" "$BASE$WA_HREF")"
check "but a replay is not counted twice" "$((BEFORE+1))" "$(d1v "SELECT wa_clicks AS v FROM products WHERE id='$PID'" "v")"
FORGED=$(printf '%s' "$WA_HREF" | sed 's/\(.\)$//')x
check "a forged token 404s" "404" "$(status "$BASE$FORGED")"
check "a bot is not counted as a buyer" "$((BEFORE+1))" "$(curl -s -o /dev/null -A "curl/8.0" "$BASE$WA_HREF"; d1v "SELECT wa_clicks AS v FROM products WHERE id='$PID'" "v")"

echo
echo "== 10. Merchant dashboard analytics =="
DASH=$(page_b "$BASE/dashboard" "$JAR_A")
contains "the vendor dashboard names their product" "$DASH" "M6 Renamed Weekender"
contains "it shows product views" "$DASH" "Product views"
contains "it shows WhatsApp clicks" "$DASH" "WhatsApp clicks"
check "a vendor cannot run the nightly rollup (404, not 403 — the console is not discoverable)" "404" \
  "$(curl -s -o /dev/null -w '%{http_code}' -b "$JAR_A" -X POST "$BASE/api/v1/admin/analytics/rollup")"
check "an anonymous caller cannot run it either" "401" \
  "$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/api/v1/admin/analytics/rollup")"
login "$EMAIL_ADMIN" "$JAR_ADMIN" >/dev/null || exit 1
d1 "UPDATE users SET role='admin' WHERE email='$EMAIL_ADMIN';" >/dev/null
check "an admin can run the rollup" "true" "$(curl -s -b "$JAR_ADMIN" -X POST "$BASE/api/v1/admin/analytics/rollup" | jqv "['success']")"
check "the rollup attributed the click to a day" "1" \
  "$(d1v "SELECT COUNT(*) AS n FROM daily_stats WHERE product_id='$PID' AND wa_clicks > 0" "n")"
check "re-running attributes nothing twice (the cursor advanced)" "0" \
  "$(curl -s -b "$JAR_ADMIN" -X POST "$BASE/api/v1/admin/analytics/rollup" | jqv "['data']['products']")"
check "the audit console is admin-only" "404" "$(status_b "$BASE/dashboard/audit" "$JAR_A")"
check "and reachable for an admin" "200" "$(status_b "$BASE/dashboard/audit" "$JAR_ADMIN")"

echo
echo "== 11. Product moderation =="
REPORT_CODE=$(curl -s -o /dev/null -w '%{http_code}' -A "$UA" -X POST "$BASE/report/$PSLUG2" \
  --data-urlencode "reason=counterfeit" --data-urlencode "note=Says it is authentic but the price is a giveaway. $TS")
check "a shopper can report a listing without signing in" "302" "$REPORT_CODE"
check "the report was written" "1" "$(d1v "SELECT COUNT(*) AS n FROM reports WHERE target_id='$PID2' AND status='open'" "n")"
RID=$(d1v "SELECT id AS v FROM reports WHERE target_id='$PID2' ORDER BY created_at DESC LIMIT 1" "v")
QUEUE=$(page_b "$BASE/dashboard/reports" "$JAR_ADMIN")
contains "the admin queue shows the listing" "$QUEUE" "$P2_NAME"
contains "and the reason the shopper gave" "$QUEUE" "Looks counterfeit"
check "a vendor cannot see the admin queue" "404" "$(status_b "$BASE/dashboard/reports" "$JAR_A")"

# One screen carries evidence, precedent, decision and trail — asserted before the
# ruling, while every published outcome is still on offer. The price is derived
# from the row the gate itself created, so a formatting change cannot pass here.
SUPPORT_ADDR=$(grep -oE 'SUPPORT_EMAIL = "[^"]+"' src/lib/brand.ts | sed 's/.*"\(.*\)".*/\1/')
P2_MINOR=$(d1v "SELECT price_minor AS v FROM products WHERE id='$PID2'" "v")
P2_PRICE="₦$(awk -v m="${P2_MINOR:-0}" 'BEGIN{v=int(m/100); s=sprintf("%d", v); n=length(s); out=""; for(i=1;i<=n;i++){out=out substr(s,i,1); if(i<n && (n-i)%3==0) out=out ","} print out}')"
DETAIL=$(page_b "$BASE/dashboard/reports/$RID" "$JAR_ADMIN")
contains "the ruling screen quotes the shopper" "$DETAIL" "Says it is authentic"
contains "the ruling screen shows the listing as reported" "$DETAIL" "$P2_NAME"
contains "with the price a bait-pricing ruling needs" "$DETAIL" "$P2_PRICE"
contains "it states the precedent for this target" "$DETAIL" "reports lifetime"
contains "the decision offered is the one the rules publish" "$DETAIL" "Hide listing"
contains "and its consequence before the click" "$DETAIL" "Gone from its page, search, category, city, store page and sitemaps"
contains "a dismissal is offered as well" "$DETAIL" "no violation"
contains "the appeal route is the one the rules publish" "$DETAIL" "$SUPPORT_ADDR"
absent "the screen promises no email the backend does not send" "$DETAIL" "has been emailed"
HIDE=$(curl -s -o /dev/null -w '%{http_code}' -A "$UA" -b "$JAR_ADMIN" -X POST "$BASE/dashboard/reports?index" \
  --data-urlencode "reportId=$RID" --data-urlencode "targetId=$PID2" \
  --data-urlencode "targetType=product" --data-urlencode "intent=hide" \
  --data-urlencode "reasonText=Counterfeit listing confirmed. $TS")
check "hiding redirects" "302" "$HIDE"
check "products.status is hidden, never deleted" "hidden" "$(d1v "SELECT status AS v FROM products WHERE id='$PID2'" "v")"
check "the row still exists (moderation must not destroy evidence)" "1" "$(d1v "SELECT COUNT(*) AS n FROM products WHERE id='$PID2'" "n")"
check "the hidden product 404s publicly" "404" "$(status "$BASE/product/$PSLUG2")"
absent "search no longer finds it" "$(page "$BASE/search?q=m6+counterfeit+watch")" "$P2_NAME"
absent "the sitemap no longer lists it" "$(page "$BASE/sitemap-products.xml")" "/product/$PSLUG2"
check "the report was resolved" "resolved" "$(d1v "SELECT status AS v FROM reports WHERE id='$RID'" "v")"
contains "the audit log names the listing and the reason" "$(page_b "$BASE/dashboard/audit" "$JAR_ADMIN")" "$P2_NAME"
DETAIL2=$(page_b "$BASE/dashboard/reports/$RID" "$JAR_ADMIN")
contains "once hidden, the ruling screen offers the reversal" "$DETAIL2" "Publish again"
contains "and says the same address comes back" "$DETAIL2" "Restores the same web address"
contains "it warns that the public page 404s while hidden" "$DETAIL2" "It answers 404 right now"
AUDIT_HIDE=$(page_b "$BASE/dashboard/audit?action=product.hide" "$JAR_ADMIN")
contains "the audit console filters by action" "$AUDIT_HIDE" "Listing hidden"
contains "and the filtered view still names the listing" "$AUDIT_HIDE" "$P2_NAME"
absent "a suspension filter does not return a product action" "$(page_b "$BASE/dashboard/audit?action=store.suspend" "$JAR_ADMIN")" "$P2_NAME"
check "the vendor can still see their own hidden product" "200" "$(status_b "$BASE/dashboard/products/$PID2" "$JAR_A")"
curl -s -o /dev/null -A "$UA" -b "$JAR_ADMIN" -X POST "$BASE/dashboard/reports?index" \
  --data-urlencode "reportId=$RID" --data-urlencode "targetId=$PID2" \
  --data-urlencode "targetType=product" --data-urlencode "intent=publish" --data-urlencode "reasonText=Appeal upheld. $TS"
check "a hide is reversible" "200" "$(status "$BASE/product/$PSLUG2")"

# A store-level report: the scam that hurts worst is rarely one listing but a
# shop whose whole catalogue is bait, and the moderation backend has always
# accepted store targets. The door into it is public, unauthenticated, and shares
# the listing form's rate-limit bucket.
check "a shopper can report a whole store without signing in" "200" "$(status "$BASE/report/store/$SLUG_A")"
check "the store report is accepted" "302" \
  "$(curl -s -o /dev/null -w '%{http_code}' -A "$UA" -X POST "$BASE/report/store/$SLUG_A" --data-urlencode "reason=scam-or-fraud" --data-urlencode "note=Whole catalogue is bait. $TS")"
check "and lands as a store-targeted row" "store" \
  "$(d1v "SELECT target_type AS v FROM reports WHERE target_id='$SID_A' AND status='open' ORDER BY created_at DESC LIMIT 1" "v")"
d1 "DELETE FROM reports WHERE target_id='$SID_A' AND status='open'" >/dev/null
check "an unknown store cannot be reported" "404" "$(status "$BASE/report/store/no-such-shop-$TS")"
contains "the store page offers the door into moderation" "$(page "$BASE/store/$SLUG_A")" "Report this store"

echo
echo "== 12. Merchant suspension =="
# Enforcement is always taken *on a report*: the action 400s without a reportId,
# because a moderation decision with no complaint behind it is not auditable.
# So a shopper reports one of the store's listings, and the admin escalates that
# report into a store-wide suspension.
curl -s -o /dev/null -A "$UA" -X POST "$BASE/report/$PSLUG" --data-urlencode "reason=scam-or-fraud" --data-urlencode "note=Took payment, never shipped. $TS"
RID_STORE=$(d1v "SELECT id AS v FROM reports WHERE target_id='$PID' AND status='open' ORDER BY created_at DESC LIMIT 1" "v")
[[ -n "$RID_STORE" && "$RID_STORE" != "None" ]] && check "a store-wide suspension starts from a report" ok ok || check "a store-wide suspension starts from a report" ok "no open report found"
check "the action refuses enforcement with no report behind it" "400" "$(curl -s -o /dev/null -w '%{http_code}' -A "$UA" -b "$JAR_ADMIN" -X POST "$BASE/dashboard/reports?index" --data-urlencode "targetId=$SID_A" --data-urlencode "targetType=store" --data-urlencode "intent=suspend")"
SUSPEND=$(curl -s -o /dev/null -w '%{http_code}' -A "$UA" -b "$JAR_ADMIN" -X POST "$BASE/dashboard/reports?index" \
  --data-urlencode "reportId=$RID_STORE" \
  --data-urlencode "targetId=$SID_A" --data-urlencode "targetType=store" \
  --data-urlencode "intent=suspend" --data-urlencode "reasonText=Repeat counterfeit reports. $TS")
check "suspending a store redirects" "302" "$SUSPEND"
check "stores.status is suspended" "suspended" "$(d1v "SELECT status AS v FROM stores WHERE id='$SID_A'" "v")"
check "the storefront 404s" "404" "$(status "$BASE/store/$SLUG_A")"
check "and every product in it 404s with it" "404" "$(status "$BASE/product/$PSLUG")"
absent "search hides the whole store" "$(page "$BASE/search?q=weekender")" "M6 Renamed Weekender"
absent "the sitemap drops the store" "$(page "$BASE/sitemap-stores.xml")" "/store/$SLUG_A"
check "the suspended vendor can still sign in to see why" "200" "$(status_b "$BASE/dashboard" "$JAR_A")"
REINSTATE=$(curl -s -o /dev/null -w '%{http_code}' -A "$UA" -b "$JAR_ADMIN" -X POST "$BASE/dashboard/reports?index" \
  --data-urlencode "reportId=$RID_STORE" \
  --data-urlencode "targetId=$SID_A" --data-urlencode "targetType=store" \
  --data-urlencode "intent=reinstate" --data-urlencode "reasonText=Reinstated after review. $TS")
check "reinstating redirects" "302" "$REINSTATE"
check "a suspension is reversible" "200" "$(status "$BASE/store/$SLUG_A")"
check "and the products come back with it" "200" "$(status "$BASE/product/$PSLUG")"
check "the site itself stayed up through all of it" "200" "$(status "$BASE/healthz")"

echo
echo "== 13. Subscription entitlement enforcement =="
note "v1 has no billing: the storefront says 'Free during launch', so there is no"
note "entitlement to enforce. Asserting the honest v1 behaviour instead — nothing"
note "is paywalled, and no route invents a payment-required response."
check "a vendor can publish without any plan" "published" "$(d1v "SELECT status AS v FROM products WHERE id='$PID'" "v")"
EXTRA=$(api "$JAR_A" "/api/v1/products" POST "{\"name\":\"M6 Extra Product $TS\",\"description\":\"A second product, to show there is no per-vendor ceiling.\",\"priceMinor\":1000,\"categoryId\":\"$CAT_ID\",\"stockStatus\":\"in_stock\",\"status\":\"published\"}")
check "there is no product-count ceiling" "true" "$(printf '%s' "$EXTRA" | jqv "['success']")"
EXTRA_PID=$(printf '%s' "$EXTRA" | jqv "['data']['product']['id']")
check "no route answers 402 Payment Required" "0" "$(for u in / /login /search /store/$SLUG_A /product/$PSLUG /dashboard /api/v1/products/mine; do curl -s -o /dev/null -w '%{http_code}\n' -A "$UA" -b "$JAR_A" "$BASE$u"; done | grep -c '^402$')"
check "no subscription table exists to enforce" "0" "$(d1v "SELECT COUNT(*) AS n FROM sqlite_master WHERE name LIKE '%subscription%' OR name LIKE '%plan%' OR name LIKE '%invoice%'" "n")"
[[ -n "$EXTRA_PID" && "$EXTRA_PID" != "None" ]] && d1 "DELETE FROM products WHERE id='$EXTRA_PID'" >/dev/null
skipped "entitlement enforcement — out of scope until a paid tier exists (README: free during launch)"

echo
echo "== 14. Account deletion =="
login "$EMAIL_C" "$JAR_C" >/dev/null || exit 1
UID_C=$(d1v "SELECT id AS v FROM users WHERE email='$EMAIL_C'" "v")
[[ -n "$UID_C" && "$UID_C" != "None" ]] && check "vendor C has an account to delete" ok ok || check "vendor C has an account to delete" ok "no id returned"
SID_C=$(api "$JAR_C" "/api/v1/stores" POST "{\"businessName\":\"M6 Deleting $TS\",\"slug\":\"$SLUG_C\",\"whatsappE164\":\"+2348055551234\",\"city\":\"Lagos\",\"categoryId\":\"$CAT_ID\",\"rulesAccepted\":true}" | jqv "['data']['store']['id']")
PID_C=$(api "$JAR_C" "/api/v1/products" POST "{\"name\":\"M6 Doomed Product $TS\",\"description\":\"A product belonging to the account that gets deleted.\",\"priceMinor\":250000,\"categoryId\":\"$CAT_ID\",\"stockStatus\":\"in_stock\",\"status\":\"published\"}" | jqv "['data']['product']['id']")
PSLUG_C=$(d1v "SELECT slug AS v FROM products WHERE id='$PID_C'" "v")
check "the account to be deleted has a live storefront" "200" "$(status "$BASE/store/$SLUG_C")"
check "and a live product" "200" "$(status "$BASE/product/$PSLUG_C")"
SETTINGS_C=$(page_b "$BASE/dashboard/settings" "$JAR_C")
contains "the settings page offers deletion" "$SETTINGS_C" 'name="intent" value="delete-account"'
contains "and explains what deletion does and does not remove" "$SETTINGS_C" "cannot be undone"
WRONG=$(curl -s -o /dev/null -w '%{redirect_url}' -A "$UA" -b "$JAR_C" -X POST "$BASE/dashboard/settings" \
  --data-urlencode "intent=delete-account" --data-urlencode "confirm=not-the-slug")
contains "a mistyped confirmation is refused" "$WRONG" "error=confirm"
check "and nothing was deleted" "200" "$(status "$BASE/store/$SLUG_C")"
check "an unknown intent on the settings action 404s" "404" "$(curl -s -o /dev/null -w '%{http_code}' -A "$UA" -b "$JAR_C" -X POST "$BASE/dashboard/settings" --data-urlencode "intent=everything")"
ADMIN_DEL=$(curl -s -o /dev/null -w '%{redirect_url}' -A "$UA" -b "$JAR_ADMIN" -X POST "$BASE/dashboard/settings" \
  --data-urlencode "intent=delete-account" --data-urlencode "confirm=$SLUG_A")
contains "an admin cannot self-delete, and is told why" "$ADMIN_DEL" "error=admin"
check "the admin account still exists" "1" "$(d1v "SELECT COUNT(*) AS n FROM users WHERE email='$EMAIL_ADMIN'" "n")"
GONE=$(curl -s -o /dev/null -w '%{redirect_url}' -A "$UA" -b "$JAR_C" -X POST "$BASE/dashboard/settings" \
  --data-urlencode "intent=delete-account" --data-urlencode "confirm=$SLUG_C")
contains "confirming deletes the account and signs out" "$GONE" "deleted=1"
check "the storefront is gone" "404" "$(status "$BASE/store/$SLUG_C")"
check "the product is gone" "404" "$(status "$BASE/product/$PSLUG_C")"
absent "gone from the sitemap" "$(page "$BASE/sitemap-products.xml")" "$PSLUG_C"
absent "gone from search" "$(page "$BASE/search?q=m6+doomed")" "M6 Doomed Product"
check "the old session no longer authenticates" "None" "$(curl -s -b "$JAR_C" "$AUTH_BASE/api/v1/auth/me" | jqv "['data']['user']")"
check "the session row was revoked, not just the cookie" "0" "$(d1v "SELECT COUNT(*) AS n FROM user_sessions WHERE user_id='$UID_C'" "n")"
check "no store survives" "0" "$(d1v "SELECT COUNT(*) AS n FROM stores WHERE slug='$SLUG_C'" "n")"
check "no product survives" "0" "$(d1v "SELECT COUNT(*) AS n FROM products WHERE id='$PID_C'" "n")"
check "no merchant record survives" "0" "$(d1v "SELECT COUNT(*) AS n FROM merchants WHERE id IN (SELECT merchant_id FROM stores WHERE slug='$SLUG_C')" "n")"
check "the email address is erased" "0" "$(d1v "SELECT COUNT(*) AS n FROM users WHERE email='$EMAIL_C'" "n")"
check "the account row is anonymised, not dropped, so history keeps a valid actor" "deleted-$UID_C@deleted.invalid" \
  "$(d1v "SELECT email AS v FROM users WHERE id='$UID_C'" "v")"
check "the anonymised account is suspended and can never sign in again" "suspended" \
  "$(d1v "SELECT status AS v FROM users WHERE id='$UID_C'" "v")"
check "no live magic link survives for the old address" "0" "$(d1v "SELECT COUNT(*) AS n FROM magic_links WHERE email='$EMAIL_C' AND consumed_at IS NULL" "n")"
contains "the login page confirms the deletion" "$(page "$BASE/login?deleted=1")" "have been deleted"
AGAIN=$(login "$EMAIL_C" "$JAR_SHOPPER")
contains "the same address can register again from scratch" "$AGAIN" "token="
check "and gets a brand-new account, not the old one" "0" \
  "$(d1v "SELECT COUNT(*) AS n FROM users WHERE email='$EMAIL_C' AND id='$UID_C'" "n")"
check "the reborn account has no store" "0" "$(d1v "SELECT COUNT(*) AS n FROM merchants WHERE owner_user_id IN (SELECT id FROM users WHERE email='$EMAIL_C')" "n")"

echo
echo "== 15. Backup restoration =="
if [[ -z "${BACKUP_PASSPHRASE:-}" ]]; then
  skipped "restore rehearsal — set BACKUP_PASSPHRASE to run it (scripts/restore-rehearsal.sh)"
  note "Without a passphrase this section cannot prove anything, so it reports SKIP"
  note "rather than PASS: a check that did not run is not a check that passed."
else
  # Back up first: the rehearsal restores the NEWEST artifact and compares it
  # against the live schema, so rehearsing a backup taken before this script
  # mutated the database proves nothing about tonight's backup.
  bash scripts/backup.sh > /tmp/m6-backup.log 2>&1
  check "the nightly backup itself succeeds" "0" "$?"
  grep -E "^rows:|^backup written" /tmp/m6-backup.log | sed 's/^/      /'
  if bash scripts/restore-rehearsal.sh > /tmp/m6-rehearsal.log 2>&1; then
    check "the newest backup restores into a scratch DB and verifies" "0" "0"
    grep -E "total restore-to-verified|all .* tables match" /tmp/m6-rehearsal.log | sed 's/^/      /'
  else
    check "the newest backup restores into a scratch DB and verifies" "0" "1"
    tail -12 /tmp/m6-rehearsal.log | sed 's/^/      /'
  fi
fi

echo
echo "== 16. Launch content: policy pages =="
# Beyond README's fifteen: a marketplace that asks strangers to message each
# other cannot launch without published rules, and "the pages exist" is not the
# same claim as "the pages render, are reachable, are crawlable, and still say
# they are drafts until somebody signs them off".
for POLICY in $(grep -oE 'path: "/[a-z-]+"' src/modules/content/policy-index.ts | sed 's|path: "/||; s|"||g'); do
  BODY=$(page_b "$BASE/$POLICY" "$JAR_SHOPPER")
  check "/$POLICY is public and renders for an anonymous visitor" "200" "$(curl -s -o /dev/null -w '%{http_code}' -A "$UA" "$BASE/$POLICY")"
  contains "/$POLICY has exactly one h1" "$BODY" "<h1"
  # Assert the page matches its declared status rather than asserting "draft":
  # signing a page off is changing two fields in its document, and that must not
  # require editing this script. What has to hold either way is that the rendered
  # page and the source agree — an approved document rendering a draft banner (or
  # the reverse) is the defect worth catching.
  SRC_STATUS=$(grep -oE 'status: "(draft|approved)"' "src/modules/content/policies/$POLICY.ts" | head -1 | grep -oE 'draft|approved')
  check "/$POLICY declares a status in source" "ok" "$([[ "$SRC_STATUS" == "draft" || "$SRC_STATUS" == "approved" ]] && echo ok || echo "none")"
  if [[ "$SRC_STATUS" == "approved" ]]; then
    if [[ "$BODY" == *"Draft for review"* ]]; then
      check "/$POLICY is approved but still renders the draft banner" "no banner" "banner present"
    else
      check "/$POLICY renders no draft banner once approved" "no banner" "no banner"
    fi
    SRC_DATE=$(grep -oE 'effectiveDate: "[0-9]{4}-[0-9]{2}-[0-9]{2}"' "src/modules/content/policies/$POLICY.ts" | grep -oE '[0-9]{4}-[0-9]{2}-[0-9]{2}')
    contains "/$POLICY states its effective date" "$BODY" "Effective $SRC_DATE"
  else
    contains "/$POLICY says it is a draft until it is signed off" "$BODY" "Draft for review"
    if [[ "$BODY" == *"Effective 2"* ]]; then
      check "/$POLICY is a draft but claims an effective date" "no date" "date present"
    else
      check "/$POLICY claims no effective date while a draft" "no date" "no date"
    fi
  fi
  # An unresolved token prints {{brand}} to a customer. The unit test catches the
  # copy; this catches the render path, including the env override.
  if [[ "$BODY" == *"{{"* ]]; then check "/$POLICY has no unresolved template token" "none" "found"; else check "/$POLICY has no unresolved template token" "none" "none"; fi
  contains "/$POLICY is canonical and indexable" "$BODY" "rel=\"canonical\" href=\"$BASE/$POLICY\""
done
contains "the prohibited list covers counterfeits" "$(page_b "$BASE/prohibited-items" "$JAR_SHOPPER")" "Counterfeits"
contains "and weapons" "$(page_b "$BASE/prohibited-items" "$JAR_SHOPPER")" "Weapons"
contains "and names the regulator for restricted goods" "$(page_b "$BASE/prohibited-items" "$JAR_SHOPPER")" "NAFDAC"
contains "the privacy page states there are no passwords" "$(page_b "$BASE/privacy" "$JAR_SHOPPER")" "SHA-256"
contains "and names the single cookie it sets" "$(page_b "$BASE/privacy" "$JAR_SHOPPER")" "store_session"
contains "the terms say the marketplace is not a party to the sale" "$(page_b "$BASE/terms" "$JAR_SHOPPER")" "not a party to any sale"
contains "the merchant rules publish the enforcement ladder" "$(page_b "$BASE/merchant-rules" "$JAR_SHOPPER")" "Store suspended"
# The README's canonical seeded store: if this page stops rendering, the whole
# storefront has a problem far bigger than its footer links.
STORE_FOOTER=$(page_b "$BASE/store/mary-fashion" "$JAR_SHOPPER")
check "the seeded store page still renders" "200" "$(curl -s -o /dev/null -w '%{http_code}' -A "$UA" "$BASE/store/mary-fashion")"
for POLICY in $(grep -oE 'path: "/[a-z-]+"' src/modules/content/policy-index.ts | sed 's|path: "/||; s|"||g'); do
  contains "a storefront page links to /$POLICY" "$STORE_FOOTER" "href=\"/$POLICY\""
done
SITEMAP_PAGES=$(curl -s -A "$UA" "$BASE/sitemap-pages.xml")
for POLICY in $(grep -oE 'path: "/[a-z-]+"' src/modules/content/policy-index.ts | sed 's|path: "/||; s|"||g'); do
  contains "sitemap-pages.xml lists /$POLICY" "$SITEMAP_PAGES" "$BASE/$POLICY"
done
check "an unknown policy path still 404s" "404" "$(curl -s -o /dev/null -w '%{http_code}' -A "$UA" "$BASE/not-a-policy")"
note "Each page is compared against the status declared in its own document:"
note "flipping one to approved requires an effective date (validated in"
note "tests/unit/policy.test.ts) and is a launch sign-off act, not a code change —"
note "see docs/launch-checklist.md. Adding a page means adding it to"
note "policy-index.ts; the loops above and the sitemap then pick it up."

echo
echo "== 17. Operational visibility =="
# `/healthz` is public and deliberately vague (booleans only — which secret is
# missing is not the internet's business). `/api/v1/admin/health` is the private
# half: it names the problems and prints the command that fixes each one, so a
# `degraded` at 2am is actionable without shell access. Both are launch gates.
HEALTH=$(curl -s -A "$UA" "$BASE/healthz")
contains "the public health endpoint reports a status" "$HEALTH" '"status"'
contains "and never names a secret's value" "$HEALTH" '"database"'
if [[ "$HEALTH" == *"TOKEN_SIGNING_KEY"* ]]; then check "/healthz leaks no secret names" "none" "leaked"; else check "/healthz leaks no secret names" "none" "none"; fi
ADMIN_HEALTH=$(api "$JAR_ADMIN" "/api/v1/admin/health" GET)
contains "an admin sees the config problems" "$ADMIN_HEALTH" '"issues"'
contains "each with the command that fixes it" "$ADMIN_HEALTH" "wrangler"
contains "and how much moderation work is waiting" "$ADMIN_HEALTH" '"openReports"'
# Consistency, not a fixed value — the same discipline §16 applies to the policy
# statuses. Read the support address the source declares, then require the health
# endpoint and the rendered policy page to agree with it. A hardcoded expectation
# here would fail the moment the placeholder is replaced, which is the one change
# this check exists to encourage. (A deployment can override the default with the
# SUPPORT_EMAIL var; locally nothing sets it, so the source default governs.)
SUPPORT_SRC=$(grep -oE 'SUPPORT_EMAIL = "[^"]+"' src/lib/brand.ts | head -1 | sed 's/.*"\(.*\)"/\1/')
if [[ "$SUPPORT_SRC" =~ \@(store\.test|example\.(com|org)|.*\.invalid)$ ]]; then
  contains "the placeholder support address is reported before launch" "$ADMIN_HEALTH" "cannot receive mail"
else
  absent "a real support address is not reported as a config problem" "$ADMIN_HEALTH" "cannot receive mail"
  contains "and the policy pages publish that address" "$(page_b "$BASE/privacy" "$JAR_SHOPPER")" "$SUPPORT_SRC"
fi
check "a vendor cannot read admin health (404, not 403)" "404" "$(curl -s -o /dev/null -w '%{http_code}' -A "$UA" -b "$JAR_A" "$AUTH_BASE/api/v1/admin/health")"
check "an anonymous caller cannot either" "401" "$(curl -s -o /dev/null -w '%{http_code}' -A "$UA" "$AUTH_BASE/api/v1/admin/health")"
# A liveness probe should never be indexed. robots.txt repeats the Disallow line
# once per user-agent group (13 of them, so every named crawler is covered), so
# this asserts the line is present rather than pinning a count that would break
# the day a crawler is added — the count is not the contract.
check "robots.txt keeps /healthz out of the index" "yes" \
  "$(curl -s -A "$UA" "$BASE/robots.txt" | grep -q "Disallow: /healthz" && echo yes || echo no)"

echo
echo "== 18. Search & social head (SEO) =="
# React Router 8 renders ONLY the deepest matched route's meta array — a child
# that defines `meta` replaces its parents' instead of merging, and duplicate
# descriptors are emitted twice (no de-duplication). Both behaviours are silent:
# a forgotten `...siteMeta()` in a new route drops og:image/og:site_name from
# that page's shares without any error. This scenario pins the contract on the
# live server: shared tags on every document type, one og:image per page,
# breadcrumbs on the three entity types, and noindex on the utility pages.
HOME_H=$(page "$BASE/")
contains "homepage ships the shared social tags"        "$HOME_H" 'property="og:site_name"'
contains "homepage declares the large Twitter card"    "$HOME_H" 'content="summary_large_image"'
contains "homepage og:image is absolute (scrapers need it)" "$HOME_H" "content=\"$BASE/og-image.png\""
contains "homepage links the web manifest"             "$HOME_H" 'rel="manifest"'
# Navigation: a shopper (or crawler) on any deep page needs a way sideways.
# The footer browse columns are on every public page, the homepage lays the
# market out by section, the category page carries its own category rail, and
# entity pages pair a visible breadcrumb trail with their BreadcrumbList
# JSON-LD (Google asks for markup that mirrors what a person can see). The
# header deliberately carries no browse strip: it cost a third of a phone
# screen on every page for links the footer already had.
contains "homepage lays the market out by section"      "$HOME_H" 'aria-label="Browse the market"'
contains "homepage footer offers browse columns"       "$HOME_H" 'aria-label="Browse"'
contains "homepage links a favicon"                    "$HOME_H" 'rel="icon"'
check "the share card is served as image/png" "image/png" "$(curl -s -o /dev/null -w '%{content_type}' -A "$UA" "$BASE/og-image.png")"
check "the manifest is served as application/manifest+json" "application/manifest+json" "$(curl -s -o /dev/null -w '%{content_type}' -A "$UA" "$BASE/site.webmanifest")"
PROD_SLUG=$(page "$BASE/sitemap-products.xml" | grep -oE "/product/[a-z0-9-]+" | head -1 | sed 's|/product/||')
STORE_SLUG=$(page "$BASE/sitemap-stores.xml"  | grep -oE "/store/[a-z0-9-]+"  | head -1 | sed 's|/store/||')
CAT_SLUG=$(page "$BASE/sitemap-pages.xml"     | grep -oE "/category/[a-z0-9-]+" | head -1 | sed 's|/category/||')
if [[ -n "$PROD_SLUG" && -n "$STORE_SLUG" && -n "$CAT_SLUG" ]]; then
  PROD_H=$(page "$BASE/product/$PROD_SLUG")
  check "product page emits exactly one og:image (no dupes)" "1" "$(printf '%s' "$PROD_H" | grep -o 'property="og:image"' | wc -l | tr -d ' ')"
  contains "product page carries BreadcrumbList markup" "$PROD_H" "BreadcrumbList"
  contains "product page shows a visible breadcrumb trail" "$PROD_H" 'aria-label="Breadcrumb"'
  contains "category page shows a visible breadcrumb trail" "$(page "$BASE/category/$CAT_SLUG")" 'aria-label="Breadcrumb"'
  contains "store page shows a visible breadcrumb trail" "$(page "$BASE/store/$STORE_SLUG")" 'aria-label="Breadcrumb"'
  contains "category page offers the category rail" "$(page "$BASE/category/$CAT_SLUG")" 'aria-label="Browse categories"'
  # The type follows the listing's kind: Product, Product+Vehicle,
  # RealEstateListing, Service or JobPosting (src/modules/seo/listing-jsonld.ts).
  check "product page carries listing markup for its kind" "yes" "$(printf '%s' "$PROD_H" | grep -qE '"@type":("Product"|\["Product","Vehicle"\]|"RealEstateListing"|"Service"|"JobPosting")' && echo yes || echo no)"
  contains "store page carries BreadcrumbList markup"   "$(page "$BASE/store/$STORE_SLUG")" "BreadcrumbList"
  contains "category page carries BreadcrumbList markup" "$(page "$BASE/category/$CAT_SLUG")" "BreadcrumbList"
  contains "policy pages keep the shared social tags"   "$(page "$BASE/privacy")" 'property="og:site_name"'
else
  skipped "entity-page SEO checks (sitemap returned no slugs)"
fi
contains "login is noindex,nofollow"      "$(page "$BASE/login")" 'content="noindex,nofollow"'
# Unauthenticated /dashboard is a 302 to /login; a crawler follows redirects, so
# the document it can ever see is the login page's. -L mirrors that.
contains "the dashboard redirect lands on a noindex page" "$(curl -sL -A "$UA" "$BASE/dashboard" | sed 's/<!-- -->//g')" 'content="noindex,nofollow"'
# And the signed-in dashboard document itself: RR8 lets the child route's meta
# replace the layout's, so the child screens carry their own noindex.
contains "the signed-in dashboard is noindex,nofollow" "$(page_b "$BASE/dashboard" "$JAR_A")" 'content="noindex,nofollow"'
contains "search stays noindex,follow"    "$(page "$BASE/search?q=tote")" 'content="noindex,follow"'

echo "== 19. No isolated screens =="
# Every screen a person can land on must offer at least one way onward: a
# link home, a browse row, a back/cancel, or an empty-state action. These
# assertions pin the screens that once had none (sign-in had zero links; the
# dashboard brand and store chip were plain text) plus the dead-end states
# (404, zero-result search) and the authenticated wall.
contains "the sign-in screen offers a way home" "$(page "$BASE/login")" 'href="/"'
contains "the 404 screen offers a way home" "$(page "$BASE/no-such-page-$TS")" 'href="/"'
# With a query the active-filter chip exists, so the onward action is "Clear
# all filters"; the chip-less "Browse the marketplace" action only renders on
# an empty marketplace, which seeded data cannot produce — and even then the
# header brand link is a way home, so no state is isolated.
contains "a zero-result search offers a way onward" "$(page "$BASE/search?q=zzz-no-such-item-$TS")" "Clear all filters"
DASH_H=$(page_b "$BASE/dashboard" "$JAR_A")
contains "the dashboard brand links out to the marketplace" "$DASH_H" 'href="/"'
contains "the dashboard links to the merchant's public store" "$DASH_H" "View my store"
contains "the dashboard nav reaches the product manager" "$DASH_H" 'href="/dashboard/products"'

echo "== 20. Market OS design system =="
# The palette is written exactly twice on purpose: Tailwind's `@theme` block in
# app/app.css and the MUI constants in src/ui/theme.ts. A runtime bridge would
# cost more bundle than it saves, but duplication nobody checks is duplication
# that drifts — and a drifted token ships silently, because the storefront and
# the dashboard just stop being the same product.
#
# scripts/design-tokens.py reads the values out of those files and compares
# them. Nothing below hardcodes a hex value: the pairs are names, so repainting
# the whole brand is a two-file change and this section still tells the truth.
# The contrast assertions measure the pairs the system actually puts text on
# (WCAG 2.2 AA, 4.5:1) from the tokens themselves, never from typed numbers.
TOKENS="python3 $(dirname "$0")/design-tokens.py"
for pair in "--color-ink INK" "--color-ink-2 INK_2" "--color-ink-muted INK_MUTED" \
            "--color-paper PAPER" "--color-line LINE" "--color-green GREEN" \
            "--color-green-deep GREEN_DEEP" "--color-green-soft GREEN_SOFT" \
            "--color-clay-deep CLAY_DEEP" "--color-clay-soft CLAY_SOFT" \
            "--color-amber-note AMBER_NOTE" "--color-amber-soft AMBER_SOFT"; do
  $TOKENS pair $pair
done
# The dashboard's inverse rail has its own block, and its soft text colours are
# alpha values — composited over ink before they are measured, because the ratio
# of the painted colour is the only one a person can see.
$TOKENS pair --color-ink inkPanel.bg
$TOKENS pair --color-paper inkPanel.text
$TOKENS pair --color-wa inkPanel.chat
$TOKENS panel
$TOKENS theme-color
# Nobody pastes a hex into the MUI theme, and the two sticker colours stay out
# of it: MUI paints white on a palette `main`, and white on raw amber is 1.9:1.
$TOKENS stray
$TOKENS forbid --color-amber
$TOKENS forbid --color-clay
# …which is why the dashboard's saturated surfaces use the readable variants.
$TOKENS contrast --color-card --color-green      "white text on the primary button"
$TOKENS contrast --color-card --color-green-deep "white text on the primary hover"
$TOKENS contrast --color-card --color-clay-deep  "white text on an error surface"
$TOKENS contrast --color-card --color-amber-note "white text on a warning surface"
$TOKENS contrast --color-card --color-ink-2      "white text on an info surface"

# Text-on-surface pairs the design system promises. Each is a pair of token
# names, so this reads as the rule ("muted text on paper is AA") rather than as
# two numbers somebody typed in 2026.
$TOKENS contrast --color-ink           --color-paper      "ink on paper"
$TOKENS contrast --color-ink-2         --color-paper      "secondary text on paper"
$TOKENS contrast --color-ink-muted     --color-paper      "muted text on paper"
$TOKENS contrast --color-ink-muted     --color-card       "muted text on a card"
$TOKENS contrast --color-green         --color-paper      "brand green on paper"
$TOKENS contrast --color-green         --color-card       "brand green on a card"
$TOKENS contrast --color-wa-ink        --color-wa         "bubble label on chat green"
$TOKENS contrast --color-wa            --color-ink        "chat green on an ink panel"
$TOKENS contrast --color-amber-ink     --color-amber      "price sticker"
$TOKENS contrast --color-green         --color-green-soft "live pill"
$TOKENS contrast --color-amber-note    --color-amber-soft "warning pill"
$TOKENS contrast --color-clay-ink      --color-clay-soft  "report pill"
$TOKENS contrast --color-clay-deep     --color-paper      "clay text on paper"

# The build has to actually carry the tokens, or the source agreement above is
# about two files nobody serves.
BUILT_CSS=$(ls -1 build/client/assets/*.css 2>/dev/null | head -1)
if [[ -n "$BUILT_CSS" ]]; then
  $TOKENS css "$BUILT_CSS" --color-ink --color-ink-muted --color-paper --color-green \
    --color-green-soft --color-wa --color-wa-ink --color-amber --color-amber-ink \
    --color-clay-deep --color-clay-soft
else
  skipped "the built stylesheet carries the tokens (no build/client — run npm run build)"
fi

# The sweep reads every class string in the source, resolves both halves of a
# surface/text pair through `@theme` and measures it — including hover and focus
# states, which is where a 3.66:1 button hides behind a clean resting state.
# Disabled controls are exempt (WCAG 2.2 1.4.3) and alpha surfaces are measured
# separately below, so neither is quietly passed here.
$TOKENS sweep app src

# Alpha surfaces: the blend is the colour a person sees, so composite it over
# the surface it actually sits on and measure that.
$TOKENS over --color-wa 12 --color-wa --color-ink "the live-count badge on the ink hero"
$TOKENS over --color-amber 85 --color-amber-ink --color-paper "an amber CTA on hover"
$TOKENS over --color-green-soft 50 --color-ink-muted --color-paper "the comparison table's winning column"
$TOKENS over --color-green-soft 50 --color-green --color-paper "the tick in that column"

# The installed app's chrome is a static file no repaint ever opens by itself.
$TOKENS manifest public/site.webmanifest

# ── Rendered discipline ────────────────────────────────────────────────────
# `page` strips React's `<!-- -->` separators, which otherwise land *inside*
# class attributes and split every pattern below.
HOME_CLEAN=$(page "$BASE/")

# The reserved hue means one thing: this opens a chat. So every solid wa
# surface on the storefront is a bubble (rounded-br-sm is the tail) or a pill —
# and none of them carries ink text, because ink-on-wa is 14.23:1 of the wrong
# relationship (wa-ink is the pair, 6.34:1). There used to be a third exemption
# here for the wordmark tile, which wore the chat hue while it carried the
# WhatsApp glyph; the mark is now a shopping bag of our own drawing, so the
# exemption is retired and this check is absolute.
WA_CLASSES=$(printf '%s' "$HOME_CLEAN" | grep -oE 'class="[^"]*(^|[[:space:]"])bg-wa([[:space:]"])[^"]*"' || true)
if [[ -n "$WA_CLASSES" ]]; then
  check "no solid chat-green surface carries ink text" "0" \
    "$(printf '%s\n' "$WA_CLASSES" | grep -c 'text-ink"' || true)"
  check "every solid chat-green surface is a bubble, a pill or the brand tile" "0" \
    "$(printf '%s\n' "$WA_CLASSES" | grep -vc 'rounded-br-sm\|rounded-full' || true)"
else
  skipped "chat-green surfaces are bubbles (no solid bg-wa rendered on /)"
fi

# The exception is retired, not moved: the identity no longer borrows the chat
# hue, so any file reintroducing the marker class is a regression. Read the file
# list rather than naming one, so a stray use anywhere fails here.
BRANDMARK_FILES=$(grep -rl 'brandmark' app src --include='*.tsx' --include='*.ts' | sort | paste -sd, -)
check "the brand-tile exception is retired — the mark is ours now" "" "$BRANDMARK_FILES"
# And the wordmark itself: two screens draw it (header, sign-in) through one
# component, and neither may reach for the WhatsApp glyph — a third party's
# trademark that was our favicon for longer than it should have been.
check "the header wordmark does not render the WhatsApp glyph" "0" \
  "$(grep -c 'WhatsAppIcon' src/ui/components/SiteHeader.tsx || true)"
check "and neither does the sign-in page" "0" \
  "$(grep -c 'WhatsAppIcon' app/routes/login.tsx || true)"

# "You are here" is never "opens a chat": a current-page marker painted with the
# reserved hue would teach shoppers that the green means navigation.
CURRENT_WA=$(printf '%s' "$HOME_CLEAN" "$(page "$BASE/category/$CAT_SLUG")" \
  | grep -oE '<a[^>]*aria-current="page"[^>]*>' | grep -c 'bg-wa' || true)
check "no current-page marker is painted with the chat hue" "0" "$CURRENT_WA"

# Which product and which store? Not the sitemaps' first rows: this gate
# creates its own merchants and archives their products as it runs, so a slug
# picked early can point at an empty shelf by the time §20 asks. Everything here
# is derived from the seeded corpus by excluding this run's own timestamp.
SEEDED=$(page "$BASE/sitemap-products.xml" | grep -oE '/product/[a-z0-9-]+' | sed 's|/product/||' | grep -v -- "$TS" || true)
# `set -u` is on, so every name the tail of this section reads has to exist even
# when the branch that sets it did not run.
DESIGN_STORE=""; STORE_RENDER=""
DESIGN_SLUG=$(printf '%s\n' "$SEEDED" | head -1)
if [[ -n "$DESIGN_SLUG" ]]; then
  DESIGN_RENDER=$(page "$BASE/product/$DESIGN_SLUG")
  contains "a listing renders the price as a sticker" "$DESIGN_RENDER" "sticker tabular"
  contains "a listing keeps the tracked chat hand-off" "$DESIGN_RENDER" 'href="/go/whatsapp/'
  contains "a listing states the prefilled message" "$DESIGN_RENDER" "The chat opens with"

  DESIGN_STORE=$(printf '%s' "$DESIGN_RENDER" | grep -oE 'href="/store/[a-z0-9-]+"' | head -1 | sed 's|.*/store/||; s|"||')
  STORE_RENDER=$(page "$BASE/store/$DESIGN_STORE")
  # The bubble's verb follows the listing kind (src/modules/listings/kinds.ts):
  # goods "Chat to buy", vehicles "Chat to ask", property "Chat to enquire",
  # services "Chat to book", jobs "Chat to apply". Which store this section
  # lands on depends on sitemap order, so any of them is the pass.
  check "a seller's shelf ends in a chat bubble" "yes" "$(printf '%s' "$STORE_RENDER" | grep -qE 'Chat to (buy|ask|enquire|book|apply)' && echo yes || echo no)"
  contains "a seller's shelf carries the WhatsApp hand-off" "$STORE_RENDER" 'href="/go/whatsapp/'
  check "a seller's shelf shows the live inventory count" "yes" "$(printf '%s' "$STORE_RENDER" | grep -qE '[0-9][0-9,]* live items?' && echo yes || echo no)"

  # Sold-out stock is not removed from the shelf, it is re-pointed at a restock
  # question. Find a listing that is actually out of stock rather than naming
  # one: if the corpus has none, this is a SKIP — never a PASS.
  SOLD_OUT=""
  for slug in $SEEDED; do
    BODY=$(page "$BASE/product/$slug")
    if [[ "$BODY" == *"Out of stock"* ]]; then SOLD_OUT=$slug; break; fi
  done
  if [[ -n "$SOLD_OUT" ]]; then
    SOLD_STORE=$(page "$BASE/product/$SOLD_OUT" | grep -oE 'href="/store/[a-z0-9-]+"' | head -1 | sed 's|.*/store/||; s|"||')
    contains "sold-out stock stays on the shelf with a restock bubble" "$(page "$BASE/store/$SOLD_STORE")" "Ask about restock"
  else
    skipped "the restock bubble (no seeded listing is out of stock right now)"
  fi
else
  skipped "the listing and shelf language (the product sitemap is empty — is the corpus seeded?)"
fi

# The rail's count must equal the shelf it opens. Both sides come from ONE
# response, and the shelf's cap is read from the route source rather than typed
# here, so raising the cap is a change in one place.
SHELF_CAP=$(grep -oE 'limit: [0-9]+' "app/routes/category.\$slug.tsx" | head -1 | grep -oE '[0-9]+')
if [[ -n "$CAT_SLUG" && -n "$SHELF_CAP" ]]; then
  CAT_RENDER_FILE=$(mktemp)
  page "$BASE/category/$CAT_SLUG" > "$CAT_RENDER_FILE"
  $TOKENS rail "$CAT_RENDER_FILE" "$CAT_SLUG" "$SHELF_CAP"
  rm -f "$CAT_RENDER_FILE"
else
  skipped "the browse rail's counts match the shelves (no category slug or no shelf cap found)"
fi

# The rail's counts have to add up to the inventory the homepage advertises,
# and a seller's shelf has to hold what it says it holds. Both are read out of
# one response each, because this gate mutates the database as it runs and two
# fetches are two different databases. The shelf's cap comes from the route
# source, so raising it is a change in one place.
HOME_FILE=$(mktemp); printf '%s' "$HOME_CLEAN" > "$HOME_FILE"
$TOKENS rail-total "$HOME_FILE"
rm -f "$HOME_FILE"

STORE_CAP=$(grep -oE 'limit: [0-9]+' "app/routes/store.\$slug.tsx" | head -1 | grep -oE '[0-9]+')
if [[ -n "$DESIGN_STORE" && -n "$STORE_CAP" ]]; then
  STORE_FILE=$(mktemp); printf '%s' "$STORE_RENDER" > "$STORE_FILE"
  $TOKENS shelf "$STORE_FILE" "$STORE_CAP"
  rm -f "$STORE_FILE"
else
  skipped "the shelf's claimed count against the listings it renders"
fi

echo "== 21. The explanation page =="
# /how-it-works carries the platform's promises, so it is checked the way a
# policy page is: the claims come out of the source module and have to appear in
# the rendered HTML, one by one. Copy that drifts off the page is a promise the
# site stopped making, and nobody notices until a buyer quotes it back.
HIW_STATUS=$(status "$BASE/how-it-works")
check "the explanation page is reachable" "200" "$HIW_STATUS"
if [[ "$HIW_STATUS" == "200" ]]; then
  HIW_H=$(page "$BASE/how-it-works")
  check "the explanation page has exactly one h1" "1" "$(printf '%s' "$HIW_H" | grep -o '<h1' | wc -l | tr -d ' ')"
  contains "the explanation page shows a breadcrumb trail" "$HIW_H" 'aria-label="Breadcrumb"'
  contains "the explanation page carries BreadcrumbList markup" "$HIW_H" "BreadcrumbList"
  contains "the explanation page is indexable" "$HIW_H" 'content="index,follow"'
  absent "the explanation page is not hidden from crawlers" "$HIW_H" "noindex"
  contains "the explanation page is submitted in the pages sitemap" "$(page "$BASE/sitemap-pages.xml")" "/how-it-works"

  # The example sale is drawn from a real listing, so it names a real store
  # address. The domain is read from the brand module, not typed here.
  DOMAIN=$(grep -oE 'export const BRAND_DOMAIN = "[^"]+"' src/lib/brand.ts | sed 's/.*= "//; s/"$//')
  contains "the example sale names a real store address" "$HIW_H" "$DOMAIN/store/"
  contains "the example sale ends in a chat bubble" "$HIW_H" "Chat to buy"

  # The phone left the hero: one job per screen. Pin both halves, or it drifts
  # back in the next redesign and the hero competes with itself again.
  absent "the homepage hero no longer carries the phone demo" "$HOME_CLEAN" "The whole sale, in three bubbles"
  contains "the phone demo lives on the explanation page" "$HIW_H" "The whole sale, in three bubbles"
  contains "the homepage links the explanation page" "$HOME_CLEAN" 'href="/how-it-works"'

  # Every promise in the content module has to survive the render.
  PROMISES=$(sed -n '/WHAT_BIZZ_NEVER_DOES/,/^];/p' src/modules/content/platform.ts \
    | grep -oE 'title: "[^"]+"' | sed 's/title: "//; s/"$//')
  if [[ -n "$PROMISES" ]]; then
    while IFS= read -r claim; do
      [[ -n "$claim" ]] && contains "the explainer states its boundary: $claim" "$HIW_H" "$claim"
    done <<< "$PROMISES"
  else
    skipped "the explainer states its boundaries (no WHAT_BIZZ_NEVER_DOES copy found in the source)"
  fi

  QUESTIONS=$(sed -n '/PLATFORM_FAQ/,/^];/p' src/modules/content/platform.ts \
    | grep -oE 'question: "[^"]+"' | sed 's/question: "//; s/"$//')
  if [[ -n "$QUESTIONS" ]]; then
    FAQ_RENDERED=0
    while IFS= read -r question; do
      [[ -z "$question" ]] && continue
      if [[ "$HIW_H" == *"$question"* ]]; then FAQ_RENDERED=$((FAQ_RENDERED+1)); fi
    done <<< "$QUESTIONS"
    FAQ_TOTAL=$(printf '%s\n' "$QUESTIONS" | grep -c . || true)
    check "every FAQ question in the source module renders on the page" "$FAQ_TOTAL" "$FAQ_RENDERED"
  else
    skipped "the FAQ renders (no PLATFORM_FAQ copy found in the source)"
  fi

  # The reserved hue is policed on this page too: a navigating CTA painted chat
  # green here would undo the rule everywhere else.
  HIW_WA=$(printf '%s' "$HIW_H" | grep -oE 'class="[^"]*(^|[[:space:]"])bg-wa([[:space:]"])[^"]*"' || true)
  check "no solid chat-green surface on the explainer carries ink text" "0" \
    "$(printf '%s\n' "$HIW_WA" | grep -c 'text-ink"' || true)"
  check "every solid chat-green surface on the explainer is a bubble, a pill or the brand tile" "0" \
    "$(printf '%s\n' "$HIW_WA" | grep -vc 'rounded-br-sm\|rounded-full' || true)"

  # And it is not a dead end: the whole point is to send somebody onward.
  contains "the explanation page offers the sign-up" "$HIW_H" 'href="/login"'
  contains "the explanation page offers the market" "$HIW_H" 'href="/"'
  contains "the explanation page offers the privacy policy" "$HIW_H" 'href="/privacy"'
  contains "the explanation page names a human to write to" "$HIW_H" "mailto:"
else
  skipped "the explanation page's content (it returned $HIW_STATUS)"
fi

echo
echo "== 22. The brand is ours, and the money warnings travel =="
# The identity used to render a third party's trademark: the WhatsApp glyph was
# the header tile, the sign-in tile, the favicon and the manifest icon. The mark
# is now a shopping bag drawn by scripts/make-logo.py, the tile wears paper and
# brand green, and the chat hue may not appear in any brand raster. Separately:
# this platform hands buyers to strangers' chats and never touches the money, so
# the sentence that says so has to travel with every tap — under the button, on
# the store, on the explanation page, in the footer, and on a page of its own.
ASSETS=$(python3 scripts/design-tokens.py assets)
check "no brand asset paints the chat hue" "0" \
  "$(printf '%s' "$ASSETS" | grep -oE 'wa_pixels [0-9]+' | cut -d' ' -f2)"
check "every committed identity raster was scanned" \
  "$(ls public/*.png | grep -vc 'og-image.png')" \
  "$(printf '%s' "$ASSETS" | grep -oE 'files [0-9]+' | cut -d' ' -f2)"

# The warnings are read out of the module that owns them, exactly as §21 reads
# the platform's promises: copy that drifts off a page is a promise the site
# stopped making at the moment a buyer needed it.
safety_str() { grep -A1 "export const $1" src/modules/content/safety.ts | grep -oE '"[^"]+"' | head -1 | tr -d '"'; }
PAY_ROLE=$(safety_str PAYMENT_ROLE_LINE)
ADVANCE=$(safety_str ADVANCE_PAYMENT_WARNING)
NOT_PARTY=$(safety_str PLATFORM_NOT_A_PARTY)
TRADEMARK=$(safety_str TRADEMARK_NOTICE)

contains "the homepage footer states the platform is not a party to any sale" "$HOME_CLEAN" "$NOT_PARTY"
contains "and names the trademark the product borrows" "$HOME_CLEAN" "$TRADEMARK"

PROD_H=$(page "$BASE/product/$DESIGN_SLUG")
contains "the product page carries the payment role line" "$PROD_H" "$PAY_ROLE"
contains "and the advance-payment warning under the button" "$PROD_H" "$ADVANCE"

if [[ -n "$STORE_RENDER" ]]; then
  contains "the store page carries the payment role line" "$STORE_RENDER" "$PAY_ROLE"
  contains "and the advance-payment warning" "$STORE_RENDER" "$ADVANCE"
else
  skipped "the store payment notice (no store render captured in §20)"
fi

contains "the explanation page gives the money its own section" "$HIW_H" "The money stays between you and the seller"
contains "and carries the same warning as the buttons" "$HIW_H" "$ADVANCE"
contains "and points at the full guide" "$HIW_H" "/buyer-safety"

BS_STATUS=$(status "$BASE/buyer-safety")
check "the buying-safely page is reachable" "200" "$BS_STATUS"
if [[ "$BS_STATUS" == "200" ]]; then
  BS_H=$(page "$BASE/buyer-safety")
  check "the buying-safely page has exactly one h1" "1" \
    "$(printf '%s' "$BS_H" | grep -o '<h1' | wc -l | tr -d ' ')"
  contains "the buying-safely page is indexable" "$BS_H" 'content="index,follow"'
  contains "it repeats the advance-payment warning verbatim" "$BS_H" "$ADVANCE"
  contains "it states the trademark position" "$BS_H" "$TRADEMARK"
  absent "it promises no escrow and no refund the backend cannot give" "$BS_H" "we will refund"
else
  skipped "the buying-safely page assertions (the page did not render)"
fi
contains "the pages sitemap lists /buyer-safety" "$(page "$BASE/sitemap-pages.xml")" "/buyer-safety"
contains "and the footer offers it from every page" "$HOME_CLEAN" 'href="/buyer-safety"'

echo
echo "== 23. Assent before existence, terms before chat, appeals before email =="
# The merchant rules are a contract, not a notice: the onboarding checkbox is a
# courtesy, the schema is the law. Absent, false and stringly-true all fail.
NOASSENT=$(api "$JAR_B" "/api/v1/stores" POST "{\"businessName\":\"No Assent $TS\",\"slug\":\"no-assent-$TS\",\"whatsappE164\":\"+2348012340000\"}")
check "a store cannot be created without clicking the rules" "VALIDATION_ERROR" \
  "$(printf '%s' "$NOASSENT" | jqv "['error']['code']")"
contains "and the refusal names the missing assent" "$NOASSENT" "accept the merchant rules"
check "the assent landed on the store row" "1" \
  "$(d1v "SELECT COUNT(*) AS n FROM stores WHERE id='$SID_A' AND rules_accepted_at IS NOT NULL" "n")"

# The store's own trade terms, patched through the tenant-guarded API and read
# back on the public page — above the chat button, where they change decisions.
api "$JAR_A" "/api/v1/stores/$SID_A" PATCH "{\"deliveryTerms\":\"Same-day within Lagos by bike. $TS\",\"paymentTerms\":\"Cash on delivery inside Lagos.\"}" >/dev/null
STORE_TERMS=$(page "$BASE/store/$SLUG_A")
contains "the store page shows the merchant's delivery terms" "$STORE_TERMS" "Same-day within Lagos by bike."
contains "and the payment terms" "$STORE_TERMS" "Cash on delivery inside Lagos."
contains "under a heading a buyer can scan" "$STORE_TERMS" "How this store trades"

# The appeal loop: report, hide, appeal from the catalogue, decide in the queue.
curl -s -o /dev/null -A "$UA" -X POST "$BASE/report/$PSLUG2" \
  --data-urlencode "reason=scam-or-fraud" --data-urlencode "note=Appeal loop probe. $TS"
RID2=$(d1v "SELECT id AS v FROM reports WHERE target_id='$PID2' AND status='open' ORDER BY created_at DESC LIMIT 1" "v")
check "a fresh report opens the loop" "1" \
  "$(d1v "SELECT COUNT(*) AS n FROM reports WHERE id='$RID2'" "n")"
check "hiding for the appeal loop redirects" "302" \
  "$(curl -s -o /dev/null -w '%{http_code}' -A "$UA" -b "$JAR_ADMIN" -X POST "$BASE/dashboard/reports?index" \
     --data-urlencode "reportId=$RID2" --data-urlencode "targetId=$PID2" \
     --data-urlencode "targetType=product" --data-urlencode "intent=hide" \
     --data-urlencode "reasonText=Appeal-loop hiding. $TS")"
APPEAL=$(curl -s -o /dev/null -w '%{http_code}' -A "$UA" -b "$JAR_A" -X POST "$BASE/dashboard/products?index" \
  --data-urlencode "intent=appeal" --data-urlencode "productId=$PID2" \
  --data-urlencode "message=This listing is authentic stock with receipts; the report misread the brand label on the clasp. $TS")
check "the merchant can appeal from the catalogue" "302" "$APPEAL"
AID=$(d1v "SELECT id AS v FROM appeals WHERE target_id='$PID2' AND status='open' LIMIT 1" "v")
check "the appeal lands open" "open" "$(d1v "SELECT status AS v FROM appeals WHERE id='$AID'" "v")"
contains "the catalogue row says an appeal is open" "$(page_b "$BASE/dashboard/products" "$JAR_A")" "appeal open"
contains "the admin queue carries the listing's name" "$(page_b "$BASE/dashboard/appeals" "$JAR_ADMIN")" "$P2_NAME"
check "overturning redirects" "302" \
  "$(curl -s -o /dev/null -w '%{http_code}' -A "$UA" -b "$JAR_ADMIN" -X POST "$BASE/dashboard/appeals" \
     --data-urlencode "intent=overturn" --data-urlencode "appealId=$AID")"
check "and republishes in the same transaction" "published" \
  "$(d1v "SELECT status AS v FROM products WHERE id='$PID2'" "v")"
check "the appeal closes as overturned" "overturned" "$(d1v "SELECT status AS v FROM appeals WHERE id='$AID'" "v")"
check "the decision wrote the audit trail" "1" \
  "$(d1v "SELECT COUNT(*) AS n FROM audit_logs WHERE action='appeal.overturned' AND target='$PID2'" "n")"
LOC2=$(curl -s -o /dev/null -w '%{redirect_url}' -A "$UA" -b "$JAR_A" -X POST "$BASE/dashboard/products?index" \
  --data-urlencode "intent=appeal" --data-urlencode "productId=$PID2" \
  --data-urlencode "message=Nothing is enforced any more, so this appeal has nothing at all to stand on. $TS")
contains "a live listing cannot be appealed, and the refusal travels" "$LOC2" "nothing%20to%20appeal"

# The nightly dead-man: once the rollup has ever run, a missing yesterday is a
# dead cron, and the audit page says so instead of quietly ageing.
OLD_DAY=$(date -u -d '2 days ago' +%F)
# Reset first: §6 runs the rollup, so yesterday's row exists by now — and a
# present yesterday is exactly what would hide the dead-man banner.
d1 "DELETE FROM daily_stats" >/dev/null
d1 "INSERT INTO daily_stats (day, product_id, store_id, views, wa_clicks) VALUES ('$OLD_DAY','$PID2','$SID_A',1,1)" >/dev/null
contains "the audit page warns when the nightly row is missing" "$(page_b "$BASE/dashboard/audit" "$JAR_ADMIN")" "nightly analytics rollup has not written"
d1 "DELETE FROM daily_stats WHERE day='$OLD_DAY'" >/dev/null
absent "and goes quiet on a database the rollup never ran on" "$(page_b "$BASE/dashboard/audit" "$JAR_ADMIN")" "nightly analytics rollup has not written"

echo "== cleanup =="
# One shared helper, foreign-key order, and an FTS integrity check afterwards:
# see scripts/lib/d1.sh for why a plain DELETE FROM users fails and why nothing
# here deletes from products_fts by hand.
source "$(dirname "$0")/lib/d1.sh"
PURGE_JSON=$(mktemp)
d1_purge_fixtures store-dev local "m6-%" "m6-%" "$PURGE_JSON"
check "the fixture purge itself succeeded" "0" "$?"
# Scenario 14 renames the account it deletes to deleted-<id>@deleted.invalid, so
# the run marker no longer appears in that row and no pattern can match it. It
# cannot be matched by email either: `deleted-<uuid>@deleted.invalid` is 60
# characters and D1 rejects a LIKE pattern that long with "LIKE or GLOB pattern
# too complex" — the same limit that forced slugPrefixRange() in M5. Exact
# equality on the primary key has no such limit, and it is what the id is for.
d1 "DELETE FROM user_sessions WHERE user_id='$UID_C'" >/dev/null
d1 "DELETE FROM audit_logs WHERE actor_user_id='$UID_C'" >/dev/null
d1 "DELETE FROM merchants WHERE owner_user_id='$UID_C'" >/dev/null
d1 "DELETE FROM magic_links WHERE email='deleted-$UID_C@deleted.invalid'" >/dev/null
d1 "DELETE FROM users WHERE id='$UID_C'" >/dev/null
check "the anonymised account is gone too" "0" "$(d1v "SELECT COUNT(*) AS n FROM users WHERE id='$UID_C'" "n")"
purgev() { python3 -c "import json,sys; print(json.load(open(sys.argv[1])).get(sys.argv[2],-1))" "$PURGE_JSON" "$1"; }
check "this run's accounts are gone"       "0" "$(purgev fixture_users)"
check "no merchants left without an owner" "0" "$(purgev orphan_merchants)"
check "no stores left without a merchant"  "0" "$(purgev orphan_stores)"
rm -f /tmp/m6-backup.log
rm -f "$PURGE_JSON" "$JAR_A" "$JAR_B" "$JAR_C" "$JAR_ADMIN" "$JAR_SHOPPER" /tmp/m6-rehearsal.log
# Three goods stores from 002-storefront.sql plus the two market-section stores
# (vehicles/property and services/jobs) from 003-market-sections.sql.
check "the seeded corpus is untouched" "5" "$(d1v "SELECT COUNT(*) AS n FROM stores WHERE id LIKE '00000000-0000-4000-8000-%'" "n")"

echo
echo "======================================"
echo "launch-bash: $pass passed, $fail failed, $skip skipped"
echo "======================================"
[[ "$fail" -eq 0 ]]
