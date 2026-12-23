#!/usr/bin/env bash
# M5 security pass: the checklist the AC refers to ("no high/critical findings").
#
#   scripts/security-pass.sh                 # dev :5173 for auth/API, preview :5199 for rendering
#
# Covers, in order: response headers, secret leakage, IDOR / tenant isolation,
# privilege escalation, tracked-link forging, open redirects, input fuzzing on
# product fields, stored XSS, and the two rate limits. Every assertion states
# what a failure would mean, because a security script that only prints PASS is
# a security script nobody can audit.
#
# Requires a running dev server (magic-link devLink) and a production preview
# (headers/rendering), both on the shared local D1. Not part of CI.
set -uo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/dev-magic-link.sh"
BASE="${BASE:-http://127.0.0.1:5199}"          # production build
AUTH_BASE="${AUTH_BASE:-http://127.0.0.1:5173}" # dev server
JAR_A="$(mktemp)"; JAR_B="$(mktemp)"
TS=$(date +%s%N)
EMAIL_A="sec-a-$TS@example.com"; EMAIL_B="sec-b-$TS@example.com"
UA="Mozilla/5.0 (Linux; Android 12; SM-A135F) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36"
# IP-scoped limits only fire when the request carries a trustworthy client IP
# (`cf-connecting-ip`, which Cloudflare sets at the edge and overwrites). Locally
# nothing sets it, so the IP limits are skipped — deliberately, because otherwise
# every request on this machine shares one bucket and the harness throttles
# itself (see clientIp() in src/modules/security/rate-limit.ts). The sections
# below therefore present an explicit trusted IP so they still exercise the real
# code path. TEST-NET-3 is reserved for documentation, so these can never collide
# with a real client.
CLIENT_IP="203.0.113.$(( (TS % 150) + 50 ))"
IP_HDR=(-H "cf-connecting-ip: $CLIENT_IP")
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
login() { local body link; body=$(curl -s -X POST "$AUTH_BASE/api/v1/auth/magic-link" -H 'Content-Type: application/json' -d "{\"email\":\"$1\"}"); link=$(printf '%s' "$body" | jqv "['data']['devLink']"); if [[ "$link" == "None" || -z "$link" ]]; then echo "  login failed for $1: $(printf '%s' "$body" | head -c 140)" >&2; return 1; fi; redeem_dev_magic_link "$AUTH_BASE" "$link" -o /dev/null -c "$2"; }
status() { curl -s -o /dev/null -w '%{http_code}' -A "$UA" "$1"; }
status_b() { curl -s -o /dev/null -w '%{http_code}' -A "$UA" -b "$2" "$1"; }
hdrs()   { curl -s -D - -o /dev/null -A "$UA" "$1"; }
page()   { curl -s -A "$UA" "$1" | sed 's/<!-- -->//g'; }
d1()     { npx wrangler d1 execute store-dev --local --json --command "$1" 2>/dev/null; }
d1v()    { d1 "$1" | jqv "[0]['results'][0]['$2']"; }

# Fail with a clear message when a server is not up, rather than letting every
# assertion below fail on "connection refused" and blaming the application.
# This exact confusion cost a CI run: the gates job ran this script without
# starting either server, and the first symptom was "login A failed" with an
# empty body — which reads like an auth bug, not a missing server.
require_server() {
  local label="$1" url="$2"
  if ! curl -fsS -o /dev/null -m 5 "${url%/}/healthz" 2>/dev/null \
     && ! curl -fsS -o /dev/null -m 5 "$url" 2>/dev/null; then
    echo "FAIL  $label is not reachable at $url"
    echo "      Start it first: see the header of this script (dev :5173, preview :5199)."
    exit 1
  fi
}

require_server "production preview" "$BASE"
require_server "dev server" "$AUTH_BASE"

