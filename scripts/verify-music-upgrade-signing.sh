#!/usr/bin/env bash
# Compare against the exact previously published APK before offering an upgrade.
set -euo pipefail
if [ "$#" -ne 3 ]; then
  echo 'Usage: verify-music-upgrade-signing.sh <previous.apk> <candidate.apk> <previous-sha256>' >&2
  exit 2
fi
previous=$1 candidate=$2 expected=${3,,}
[[ "$expected" =~ ^[a-f0-9]{64}$ ]] || { echo 'Invalid published APK checksum' >&2; exit 1; }
: "${APK_SIGNER:?Missing apksigner}"
: "${APK_ANALYZER:?Missing apkanalyzer}"
[ -s "$previous" ] && [ -s "$candidate" ] || { echo 'Missing APK' >&2; exit 1; }
actual=$(sha256sum "$previous"); actual=${actual%% *}
[ "$actual" = "$expected" ] || { echo 'Published APK checksum mismatch' >&2; exit 1; }
for apk in "$previous" "$candidate"; do
  [ "$("$APK_ANALYZER" manifest application-id "$apk")" = 'com.awwsheeshh.musicv2' ] || { echo 'Wrong Music app package ID' >&2; exit 1; }
done
certificate() {
  local out
  out=$("$APK_SIGNER" verify --verbose --print-certs "$1") || { echo 'APK signature verification failed' >&2; return 1; }
  if grep -qi 'CN=Android Debug' <<< "$out"; then echo 'Debug certificate refused' >&2; return 1; fi
  local certs signer_count
  # Recent apksigner uses "V2 Signer:"; older versions use "Signer #1".
  # One signer can appear once per signature scheme, so deduplicate digests.
  mapfile -t certs < <(sed -nE 's/^(Signer #[0-9]+|V[0-9]+(\.[0-9]+)? Signer):? certificate SHA-256 digest: ([0-9a-fA-F]{64})$/\3/p' <<< "$out" | tr '[:upper:]' '[:lower:]' | sort -u)
  signer_count=$(sed -nE 's/^Number of signers: ([0-9]+)$/\1/p' <<< "$out")
  if [ -z "$signer_count" ]; then
    signer_count=$(grep -Ec '^Signer #[0-9]+ certificate SHA-256 digest:' <<< "$out" || true)
  fi
  if [ "$signer_count" != 1 ] || [ "${#certs[@]}" -ne 1 ]; then
    echo 'Expected exactly one signer' >&2
    return 1
  fi
  echo "${certs[0]}"
}
old_cert=$(certificate "$previous")
new_cert=$(certificate "$candidate")
[ "$old_cert" = "$new_cert" ] || { echo 'Candidate signing certificate differs from the published Music APK' >&2; exit 1; }
echo 'Verified published APK checksum, Music package IDs, signatures and matching signer.'
