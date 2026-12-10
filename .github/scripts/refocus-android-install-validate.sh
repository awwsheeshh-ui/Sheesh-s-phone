#!/usr/bin/env bash
# Genuine on-device validation of the standalone Re-Focus APK.
#
# This script is invoked as a SINGLE line from the workflow because
# reactivecircus/android-emulator-runner executes the `script:` input one line
# at a time (`sh -c "<line>"`). Multi-line shell constructs inside that input
# therefore cannot work: `if [ ... ]; then` on its own line is a syntax error
# ("end of file unexpected (expecting \"fi\")"), which is exactly how the
# previous runs died before they ever reached `adb install`.
#
# Everything below runs inside one bash process, so control flow, pipes and
# retries behave as written.
set -uo pipefail

PKG="${PKG:-com.awwsheeshh.refocus}"
ACTIVITY="${ACTIVITY:-.MainActivity}"
COMPONENT="$PKG/$ACTIVITY"
EXPECTED_SDK="${EXPECTED_SDK:-36}"
EXPECTED_VERSION_CODE="${EXPECTED_VERSION_CODE:-3}"
EXPECTED_VERSION_NAME="${EXPECTED_VERSION_NAME:-1.0.2}"
SERIAL="${ANDROID_SERIAL:-emulator-5554}"
BOOT_WAIT_SECONDS="${BOOT_WAIT_SECONDS:-1800}"
READY_WAIT_SECONDS="${READY_WAIT_SECONDS:-300}"
LAUNCH_WAIT_SECONDS="${LAUNCH_WAIT_SECONDS:-300}"
APK_ROOT="${APK_ROOT:-refocus-standalone/build/outputs/apk}"
DIAG_DIR="${DIAG_DIR:-$PWD/refocus-validation-diagnostics}"
ADB="${ADB:-adb}"

SUMMARY_FILE="${GITHUB_STEP_SUMMARY:-/dev/null}"
mkdir -p "$DIAG_DIR"

log()  { printf '%s\n' "$*"; }
note() { printf '%s\n' "$*" >> "$SUMMARY_FILE"; }

adb_shell() { "$ADB" -s "$SERIAL" shell "$@" 2>&1; }

collect_diagnostics() {
  local reason="${1:-manual}" file="$DIAG_DIR/diagnostics-${1:-manual}.txt"
  log "Collecting diagnostics into $file"
  {
    echo "== date"; date -u
    echo "== reason"; echo "$reason"
    echo "== adb devices"; "$ADB" devices -l 2>&1
    echo "== getprop"; "$ADB" -s "$SERIAL" shell getprop 2>&1 | head -n 250
    echo "== pm path $PKG"; "$ADB" -s "$SERIAL" shell pm path "$PKG" 2>&1
    echo "== dumpsys package $PKG"; "$ADB" -s "$SERIAL" shell dumpsys package "$PKG" 2>&1 | head -n 250
    echo "== resumed activity"; "$ADB" -s "$SERIAL" shell dumpsys activity activities 2>&1 | grep -iE "mResumedActivity|topResumedActivity|mFocusedApp" | head -n 20
    echo "== process"; "$ADB" -s "$SERIAL" shell pidof "$PKG" 2>&1
    echo "== logcat"; "$ADB" -s "$SERIAL" logcat -d -v time 2>&1 | tail -n 800
  } > "$file" 2>&1 || true
  cp -f "$file" "$DIAG_DIR/diagnostics-latest.txt" 2>/dev/null || true
}

fail() {
  log "::error title=Re-Focus Android validation failed::$1"
  note "❌ Re-Focus Android validation failed: $1"
  collect_diagnostics failure
  exit 1
}

# ---------------------------------------------------------------- device ready
log "Waiting for $SERIAL to appear in adb (software-emulated boots take 10+ minutes)"
deadline=$(( $(date +%s) + BOOT_WAIT_SECONDS ))
until "$ADB" -s "$SERIAL" get-state >/dev/null 2>&1; do
  [ "$(date +%s)" -ge "$deadline" ] && fail "adb never saw $SERIAL within ${BOOT_WAIT_SECONDS}s"
  sleep 5
