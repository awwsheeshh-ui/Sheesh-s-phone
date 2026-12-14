import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = file => readFileSync(path.join(root, file), 'utf8');
const moduleBox = { exports: {} };
vm.runInNewContext(read('web/js/griply-core.js'), vm.createContext({ module: moduleBox }));
const Core = moduleBox.exports;

function empty() {
  return JSON.parse(JSON.stringify(Core.emptyDocument()));
}

test('Griply normalizes V0 root collections into the V1 data envelope without dropping record fields', () => {
  const normalized = Core.normalizeDocument({ tasks: [{ id: 't1', title: 'Keep me', extension: { value: 7 } }], settings: { weekStartsOn: 0 } });
  assert.equal(normalized.schemaVersion, 1);
  assert.equal(normalized.data.tasks[0].extension.value, 7);
  assert.equal(normalized.data.settings.weekStartsOn, 0);
  assert.equal(normalized.data.settings.firstDayOfWeek, 0);
  assert.deepEqual(JSON.parse(JSON.stringify(normalized.data.habits)), []);
});

test('Griply validates required collections, settings and unique non-empty IDs', () => {
  assert.equal(Core.validateDocument(empty()).ok, true);
  const missing = empty(); delete missing.data.events;
  assert.equal(Core.validateDocument(missing).ok, false);
  const duplicate = empty(); duplicate.data.tasks = [{ id: 'same' }, { id: 'same' }];
  assert.match(Core.validateDocument(duplicate).error, /duplicate ID/);
  const emptyId = empty(); emptyId.data.notes = [{ id: ' ' }];
  assert.match(Core.validateDocument(emptyId).error, /without an ID/);
});

test('monthly habit schedules clamp to the final day of short months', () => {
  const habit = { schedule: 'monthly', monthDay: 31 };
  assert.equal(Core.isHabitScheduled(habit, '2025-02-28'), true);
  assert.equal(Core.isHabitScheduled(habit, '2025-02-27'), false);
  assert.equal(Core.isHabitScheduled({ schedule: 'monthly' }, '2025-01-01'), true);
});

test('weekday, weekend and selected weekly schedules use local ISO calendar dates', () => {
  assert.equal(Core.isHabitScheduled({ schedule: 'weekdays' }, '2025-01-06'), true);
  assert.equal(Core.isHabitScheduled({ schedule: 'weekdays' }, '2025-01-05'), false);
  assert.equal(Core.isHabitScheduled({ schedule: 'weekends' }, '2025-01-05'), true);
  assert.equal(Core.isHabitScheduled({ schedule: 'weekly', days: [1, 3] }, '2025-01-06'), true);
  assert.equal(Core.isHabitScheduled({ schedule: 'weekly', days: [1, 3] }, '2025-01-07'), false);
});

test('habit streaks and consistency respect each habit schedule', () => {
  const habit = { schedule: 'weekdays', logs: ['2025-01-03', '2025-01-02', '2025-01-01'] };
  assert.equal(Core.habitStreak(habit, '2025-01-06'), 3);
  assert.equal(Core.habitConsistency(habit, 5, '2025-01-05'), 100);
  assert.equal(Core.habitConsistency({ schedule: 'daily', logs: [] }, 0, '2025-01-05'), 0);
});

test('goal progress uses linked tasks and clamps manual fallback progress', () => {
  const goal = { id: 'g1', progress: 150 };
  assert.equal(Core.goalProgress(goal, []), 100);
  assert.equal(Core.goalProgress(goal, [{ id: 'a', goalId: 'g1', completed: true }, { id: 'b', goalId: 'g1', completed: false }]), 50);
  assert.equal(Core.goalProgress(goal, [{ id: 'x', goalId: 'other', completed: true }]), 100);
});

