# Rumi companion: privacy and backup boundary

The AI assistants that used to read this boundary — Orbi AI's chat, memory, intents, actions, outbox,
proactive policy and on-device model, and Claude AI's runtime — are **removed**. There is no model in
the app, no provider credential, no prompt path and no AI chat store to protect.

What remains is the companion itself: the Orbies, their wardrobe, animations, floating overlay,
toolkit actions and Rumi Daily's templated check-ins, briefings and reports. Those are rules and
templates, not inference.

## Modules (web, `web/js/`)

| File | Role |
| --- | --- |
| `rumi-home.js` | Orbies home: pet care, identity, personality, wardrobe |
| `mascot.js`, `companion.js`, `companion-brain.js`, `companion-art.js` | The one mascot: art, behaviour, animations |
| `rumi-daily.js`, `rumi-daily-core.js` | Daily check-in, briefings, evening report, Study Mode, line templates |

Native: `RumiCompanionStore.kt` (partitions, file store, SQL, merge), `RumiCompanionPlugin.kt`
(storage/capability bridge — no life-data writes), `RumiDailyPlugin.kt`, `RumiDailyReportScheduler.kt`,
`RumiNudgePolicy.kt`, `RumiExactAlarms.kt`. Life data is changed only through the app adapters
(`ShytphoneTodos`, `ShytphoneGoals`, `ShytphoneClaudeJournal`, `RumiIntegration.stopFocus`);
`kv_store`/`app_snapshots` are never written.

## Backup boundary

Android Auto Backup copies **files and whole database files**. It cannot exclude one table of
`sheesh_phone.db`. The boundary is therefore between storage locations:

| Data | Location | Auto Backup / device transfer | In-app backup |
| --- | --- | --- | --- |
| Ordinary memories, consent switches | table `rumi_docs` in `sheesh_phone.db` | **Included** (whole DB file) | module `rumi_memory` |
| Private/sensitive memories | `noBackupFilesDir/rumi-private/private.json` | Excluded | Excluded |
| Delivery ledger | SharedPreferences `rumi_delivery_ledger_v1` | Excluded by rule | Excluded |

`rumi_ai_backup_rules.xml` / `rumi_ai_full_backup.xml` list `rumi-private/` explicitly (belt
and braces: `noBackupFilesDir` is never backed up anyway). The in-app module imports by id (newer
`updatedAt` wins), drops anything flagged private/sensitive, and can never switch implicit learning on.
Tests: `RumiCompanionUnitTest`.

## Consent

* "Remember that …" saves immediately. Credentials (passwords, PINs, OTPs, keys) are **refused**.
  Other sensitive text is kept only on explicit request, in the private partition.
* Nothing in the companion sends text to a model or a cloud provider, because there is neither.

## Removed, and what replaced them

| Removed | Replaced by |
| --- | --- |
| Orbi AI app (`web/js/rumi-ai*.js`, `rumi-chat*.js`, `orbi/`) | — |
| Claude AI app (`web/js/claude-rumi/`, `rumi2/` native) | — |
| On-device model (`rumi-ai/`, `rumi2-ai/` Gradle modules, model download UI) | — |
| Provider API keys (`OrbiSecrets` Keystore vault) | — |
| Memory/intents/actions/outbox/policy runtime (`rumi-*-core.js`) | Rumi Daily's own templates |
| AI diagnostics backup module (`rumi_ai_diagnostics`) | — |
