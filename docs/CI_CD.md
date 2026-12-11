# CI/CD architecture

Five apps, four release identities, one shared foundation. Each app keeps its own
entry workflow, triggers, version source, signing identity, tag and asset names.
Only the mechanics that were copy-pasted are shared.

```
                      ┌────────────────────────────────────────┐
 entry workflows      │ reusable-android-build.yml             │  checkout, Node,
 (own triggers,       │   gradle-tasks, sign, release, props   │  JDK, Android SDK,
  own job names,  ────▶│   identity checks, artifact, digest   │  npm ci, checks,
  own releases)       └────────────────────────────────────────┘  cap sync, Gradle
                      ┌────────────────────────────────────────┐
 build-android.yml ──▶│ reusable-node-checks.yml               │  npm ci + check + test
 validate.yml      ──▶│                                        │
                      └────────────────────────────────────────┘
                      ┌────────────────────────────────────────┐
 build-refocus.yml ──▶│ reusable-shytstore-publish.yml         │  tag + assets +
 build-syllabus-   ──▶│                                        │  catalog entry
 tracker.yml       ──▶│                                        │
 build-shytstore-  ──▶│                                        │
 pro.yml               └────────────────────────────────────────┘
```

## Entry points (unchanged identities)

| Workflow | App | Package | Release |
| --- | --- | --- | --- |
| `build-android.yml` | Sheesh's Phone | `com.awwsheeshh.sheeshsphone` | tag `vX.Y.Z`, `sheeshs-phone-release.apk` + `.sha256` + `release-metadata.json` + `CHANGELOG.md`, draft → publish → `--latest` |
| `build-refocus.yml` | Re-Focus | `com.awwsheeshh.refocus` | `re-focus-v1.0.1`, `re-focus-android-v1.0.1.apk`, catalog id `re-focus` |
| `build-syllabus-tracker.yml` | Syllabus Tracker | `com.awwsheeshh.syllabustracker` | `syllabus-tracker-v<version>` from `version.json`, digest file, catalog id `syllabus-tracker` |
| `build-shytstore-pro.yml` | ShytStore Pro | `com.awwsheeshh.shytstorepro` | `shytstore-pro-v1.0.0`, `shytstore-pro.apk` + `.sha256`, no catalog write |
| `build-artifacts.yml` | manual | — | debug APK or release AAB, never publishes |

`validate.yml` (web/backend/tests), `ci-gate.yml` (every PR), `auto-merge.yml`
(opt-in merges) and `deploy.yml` (TGCloud) complete the set.

## Path filtering

Filters follow the actual inputs of each pipeline, not a blanket rule.

| Pipeline | Runs when |
| --- | --- |
| Sheesh's Phone | `web/**`, `android/**`, `scripts/**`, `tests/**`, `package.json`, `package-lock.json`, `capacitor.config.*`, or its own / the shared workflow files |
| Re-Focus | `refocus-standalone/**`, `web/js/refocus.js`, `web/css/refocus.css`, Gradle entry points (`android/settings.gradle`, `android/build.gradle`, `android/gradle.properties`, `android/gradle/wrapper/**`), lockfiles, its workflow + shared workflows |
| Syllabus Tracker | `syllabus-tracker-standalone/**`, `web/js/records*.js`, `web/css/app.css`, the tracker logo, `scripts/sync-standalone-tracker.mjs`, Gradle entry points, lockfiles, workflows |
| ShytStore Pro | `shytstore-pro-standalone/**`, Gradle entry points, lockfiles, workflows |
| Validate | `web/**`, `tgcloud/**`, `scripts/**`, `tests/**`, `tgcloud.jsonc`, lockfiles |
| CI Gate | **every** pull request (no filter, by design) |

Consequences worth knowing:

* Documentation-only changes build nothing.
* `store/manifest.json` is not an input of the phone pipeline, so publishing a
  standalone app never triggers a phone release.
* Question packs (`store/question-packs/**`) are data; they never trigger a build.
* A change to a reusable workflow is listed in the callers that use it, so editing
  the shared build reruns every pipeline that depends on it.
* `push` and `pull_request` use the same list for the phone, tracker, Re-Focus and
  ShytStore Pro pipelines, so a PR validates exactly what main will build.

