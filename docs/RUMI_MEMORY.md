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
Deleting removes the text from the in-memory list and rewrites every store. If the
deleted memory was ever handed to the model (tracked per-memory in `providedEver`,
persisted in chatmeta, capped at 200 ids), deleting it also resets the **active
native conversation** — the LiteRT-LM KV cache that could still "remember" the text
— without unloading or reinitialising the 2.6 GB model. A memory the model never saw
needs no reset, and the code says so instead of resetting anyway. the DB sets
`PRAGMA secure_delete=ON` so freed pages are overwritten (tested on a real SQLite file). No hash
tombstones. "Don't suggest this again" is a separate, visible rule that stores the text you chose to
suppress, listed and removable in Memory, and excluded from backups. Flash wear levelling means no
forensic guarantee; the UI says "removed from this device", not "unrecoverable".

## Prompting honesty
Per-turn context is labelled **"Provided to Rumi for this reply"**. We cannot know whether the model used a
note. Rumi's identity lives only in `RumiPersona.SYSTEM_INSTRUCTION` (a test fails on duplicates).

**Privacy split.** Two decisions that used to share one flag now have separate ones:
* a note the **user marked private** is *never* provided to the model — no toggle,
  no consent screen, no exception (`userPrivate`, enforced in `retrieve()`);
* an **auto-detected sensitive** note lives in the same device-only partition but
  follows the existing "allow sensitive in prompt" switch, because that switch is
  exactly the consent it asks for.

**Session summary.** After each AI reply the chat stores one line
(`user ask → first sentence of reply`, ≤220 chars) in persisted chatmeta. On restart
it is restored and composed into the context block as "Earlier in this conversation,
in brief: …" — conversational continuity without replaying the thread into the
window. **Compaction is never silent**: when notes don't fit the context budget, the
prompt itself says how many were omitted. Retrieval also drops near-duplicates
(>85% token overlap), so the same fact can't occupy two prompt lines.

**Task phrasings (device round).** "list all todo", "show my pending task",
"my tasks" parse to `todo.list`; "mark/makr … as complete/done" (typo-tolerant
verbs) parse to `todo.complete`. A completion target that is only filler words
("my todo", "hi todo") resolves to the single open task, or lists the open tasks
and asks when there are several — confirmation and Undo still guard the write.

**Empty tool turns.** When the model calls tools and then writes no prose, the
chat shows the tool data itself, unparaphrased and labelled as raw tool output,
instead of an apology. The composed context also carries answering rules: use a
saved note when it answers, tasks ≠ reminders (list_open_tasks /
get_today_overview for tasks, list_reminders only for time-based alerts), and
call tools only for live data.

**Alarms.** "set alarm for 7:20 am" and "wake me at 6:30 am" are parsed by the
deterministic intent engine into `reminder.create` actions (confirmation + Undo like
every write); a time-less "set alarm" asks a clarifying question instead of reaching
for the model.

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

**Native catch-up (round 14).** `RumiNudgeWorker` (WorkManager, unique periodic,
15 min — the minimum period) keeps nudges alive when OEM killers have taken the
WebView down. It reads the same policy the web layer synced via `syncContext`,
takes one Usage-Access sample per run into a rolling 8-sample prefs window, and
evaluates `RumiNudgePolicy.kt` — a line-for-line port of `rumi-policy.js` with the
same refusal order, same defaults, same 2-line message rotation and the same
honesty sentence ("Usage can't tell me what you were actually doing…"). Delivery is
the existing bubble path (`RumiReminderScheduler.deliverNudge` → ledger → overlay),
with native `start_study`/`dismiss`/`pause` quick actions. **The model is never
loaded by the worker**: a nudge is policy plus usage statistics, not inference.
Scheduled at boot (`RumiBootReceiver`) and whenever the Rumi plugin loads.

## Bubble quick actions

The speech-bubble window is `FLAG_NOT_TOUCHABLE` by design so Rumi underneath
keeps her gestures; a device run caught the consequence — quick-action buttons
rendered but every tap fell through. The flag now flips with the content:
touchable while the bubble carries buttons, pass-through again when it hides or
is acted on (`applyBubbleTouchability`). Buttons still allow-list ≤3 actions,
≤24 chars.

A bubble that asks something needs a way to answer it. The outbox, allow-list
and action cards existed since the unification work; the buttons on the overlay
itself did not (`RumiFloatingService` was deliberately left alone at the time,
because a UI change in a 1,700-line service could not be verified without a
device). They are drawn now.

* **One allow-list, two sides.** Seven ids: `open_chat`, `open_tasks`,
  `open_memory`, `start_study`, `pause_nudges`, `snooze_reminder`, `dismiss`.
  `rumi-outbox.js` strips anything else on enqueue; `RumiFloatingService`
  parses the payload and drops ids outside `ALLOWED_BUBBLE_ACTIONS`;
  `RumiPlugin.react` filters again at the plugin boundary. A test asserts the
  native set equals the web set, so an id can never be enqueued with no effect
  or drawn with no meaning.
* **Drawing.** At most three buttons, added as a row inside the existing speech
  card (`bubbleContainer`), labelled from the payload (`label`, falling back to
  the id, capped at 24 chars). A bubble carrying buttons stays up for at least
  12 s instead of the caller's duration — a question that vanishes mid-reach is
  worse than no question.
* **Effects.** `dismiss` hides the bubble. `snooze_reminder` calls
  `RumiReminderScheduler.handleAction(…, ACTION_SNOOZE)` — the same path the
  notification action uses, so a snooze is a snooze everywhere. `handleAction`
  now returns `Boolean`; when it returns false (unknown reminder, stale
  generation, or a non-`task` kind) the bubble says *"Nothing to snooze — that
  one already moved on."* instead of pretending. The remaining ids deep-link
  through `BUBBLE_ROUTES` with the `rumi_route` extra `MainActivity` already
  reads, so the web layer stays the single owner of navigation: AI routes land
  inside the Rumi AI hub (`rumi-chat` → chat page, `memory`, `nudges`), tasks on
  To-do, `study` starts a focus session.
* **Where actions come from.** Reminder delivery attaches `snooze_reminder`
  (only for `kind == "task"`, matching what can actually be snoozed), `dismiss`
  and `open_tasks`. Nudges and chat replies attach whatever the outbox entry
  carried; `rumi-chat-ui.js` maps ids to readable labels when it calls
  `rumiOverlay.react`.

Not verified on a device: the buttons have never been tapped on real hardware,
so their size, spacing and reachability from the companion are unproven even
though the routing and filtering are test-covered.

## Known limits
* The native nudge worker delivers fixed policy text; contextual, model-written
  accountability messages still need the app in the foreground.
* `RumiNudgeWorker`'s usage sampling and bubble delivery are not yet verified on a
  device (no hardware here); the policy maths is JVM-test-covered.
* Overlay-bubble quick-action buttons are drawn but unverified on hardware (see above): the allow-list,
  filtering, snooze path and routing are test-covered, the pixels are not.
* Memory-release (current RSS/PSS) acceptance is part of the pending device gate; `VmHWM` must not be used.