echo "== setup: two vendors, one store each =="
login "$EMAIL_A" "$JAR_A" || { echo "login A failed"; exit 1; }
login "$EMAIL_B" "$JAR_B" || { echo "login B failed"; exit 1; }
CAT_ID=$(curl -s "$AUTH_BASE/api/v1/categories" | jqv "['data']['categories'][0]['id']")
SID_A=$(curl -s -X POST "$AUTH_BASE/api/v1/stores" -b "$JAR_A" -H 'Content-Type: application/json' -d "{\"businessName\":\"Sec A Store\",\"slug\":\"sec-a-$TS\",\"whatsappE164\":\"+2348012345678\",\"city\":\"Lagos\",\"categoryId\":\"$CAT_ID\",\"rulesAccepted\":true}" | jqv "['data']['store']['id']")
SID_B=$(curl -s -X POST "$AUTH_BASE/api/v1/stores" -b "$JAR_B" -H 'Content-Type: application/json' -d "{\"businessName\":\"Sec B Store\",\"slug\":\"sec-b-$TS\",\"whatsappE164\":\"+2348099999999\",\"city\":\"Kano\",\"categoryId\":\"$CAT_ID\",\"rulesAccepted\":true}" | jqv "['data']['store']['id']")
# Clickwrap is an authorisation boundary, not a form nicety: an unauthenticated
# JSON client must not be able to mint a store without the assent field.
NOASSENT=$(curl -s -X POST "$AUTH_BASE/api/v1/stores" -b "$JAR_A" -H 'Content-Type: application/json' -d "{\"businessName\":\"No Assent\",\"slug\":\"no-assent-$TS\",\"whatsappE164\":\"+234801234000\"}")
check "store creation without clickwrap assent is refused" "VALIDATION_ERROR" "$(printf '%s' "$NOASSENT" | jqv "['error']['code']")"

# The description is not decoration: publishing above 40 characters is a hard
# gate (DESCRIPTION_REQUIRED), so a fixture that omits it gets no product back
# and every later check that needs a product id silently reads "None". It is
# spelled out in full rather than generated so a failure points here.
SEC_DESC="A plain widget used by the security pass to exercise product routes."
PID_A=$(curl -s -X POST "$AUTH_BASE/api/v1/products" -b "$JAR_A" -H 'Content-Type: application/json' -d "{\"name\":\"Sec A Widget $TS\",\"description\":\"$SEC_DESC\",\"priceMinor\":1000,\"categoryId\":\"$CAT_ID\",\"stockStatus\":\"in_stock\",\"status\":\"published\"}" | jqv "['data']['product']['id']")
SLUG_A=$(curl -s -b "$JAR_A" "$AUTH_BASE/api/v1/products/$PID_A" | jqv "['data']['product']['slug']")
[[ "$SID_A" != "None" && "$SID_B" != "None" && "$PID_A" != "None" ]] && check "fixtures created" ok ok || check "fixtures created" ok "A=$SID_A B=$SID_B P=$PID_A"

echo
echo "== 1. security headers on every kind of response =="
for target in "/" "/product/$SLUG_A" "/search?q=widget" "/healthz" "/api/v1/categories" "/robots.txt"; do
  H=$(hdrs "$BASE$target")
  contains "CSP on $target"                 "$H" "content-security-policy: default-src 'self'"
  contains "nosniff on $target"             "$H" "x-content-type-options: nosniff"
  contains "frame-ancestors 'none' on $target" "$H" "frame-ancestors 'none'"
done
H=$(hdrs "$BASE/")
contains "X-Frame-Options DENY"     "$H" "x-frame-options: DENY"
contains "referrer policy"          "$H" "referrer-policy: strict-origin-when-cross-origin"
contains "permissions policy"       "$H" "permissions-policy: camera=()"
contains "cross-origin opener"      "$H" "cross-origin-opener-policy: same-origin"
absent   "HSTS not sent over plain http" "$H" "strict-transport-security"
contains "object-src 'none'"        "$H" "object-src 'none'"
contains "base-uri 'self'"          "$H" "base-uri 'self'"

echo
echo "== 2. public HTML is not edge-cacheable (moderation must be instant) =="
absent "no s-maxage on a product page" "$(hdrs "$BASE/product/$SLUG_A")" "s-maxage"
MEDIA_KEY=$(d1v "SELECT r2_key FROM product_images LIMIT 1" "r2_key")
if [[ -n "$MEDIA_KEY" && "$MEDIA_KEY" != "None" && "$(status "$BASE/media/$MEDIA_KEY")" == "200" ]]; then
  contains "media is immutable-cached" "$(hdrs "$BASE/media/$MEDIA_KEY")" "max-age=31536000"
else
  # A miss must not be cached as if it were a hit.
  absent "a media 404 is not marked immutable" "$(hdrs "$BASE/media/does-not-exist-$TS.webp")" "max-age=31536000"
  echo "NOTE  no uploaded image in local R2 — asserted the miss path instead"
fi