test('store saves records, repeats completed tasks and updates settings through one validated path', async () => {
  const saved = [];
  const adapter = {
    async load() { return { data: empty(), revision: 0 }; },
    async save(data, revision) { saved.push({ data, revision }); return { ok: true, revision: revision + 1 }; }
  };
  const store = Core.createStore(adapter, { now: () => 1_735_776_000_000 });
  await store.load();
  const added = await store.add('tasks', { title: 'Repeat this', dueDate: '2025-01-01', repeat: 'daily', completed: false });
  assert.equal(added.value.title, 'Repeat this');
  await store.completeTask(added.value.id, '2025-01-01');
  const next = store.list('tasks').find(task => task.sourceTaskId === added.value.id);
  assert.equal(next.dueDate, '2025-01-02');
  assert.equal(next.completed, false);
  await store.updateSettings({ weekStartsOn: 0, theme: 'light' });
  assert.equal(store.snapshot().data.settings.weekStartsOn, 0);
  assert.equal(store.snapshot().data.settings.firstDayOfWeek, 0);
  assert.equal(store.snapshot().data.settings.theme, 'light');
  assert.ok(saved.length >= 4);
});

test('store rejects invalid imports before replacing the current document', async () => {
  const store = Core.createStore({ async load() { return { data: empty(), revision: 0 }; } });
  await store.load();
  await store.add('notes', { id: 'keep', title: 'Current' });
  const invalid = empty(); invalid.schemaVersion = 99;
  await assert.rejects(store.replace(invalid), /Unsupported Griply schema/);
  assert.equal(store.list('notes')[0].id, 'keep');
});

test('ShytStore package bytes, catalog checksum and module metadata agree', () => {
  const manifest = JSON.parse(read('store/manifest.json'));
  const module = JSON.parse(read('store/modules/releases/griply-v1.0.0.json'));
  const app = manifest.apps.find(item => item.id === 'griply');
  const digest = createHash('sha256').update(read('store/modules/releases/griply-v1.0.0.json')).digest('hex');
  assert.equal(module.appId, 'griply');
  assert.equal(module.version, '1.0.0');
  assert.equal(app.platforms.internal.module.sha256, digest);
  assert.equal(app.platforms.internal.module.url, 'https://raw.githubusercontent.com/awwsheeshh-ui/Sheesh-s-phone/main/store/modules/releases/griply-v1.0.0.json');
  assert.equal(app.platforms.internal.available, true);
  assert.equal(app.platforms.android.available, true, 'the standalone APK is advertised');
  assert.match(String(app.platforms.android.apkUrl), /griply-v1\.0\.0\/griply-android-v1\.0\.0\.apk$/);
  assert.match(module.assets.js, /window\.GriplyCore/);
});

test('standalone and inbuilt editions share scripts, package identity and native backup registration', () => {
  const html = read('web/index.html');
  const standaloneHtml = read('griply-standalone/src/main/assets/index.html');
  const manifest = read('griply-standalone/src/main/AndroidManifest.xml');
  const app = read('web/js/app.js');
  const native = read('griply-standalone/src/main/java/com/awwsheeshh/griply/GriplyReminderReceiver.kt');
  const backup = read('android/app/src/main/java/com/awwsheeshh/sheeshsphone/backup/GriplyBackupModule.kt');
  const registrar = read('android/app/src/main/java/com/awwsheeshh/sheeshsphone/backup/BackupModulesBuiltin.kt');
  assert.match(html, /id="griplyView"/);
  assert.match(html, /data-open="griply"/);
  assert.match(standaloneHtml, /__GRIPLY_STANDALONE = true/);
  assert.match(standaloneHtml, /griply-core\.js/);
  assert.match(standaloneHtml, /griply-app\.js/);
  assert.match(manifest, /POST_NOTIFICATIONS/);
  assert.match(native, /fun loadSnapshot/);
  assert.match(native, /fun saveSnapshot/);
  assert.match(backup, /class GriplyBackupModule/);
  assert.match(registrar, /registry\.register\(GriplyBackupModule\(gateway\)\)/);
  assert.match(app, /GriplyApp\?\.open/);
});
