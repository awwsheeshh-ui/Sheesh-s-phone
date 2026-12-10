#!/usr/bin/env bash
set -euo pipefail

# Verify the installable APK only. Debug APKs are accepted solely as a
# local CI comparison input and are never published as release assets.
RELEASE_APK="${1:-}"
DEBUG_APK="${2:-}"
EXPECTED_SHA256="${EXPECTED_RELEASE_CERT_SHA256:-}"

if [[ -z "$RELEASE_APK" || ! -f "$RELEASE_APK" ]]; then
  echo "Usage: $0 <signed-release-apk> [debug-apk-for-certificate-comparison]" >&2
  exit 2
fi

normalize_sha256() {
  echo "$1" | tr -d ':' | tr -d '[:space:]' | tr '[:upper:]' '[:lower:]'
}

SDK_ROOT="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-/usr/local/lib/android/sdk}}"
APKSIGNER_BIN="$(command -v apksigner || true)"
if [[ -z "$APKSIGNER_BIN" ]]; then
  APKSIGNER_BIN="$(find "$SDK_ROOT/build-tools" -maxdepth 2 -name apksigner -type f 2>/dev/null | sort -V | tail -n 1 || true)"
fi
if [[ -z "$APKSIGNER_BIN" || ! -x "$APKSIGNER_BIN" ]]; then
  echo "::error::apksigner not found in PATH or '$SDK_ROOT/build-tools'" >&2
  exit 1
fi

echo "==> Verifying signed Release APK..."
APK_VERIFY_OUT="$("$APKSIGNER_BIN" verify --verbose --print-certs "$RELEASE_APK" 2>&1)" || {
  echo "$APK_VERIFY_OUT" >&2
  echo "::error::apksigner verification failed for '$RELEASE_APK'" >&2
  exit 1
}
echo "$APK_VERIFY_OUT" | grep -E "Verifies|Verified using|certificate DN:|certificate SHA-256 digest:" || true

APK_DN="$(echo "$APK_VERIFY_OUT" | sed -n 's/.*Signer[^:]*:*[[:space:]]*certificate DN: //p' | head -n 1)"
APK_SHA256="$(echo "$APK_VERIFY_OUT" | sed -n 's/.*Signer[^:]*:*[[:space:]]*certificate SHA-256 digest: //p' | head -n 1)"
APK_SHA256_NORM="$(normalize_sha256 "$APK_SHA256")"
if [[ -z "$APK_SHA256_NORM" ]]; then
  echo "::error::Could not read the release signing certificate SHA-256 fingerprint." >&2
  exit 1
fi
if echo "$APK_DN" | grep -qi "CN=Android Debug"; then
  echo "::error::Release APK is signed with the Android Debug certificate. Refusing publication." >&2
  exit 1
fi

if [[ -n "$DEBUG_APK" ]]; then
  if [[ ! -f "$DEBUG_APK" ]]; then
    echo "::error::Debug APK comparison file not found at '$DEBUG_APK'." >&2
    exit 1
  fi
  DEBUG_SHA256="$("$APKSIGNER_BIN" verify --print-certs "$DEBUG_APK" 2>/dev/null | sed -n 's/.*Signer[^:]*:*[[:space:]]*certificate SHA-256 digest: //p' | head -n 1 || true)"
  DEBUG_SHA256_NORM="$(normalize_sha256 "$DEBUG_SHA256")"
  if [[ -n "$DEBUG_SHA256_NORM" && "$APK_SHA256_NORM" == "$DEBUG_SHA256_NORM" ]]; then
    echo "::error::Release APK uses the same signing certificate as the debug APK." >&2
    exit 1
  fi
fi

if [[ -n "$EXPECTED_SHA256" ]]; then
  EXPECTED_NORM="$(normalize_sha256 "$EXPECTED_SHA256")"
  if [[ "$APK_SHA256_NORM" != "$EXPECTED_NORM" ]]; then
    echo "::error::Release signing fingerprint ($APK_SHA256_NORM) does not match EXPECTED_RELEASE_CERT_SHA256 ($EXPECTED_NORM)." >&2
    exit 1
  fi
  echo "Verified expected permanent release certificate: $EXPECTED_NORM"
else
  echo "EXPECTED_RELEASE_CERT_SHA256 is not configured; verified non-debug release signing."
fi

echo "Signed release APK verification passed. No AAB is built or published."
