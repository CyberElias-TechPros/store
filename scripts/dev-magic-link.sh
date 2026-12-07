# Shared HTTP helper for dev-only smoke tests. A GET must not spend the token;
# simulate the same-origin form submitted by “Continue on the web.”
redeem_dev_magic_link() {
  local origin="$1" link="$2"
  shift 2
  [[ "$link" == "$origin/verify/app?token="?* ]] || return 1
  curl -sS -H "Origin: $origin" --data-urlencode "token=${link#*\?token=}" \
    "$origin/verify/app" "$@"
}