done
log "Device visible to adb; waiting for sys.boot_completed=1"

until [ "$(adb_shell getprop sys.boot_completed | tr -d '\r\n')" = "1" ]; do
  [ "$(date +%s)" -ge "$deadline" ] && fail "sys.boot_completed never became 1 within ${BOOT_WAIT_SECONDS}s"
  sleep 5
done
log "sys.boot_completed=1"

log "Waiting for Package Manager to answer (boot_completed alone is not enough on slow emulators)"
ready_deadline=$(( $(date +%s) + READY_WAIT_SECONDS ))
until adb_shell pm path android | grep -q '^package:'; do
  [ "$(date +%s)" -ge "$ready_deadline" ] && fail "Package Manager did not answer within ${READY_WAIT_SECONDS}s after boot_completed"
  sleep 5
done
log "Package Manager is answering"

api_level="$(adb_shell getprop ro.build.version.sdk | tr -d '\r\n ')"
release="$(adb_shell getprop ro.build.version.release | tr -d '\r\n ')"
build_id="$(adb_shell getprop ro.build.id | tr -d '\r\n ')"
abi="$(adb_shell getprop ro.product.cpu.abi | tr -d '\r\n ')"
log "Emulator: Android $release (API $api_level) build $build_id abi $abi"
[ "$api_level" = "$EXPECTED_SDK" ] || fail "expected Android API $EXPECTED_SDK, emulator reports $api_level"
note "- Emulator: Android $release (API $api_level), build \`$build_id\`, ABI \`$abi\`"

# ------------------------------------------------------------------------ APK
APK=""
for dir in release debug; do
  candidate="$(find "$APK_ROOT/$dir" -name '*.apk' -type f 2>/dev/null | head -n 1)"
  if [ -n "$candidate" ]; then
    APK="$candidate"
    log "Using $dir APK: $APK"
    break
  fi
done
[ -n "$APK" ] || fail "no APK found under $APK_ROOT"
APK_SHA="$(sha256sum "$APK" | cut -d ' ' -f 1)"
APK_BYTES="$(wc -c < "$APK" | tr -d ' ')"
log "APK sha256=$APK_SHA bytes=$APK_BYTES"
note "- APK: \`$APK\` ($APK_BYTES bytes, sha256 \`$APK_SHA\`)"

# -------------------------------------------------------------------- install
installed=false
attempt=1
while [ "$attempt" -le 3 ]; do
  log "adb install -r -t (attempt $attempt)"
  install_out="$("$ADB" -s "$SERIAL" install -r -t "$APK" 2>&1)"
  install_rc=$?
  log "$install_out"
  if [ "$install_rc" -eq 0 ] && printf '%s\n' "$install_out" | grep -q '^Success'; then
    installed=true
    break
  fi
  # Transient package-manager hiccups are common on software-emulated devices.
  printf '%s\n' "$install_out" | grep -qiE 'timeout|closed|broken pipe|INSTALL_FAILED_INTERNAL_ERROR' || break
  attempt=$((attempt + 1))
  sleep 10
done
[ "$installed" = true ] || fail "adb install did not report Success"

path_out="$(adb_shell pm path "$PKG")"
log "pm path $PKG -> $path_out"
printf '%s\n' "$path_out" | grep -q '^package:' || fail "pm path $PKG did not report an installed package"
note "- Installed: \`$(printf '%s\n' "$path_out" | head -n 1)\`"

