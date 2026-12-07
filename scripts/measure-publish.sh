#!/usr/bin/env bash
# Measures the M2 acceptance metric: login → published product with photo.
# Server-side round trips only (human typing + on-device image encoding are
# measured separately on a real phone). Not part of CI.
set -uo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/dev-magic-link.sh"
BASE="${BASE:-http://127.0.0.1:5173}"
JAR="$(mktemp)"
EMAIL="timing+$(date +%s%N)@example.com"
ms() { date +%s%3N; }

t0=$(ms)
LINK=$(curl -s -X POST "$BASE/api/v1/auth/magic-link" -H 'Content-Type: application/json' \
  -d "{\"email\":\"$EMAIL\"}" | python3 -c "import sys,json;print(json.load(sys.stdin)['data']['devLink'])")
t1=$(ms)
redeem_dev_magic_link "$BASE" "$LINK" -o /dev/null -c "$JAR"
t2=$(ms)
CAT_ID=$(curl -s "$BASE/api/v1/categories" | python3 -c "import sys,json;print(json.load(sys.stdin)['data']['categories'][0]['id'])")
SLUG="timing-$(date +%s%N)"
STORE_ID=$(curl -s -X POST "$BASE/api/v1/stores" -b "$JAR" -H 'Content-Type: application/json' \
  -d "{\"businessName\":\"Timing Store\",\"slug\":\"$SLUG\",\"whatsappE164\":\"+2348012345678\",\"city\":\"Lagos\",\"categoryId\":\"$CAT_ID\"}" \
  | python3 -c "import sys,json;print(json.load(sys.stdin)['data']['store']['id'])")
t3=$(ms)

# three WebP variants (sizes from the measured worst case: thumb 2 KB, medium 66 KB, large 400 KB)
head -c 2048 /dev/urandom > /tmp/t-thumb.webp
head -c 66000 /dev/urandom > /tmp/t-medium.webp
head -c 400000 /dev/urandom > /tmp/t-large.webp
BASE_KEY=$(curl -s -X POST "$BASE/api/v1/media/product-images" -b "$JAR" \
  -F "thumb=@/tmp/t-thumb.webp;type=image/webp" \
  -F "medium=@/tmp/t-medium.webp;type=image/webp" \
  -F "large=@/tmp/t-large.webp;type=image/webp" \
  | python3 -c "import sys,json;print(json.load(sys.stdin)['data']['baseKey'])")
t4=$(ms)
PRODUCT=$(curl -s -X POST "$BASE/api/v1/products" -b "$JAR" -H 'Content-Type: application/json' \
  -d "{\"name\":\"Timing Leather Tote\",\"priceMinor\":3500000,\"categoryId\":\"$CAT_ID\",\"stockStatus\":\"in_stock\",\"status\":\"published\",\"images\":[\"$BASE_KEY\"]}")
t5=$(ms)
STATUS=$(printf '%s' "$PRODUCT" | python3 -c "import sys,json;d=json.load(sys.stdin);print(d['data']['product']['slug'])")
# storefront-visible confirmation: reload the products page as the vendor sees it
curl -s -o /dev/null -b "$JAR" "$BASE/dashboard/products"
t6=$(ms)

echo "magic-link issued          : $((t1-t0)) ms"
echo "link verified → session    : $((t2-t1)) ms"
echo "categories + store created : $((t3-t2)) ms   (first-run only)"
echo "photo: 3 variants uploaded : $((t4-t3)) ms   (468 KB total)"
echo "product published          : $((t5-t4)) ms"
echo "dashboard reloaded         : $((t6-t5)) ms"
echo "-------------------------------------------"
echo "TOTAL (repeat vendor: photo→published): $((t5-t3)) ms"
echo "TOTAL (cold: login→published)         : $((t6-t0)) ms"
echo "published slug: $STATUS"
rm -f "$JAR" /tmp/t-*.webp

echo
echo "== cleanup =="
# This script creates a vendor, a store and a product to time them. Leaving them
# behind grew the local corpus by one store per run, which quietly changes what
# every other measurement (search, bundle, pagination) is measured against.
source "$(dirname "$0")/lib/d1.sh"
PURGE_JSON=$(mktemp)
d1_purge_fixtures store-dev local "timing%" "timing-%" "$PURGE_JSON"
python3 -c "import json,sys; d=json.load(open(sys.argv[1])); print('left behind:', {k: v for k, v in d.items() if v != 0} or 'nothing')" "$PURGE_JSON"
rm -f "$PURGE_JSON"
