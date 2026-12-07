# Rumi memory, chat, actions and proactive companion

Base: `main` @ `7d42fee` (the blueprint was written against `dfff110`; the only intervening change was
the AI acceptance-gate sequencing/visibility work, which this update does not touch).

> **Device status: NOT RUN / PENDING DEVICE VERIFICATION.** Nothing here claims that Gemma inference,
> performance, battery, thermals, offline operation, alarm punctuality or Doze behaviour was verified on
> a physical phone. Memory, tasks, reminders and chat commands do not depend on the model.

## Modules (web, `web/js/`)
| File | Role |
| --- | --- |
| `rumi-memory-core.js` | Memory CRUD/search/pin/retrieval, consent, sensitive filter, review inbox |
| `rumi-intents.js` | Deterministic parser → fixed `INTENT_TYPES` (runs before any LLM) |
| `rumi-actions.js` | Allow-listed executor: confirmation, stable action ids, idempotency, Undo |
| `rumi-outbox.js` | Durable bubble outbox: stable ids, lease/retry/expiry, ack, bubble-action allow-list |
| `rumi-policy.js` | Proactive policy: quiet hours, cooldown, daily limit, labels, explanation |
| `rumi-chat.js` | Persistent conversation, model health, per-turn context (no persona text) |
| `rumi-chat-ui.js` | Chat / Memory / Nudges screens; uses the existing overlay via `rumiOverlay.react` |

Native: `RumiPersona.kt` (the one persona), `RumiCompanionStore.kt` (partitions, file store, SQL, merge),
`RumiCompanionPlugin.kt` (storage/capability bridge — no life-data writes), `RumiExactAlarms.kt`.
Adapters were extended additively (`ShytphoneTodos.removeFromRumi/restoreFromRumi`,
`ShytphoneGoals.createFromRumi/removeFromRumi/setProgressFromRumi`,
`ShytphoneClaudeJournal.createRumiNote/removeRumiNote`, `RumiIntegration.stopFocus`).
Life data is changed only through those adapters; `kv_store`/`app_snapshots` are never written.

## Backup boundary (what is and is not backed up)
Android Auto Backup copies **files and whole database files**. It cannot exclude one table of
`sheesh_phone.db`. The boundary is therefore between storage locations:

| Data | Location | Auto Backup / device transfer | In-app backup |
| --- | --- | --- | --- |
| Ordinary memories, consent switches | table `rumi_docs` in `sheesh_phone.db` | **Included** (whole DB file) | module `rumi_memory` |
| Private/sensitive memories | `noBackupFilesDir/rumi-private/private.json` | Excluded | Excluded |
| Review inbox, chat history, outbox, action ledger, nudge settings/state, "don't suggest" rules | `noBackupFilesDir/rumi-private/*.json` | Excluded | Excluded |
| Delivery ledger | SharedPreferences `rumi_delivery_ledger_v1` | Excluded by rule | Excluded |
| Model | `filesDir/rumi-ai/` | Excluded | Excluded |

`rumi_ai_backup_rules.xml` / `rumi_ai_full_backup.xml` list `rumi-ai/` and `rumi-private/` explicitly (belt
and braces: `noBackupFilesDir` is never backed up anyway). The in-app module imports by id (newer
`updatedAt` wins), drops anything flagged private/sensitive, and can never switch implicit learning on.
A user who wants a memory kept out of every backup marks it private (or says something sensitive, which is
routed there automatically). Tests: `RumiCompanionUnitTest`.

## Consent and learning
* "Remember that …" saves immediately. Credentials (passwords, PINs, OTPs, keys) are **refused**.
  Other sensitive text (health, finance, IDs, identity, location, contact) is kept only on explicit
  request, in the private partition, and is withheld from prompts unless the user allows it.
* Implicit learning: master switch **OFF**; each category defaults to **Ask**; sensitive text is never
  extracted or proposed; candidates go to a review inbox unless a category is set to Auto.

## Deletion
Deleting removes the text from the in-memory list and rewrites every store; the DB sets
`PRAGMA secure_delete=ON` so freed pages are overwritten (tested on a real SQLite file). No hash
tombstones. "Don't suggest this again" is a separate, visible rule that stores the text you chose to
suppress, listed and removable in Memory, and excluded from backups. Flash wear levelling means no
forensic guarantee; the UI says "removed from this device", not "unrecoverable".

## Prompting honesty
Per-turn context is labelled **"Provided to Rumi for this reply"**. We cannot know whether the model used a
note. Rumi's identity lives only in `RumiPersona.SYSTEM_INSTRUCTION` (a test fails on duplicates).

## Reminders
Reminders created in chat are To-do tasks with an explicit `remindAt` and `isReminder`, so the existing
reconcile → `RumiReminderScheduler` pipeline is reused. These get `exact:true`: an AlarmManager alarm
(`SCHEDULE_EXACT_ALARM`; inexact-while-idle fallback if denied/revoked) **plus** the existing WorkManager
job. `RumiDeliveryLedger` makes delivery claim-once per (account, id, generation). Re-armed after boot,
time/zone change, app update and exact-alarm permission change. Always shown as best-effort: Doze/OEM
killers, force-stop and revoked permission can delay or drop reminders. Not verified on a device.

## Proactive nudges
Off until enabled. Only user-labelled apps count; unlabelled = neutral. Requires N consecutive samples over
a threshold inside a study window or active session, outside quiet hours, cooldown and daily cap, not
paused. Every decision carries a plain-language explanation ("Why did Rumi message me?"). Delivery uses the
existing overlay (`rumiOverlay.react`); `delivered` ≠ `acked`.

## Known limits
* Nudge evaluation runs in the WebView while the app process is alive; there is no native background
  evaluator yet.
* Overlay-bubble quick-action *buttons* are not drawn by `RumiFloatingService` (no device to verify a UI
  change in a 1,700-line service). The allow-list/outbox foundation and in-app action cards exist.
* Memory-release (current RSS/PSS) acceptance is part of the pending device gate; `VmHWM` must not be used.