echo
echo "== 3. secrets and internals are not reachable =="
for path in "/.dev.vars" "/build/server/.dev.vars" "/.git/config" "/wrangler.toml" "/.wrangler/state/v3/d1" "/node_modules/.package-lock.json"; do
  code=$(status "$BASE$path")
  [[ "$code" == "404" || "$code" == "403" ]] && check "$path not served ($code)" ok ok || check "$path not served" "404/403" "$code"
done
HEALTH=$(curl -s "$BASE/healthz")
absent "healthz does not print secret values" "$HEALTH" "local-preview-signing-key"
absent "healthz does not print the admin email" "$HEALTH" "admin@store.test"
# A 404 must not carry a stack trace or the framework's error page internals.
#
# This used to grep for the bare string "at ", on the theory that every stack
# frame starts with it. That is true, and useless: "at " is also inside ordinary
# English prose ("find that page", "look at this"), so the check failed on a
# designed 404 page that leaked nothing while still passing a page that leaked a
# frame written as "at\tat Object.fetch". A probe has to match the thing it
# claims to detect, so these are the shapes an actual leak takes: an indented
# frame, the V8/async frame prefixes, a server-side absolute path, and the names
# of the framework's own error plumbing.
#
# Not in the list: "ErrorResponse". Since the 404 page became a real page (the
# root `Layout` renders the error boundary inside the document shell, with
# scripts), react-router's hydration payload names the thrown Response as
# `["ErrorResponse", "Product not found", 404, "Not Found"]` — status, status
# text and our own sentence, which is exactly what the visible page says. A
# serialised *stack* would appear as a `"stack"` entry, so that is asserted
# instead, together with the router's default error screen text.
NOTFOUND=$(curl -s -A "$UA" "$BASE/product/definitely-not-here-$TS")
for signature in "    at " "at Object." "at async " "file:///" "node:internal" "getInternalRouterError" '"stack"' "Unexpected Application Error" "💿"; do
  absent "404 body has no stack trace ('$signature')" "$NOTFOUND" "$signature"
done
absent "404 body names no file paths" "$NOTFOUND" "/home/user"

echo
echo "== 4. IDOR: vendor A cannot touch vendor B's data =="
check "A reads own store list"   "200" "$(curl -s -o /dev/null -w '%{http_code}' -b "$JAR_A" "$AUTH_BASE/api/v1/stores/mine")"
check "A patches own store"      "200" "$(curl -s -o /dev/null -w '%{http_code}' -X PATCH -b "$JAR_A" -H 'Content-Type: application/json' -d '{"city":"Lagos"}' "$AUTH_BASE/api/v1/stores/$SID_A")"
check "A patches B's store → 404" "404" "$(curl -s -o /dev/null -w '%{http_code}' -X PATCH -b "$JAR_A" -H 'Content-Type: application/json' -d '{"businessName":"hijacked"}' "$AUTH_BASE/api/v1/stores/$SID_B")"
# Not an isolation check: this endpoint does not exist (only /mine, POST, PATCH).
# Asserted so nobody mistakes a router 404 for an ownership 404 later.
check "GET /stores/:id is not a route (404 for its own owner too)" "404" "$(curl -s -o /dev/null -w '%{http_code}' -b "$JAR_A" "$AUTH_BASE/api/v1/stores/$SID_A")"
PID_B=$(d1v "SELECT id FROM products WHERE store_id='$SID_B' LIMIT 1" "id")
check "A reads B's product by id → 404" "404" "$(curl -s -o /dev/null -w '%{http_code}' -b "$JAR_A" "$AUTH_BASE/api/v1/products/$PID_B")"
check "A patches B's product → 404" "404" "$(curl -s -o /dev/null -w '%{http_code}' -X PATCH -b "$JAR_A" -H 'Content-Type: application/json' -d '{"priceMinor":1}' "$AUTH_BASE/api/v1/products/$PID_B")"
check "A duplicates B's product → 404" "404" "$(curl -s -o /dev/null -w '%{http_code}' -X POST -b "$JAR_A" "$AUTH_BASE/api/v1/products/$PID_B/duplicate")"
check "anonymous reads B's product → 401" "401" "$(curl -s -o /dev/null -w '%{http_code}' "$AUTH_BASE/api/v1/products/$PID_B")"
check "B's store title unchanged" "Sec B Store" "$(d1v "SELECT title FROM stores WHERE id='$SID_B'" "title")"
# A's own list must never contain B's rows.
MINE=$(curl -s -b "$JAR_A" "$AUTH_BASE/api/v1/products/mine")
absent "A's product list excludes B's product" "$MINE" "$PID_B"
absent "A's store list excludes B's store" "$(curl -s -b "$JAR_A" "$AUTH_BASE/api/v1/stores/mine")" "$SID_B"

