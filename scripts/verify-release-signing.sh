#!/usr/bin/env bash
set -euo pipefail

# Verifies release APK & AAB signatures, rejects Android Debug certificates,
# handles valid self-signed Android release certificates without allowing
# unsigned/tampered/expired artifacts, prints the public SHA-256 certificate
# fingerprint, and optionally checks against EXPECTED_RELEASE_CERT_SHA256.
# Never prints passwords or private key material.

RELEASE_APK="${1:-}"
RELEASE_AAB="${2:-}"
DEBUG_APK="${3:-}"
EXPECTED_SHA256="${EXPECTED_RELEASE_CERT_SHA256:-}"

if [[ -z "$RELEASE_APK" || -z "$RELEASE_AAB" ]]; then
  echo "Usage: $0 <release-apk-path> <release-aab-path> [debug-apk-path]" >&2
  exit 2
fi

if [[ ! -f "$RELEASE_APK" ]]; then
  echo "::error::Release APK not found at '$RELEASE_APK'" >&2
  exit 1
fi

if [[ ! -f "$RELEASE_AAB" ]]; then
  echo "::error::Release AAB not found at '$RELEASE_AAB'" >&2
  exit 1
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

echo "==> Verifying Release APK with apksigner..."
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
  SINGLE_LINE_OUT="$(echo "$APK_VERIFY_OUT" | tr '\r\n' '  ' | cut -c1-800)"
  echo "::error::Failed to extract SHA-256 signing certificate fingerprint from release APK. apksigner output: $SINGLE_LINE_OUT" >&2
  exit 1
fi

if echo "$APK_DN" | grep -qi "CN=Android Debug"; then
  echo "::error::Release APK is signed with an Android Debug certificate ($APK_DN). Refusing release!" >&2
  exit 1
fi

if [[ -n "$DEBUG_APK" && -f "$DEBUG_APK" ]]; then
  DEBUG_SHA256="$("$APKSIGNER_BIN" verify --print-certs "$DEBUG_APK" 2>/dev/null | sed -n 's/.*Signer[^:]*:*[[:space:]]*certificate SHA-256 digest: //p' | head -n 1 || true)"
  DEBUG_SHA256_NORM="$(normalize_sha256 "$DEBUG_SHA256")"
  if [[ -n "$DEBUG_SHA256_NORM" && "$APK_SHA256_NORM" == "$DEBUG_SHA256_NORM" ]]; then
    echo "::error::Release APK certificate SHA-256 matches the debug APK certificate! Refusing release." >&2
    exit 1
  fi
fi

echo "Release APK SHA-256 Fingerprint: $APK_SHA256_NORM"

echo "==> Verifying Release AAB with jarsigner and keytool..."
# Note: Do NOT pass -strict here because Android release keystores use self-signed
# certificates, which -strict treats as a fatal error. Instead we run jarsigner -verify
# (which fails non-zero on any tamper/digest/signature error) and explicitly enforce
# all integrity, completeness, validity, and certificate checks below.
JARSIGNER_OUT="$(jarsigner -verify -verbose -certs "$RELEASE_AAB" 2>&1)" || {
  echo "$JARSIGNER_OUT" >&2
  echo "::error::jarsigner verification failed for '$RELEASE_AAB'" >&2
  exit 1
}

# jarsigner versions differ in their human-readable success summary. Its
# successful exit status above is the integrity check; do not require the
# literal phrase "jar verified." because some JDKs omit it for valid AABs.
# keytool -printcert below independently requires an embedded signer cert,
# and the APK/AAB fingerprints are compared before release.

if echo "$JARSIGNER_OUT" | grep -qiE "jar is unsigned|unsigned entries|cannot be verified"; then
  echo "$JARSIGNER_OUT" >&2
  echo "::error::Release AAB contains unsigned or unverifiable entries." >&2
  exit 1
fi

if echo "$JARSIGNER_OUT" | grep -qiE "has expired|is not yet valid|disabled algorithm"; then
  echo "$JARSIGNER_OUT" >&2
  echo "::error::Release AAB signing certificate is expired, not yet valid, or uses a disabled algorithm." >&2
  exit 1
fi

AAB_CERT_OUT="$(keytool -printcert -jarfile "$RELEASE_AAB" 2>&1)" || {
  echo "$AAB_CERT_OUT" >&2
  echo "::error::Failed to inspect signing certificate inside '$RELEASE_AAB'" >&2
  exit 1
}

AAB_OWNER="$(echo "$AAB_CERT_OUT" | sed -n 's/^[[:space:]]*Owner: //p' | head -n 1)"
AAB_SHA256="$(echo "$AAB_CERT_OUT" | sed -n 's/^[[:space:]]*SHA-*256:[[:space:]]*//p' | head -n 1)"
AAB_SHA256_NORM="$(normalize_sha256 "$AAB_SHA256")"

if [[ -z "$AAB_SHA256_NORM" ]]; then
  echo "$AAB_CERT_OUT" >&2
  echo "::error::Failed to extract SHA-256 signing certificate fingerprint from release AAB." >&2
  exit 1
fi

if echo "$AAB_OWNER" | grep -qi "CN=Android Debug"; then
  echo "::error::Release AAB is signed with an Android Debug certificate ($AAB_OWNER). Refusing release!" >&2
  exit 1
fi

if [[ "$APK_SHA256_NORM" != "$AAB_SHA256_NORM" ]]; then
  echo "::error::Mismatch between Release APK SHA-256 ($APK_SHA256_NORM) and Release AAB SHA-256 ($AAB_SHA256_NORM)." >&2
  exit 1
fi

echo "Release AAB SHA-256 Fingerprint: $AAB_SHA256_NORM"

if [[ -n "$EXPECTED_SHA256" ]]; then
  EXPECTED_NORM="$(normalize_sha256 "$EXPECTED_SHA256")"
  if [[ "$APK_SHA256_NORM" != "$EXPECTED_NORM" ]]; then
    echo "::error::Observed release signing fingerprint ($APK_SHA256_NORM) does NOT match EXPECTED_RELEASE_CERT_SHA256 ($EXPECTED_NORM)!" >&2
    exit 1
  fi
  echo "Verified release certificate matches EXPECTED_RELEASE_CERT_SHA256 ($EXPECTED_NORM)."
else
  echo "EXPECTED_RELEASE_CERT_SHA256 not configured yet; verified non-debug permanent signing only."
fi

echo "Release APK & AAB signing verification passed."
