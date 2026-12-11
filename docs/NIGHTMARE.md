# Nightmare

Nightmare is an always-on question gate for the apps *you* choose. Open a
protected app and Orbie (whoever the active Orbie is) asks one question; answer it
right and that one app opens for the length you pick, or give up and it stays
closed. It runs with or without a REGAIN session, and it never changes REGAIN or
Rumi.

It is not a focus mode, a timer, a launcher or a replacement for REGAIN. It is a
separate access-control layer.

```
launcher tile / Shytstore  ──▶  #nightmareView  (settings: apps, packs, rules, history)
                                        │
Android: NightmareService (accessibility, window-state only)
        └─ NightmareEngine.decide(pkg, now) ──▶ NightmareGateActivity
                                                ├─ bundled gate page (assets/public/nightmare-gate.html)
                                                ├─ NightmareBank (validate / mark / choose)
                                                └─ grant → relaunch that one app
```

## What was reused instead of rebuilt

| Existing thing | How Nightmare uses it |
| --- | --- |
| Orbie characters (`web/js/blue-art.js`, `companion-art.js`, `SheeshMascot`) | The gate draws the **active** Orbie — the same artwork, expressions and live jelly renderer the rest of the phone uses. Orbie is never replaced by an image or an emoji. |
| Enforcement pattern from Re-Focus (`RefocusAccessibilityService`, `RefocusBlockActivity`) | Nightmare mirrors the proven shape (accessibility event → decision → block/gate activity) in its own package, its own service and its own storage. |
| Shytstore catalog + update plumbing | Nightmare ships as a built-in Shytstore app and its question packs are published through the same repository releases. |
| Rumi visibility state (`RumiPreferences`, floating service) | **Not touched.** The gate renders Orbie inside its own activity, so her floating window and saved state are exactly what they were before and after. |
| Backup modules (`BackupModulesBuiltin`) | Nightmare is device-local by design (see Privacy); its state is deliberately not part of the cloud backup. |

## Data and storage

All Nightmare state lives in one SharedPreferences file (`nightmare_native`),
separate from Re-Focus (`refocus_native`) and Rumi:

| Key | Contents |
| --- | --- |
| `nightmare.settings` | enabled, protected package list, access lengths, cooldown minutes, auto-update switch |
| `nightmare.packs` | installed packs (data only), each with `source` = `manual` or `shytstore`, `enabled`, `installedAt` |
| `nightmare.access` | `grants` and `cooldowns`, both `packageName → epoch millis` |
| `nightmare.history` | newest-first gate log (max 400) |
| `nightmare.seen` | recently used question ids (max 300) |

Access is stored as an **absolute wall-clock time**, never a countdown. A granted
15 minutes keeps running while the app is in the background, the screen is off or
the process is killed, and it has already expired after a reboot. There is no
timer to pause, resume or renew.

## Enforcement, honestly

- **Mechanism:** an Accessibility Service that subscribes to
  `typeWindowStateChanged` only. It learns *which package* came to the front and
  nothing else: `canRetrieveWindowContent="false"`, no view ids, no text, no URLs,
  no screenshots.
- **Consent:** the user turns it on in Android Settings → Accessibility. The
  service description says exactly what it sees.
- **Gate:** the service goes home, then raises `NightmareGateActivity` over the
  launcher. The protected app is never left running underneath, and after a
  correct answer *only that package* is relaunched.
- **Limits, stated plainly:** Android does not let an app force-stop another app.
  Any accessibility-based gate can be bypassed by disabling the service, and some
  manufacturers kill background services aggressively. Nightmare refuses to hide
  that: the settings screen shows the permission state, and `Turn Nightmare off
  everywhere` clears every grant and cooldown immediately.
- **Not claimed:** nothing here has been run on a physical Android device from
  this workspace. The Kotlin logic is unit-tested on the JVM, the whole module is
  compiled in CI, and the gate UI is driven in jsdom — but "reliable on your phone"
  still needs a device test (see *Test evidence*).

## Question engine

`web/js/nightmare-core.js` and `android/.../nightmare/NightmareBank.kt` are the two
implementations of the same rules, and both are checked against
`tests/fixtures/nightmare-cases.json`, so they cannot drift apart silently.

- **Empty by default.** No question content ships in the APK and nothing installs
  itself.
- **Seven types**, each with its own answer control and marking:
  `single_select`, `multi_select`, `true_false`, `assertion_reason`,
  `match_pairs`, `numerical` (with tolerance), `statement_based`.
- **Selection** avoids ids in the recently-seen ring while alternatives exist, and
  falls back to the whole filtered set when history covers it. Subject / chapter /
  difficulty filters are supported for future strategies.
- **Validation** is all-or-nothing: one bad option, an unknown correct answer, a
  duplicate id or a pack written for a newer engine rejects the whole pack with a
  reason, and the installed packs are untouched.

## Shytstore distribution (both paths)

1. **Manual import** — paste JSON or pick a file in *Nightmare → Question packs*.
2. **Automatic** — Nightmare reads `store/question-packs/manifest.json` over HTTPS
   (host allow-list: `raw.githubusercontent.com`, `github.com`,
   `objects.githubusercontent.com`), installs only *newer, compatible* packs whose
   SHA-256 matches, and writes the pack only after validation. A failed download,
   a truncated file or a tampered byte leaves the previous copy working. Manually
   imported packs are never replaced by a download. Question history is separate
   from packs and survives every update.

Adding questions never needs an APK update; a new question *renderer* does, and
this document says so instead of pretending otherwise.

## REGAIN independence

Nightmare never starts, stops, reads or writes REGAIN. Both may protect the same
app: REGAIN's decision comes from `RefocusEngine`, Nightmare's from
`NightmareEngine`, and access is only possible when both allow it. This is
asserted in the unit tests (separate storage keys, separate decisions).

## Settings

*Nightmare* screen: master switch, permission status, protected apps (installed app
list with a switch each; study and essential apps are never pre-selected),
access lengths, wrong-answer cooldown, question packs (import / enable / remove /
check Shytstore), access history, gate preview, and
*Turn Nightmare off everywhere*.

## Test evidence

| Layer | How | Result |
| --- | --- | --- |
| Question rules (web) | `tests/nightmare-core.test.js` — settings cleaning, empty bank, 12 malformed packs, duplicate ids, every type marked against the shared fixtures, history-aware selection, per-app grants/cooldowns/expiry, Orbie's reaction table | 11/11 |
| Gate UI | `tests/nightmare-gate.test.js` — jsdom with the real scripts: Orbie above the question, options below, correct → explanation → lengths → grant, wrong → answer + cooldown and no unlock, double-tap lock, give-up, empty bank | 7/7 |
| Pack distribution | `tests/nightmare-packs.test.js` — schema shape, example pack validates, template is never auto-installed, manifest safety | 5/5 |
| Question rules (Kotlin) | `NightmareUnitTest` — same fixtures marked by `NightmareBank`, invalid packs, per-app access, revoke, store merge rules, allow-listed hosts, checksum mismatch, offline, current-version skip | runs in CI (`testDebugUnitTest`) |
| Whole module | CI `verify-and-build-debug` compiles the service, activity, plugin and manifest | CI |
| Physical device | **not performed** — needs a real phone with the accessibility service enabled | open |

## Privacy

Nightmare processes only the package name of the app coming to the front. It
stores no app content, sends no usage data anywhere, and its only network access
is fetching the question-pack manifest and packs from the repository's own GitHub
host. Everything else is local, and turning Nightmare off clears the grants and
cooldowns immediately.