echo
echo "== 5. privilege escalation =="
check "vendor cannot run the admin rollup → 404" "404" "$(curl -s -o /dev/null -w '%{http_code}' -X POST -b "$JAR_A" "$AUTH_BASE/api/v1/admin/analytics/rollup")"
check "anonymous cannot run it → 401"            "401" "$(curl -s -o /dev/null -w '%{http_code}' -X POST "$AUTH_BASE/api/v1/admin/analytics/rollup")"
check "vendor cannot open the report queue → 404" "404" "$(status_b "$BASE/dashboard/reports" "$JAR_A")"
check "vendor cannot open the audit trail → 404"  "404" "$(status_b "$BASE/dashboard/audit" "$JAR_A")"
check "vendor cannot open a report detail → 404"  "404" "$(curl -s -o /dev/null -w '%{http_code}' -A "$UA" -b "$JAR_A" "$BASE/dashboard/reports/anything")"
check "vendor cannot POST enforcement → 404"      "404" "$(curl -s -o /dev/null -w '%{http_code}' -A "$UA" -b "$JAR_A" -X POST "$BASE/dashboard/reports?index" --data-urlencode "reportId=x" --data-urlencode "targetId=$PID_A" --data-urlencode "intent=hide")"
# Promoting yourself by writing role into an API body must not work.
curl -s -o /dev/null -X PATCH -b "$JAR_A" -H 'Content-Type: application/json' -d "{\"role\":\"admin\"}" "$AUTH_BASE/api/v1/stores/$SID_A"
check "mass-assigning role does not promote" "vendor" "$(d1v "SELECT role FROM users WHERE email='$EMAIL_A'" "role")"
# Every console page added in the admin build-out is its own entry point, and a
# page that forgets the gate is invisible until someone guesses the URL. Check
# them as a list so a new one that is missed is obvious.
for admin_page in console stores listings users review-moderation payments system; do
  check "vendor cannot open /dashboard/$admin_page → 404" "404" "$(status_b "$BASE/dashboard/$admin_page" "$JAR_A")"
done
# The console's own mutations must be refused for a vendor too, not just hidden:
# a form POST is the thing an attacker actually sends.
check "vendor cannot suspend a store via the console → 404" "404" \
  "$(curl -s -o /dev/null -w '%{http_code}' -A "$UA" -b "$JAR_A" -X POST "$BASE/dashboard/stores" --data-urlencode "storeId=$SID_A" --data-urlencode "intent=suspend")"
check "vendor cannot promote themselves via the console → 404" "404" \
  "$(curl -s -o /dev/null -w '%{http_code}' -A "$UA" -b "$JAR_A" -X POST "$BASE/dashboard/users" --data-urlencode "userId=$(d1v "SELECT id FROM users WHERE email='$EMAIL_A'" "id")" --data-urlencode "intent=promote")"
# And the promotion above must not have happened.
check "console POST did not promote the vendor" "vendor" "$(d1v "SELECT role FROM users WHERE email='$EMAIL_A'" "role")"
# The account is still usable: a refused console action must not suspend anyone.
check "refused console POST left the account active" "active" "$(d1v "SELECT status FROM users WHERE email='$EMAIL_A'" "status")"
curl -s -o /dev/null -X PATCH -b "$JAR_A" -H 'Content-Type: application/json' -d "{\"viewCount\":999999,\"waClicks\":999999,\"status\":\"published\"}" "$AUTH_BASE/api/v1/products/$PID_A"
# Not 0: this script views the product page while testing headers and links, so
# the honest assertion is that a client cannot *set* the counter.
check "mass-assigning viewCount is ignored" "true" "$(python3 -c "print('true' if int('$(d1v "SELECT view_count FROM products WHERE id='$PID_A'" "view_count")') < 100 else 'false')")"

