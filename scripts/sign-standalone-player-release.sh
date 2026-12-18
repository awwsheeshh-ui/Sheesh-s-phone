#!/usr/bin/env bash
# Sign a locally built, unsigned standalone player APK. This does not publish it.
# Requires stable production signing credentials and a pinned certificate digest.
set -euo pipefail
umask 077

if [ "$#" -ne 5 ]; then
  echo 'Usage: sign-standalone-player-release.sh <next> <unsigned.apk> <output.apk> <version-name> <version-code>' >&2
  exit 2
fi
player=$1 input=$2 output=$3 version=$4 code=$5
case "$player" in
  next) package=com.awwsheeshh.nextplayer ;;
  *) echo 'Unknown player' >&2; exit 2 ;;
esac
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+([+-][0-9A-Za-z.-]+)?$ ]] || { echo 'Invalid version' >&2; exit 2; }
[[ "$code" =~ ^[1-9][0-9]*$ ]] || { echo 'Invalid version code' >&2; exit 2; }
[ -f "$input" ] && [ -s "$input" ] || { echo 'Missing input APK' >&2; exit 1; }
[ ! -e "$output" ] || { echo 'Refusing to overwrite output' >&2; exit 1; }
: "${PLAYER_KEYSTORE_PATH:?Missing production keystore path}"
: "${PLAYER_KEYSTORE_PASSWORD:?Missing production keystore password}"
: "${PLAYER_KEY_ALIAS:?Missing production key alias}"
: "${PLAYER_KEY_PASSWORD:?Missing production key password}"
: "${PLAYER_CERT_SHA256:?Missing expected production certificate SHA-256}"
[[ "$PLAYER_CERT_SHA256" =~ ^[a-fA-F0-9]{64}$ ]] || { echo 'Invalid certificate SHA-256' >&2; exit 2; }
[ -f "$PLAYER_KEYSTORE_PATH" ] || { echo 'Production keystore not found' >&2; exit 1; }
: "${APK_ANALYZER:?Missing apkanalyzer path}"
: "${APK_SIGNER:?Missing apksigner path}"
: "${ZIPALIGN:?Missing zipalign path}"

[ "$("$APK_ANALYZER" manifest application-id "$input")" = "$package" ] || { echo 'Wrong application ID' >&2; exit 1; }
[ "$("$APK_ANALYZER" manifest version-name "$input")" = "$version" ] || { echo 'Wrong version name' >&2; exit 1; }
[ "$("$APK_ANALYZER" manifest version-code "$input")" = "$code" ] || { echo 'Wrong version code' >&2; exit 1; }

work=$(mktemp -d "${TMPDIR:-/tmp}/player-sign.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
unzip -Z1 "$input" > "$work/files"
for abi in arm64-v8a armeabi-v7a; do
  grep -qE "^lib/$abi/[^/]+\\.so$" "$work/files" || { echo "Missing $abi libraries" >&2; exit 1; }
done
"$ZIPALIGN" -P 16 -f 4 "$input" "$work/aligned.apk"
"$APK_SIGNER" sign --ks "$PLAYER_KEYSTORE_PATH" --ks-key-alias "$PLAYER_KEY_ALIAS" \
  --ks-pass env:PLAYER_KEYSTORE_PASSWORD --key-pass env:PLAYER_KEY_PASSWORD \
  --out "$work/signed.apk" "$work/aligned.apk"
"$APK_SIGNER" verify --verbose --print-certs "$work/signed.apk" > "$work/cert"
if grep -qi 'CN=Android Debug' "$work/cert"; then echo 'Debug certificate refused' >&2; exit 1; fi
mapfile -t certs < <(sed -nE 's/^(Signer #[0-9]+|V[0-9]+(\.[0-9]+)? Signer):? certificate SHA-256 digest: ([0-9a-fA-F]{64})$/\3/p' "$work/cert" | tr '[:upper:]' '[:lower:]' | sort -u)
signer_count=$(sed -nE 's/^Number of signers: ([0-9]+)$/\1/p' "$work/cert")
if [ -z "$signer_count" ]; then signer_count=$(grep -Ec '^Signer #[0-9]+ certificate SHA-256 digest:' "$work/cert" || true); fi
[ "$signer_count" = 1 ] && [ "${#certs[@]}" -eq 1 ] || { echo 'Expected exactly one signing certificate' >&2; exit 1; }
[ "${certs[0]}" = "${PLAYER_CERT_SHA256,,}" ] || { echo 'Signing certificate does not match pinned fingerprint' >&2; exit 1; }
"$ZIPALIGN" -c -P 16 4 "$work/signed.apk" >/dev/null
# Atomic creation prevents silently overwriting a prior release candidate.
(set -o noclobber; cat "$work/signed.apk" > "$output")
digest=$(sha256sum "$output")
printf '%s  %s\n' "${digest%% *}" "$(basename "$output")"
