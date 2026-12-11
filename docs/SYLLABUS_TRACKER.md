# Syllabus Tracker

Syllabus Tracker is the renamed Records app: the same account-scoped store, the
same custom trackers, Marks Tracker and Revision Backlog, plus reusable chapter
task templates, a default template per subject and two-way links to Goals and
To-do. It ships twice:

1. **Inside Sheesh's Phone** — the `records` route (kept for data and launcher
   compatibility), labelled *Syllabus Tracker*.
2. **As its own Android app** — `com.awwsheeshh.syllabustracker`, distributed by
   Shytstore, with its own version, release tag and update lifecycle.

## Data and storage

Everything lives in one account-scoped object, exactly as before:

```
shytphone:user:<id>:progress-records-v1   (or shytphone:guest:progress-records-v1)
```

The v2 shape is additive:

```jsonc
{
  "schemaVersion": 2,
  "trackers": [],        // custom progress trackers (unchanged)
  "syllabi": [           // syllabus trackers (unchanged) + per-entity "link"
    {
      "id": "s1", "mode": "subjects",
      "subjects": [{
        "id": "sub1", "name": "Biology",
        "link": { "goal": { "id": "g1", "title": "Complete Biology" } },
        "chapters": [{
          "id": "c1", "name": "Cell cycle",
          "subtasks": [{
            "id": "k1", "name": "PYQ", "done": false, "history": [],
            "fromTemplate": "tpl1",
            "link": { "goal": {...}, "todo": { "id": "td1", "title": "…" } }
          }]
        }]
      }]
    }
  ],
  "revisionItems": [],   // Revision Backlog (unchanged)
  "marksTests": [],      // Marks Tracker (unchanged)
  "templates": [{ "id": "tpl1", "name": "bio default", "tasks": ["Reading", "Topic wise QP", "PYQ"], "createdAt": "…", "updatedAt": "…" }],
  "subjectDefaults": { "biology": { "templateId": "tpl1", "enabled": true }, "chemistry": { "templateId": "", "enabled": false }, "physics": {…}, "custom": {…} }
}
```

`web/js/records-model.js` owns the pure logic — normalisation/migration,
template CRUD and ordering, subject defaults, template application, link
bookkeeping, goal progress, To-do state application, merge-import and
summaries. `web/js/records.js` is the UI and the bridge to the phone's Goals and
To-do APIs. The model is unit tested directly (`tests/syllabus-tracker-model.test.js`).

### Migration rules

- Loading is additive: `normalizeDb` keeps every known legacy array untouched and
  fills in `templates` / `subjectDefaults` when missing. Nothing is deleted,
  rewritten or re-keyed.
- `needsMigration` reports whether a stored object predates v2.
- Importing merges by id (`mergeImport`), so re-importing the same file is
  idempotent and existing entries always win.

## Templates

- **Templates page** (Syllabus Tracker → Templates): create, rename, edit,
  duplicate, delete; add, remove and reorder tasks.
- **Chapter task flow** (chapter → `＋ Add task`): type a task, or pick a
  template and preview its tasks before applying. The subject's enabled default
  template is preselected.
- Applying a template copies the task names into the chapter as independent
  instances (`fromTemplate` records provenance only). Editing or deleting a
  template later never changes tasks already applied — enforced by a test that
  renames and deletes a template after applying it.
- **Subject defaults** (Syllabus Tracker → Subject defaults): Biology, Chemistry,
  Physics and Custom each have a template and an explicit ✓ enabled / ✕ disabled
  switch. Deleting a template clears (never repoints) a default that used it.

## Goals and To-do links

- A subject, chapter or chapter task can carry `link.goal` and `link.todo`.
- **Tracker → To-do:** completing a task calls `window.ShytphoneTodos.update(id,{completed})`.
- **To-do → tracker:** `window.RumiIntegration.subscribe` listens for
  `task.completed` / `task.updated` / `task.created`; `applyTodoState` mirrors the
  state onto the linked entity. It returns an empty list when nothing changed,
  which is what stops the tracker → To-do → tracker round trip from looping.