echo
echo "== 6. tracked WhatsApp links cannot be forged, and cannot redirect elsewhere =="
PDP=$(page "$BASE/product/$SLUG_A")
TOKEN=$(printf '%s' "$PDP" | grep -oE '/go/whatsapp/[A-Za-z0-9._-]+' | head -1 | sed 's|/go/whatsapp/||')
[[ -n "$TOKEN" ]] && check "product page mints a tracked link" ok ok || check "product page mints a tracked link" ok missing
# What the browser adds on the click: one value per visit (src/ui/page-visit.tsx).
VISIT="security-pass-visit"
LOC=$(curl -s -o /dev/null -w '%{redirect_url}' -A "$UA" "$BASE/go/whatsapp/$TOKEN?n=$VISIT")
contains "valid token redirects to wa.me" "$LOC" "https://wa.me/"
PROD_ID=$(echo "$TOKEN" | cut -d. -f1); NONCE=$(echo "$TOKEN" | cut -d. -f2); SIG=$(echo "$TOKEN" | cut -d. -f3)
# Flip one hex digit of the signature to a value it does not already have. The
# previous `sed 's/./0/2'` wrote a 0 over the second digit, which one time in
# sixteen *was* a 0 — the "tampered" token was the real one, it redirected, and
# the gate failed on a coin toss.
[[ "${SIG:1:1}" == "0" ]] && TAMPERED_SIG="${SIG:0:1}1${SIG:2}" || TAMPERED_SIG="${SIG:0:1}0${SIG:2}"
check "tampered signature → 404"   "404" "$(status "$BASE/go/whatsapp/$PROD_ID.$NONCE.$TAMPERED_SIG")"
check "another product's id → 404" "404" "$(status "$BASE/go/whatsapp/00000000-0000-0000-0000-000000000000.$NONCE.$SIG")"
check "truncated token → 404"      "404" "$(status "$BASE/go/whatsapp/$PROD_ID.$NONCE")"
check "empty token → 404"          "404" "$(status "$BASE/go/whatsapp/")"
check "path traversal → 404"       "404" "$(status "$BASE/go/whatsapp/..%2f..%2fdashboard")"
# Replay must still work for the buyer (a shared link is normal) but count once.
BEFORE=$(d1v "SELECT COUNT(*) AS n FROM enquiries WHERE product_id='$PROD_ID'" "n")
curl -s -o /dev/null -A "$UA" "$BASE/go/whatsapp/$TOKEN?n=$VISIT"
curl -s -o /dev/null -A "$UA" "$BASE/go/whatsapp/$TOKEN?n=$VISIT"
check "replay does not duplicate the enquiry row" "$BEFORE" "$(d1v "SELECT COUNT(*) AS n FROM enquiries WHERE product_id='$PROD_ID'" "n")"

