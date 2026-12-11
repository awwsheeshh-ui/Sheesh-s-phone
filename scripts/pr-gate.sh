#!/usr/bin/env bash
# Waits for every workflow that a pull request triggers, then reports whether the
# PR may proceed.
#
# Used by .github/workflows/ci-gate.yml (a stable, always-on required check) and by
# .github/workflows/auto-merge.yml (never queue a merge while a check is red).
#
# Why this exists: the build workflows are path filtered, so a required check that
# lives inside them never reports on a docs-only PR and would block it forever.
# This gate runs on every PR, waits for the *actual* check runs of the head commit
# and fails if any of them failed.
#
# Environment:
#   GH_TOKEN            token with checks:read and actions:read
#   GITHUB_REPOSITORY   owner/repo
#   HEAD_SHA            commit under test
#   PR_NUMBER           pull request number (for messages)
#   GATE_NAME           name of this gate's own check (ignored while polling)
#   WAIT_SECONDS        maximum time to wait (default 1800)
#   QUIET_POLLS         consecutive stable polls required before passing (default 2)
set -euo pipefail

: "${GITHUB_REPOSITORY:?}"
# A pull request that touches nothing a pipeline watches starts no other workflow.
# After SETTLE_SECONDS of seeing no checks at all, the gate passes instead of
# blocking that PR forever.
SETTLE_SECONDS="${SETTLE_SECONDS:-240}"
: "${HEAD_SHA:?}"
PR_NUMBER="${PR_NUMBER:-?}"
GATE_NAME="${GATE_NAME:-ci-gate}"
WAIT_SECONDS="${WAIT_SECONDS:-1800}"
QUIET_POLLS="${QUIET_POLLS:-2}"
POLL_SECONDS="${POLL_SECONDS:-15}"

# A superseded duplicate (cancelled) or a check that does not apply (skipped) is not
# a failure: GitHub can start the same workflow twice for one commit, once from the
# push and once from the pull request event.
ok_conclusions=" success neutral skipped cancelled "

stable=0
previous=-1
started=$(date +%s)
deadline=$(( started + WAIT_SECONDS ))

echo "Watching check runs for ${HEAD_SHA} (PR #${PR_NUMBER})"

while :; do
  # Only this repository's own workflows count. Third-party review apps come and
  # go on their own schedule and must not hold a merge queue hostage. Duplicate
  # attempts for the same commit collapse to the most recent one, so a retried job
  # is judged by its latest result.
  raw="$(gh api "repos/${GITHUB_REPOSITORY}/commits/${HEAD_SHA}/check-runs?per_page=100" \
    --jq '[.check_runs[] | select(.name != "'"${GATE_NAME}"'") | select(.app.slug == "github-actions") | {name: .name, status: .status, conclusion: .conclusion, started: .started_at}] | group_by(.name) | map(sort_by(.started) | last)' 2>/dev/null || echo '[]')"
  total="$(printf '%s' "$raw" | jq 'length')"
  pending="$(printf '%s' "$raw" | jq '[.[] | select(.status != "completed")] | length')"
  failed="$(printf '%s' "$raw" | jq -r --arg ok "$ok_conclusions" '[.[] | select(.status == "completed") | select((.conclusion // "") as $c | ($ok | contains(" " + $c + " ")) | not)] | map(.name + " (" + (.conclusion // "unknown") + ")") | join(", ")')"

  if [ -n "$failed" ]; then
    echo "::error::Blocking checks failed: $failed"
    exit 1
  fi

  if [ "$total" -eq 0 ] && [ $(( $(date +%s) - started )) -ge "$SETTLE_SECONDS" ]; then
    echo "No workflow was triggered by this pull request; nothing to block on."
    exit 0
  fi

  if [ "$pending" -eq 0 ] && [ "$total" -gt 0 ] && [ "$total" -eq "$previous" ]; then
    stable=$(( stable + 1 ))
  else
    stable=0
  fi
  previous="$total"

  if [ "$pending" -eq 0 ] && [ "$total" -gt 0 ] && [ "$stable" -ge "$QUIET_POLLS" ]; then
    echo "All ${total} check run(s) completed successfully."
    printf '%s' "$raw" | jq -r '.[] | "  ✓ " + .name'
    exit 0
  fi

  if [ "$(date +%s)" -ge "$deadline" ]; then
    echo "::error::Gave up after ${WAIT_SECONDS}s: ${pending} check(s) still running (${total} seen)."
    printf '%s' "$raw" | jq -r '.[] | "  … " + .name + " (" + .status + ")"'
    exit 1
  fi

  sleep "$POLL_SECONDS"
done
