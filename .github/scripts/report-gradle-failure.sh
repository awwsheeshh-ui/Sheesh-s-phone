#!/usr/bin/env bash
# Turn a failed Gradle run into something actionable without ever hiding the failure.
#
# Usage: report-gradle-failure.sh <gradle-log> [exit-code]
#
# The caller keeps the real Gradle exit code and exits with it; this script only
# reports and always exits 0. It:
#   * redacts signing/keystore secrets before anything is printed or uploaded,
#   * prints the failing task plus the compiler/linker errors (Kotlin `e:` lines,
#     AAPT2 `error:` lines, `What went wrong` blocks) in the Actions log,
#   * writes the same summary to $GITHUB_STEP_SUMMARY,
#   * emits `::error` annotations so the first real errors also appear on the run
#     summary and the PR checks tab (the log endpoint is not always retrievable),
#   * writes a redacted copy next to the raw log for the artifact upload step.
#
# It never runs the build and never changes the build's result.
set -uo pipefail

LOG="${1:-}"
RC="${2:-1}"
MAX_LINES="${MAX_ERROR_LINES:-60}"

if [ -z "$LOG" ] || [ ! -f "$LOG" ]; then
  echo "::error::Gradle produced no log file at '${LOG:-<unset>}' (exit code ${RC}). The build was probably stopped before Gradle started."
  {
    echo "## Gradle build failed"
    echo ""
    echo "Gradle wrote no log file (exit code ${RC}); the build stopped before Gradle could report."
  } >> "${GITHUB_STEP_SUMMARY:-/dev/null}"
  exit 0
fi

REDACTED="$(dirname "$LOG")/gradle-build.redacted.log"
# Drop anything that looks like a credential value before it can reach a log, the
# step summary, an annotation or an uploaded artifact.
sed -E \
  -e 's/([Mm]y[Ss]torePassword|[Kk]eystorePassword|storePassword|keyPassword|[Pp]assword|[Ss]ecret|[Tt]oken|[Aa]pi[_-]?[Kk]ey)([=:][[:space:]]*)[^[:space:]",}]+/\1\2[redacted]/g' \
  -e 's/(-----BEGIN [A-Z ]*PRIVATE KEY-----)/[redacted private key]/g' \
  "$LOG" > "$REDACTED" 2>/dev/null || cp "$LOG" "$REDACTED"

# Everything that identifies *why* the build failed, most specific first.
ERRORS="$(grep -nE \
  '^e: file://|^e: [^ ]|Android resource linking failed|^[^ ]+\.(xml|kt|java):[0-9]+: (error|Error)|error:|Execution failed for task|There were failing tests|^[^ ]+ > .* FAILED|What went wrong|Caused by:' \
  "$REDACTED" | head -n "$MAX_LINES" || true)"
TASKS="$(grep -nE '^> Task .* FAILED|Execution failed for task ' "$REDACTED" | head -n 10 || true)"
TAIL="$(tail -n 80 "$REDACTED" || true)"

print_block() {
  local title="$1" body="$2"
  [ -z "$body" ] && return 0
  echo "::group::${title}"
  printf '%s\n' "$body"
  echo "::endgroup::"
  {
    echo ""
    echo "### ${title}"
    echo '```text'
    printf '%s\n' "$body" | cut -c1-400
    echo '```'
  } >> "${GITHUB_STEP_SUMMARY:-/dev/null}"
}

echo "::group::Gradle failure details (exit code ${RC})"
echo "Log: $LOG ($(wc -l < "$REDACTED" 2>/dev/null || echo '?') lines, secrets redacted in $REDACTED)"
echo "::endgroup::"

{
  echo "## Gradle build failed (exit code ${RC})"
  echo ""
  echo "Full redacted log: \`gradle-build-log\` artifact on this run."
} >> "${GITHUB_STEP_SUMMARY:-/dev/null}"

print_block "Failing tasks" "$TASKS"
print_block "Compiler and linker errors" "$ERRORS"
if [ -z "$TASKS" ] && [ -z "$ERRORS" ]; then
  print_block "Last 80 lines of the log" "$TAIL"
fi

# Annotations: GitHub shows the first ten per step on the checks tab and they are
# readable through the checks API even when the raw log cannot be downloaded.
annotated=0
while IFS= read -r line; do
  [ -z "$line" ] && continue
  [ "$annotated" -ge 10 ] && break
  annotated=$((annotated + 1))
  # e: file:///path/File.kt:12:34 msg   ->  file + line + column
  if [[ "$line" =~ ^[0-9]+:e:[[:space:]]+file://([^:]+):([0-9]+):([0-9]+)[[:space:]]+(.*)$ ]]; then
    src="$(printf '%s' "${BASH_REMATCH[1]}" | sed -E 's#.*/(android/)#\1#')"
    echo "::error file=${src},line=${BASH_REMATCH[2]},col=${BASH_REMATCH[3]}::${BASH_REMATCH[4]}"
  # e: somewhere relative  ->  message only
  elif [[ "$line" =~ ^[0-9]+:(.*)$ ]]; then
    msg="${BASH_REMATCH[1]}"
    echo "::error::${msg}"
  fi
done <<< "$ERRORS"

echo "::error::Gradle failed with exit code ${RC}. The failing tasks and errors are listed above and on this run's summary."
exit 0