- **Goal progress:** `goalProgress` derives a percentage from canonical tracker
  state (chapter = all its tasks done, subject = completed chapters, task = done)
  and pushes it with `window.ShytphoneGoals.setProgressFromRumi(goalId, pct)`.
  Relinking replaces the link, so no duplicate goal tasks are created and
  unrelated goal content is never touched.
- Unlinking only removes `link.*`; the To-do item and the Goal are left alone.
- Outside Sheesh's Phone (the standalone app) the link controls explain that
  linking needs the phone app; nothing else changes.

## Backup and restore

- `RecordsBackupModule` (id `records`, module version 2) exports the real
  `progress-records-v1` key — templates, subject defaults and links are inside
  that object, so they travel with the backup — plus the legacy
  `shytphone-records` prefix. Restore is idempotent.
- In-app **Export data** writes a JSON file (and shows the text) and **Import
  data** accepts pasted JSON or a file, merging without overwriting.

## Standalone app

`syllabus-tracker-standalone/` is a small WebView application that bundles the
tracker assets; it never downloads code and needs no network permission.

- Identity: `com.awwsheeshh.syllabustracker`, label *Syllabus Tracker*, TRACKER
  logo as launcher icon (mipmap densities 48-192 px).
- Version: `syllabus-tracker-standalone/version.json` (`version`, `versionCode`,
  `changelog`) is the single source of truth, passed to Gradle as
  `-PSYLLABUS_TRACKER_VERSION_NAME/CODE`.
- Assets: `node scripts/sync-standalone-tracker.mjs` copies `web/js/records*.js`,
  `web/css/app.css` and the logo into the module; CI re-runs it and fails if the
  committed copies are stale, so the APK can never ship a different UI than the
  phone.
- Data: the app keeps its own WebView storage. To move existing Records data
  across, export from Sheesh's Phone (*Syllabus Tracker → Export data*) and import
  it in the standalone app (*Import data*) — the schema is identical, so
  templates, defaults, links, Marks Tracker and custom trackers all carry over.

## Release pipeline

`.github/workflows/build-syllabus-tracker.yml`:

- Triggers: pushes to `main` and PRs touching the module, the tracker JS/CSS or
  the logo; manual dispatch.
- Runs `npm ci`, `npm run check`, `npm test`, `npx cap sync android` (Gradle
  evaluates every included module, including the Capacitor app, so the generated
  Cordova variables must exist first), then always `assembleRelease` for
  signed builds (`assembleDebug` only for PR verification / when signing secrets
  are unavailable, which is never published).
- Verifies package id, `versionCode`, `versionName`, label, and rejects
  `CN=Android Debug` signatures.
- Publishes tag `syllabus-tracker-v<version>` with
  `syllabus-tracker-android-v<version>.apk` and its `.apk.sha256`, always with
  `--latest=false` so GitHub's "latest release" stays a Sheesh's Phone release
  (the phone updater reads `/releases/latest` and needs `release-metadata.json`,
  which only phone releases publish), then patches `store/manifest.json`
  (version, versionCode, apkUrl, sha256, changelog) through the contents API.
- `build-android.yml` ignores pushes that only touch `store/manifest.json`, so
  shipping a Syllabus Tracker update never produces a Sheesh's Phone release.

## Shytstore behaviour

- The catalog entry `syllabus-tracker` carries the logo, description, version,
  changelog and the Android target.
- Shytstore maps catalog ids to their in-phone routes (`re-focus → refocus`,
  `syllabus-tracker → records`) instead of assuming every entry is Re-Focus.
- Install → *Preparing…* → Android confirmation → *Installing…* → *updated to
  vX*. Update → changelog dialog → the same flow. Updating only downloads the
  Syllabus Tracker APK; Sheesh's Phone, other apps and the app's data are
  untouched, and a failed install leaves the previous version working.

## Verified behaviour

`tests/syllabus-tracker-standalone-dom.test.js` boots the bundled
`syllabus-tracker-standalone/src/main/assets/public/index.html` in jsdom with the
bundled scripts only — no phone shell — and drives the real UI: the home screen
renders, a template is created through the editor and persisted, a chapter task
template applies with `fromTemplate` provenance while the template stays
unchanged, and export/import round-trips with a second import changing nothing.
