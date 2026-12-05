#!/usr/bin/env bash
# Prints the /.well-known/assetlinks.json for this app, given the release
# keystore. Android verifies App Links (the sign-in email's /verify/app link,
# product and store URLs) only if this file is served at
# https://bizz.name.ng/.well-known/assetlinks.json with the SHA-256 fingerprint
# of the certificate the APK is signed with.
#
#   android/scripts/assetlinks.sh path/to/bizz-release.jks <alias>
#
# Without the keystore at hand, derive the fingerprint from a signed APK:
#   keytool -printcert -jarfile app-release.apk | grep SHA256
# and paste it into public/.well-known/assetlinks.json (template below).
set -euo pipefail

HOST="bizz.name.ng"
PACKAGE="ng.name.bizz"

# The production release certificate, as registered in the Firebase project and
# served from public/.well-known/assetlinks.json.
#
# It is embedded so that running this script with no arguments *confirms* the
# deployed fingerprint instead of printing a placeholder — a template that
# prints "SHA256_WITH_COLONS" once cost a release an afternoon of App Links not
# verifying, because the output looked plausible and was pasted verbatim.
RELEASE_SHA256="7F:47:08:EB:47:AC:05:27:0A:EC:58:0A:B2:79:C6:99:FD:95:F7:94:B4:C5:89:97:F9:8F:6D:07:10:7E:C1:6A"

keystore="${1:-}"
alias="${2:-}"

# Emits the exact format Android's verifier expects (a JSON array of statements).
emit() {
  cat <<EOF
[
  {
    "relation": ["delegate_permission/common.handle_all_urls"],
    "target": {
      "namespace": "android_app",
      "package_name": "${PACKAGE}",
      "sha256_cert_fingerprints": [
        "$1"
      ]
    }
  }
]
EOF
}

if [ -z "$keystore" ] || [ -z "$alias" ]; then
  # No keystore: print what is currently published, and say loudly whether it
  # matches the file in this repo. Two fingerprints that disagree is the exact
  # failure this script exists to catch.
  echo "usage: $0 <release-keystore> <alias>" >&2
  echo "no keystore given — printing the fingerprint already in the repo:" >&2
  emit "$RELEASE_SHA256"

  published=$(curl -sS -m 10 "https://${HOST}/.well-known/assetlinks.json" 2>/dev/null || true)
  if printf '%s' "$published" | grep -qi "$RELEASE_SHA256"; then
    echo "OK: ${HOST} serves this fingerprint." >&2
  elif printf '%s' "$published" | grep -qi 'REPLACE_WITH'; then
    echo "MISMATCH: ${HOST} is still serving the placeholder." >&2
    exit 1
  else
    echo "MISMATCH: ${HOST} does not serve this fingerprint (or is unreachable)." >&2
    exit 1
  fi
  exit 0
fi

fingerprint=$(keytool -list -v -keystore "$keystore" -alias "$alias" 2>/dev/null | grep -i 'SHA256:' | head -n1 | sed 's/.*SHA256: *//')
if [ -z "$fingerprint" ]; then
  echo "Could not read a SHA-256 fingerprint from $keystore (alias $alias)" >&2
  exit 1
fi

emit "$fingerprint"

if [ "$fingerprint" != "$RELEASE_SHA256" ]; then
  echo "NOTE: this keystore's fingerprint differs from the one in the repo." >&2
  echo "      If it is a new release key, update BOTH:" >&2
  echo "        public/.well-known/assetlinks.json" >&2
  echo "        RELEASE_SHA256 in this script" >&2
  echo "      and re-add it in the Firebase console." >&2
else
  echo "Matches the fingerprint in the repo and served at https://${HOST}/.well-known/assetlinks.json" >&2
fi
