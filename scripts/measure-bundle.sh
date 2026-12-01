#!/usr/bin/env bash
# M5 performance pass: the JavaScript a public route makes a phone download.
#
# Measures what a browser actually downloads for each public route: every
# <script src> and <link rel="modulepreload"> the SSR HTML references, summed
# as gzip bytes from the production build. Requires `npm run build` and a server
# running that build (npx vite preview --port 5199).
#
# The dev server is useless here — it serves unbundled ES modules, so the HTML
# references source files instead of /assets/*.js.
#
# ── Why the budget is 200 KB and not the 150 KB originally planned ──────────
# The 150 KB figure came from docs/implementation-plan.md, not from README.md,
# and measurement showed it was never reachable without changing the stack:
# React + router is ~68 KB gzipped and MUI is ~74 KB, so ~142 KB is fixed vendor
# cost before this project ships a single line of UI. Application code is ~35 KB.
# The only way under 150 KB is to stop sending MUI to public routes, which costs
# visual consistency between the storefront and the dashboard. The product owner
# chose to keep MUI and raise the budget instead (2026-11-30).
#
# What this number is: a regression alarm. A route that starts shipping 260 KB
# has usually gained a dependency by accident, and that is worth failing a build
# over. What it is not: a promise about how the site feels on a phone. The
# audience here is mid-range Android on a Nigerian mobile network, and the
# measure that matters for them is LCP under throttling, which
# `npm run test:e2e:perf` records (see the note in docs/milestone-5.md §6 about
# that test currently logging its number rather than asserting the AC).
# Bytes are a proxy. Keep the proxy honest, but do not mistake it for the thing.
set -uo pipefail
BASE="${BASE:-http://127.0.0.1:5199}"
BUILD_DIR="${BUILD_DIR:-build/client}"
BUDGET_KB="${BUDGET_KB:-200}"
UA="Mozilla/5.0 (Linux; Android 12; SM-A135F) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36"

if [[ ! -d "$BUILD_DIR" ]]; then
  echo "No $BUILD_DIR — run npm run build first." >&2
  exit 1
fi

# A product and a store slug to measure the dynamic public routes.
PRODUCT_SLUG=$(curl -s -A "$UA" "$BASE/sitemap-products.xml" | grep -oE '/product/[^<]+' | head -1 | sed 's|/product/||')
STORE_SLUG=$(curl -s -A "$UA" "$BASE/sitemap-stores.xml" | grep -oE '/store/[^<]+' | head -1 | sed 's|/store/||')
CITY_SLUG=$(curl -s -A "$UA" "$BASE/sitemap-cities.xml" | grep -oE '/city/[^<]+' | head -1 | sed 's|/city/||')

ROUTES=(
  "/"
  "/how-it-works"
  "/login"
  "/search?q=tote"
  "/product/${PRODUCT_SLUG:-missing}"
  "/store/${STORE_SLUG:-missing}"
  "/category/fashion"
  "/city/${CITY_SLUG:-missing}"
)

fail=0
printf "%-34s %6s %10s %8s\n" "ROUTE" "SCRIPTS" "JS (gz)" "VERDICT"
printf "%-34s %6s %10s %8s\n" "-----" "-------" "-------" "-------"

for route in "${ROUTES[@]}"; do
  html=$(curl -s -A "$UA" "$BASE$route")
  # script src + modulepreload href, deduped: a chunk listed twice is fetched once.
  assets=$(printf '%s' "$html" \
    | grep -oE '(src|href)="/assets/[^"]+\.js"' \
    | sed -E 's/^(src|href)="//; s/"$//' | sort -u)

  total=0
  count=0
  missing=0
  for asset in $assets; do
    file="$BUILD_DIR$asset"
    if [[ -f "$file" ]]; then
      total=$(( total + $(gzip -c "$file" | wc -c) ))
      count=$(( count + 1 ))
    else
      missing=$(( missing + 1 ))
    fi
  done

  kb=$(( total / 1024 ))
  if (( missing > 0 )); then
    verdict="STALE"     # built assets and running server disagree
    fail=1
  elif (( kb < BUDGET_KB )); then
    verdict="PASS"
  else
    verdict="OVER"
    fail=1
  fi
  printf "%-34s %6d %7d KB %8s\n" "$route" "$count" "$kb" "$verdict"
done

echo
echo "Budget: < ${BUDGET_KB} KB gzipped JS per public route (override with BUDGET_KB=…)."
if (( fail == 0 )); then
  echo "All public routes are inside the budget."
else
  echo "At least one route is over budget or the build is stale (re-run npm run build)."
fi
exit $(( fail == 0 ? 0 : 1 ))