echo
echo "== 7. input fuzzing on product fields (nothing may 500) =="
mkproduct_b() { curl -s -o /tmp/sec-fuzz.json -w '%{http_code}' -X POST -b "$JAR_A" -H 'Content-Type: application/json' -d "$1" "$AUTH_BASE/api/v1/products"; }
fuzz() { # label json
  local code; code=$(mkproduct_b "$2")
  case "$code" in
    5*) check "fuzz: $1 → 4xx/2xx (got $code)" "not-5xx" "5xx: $(head -c 120 /tmp/sec-fuzz.json)";;
    *)  check "fuzz: $1 → $code" "ok" "ok";;
  esac
}
fuzz "SQL injection in name"        "{\"name\":\"'; DROP TABLE products; --\",\"priceMinor\":100,\"categoryId\":\"$CAT_ID\",\"status\":\"draft\"}"
fuzz "XSS in name"                  "{\"name\":\"<script>alert(1)</script>\",\"priceMinor\":100,\"categoryId\":\"$CAT_ID\",\"status\":\"draft\"}"
fuzz "no name"                      "{\"priceMinor\":100,\"categoryId\":\"$CAT_ID\",\"status\":\"draft\"}"
fuzz "empty name"                   "{\"name\":\"\",\"priceMinor\":100,\"categoryId\":\"$CAT_ID\",\"status\":\"draft\"}"
fuzz "1000-char name"               "{\"name\":\"$(python3 -c "print('a'*1000)")\",\"priceMinor\":100,\"categoryId\":\"$CAT_ID\",\"status\":\"draft\"}"
fuzz "zero price"                   "{\"name\":\"Zero $TS\",\"priceMinor\":0,\"categoryId\":\"$CAT_ID\",\"status\":\"draft\"}"
fuzz "negative price"               "{\"name\":\"Neg $TS\",\"priceMinor\":-500,\"categoryId\":\"$CAT_ID\",\"status\":\"draft\"}"
fuzz "float price"                  "{\"name\":\"Float $TS\",\"priceMinor\":10.5,\"categoryId\":\"$CAT_ID\",\"status\":\"draft\"}"
fuzz "astronomical price"           "{\"name\":\"Big $TS\",\"priceMinor\":99999999999999,\"categoryId\":\"$CAT_ID\",\"status\":\"draft\"}"
fuzz "string price"                 "{\"name\":\"Str $TS\",\"priceMinor\":\"1000\",\"categoryId\":\"$CAT_ID\",\"status\":\"draft\"}"
fuzz "unknown status"               "{\"name\":\"Status $TS\",\"priceMinor\":100,\"categoryId\":\"$CAT_ID\",\"status\":\"hacked\"}"
fuzz "unknown category"             "{\"name\":\"Cat $TS\",\"priceMinor\":100,\"categoryId\":\"not-a-real-category\",\"status\":\"draft\"}"
fuzz "someone else's store"         "{\"name\":\"Store $TS\",\"priceMinor\":100,\"categoryId\":\"$CAT_ID\",\"status\":\"draft\",\"storeId\":\"$SID_B\"}"
fuzz "image array of 999"           "{\"name\":\"Imgs $TS\",\"priceMinor\":100,\"categoryId\":\"$CAT_ID\",\"status\":\"draft\",\"images\":[\"$(python3 -c "print('\",\"'.join(['products/x']*999))")\"]}"
fuzz "control characters in name"   "{\"name\":\"Ctrl $(printf '\001\002') Name\",\"priceMinor\":100,\"categoryId\":\"$CAT_ID\",\"status\":\"draft\"}"
fuzz "null bytes in name"           "{\"name\":\"Null\\\\u0000Name\",\"priceMinor\":100,\"categoryId\":\"$CAT_ID\",\"status\":\"draft\"}"
fuzz "malformed JSON body"          "{\"name\": broken"
fuzz "array instead of object"      "[1,2,3]"
fuzz "prototype pollution keys"     "{\"name\":\"Proto $TS\",\"priceMinor\":100,\"categoryId\":\"$CAT_ID\",\"status\":\"draft\",\"__proto__\":{\"admin\":true}}"
check "products table still exists" "0" "$(d1 "SELECT COUNT(*) AS n FROM products WHERE 0" | jqv "[0]['results'][0]['n']")"
check "A still owns exactly its store" "1" "$(d1v "SELECT COUNT(*) AS n FROM stores WHERE id='$SID_A'" "n")"
check "fuzz did not move the product into B's store" "$SID_A" "$(d1v "SELECT store_id FROM products WHERE id='$PID_A'" "store_id")"

echo
echo "== 8. stored XSS: hostile text is escaped everywhere it is rendered =="
XSS_NAME="Zed<script>alert(1)</script> $TS"
# Built with python because a payload made of both quote characters is exactly
# the thing bash quoting gets wrong silently.
XSS_DESC=$(python3 -c 'q=chr(34); a=chr(39); print(q+"><img src=x onerror=alert(1)> "+a+" onclick="+a+"alert(2)")')
XID=$(curl -s -X POST -b "$JAR_A" -H 'Content-Type: application/json' \
  -d "{\"name\":$(python3 -c "import json,sys;print(json.dumps(sys.argv[1]))" "$XSS_NAME"),\"priceMinor\":2500,\"categoryId\":\"$CAT_ID\",\"stockStatus\":\"in_stock\",\"status\":\"published\",\"description\":$(python3 -c "import json,sys;print(json.dumps(sys.argv[1]))" "$XSS_DESC")}" \
  "$AUTH_BASE/api/v1/products" | jqv "['data']['product']['id']")
XSLUG=$(curl -s -b "$JAR_A" "$AUTH_BASE/api/v1/products/$XID" | jqv "['data']['product']['slug']")
[[ "$XID" != "None" ]] && check "hostile product accepted (escaping is the defence)" ok ok || check "hostile product accepted" ok missing
for target in "/product/$XSLUG" "/search?q=zed" "/store/sec-a-$TS" "/category/$(d1v "SELECT slug FROM categories WHERE id='$CAT_ID'" "slug")" "/"; do
  HTML=$(page "$BASE$target")
  absent "no live <script>alert on $target"   "$HTML" "<script>alert(1)</script>"
  absent "no live img/onerror markup on $target" "$HTML" "<img src=x onerror=alert(1)"
  absent "no unescaped quote-breakout on $target" "$HTML" '"><img src=x'
