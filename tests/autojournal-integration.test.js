// Static guarantees for the Autonomous Journal integration: it is a separate subsystem inside the Journal
// app, never writes to source apps or the Personal Journal, and is covered by (only) its own backup module.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const read = p => readFileSync(p, 'utf8');
const AJ = ['autojournal-core.js', 'autojournal-pages.js', 'autojournal-art.js', 'autojournal-engine.js', 'autojournal.js'].map(f => 'web/js/' + f);
const KT = read('android/app/src/main/java/com/awwsheeshh/sheeshsphone/backup/BackupModulesBuiltin.kt');

test('Autonomous Journal scripts and styles are wired into the app after Journal 2', () => {
  const html = read('web/index.html');
  let last = html.indexOf('/js/journal2-editor.js');
  for (const f of ['core', 'pages', 'art', 'engine', '']) { const i = html.indexOf('/js/autojournal' + (f ? '-' + f : '') + '.js'); assert.ok(i > last, f || 'ui'); last = i; }
  assert.ok(html.includes('/css/autojournal.css'));
  for (const f of AJ) assert.ok(existsSync(f), f);
  for (const f of ['caveat-latin-700-normal.woff2', 'caveat-latin-500-normal.woff2', 'patrick-hand-latin-400-normal.woff2']) assert.ok(existsSync('web/fonts/' + f));
});

test('Journal 2 (the Personal Journal) is only given an entry point; its storage and endpoint are untouched', () => {
  const j2 = read('web/js/journal2.js');
  const refs = j2.split('\n').filter(l => /autojournal|AutoJournal|openAuto|Autonomous/i.test(l));
  assert.ok(refs.length >= 3 && refs.length <= 10, 'small, additive hook: ' + refs.length + ' lines');
  for (const must of ["endpoint = 'claude_journal2'", "'shytphone-journal2-local-v1'", "'shytphone-journal2-conflict-backup-v1'", 'const LIMIT = 850000']) assert.ok(j2.includes(must), must);
  for (const f of AJ) { const src = read(f); assert.doesNotMatch(src, /claude_journal|journal2|ShytphoneJournal2|ShytphoneClaudeJournal|shytphone-journal|journal_media/, f + ' must not touch Personal Journal storage, endpoints or globals'); }
  assert.doesNotMatch(read('tgcloud/endpoints/autonomous_journal.js'), /claude_journal|journal_media/);
});

test('the update engine reads source apps through read-only means and never writes to them', () => {
  const engine = read('web/js/autojournal-engine.js');
  assert.doesNotMatch(engine, /Shytphone(Habits|Goals|Todos|Records|Refocus)\.(upsert|create|update|remove|setEntry|setGoal|setProgress|linkHabit|linkTodo|setGoalLink|open)\b/);
  assert.doesNotMatch(engine, /localStorage\.(setItem|removeItem)/, 'all writes go through the namespaced store');
  assert.doesNotMatch(engine, /fetch\(|XMLHttpRequest|Serverless\.call\('(goals|todos|sheeshlyf|shytlyf|notes)/, 'only the journal\'s own endpoint is called');
  assert.match(engine, /tg\.Serverless\.call\('autonomous_journal'/);
  assert.match(engine, /ShytphoneRefocus\.snapshot/); assert.match(engine, /ShytphoneHabits\.list/); assert.match(engine, /ShytphoneGoals\.all/); assert.match(engine, /ShytphoneTodos\.list/);
  assert.match(read('web/js/refocus.js'), /snapshot: \(\) => \(\{ sessions: S\.sessions\.map/);
  assert.match(read('web/js/refocus.js'), /offMs: a\.offMs \|\| 0, breaks: a\.breaksUsed \|\| 0/, 'new Re-Focus sessions record their break data');
  assert.match(read('web/js/refocus.js'), /shytphone-refocus-changed/);
  assert.doesNotMatch(read('web/js/refocus-pro.js'), /autojournal/i);
});

test('page elements are independent vector records, not images', () => {
  for (const f of AJ) assert.doesNotMatch(read(f), /toDataURL|drawImage|<img|html2canvas|foreignObject/, f);
  assert.match(read('web/js/autojournal-art.js'), /data-id/); assert.match(read('web/js/autojournal-pages.js'), /stable id/);
});

test('backup: the new module covers the real namespace only and no existing module claims it', () => {
  assert.match(KT, /class AutonomousJournalBackupModule/); assert.match(KT, /registry\.register\(AutonomousJournalBackupModule\(gateway\)\)/); assert.match(KT, /"autonomous_journal",/);
  const body = KT.slice(KT.indexOf('class AutonomousJournalBackupModule'), KT.indexOf('// ---- 8. Music Library'));
  assert.match(body, /listKvEntries\(listOf\("shytphone-autojournal-v1:"\)\)/);
  assert.match(body, /restoreKvMap\(obj, gateway, context\.scope, "shytphone-autojournal-v1:"\)/, 'restore filters out keys outside its own versioned namespace');
  assert.doesNotMatch(body, /autojdemo/);
  const lists = [...KT.matchAll(/listKvEntries\(\s*listOf\(([^)]*)\)/g), ...KT.matchAll(/private val kvPrefixes = listOf\(([^)]*)\)/g)];
  const prefixes = lists.flatMap(m => [...m[1].matchAll(/"([^"]+)"/g)].map(x => x[1]));
  const real = 'shytphone-autojournal-v1:meta', demo = 'shytphone-autojdemo-v1:meta';
  assert.deepEqual(prefixes.filter(p => real.startsWith(p)), ['shytphone-autojournal-v1:'], 'only the new module matches the real keys');
  assert.deepEqual(prefixes.filter(p => demo.startsWith(p)), [], 'no module backs up the demo sandbox');
  assert.ok(prefixes.includes('shytphone-journal') && prefixes.includes('claude-journal'), 'the Personal Journal module keeps its original prefixes');
  const doc = read('docs/BACKUP_ARCHITECTURE.md'); assert.match(doc, /autonomous_journal/);
});

test('documentation and licences ship with the feature', () => {
  assert.ok(existsSync('docs/AUTONOMOUS_JOURNAL.md')); assert.match(read('docs/vendor-licenses.md'), /Caveat/);
});