## Concurrency

| Group | Cancel in progress | Why |
| --- | --- | --- |
| `sheeshs-phone-release` (main) | never | each run publishes a release |
| `sheeshs-phone-<pr|ref>` | yes | a new push supersedes the old run |
| `re-focus-release`, `syllabus-tracker-release`, `shytstore-pro-release` (main) | never | independent release pipelines |
| `re-focus-<pr|ref>` etc. | yes | PR feedback only |
| `validate-<pr|ref>` | yes | fastest signal wins |
| `ci-gate-<pr>` | yes | the gate re-evaluates the new head |
| `auto-merge-<pr>` | yes | one queueing attempt per head |
| `manual-artifacts` | no | manual builds queue |

Separate apps never share a group, so a Re-Focus build cannot cancel a tracker
release, and a phone release can never be cancelled by a merge.

## Caching

Node and Gradle caches are preserved in the shared workflows
(`actions/setup-node` with `cache: npm`, `actions/setup-java` with `cache: gradle`).
`npm ci` runs once per job; the phone pipeline does not run the test suite twice
(the PR job and the release job are mutually exclusive, and the publishing job
installs nothing but Node + JDK + the SDK it needs for `apksigner`).

## Verification inside the shared build

Every pipeline keeps the gates it had, now driven by explicit inputs:

* `run-repo-checks` → `npm run check` and `npm test`.
* `verify-unsigned-guard` → a release build must still refuse to run without
  signing credentials (Sheesh's Phone).
* `sign` + `signing-prefix` → decode the keystore into `$RUNNER_TEMP`, export
  `SHEESH_*`/`SHYTSTORE_PRO_*` variables, mask the passwords, delete the keystore
  in an `always()` step.
* `verify-apk-signature` → `apksigner verify` and reject a debug certificate.
* `apk-package-name` / `apk-expected-version[-from-env]` / `apk-expected-label` →
  `aapt dump badging` identity checks per app.
* output `apk-sha256` → the digest the publisher writes into the release and the
  Shytstore catalog.

No secret is ever written to a log, an artifact or a release asset.

## Auto-merge

Native GitHub auto-merge is the mechanism; the label is the switch.

1. Add the `automerge` label to a pull request.
2. `auto-merge.yml` refuses drafts, forks and conflicts.
3. `scripts/pr-gate.sh` waits for every check run on the head commit and fails if
   any failed.
4. `gh pr merge --auto --squash` queues the merge. GitHub performs it only when
   the branch protections on `main` are satisfied.

The gate only counts check runs produced by this repository's own workflows
(`app.slug == github-actions`); third-party review apps run on their own schedule
and cannot hold a merge hostage. A pull request that triggers no workflow at all
(a docs-only change) passes after a short settle window instead of timing out.

`ci-gate.yml` exists because the build workflows are path filtered: a ruleset that
requires `verify-and-build-debug` would block a docs-only PR forever, since that
check never starts. `ci-gate` runs on **every** PR and is the single required check
in `.github/rulesets/main-protection.json`.

### Manual settings still required (repository owner)

The automation account cannot change repository settings, so two switches must be
set once in the GitHub UI:

1. **Settings → General → Pull requests → Allow auto-merge** — must be on.
   Until then `auto-merge.yml` checks the repository capability, prints a warning
   with these instructions, and merges nothing (the run stays green instead of
   pretending the queue exists).
2. **Settings → Rules → Rulesets → New branch ruleset → Import**
   `.github/rulesets/main-protection.json` — requires a pull request, blocks
   deletion and force-pushes, and requires the `ci-gate` check.

Without step 2 there are **no required checks on `main`**, and auto-merge would
merge as soon as GitHub computes a merge commit. That is why the gate script runs
before the merge is queued, and why the ruleset is part of this change.

Merge methods keep the repository defaults (merge, squash and rebase all allowed);
`--squash` is what the auto-merge workflow requests, matching how this repository
has been merged.

## Tested by

`tests/ci-workflows.test.js` parses every workflow with a real YAML parser and
asserts the contract above: reusable input/secret compatibility, concurrency
groups, path filters, main-gated publishing, the `--latest=false` rule for
standalone apps, secret handling, and the auto-merge guardrails.
