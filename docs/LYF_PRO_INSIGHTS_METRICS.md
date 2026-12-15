# Sheesh's Lyf Pro — Insights metric audit

Every number on the Insights page is computed by `SheeshLyfProCore.insights.buildInsights`
(`web/js/lyf-pro-core.js`, pure functions, unit-tested in `tests/lyf-pro-insights.test.js`).
`web/js/lyf-pro.js` only reads the existing stores and draws the result.

## Sources (read-only; no new storage key, no schema change, no backend)

| Data | Reached through | Fields used |
| --- | --- | --- |
| To-Dos | `ShytphoneTodos.list()` | `completed`, `completedAt` (ms), `created` (ms), `due` (`YYYY-MM-DD`), `id` |
| Habits | `ShytphoneHabits.list()` (non-archived) | `entries[{date,done,value}]`, `schedule`, `startDate`, `deadline`, `trackType`, `target` |
| Goals | `ShytphoneGoals.all()` / `listTasks()` | `progress`, `progressHistory[{date,value}]`, `achievements[{id,kind,at}]`, task `todoId` / `habitId` |
| Syllabus Tracker | `ShytphoneRecords.trackerTree()` + the account-scoped `progress-records-v1` store (same read `listLinkableTrackers` already does) | chapter `done`, `link.todo.id`, chapter `events[{done,at}]` |

## Conventions

* **Days are local calendar days** (`ymd()`, the app's existing convention). Timestamps
  (`completedAt`, `achievement.at`, Tracker `event.at`) are converted with the device's local
  time before being placed on a day; nothing is sliced from a UTC/ISO string.
* **Ranges** 7 / 30 / 90 days include today. The *previous period* is the equally long window
  immediately before it. *All time* starts at the first real record and has no comparison.
* A range button is only offered when the history can fill it (30d needs >7 days of records,
  90d needs >30). A window never starts before the first record (`history starts <date>` is shown).
* **A comparison is shown only if records exist on or before the first day of the previous
  period**; otherwise the UI says "Not enough data yet". Deleted items have no history.
* Charts use 1-day buckets up to 31 days and 7-day buckets (aligned to today) beyond that.
* Archived habits are ignored (the same as the rest of Lyf Pro). Deleted items cannot be shown.

## Metrics

| Metric | Numerator / denominator | Notes |
| --- | --- | --- |
| Goal progress (card) | mean of each goal's current `progress` | Same value as the Goals screen. Comparison = same goals' recorded value at the end of the previous period vs now, only for goals with recorded history that early. |
| Habit consistency | completed ÷ scheduled occurrences of active habits in the range | Identical rules to `habitStats`: today is pending (never missed), future days ignored, honours start date / deadline / schedule. Occurrence-weighted across habits. A unit test asserts parity with `habitStats`. |
| Tasks completed | To-Dos with `completed` and `completedAt` on a day in range | Reopened To-Dos have `completedAt = 0` and are not counted. Completed To-Dos with no timestamp are reported as "undated" and left off the timeline. To-Dos linked to a Tracker chapter/task are counted under Syllabus only. |
| Syllabus | chapters done ÷ all chapters (all syllabi, from `trackerTree`) | Timeline places a done chapter on the day of its latest `done:true` event; chapters done without an event are "undated" (counted in the total, not on the timeline). Re-opened chapters are not counted. |
| Active streak | longest current streak among active habits | From `habitStats`. "Best ever" is the best streak across habits. |
| Achievements | goal `achievements` whose `at` falls in range | Dated by unlock time. |
| Goal milestones (activity category) | milestone / subgoal / goal-task achievements in range | Goal tasks that mirror a To-Do (`todoId`) or habit (`habitId`) are skipped (already counted as Tasks / Habits). Tracker completions are skipped (Syllabus). |
| Goal progress chart | `progressHistory`, last record per day, held until the next record | A goal needs **two recorded changes** to be charted. The live `progress` closes the series at today but is not counted as a record. No value is shown before the first record. |
| Heatmap | total of the four activity categories per day | Level 0 = none; with ≤4 items on the busiest day each item is a level, otherwise levels are quarters of the busiest day. Legend lists the actual count ranges. |
| To-Do status | completed / overdue (open, due < today) / due today / other open | Current snapshot. |
| Due in range | To-Dos whose `due` is in range: done on time (`completedAt` day ≤ due), late, done (date unknown), still overdue, open and due later | |
| Weekday rhythm | completions on a weekday ÷ number of that weekday in range | Hidden unless the range is ≥14 days and has ≥10 completions. "Busiest" only if unique. |
| Most consistent / room to grow | habit consistency in range | Only with ≥2 habits that each have ≥7 scheduled days. |

## Known limitations

* Goal tasks that are not linked to a To-Do have no completion timestamp; their completion is
  represented only through the goal's achievement events.
* Tracker completions made before the Tracker recorded events are counted in totals but cannot be dated.
* A deleted goal/habit/To-Do disappears from history because the app does not keep tombstones.
