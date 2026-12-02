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
keystore="${1:-}"
alias="${2:-}"

if [ -z "$keystore" ] || [ -z "$alias" ]; then
  cat <<EOF
{
  "connection": [],
  "comment": "Replace SHA256_WITH_COLONS with the release certificate's SHA-256 fingerprint (android/scripts/assetlinks.sh <keystore> <alias>)",
  "relation": { "delegate_permission/common.handle_all_urls": true },
  "target": { "namespace": "android_app", "package_name": "${PACKAGE}", "sha256_cert_fingerprints": ["SHA256_WITH_COLONS"] }
}
EOF
  exit 0
fi

fingerprint=$(keytool -list -v -keystore "$keystore" -alias "$alias" 2>/dev/null | grep -i 'SHA256:' | head -n1 | sed 's/.*SHA256: *//')
if [ -z "$fingerprint" ]; then
  echo "Could not read a SHA-256 fingerprint from $keystore (alias $alias)" >&2
  exit 1
fi

cat <<EOF
{
  "connection": [],
  "relation": { "delegate_permission/common.handle_all_urls": true },
  "target": { "namespace": "android_app", "package_name": "${PACKAGE}", "sha256_cert_fingerprints": ["${fingerprint}"] }
}
EOF
echo "Serve this at https://${HOST}/.well-known/assetlinks.json (public/.well-known/assetlinks.json)" >&2