done
contains "the text is visible but escaped" "$(page "$BASE/product/$XSLUG")" "&lt;script&gt;"
# JSON-LD must not become an injection point either.
absent "JSON-LD carries no raw script tag" "$(page "$BASE/product/$XSLUG" | python3 -c "
import re,sys
h=sys.stdin.read()
m=re.search(r'<script type=\"application/ld\+json\">(.*?)</script>', h, re.S)
print(m.group(1) if m else '')")" "<script>"

echo
echo "== 9. search and query handling =="
check "SQL-ish search returns 200"      "200" "$(status "$BASE/search?q=%27%20OR%201%3D1%20--")"
check "search cannot dump the catalogue" "ok" "$(python3 -c "
import subprocess,re
h=subprocess.run(['curl','-s','-A','$UA','$BASE/search?q=%27%20OR%201%3D1'],capture_output=True,text=True).stdout
h=h.replace('<!-- -->','')
m=re.search(r'([0-9]+) (?:products|listings|results)\\b', h)
print('ok' if (m and int(m.group(1)) < 60) else 'leak: '+(m.group(1) if m else 'unparsed'))")"
check "FTS special chars do not 500"    "200" "$(status "$BASE/search?q=%22%20NEAR%2F2%20%28")"
check "huge page number is clamped"     "200" "$(status "$BASE/search?q=a&page=999999")"
check "negative page is clamped"        "200" "$(status "$BASE/search?q=a&page=-5")"
check "huge page size is not honoured"  "200" "$(status "$BASE/search?q=a&per_page=100000")"

echo
echo "== 10. rate limits =="
# Per email: three links an hour, then 429. This is the control that stops
# someone mail-bombing a person they have a grudge against.
RL_EMAIL="ratelimit-$TS@example.com"
for i in 1 2 3; do
  code=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$AUTH_BASE/api/v1/auth/magic-link" -H 'Content-Type: application/json' -d "{\"email\":\"$RL_EMAIL\"}")
  check "magic link #$i for one address → 200" "200" "$code"
done
RL4=$(curl -s -D /tmp/sec-rl-headers -o /tmp/sec-rl-body -w '%{http_code}' -X POST "$AUTH_BASE/api/v1/auth/magic-link" -H 'Content-Type: application/json' -d "{\"email\":\"$RL_EMAIL\"}")
check "magic link #4 for one address → 429" "429" "$RL4"
contains "429 body says RATE_LIMITED" "$(cat /tmp/sec-rl-body)" "RATE_LIMITED"
contains "429 sends Retry-After"      "$(cat /tmp/sec-rl-headers)" "retry-after"
check "a different address is unaffected" "200" "$(curl -s -o /dev/null -w '%{http_code}' -X POST "$AUTH_BASE/api/v1/auth/magic-link" -H 'Content-Type: application/json' -d "{\"email\":\"other-$RL_EMAIL\"}")"

# Per IP: the whole allowance for one trusted IP, then a 429. Distinct addresses
# each time so this measures the IP bucket and not the per-address one.
RL_IP_LIMIT=$(python3 -c "print(60)")
IP_OK=0
for i in $(seq 1 "$RL_IP_LIMIT"); do
  code=$(curl -s -o /dev/null -w '%{http_code}' "${IP_HDR[@]}" -X POST "$AUTH_BASE/api/v1/auth/magic-link" \
    -H 'Content-Type: application/json' -d "{\"email\":\"iplimit-$i-$TS@example.com\"}")
  [[ "$code" == "200" ]] && IP_OK=$((IP_OK+1))
done
check "one trusted IP gets its full magic-link allowance" "$RL_IP_LIMIT" "$IP_OK"
IP_NEXT=$(curl -s -o /tmp/sec-rl-ipbody -w '%{http_code}' "${IP_HDR[@]}" -X POST "$AUTH_BASE/api/v1/auth/magic-link" \
  -H 'Content-Type: application/json' -d "{\"email\":\"iplimit-over-$TS@example.com\"}")