dumpsys_pkg="$(adb_shell dumpsys package "$PKG")"
version_code="$(printf '%s\n' "$dumpsys_pkg" | grep -m1 -oE 'versionCode=[0-9]+' | cut -d= -f2)"
version_name="$(printf '%s\n' "$dumpsys_pkg" | grep -m1 -oE 'versionName=[^ ]+' | cut -d= -f2)"
log "Installed version: versionCode=$version_code versionName=$version_name"
[ "$version_code" = "$EXPECTED_VERSION_CODE" ] || fail "installed versionCode '$version_code', expected $EXPECTED_VERSION_CODE"
[ "$version_name" = "$EXPECTED_VERSION_NAME" ] || fail "installed versionName '$version_name', expected $EXPECTED_VERSION_NAME"
note "- Installed package: \`$PKG\` versionCode $version_code / versionName $version_name"

# --------------------------------------------------------------------- launch
adb_shell am force-stop "$PKG" >/dev/null 2>&1 || true
"$ADB" -s "$SERIAL" logcat -c >/dev/null 2>&1 || true
log "Launching $COMPONENT with am start -W"
start_out="$(adb_shell am start -W -n "$COMPONENT")"
log "$start_out"
printf '%s\n' "$start_out" | grep -qE "Activity: $PKG/" || fail "am start -W did not resolve $COMPONENT"
if printf '%s\n' "$start_out" | grep -q '^Error:'; then
  fail "am start reported an error"
fi
# `am start -W` waits for the first frame and gives up after its own internal
# timeout. On a software-emulated device the cold start of a Capacitor app
# regularly exceeds it (measured: WaitTime 27136ms, Status: timeout) while the
# app is still coming up, so the status is recorded rather than trusted, and the
# real launch proof below is the live process plus the resumed activity.
if printf '%s\n' "$start_out" | grep -q 'Status: ok'; then
  log "am start -W reported Status: ok"
  note "- Launch: \`am start -W\` → \`Status: ok\`"
else
  am_status="$(printf '%s\n' "$start_out" | grep -m1 'Status:' | sed 's/^ *//')"
  log "am start -W reported '$am_status'; verifying the app is really running instead"
  note "- Launch: \`am start -W\` → \`${am_status:-Status: unknown}\` (slow first frame under emulation), confirmed with process and resumed-activity checks"
fi

launch_deadline=$(( $(date +%s) + LAUNCH_WAIT_SECONDS ))
pid=""
while [ -z "$pid" ]; do
  pid="$(adb_shell pidof "$PKG" | tr -d '\r\n' | awk '{print $1}')"
  [ -n "$pid" ] && break
  [ "$(date +%s)" -ge "$launch_deadline" ] && fail "no $PKG process appeared within ${LAUNCH_WAIT_SECONDS}s of am start"
  sleep 3
done
log "Running process pid=$pid"

resumed=false
top=""
while [ "$resumed" = false ]; do
  top="$(adb_shell dumpsys activity activities | grep -m1 -E 'mResumedActivity|topResumedActivity')"
  if printf '%s\n' "$top" | grep -q "$PKG/$ACTIVITY"; then
    resumed=true
    log "Resumed activity: $top"
    break
  fi
  [ "$(date +%s)" -ge "$launch_deadline" ] && fail "$COMPONENT never became the resumed activity (last: ${top:-<none>})"
  sleep 3
done

# Stay alive long enough to catch a crash immediately after the first frame.
sleep 5
pid_after="$(adb_shell pidof "$PKG" | tr -d '\r\n' | awk '{print $1}')"
[ -n "$pid_after" ] || fail "$PKG process died right after launch"
logcat_out="$("$ADB" -s "$SERIAL" logcat -d -v time 2>&1)"
printf '%s\n' "$logcat_out" > "$DIAG_DIR/logcat-post-launch.txt"
if printf '%s\n' "$logcat_out" | grep -q 'FATAL EXCEPTION'; then
  fail "the app crashed after launch (FATAL EXCEPTION in logcat)"
fi

note "- Running: pid $pid_after, resumed activity \`$PKG/$ACTIVITY\`, no FATAL EXCEPTION in logcat"
note "- ✅ Installed through Android Package Manager and launched on Android $release (API $api_level)"
log "Re-Focus Android installation and launch validation passed"
exit 0