check "the request after the allowance is refused" "429" "$IP_NEXT"
contains "refusal names RATE_LIMITED" "$(cat /tmp/sec-rl-ipbody)" "RATE_LIMITED"
# A second IP is a second allowance — the point of keying on the address at all.
check "a different trusted IP is unaffected" "200" "$(curl -s -o /dev/null -w '%{http_code}' -H "cf-connecting-ip: 203.0.113.4" -X POST "$AUTH_BASE/api/v1/auth/magic-link" -H 'Content-Type: application/json' -d "{\"email\":\"otherip-$TS@example.com\"}")"
# And without a trustworthy IP the limit is skipped, not shared: 25 more requests
# from this machine all succeed even though the allowance above is spent.
SKIP_OK=0
for i in $(seq 1 25); do
  code=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$AUTH_BASE/api/v1/auth/magic-link" \
    -H 'Content-Type: application/json' -d "{\"email\":\"noip-$i-$TS@example.com\"}")
  [[ "$code" == "200" ]] && SKIP_OK=$((SKIP_OK+1))
done
check "requests with no trustworthy IP are not lumped into one bucket" "25" "$SKIP_OK"

# Report form: duplicate reports collapse, and a spray gets throttled.
RCOUNT=0
for i in $(seq 1 22); do
  code=$(curl -s -o /dev/null -w '%{http_code}' -A "$UA" "${IP_HDR[@]}" -X POST "$BASE/report/$XSLUG" --data-urlencode "reason=other" --data-urlencode "note=spam $i")
  [[ "$code" == "302" ]] && RCOUNT=$((RCOUNT+1))
done
OPEN=$(d1v "SELECT COUNT(*) AS n FROM reports WHERE target_id='$XID' AND status='open'" "n")
check "22 report submissions made at most one open row" "1" "$OPEN"
THROTTLED=$(curl -s -o /dev/null -w '%{redirect_url}' -A "$UA" "${IP_HDR[@]}" -X POST "$BASE/report/$XSLUG" --data-urlencode "reason=other")
contains "the spray is eventually throttled" "$THROTTLED" "error=slow-down"
check "throttle page renders a warning" "ok" "$(page "$BASE/report/$XSLUG?error=slow-down" | grep -c 'enough reports for now' | python3 -c "import sys;print('ok' if int(sys.stdin.read())>0 else 'missing')")"

echo
echo "== 11. session cookie flags =="
COOKIE_LINK=$(curl -s -X POST "$AUTH_BASE/api/v1/auth/magic-link" -H 'Content-Type: application/json' -d "{\"email\":\"cookie-$TS@example.com\"}" | jqv "['data']['devLink']")
SET=$(redeem_dev_magic_link "$AUTH_BASE" "$COOKIE_LINK" -D - -o /dev/null | grep -i "^set-cookie")
contains "cookie is HttpOnly"  "$SET" "HttpOnly"
contains "cookie is SameSite"  "$SET" "SameSite=Lax"
contains "cookie is path-scoped" "$SET" "Path=/"
absent   "cookie has no domain-wide scope" "$SET" "Domain="

echo
echo "== cleanup =="
# Hand-written cleanup here leaked exactly one report and one enquiry per run:
# it deleted the products *before* the reports that pointed at them (reports
# carry no foreign key, so the join found nothing and the row was left dangling),
# and `enquiries WHERE product_id NOT IN (...)` can never match, because
# enquiries.product_id is ON DELETE SET NULL and NULL NOT IN (…) is NULL, not
# true. Both are handled by the shared helper, which deletes in foreign-key
# order and then proves the search index survived it.
source "$(dirname "$0")/lib/d1.sh"
PURGE_JSON=$(mktemp)
d1_purge_fixtures store-dev local "%$TS%" "sec-%" "$PURGE_JSON"
purgev() { python3 -c "import json,sys; print(json.load(open(sys.argv[1])).get(sys.argv[2],-1))" "$PURGE_JSON" "$1"; }
check "this run's accounts are gone"       "0" "$(purgev fixture_users)"
check "no merchants left without an owner" "0" "$(purgev orphan_merchants)"
check "no stores left without a merchant"  "0" "$(purgev orphan_stores)"
rm -f "$PURGE_JSON"
rm -f "$JAR_A" "$JAR_B" /tmp/sec-fuzz.json /tmp/sec-rl-body /tmp/sec-rl-headers /tmp/sec-rl-ipbody

echo
echo "======================================"
echo "security-pass: $pass passed, $fail failed"
echo "======================================"
[[ "$fail" -eq 0 ]]
