import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { JSDOM } from 'jsdom';

const ROOT = path.resolve(import.meta.dirname, '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('no external CDN scripts, stylesheets, or font imports remain in web UI', () => {
  const htmlFiles = ['web/index.html', 'web/omnitrix-lockscreen.html'];
  for (const file of htmlFiles) {
    const src = read(file);
    assert.ok(!src.includes('telegram.org/js/telegram-web-app.js'), `${file} must not load telegram-web-app.js CDN`);
    assert.ok(!src.includes('fonts.googleapis.com'), `${file} must not load Google Fonts CDN`);
    assert.ok(!src.includes('cdn.jsdelivr.net'), `${file} must not load jsdelivr CDN`);
    assert.ok(src.includes('/js/platform-bridge.js'), `${file} loads offline platform bridge`);
  }
  for (const name of fs.readdirSync(path.join(ROOT, 'web/css'))) {
    if (!name.endsWith('.css')) continue;
    const css = read(path.join('web/css', name));
    assert.ok(!css.includes('fonts.googleapis.com'), `web/css/${name} must not import Google Fonts`);
  }
});

test('all bundled woff2 font files referenced by fonts.css exist on disk', () => {
  const fontsCss = read('web/css/fonts.css');
  const refs = [...fontsCss.matchAll(/url\(['"]\.\.\/fonts\/([^'"]+)['"]\)/g)].map(m => m[1]);
  assert.ok(refs.length >= 8, 'expected bundled font-face entries');
  for (const file of refs) {
    const full = path.join(ROOT, 'web/fonts', file);
    assert.ok(fs.existsSync(full), `missing font file: web/fonts/${file}`);
    assert.ok(fs.statSync(full).size > 1000, `font file unexpectedly empty: ${file}`);
  }
});

function createStandaloneWindow() {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', {
    url: 'https://localhost/',
    runScripts: 'outside-only'
  });
  const ctx = dom.getInternalVMContext();
  // Seed legacy guest data before loading platform-bridge to verify migration
  dom.window.localStorage.setItem('shytphone:guest:shytphone-notes-v1', JSON.stringify([{ id: 'n1', title: 'Legacy', content: 'Kept' }]));
  vm.runInContext(read('web/js/platform-bridge.js'), ctx, { filename: 'web/js/platform-bridge.js' });
  return dom.window;
}

function callLocal(win, endpoint, input) {
  return new Promise((resolve, reject) => {
    win.Telegram.WebApp.Serverless.call(endpoint, input, (err, res) => {
      if (err) reject(err);
      else resolve(res?.result ?? res);
    });
  });
}

test('platform-bridge boots standalone offline mode and migrates legacy guest storage', async () => {
  const win = createStandaloneWindow();
  assert.ok(win.SheeshPlatform.isStandalone, 'reports standalone mode');
  assert.equal(win.Telegram.WebApp.initDataUnsafe.user.id, 1);
  assert.ok(win.localStorage.getItem('shytphone:user:1:shytphone-notes-v1')?.includes('Legacy'), 'migrates guest keys to local user scope');

  const st = await callLocal(win, 'access', { action: 'status' });
  assert.equal(st.standalone, true);
  assert.equal(st.allowed, true);
  assert.equal(st.lockEnabled, false);
});

test('standalone Omnitrix PIN setup, wrong-PIN rejection, unlock, and toggle work offline', async () => {
  const win = createStandaloneWindow();
  const saved = await callLocal(win, 'access', { action: 'setPin', pin: '4829' });
  assert.equal(saved.ok, true);
  assert.equal(saved.configured, true);

  await callLocal(win, 'access', { action: 'lockNow' });
  const locked = await callLocal(win, 'access', { action: 'status' });
  assert.equal(locked.allowed, false);
  assert.equal(locked.unlocked, false);

  const bad = await callLocal(win, 'access', { action: 'verify', pin: '0000' });
  assert.equal(bad.ok, false);

  const good = await callLocal(win, 'access', { action: 'verify', pin: '4829' });
  assert.equal(good.ok, true);
  assert.equal(good.unlocked, true);

  const unlocked = await callLocal(win, 'access', { action: 'status' });
  assert.equal(unlocked.unlocked, true);
});

test('standalone Serverless compatibility layer persists Notes, To-Do, Goals, Sheesh Lyf 1/2, Journal, and Preferences offline', async () => {
  const win = createStandaloneWindow();

  const noteSave = await callLocal(win, 'notes', { action: 'save', notes: [{ id: 'a1', title: 'Offline Note', content: 'Works' }] });
  assert.equal(noteSave.ok, true);
  const noteLoad = await callLocal(win, 'notes', { action: 'load' });
  assert.equal(noteLoad.notes.length, 1);
  assert.equal(noteLoad.notes[0].title, 'Offline Note');

  const todoSave = await callLocal(win, 'todos', { action: 'save', data: { lists: ['Inbox'], tasks: [{ id: 't1', title: 'Test APK' }] }, revision: 0 });
  assert.equal(todoSave.ok, true);
  const todoLoad = await callLocal(win, 'todos', { action: 'load' });
  assert.equal(todoLoad.data.tasks[0].title, 'Test APK');

  const goalsSave = await callLocal(win, 'goals', { action: 'save', goals: [{ id: 'g1', title: 'Ship Android APK' }], tasks: [], revision: 0 });
  assert.equal(goalsSave.ok, true);
  const goalsLoad = await callLocal(win, 'goals', { action: 'load' });
  assert.equal(goalsLoad.goals[0].title, 'Ship Android APK');

  const lyfSave = await callLocal(win, 'sheeshlyf2', { action: 'save', data: { records: [{ id: 'r1' }] } });
  assert.equal(lyfSave.ok, true);
  const lyfLoad = await callLocal(win, 'sheeshlyf2', { action: 'load' });
  assert.equal(lyfLoad.data.records[0].id, 'r1');

  const jrSave = await callLocal(win, 'claude_journal', { action: 'save', entries: [{ id: 'j1', text: 'Offline entry' }] });
  assert.equal(jrSave.ok, true);
  const jrLoad = await callLocal(win, 'claude_journal', { action: 'load' });
  assert.equal(jrLoad.entries[0].text, 'Offline entry');

  const prefSave = await callLocal(win, 'preferences', { action: 'save', data: { theme: 'light' }, revision: 0 });
  assert.equal(prefSave.ok, true);
  const prefLoad = await callLocal(win, 'preferences', { action: 'load' });
  assert.equal(prefLoad.data.theme, 'light');

  const gal = await callLocal(win, 'gallery', { offset: 0 });
  assert.equal(gal.standalone, true);
  assert.ok(Array.isArray(gal.items));

  const mus = await callLocal(win, 'music', { offset: 0 });
  assert.equal(mus.standalone, true);
  assert.ok(Array.isArray(mus.items));
});

test('standalone note_settings validates PINs securely without exposing salt or pinHash', async () => {
  const win = createStandaloneWindow();
  const st0 = await callLocal(win, 'note_settings', { action: 'status' });
  assert.equal(st0.configured, false);
  assert.equal('pinHash' in st0, false);
  assert.equal('salt' in st0, false);

  const created = await callLocal(win, 'note_settings', { action: 'create', pin: '2468' });
  assert.equal(created.ok, true);
  assert.equal(created.configured, true);

  const st1 = await callLocal(win, 'note_settings', { action: 'status' });
  assert.equal(st1.configured, true);
  assert.equal('settings' in st1, false);
  assert.equal('pinHash' in st1, false);

  const wrong = await callLocal(win, 'note_settings', { action: 'verify', pin: '0000' });
  assert.equal(wrong.ok, false);

  const right = await callLocal(win, 'note_settings', { action: 'verify', pin: '2468' });
  assert.equal(right.ok, true);

  const changed = await callLocal(win, 'note_settings', { action: 'change', currentPin: '2468', newPin: '9753' });
  assert.equal(changed.ok, true);
  assert.equal((await callLocal(win, 'note_settings', { action: 'verify', pin: '9753' })).ok, true);

  const reset = await callLocal(win, 'note_settings', { action: 'reset' });
  assert.equal(reset.ok, true);
  assert.equal((await callLocal(win, 'note_settings', { action: 'status' })).configured, false);
});

test('platform-bridge exposes Rumi overlay controls and AndroidManifest/RumiPlugin exist', async () => {
  const win = createStandaloneWindow();
  assert.ok(win.SheeshPlatform.rumiOverlay);
  assert.equal(win.SheeshPlatform.rumiOverlay.isSupported(), false);
  const manifest = read('android/app/src/main/AndroidManifest.xml');
  assert.ok(manifest.includes('SYSTEM_ALERT_WINDOW'));
  assert.ok(manifest.includes('FOREGROUND_SERVICE_SPECIAL_USE'));
  assert.ok(manifest.includes('RumiFloatingService'));
  assert.ok(fs.existsSync(path.join(ROOT, 'android/app/src/main/java/com/awwsheeshh/sheeshsphone/RumiPlugin.kt')));
  assert.ok(fs.existsSync(path.join(ROOT, 'android/app/src/main/java/com/awwsheeshh/sheeshsphone/RumiOverlayView.kt')));
  assert.equal(typeof win.SheeshPlatform.rumiOverlay.openAppInfo, 'function');
  assert.equal(typeof win.SheeshPlatform.rumiOverlay.syncState, 'function');

  const svc = read('android/app/src/main/java/com/awwsheeshh/sheeshsphone/RumiFloatingService.kt');
  const plugin = read('android/app/src/main/java/com/awwsheeshh/sheeshsphone/RumiPlugin.kt');
  const view = read('android/app/src/main/java/com/awwsheeshh/sheeshsphone/RumiOverlayView.kt');
  const companion = read('web/js/companion.js');

  // One canonical Rumi: the overlay is hidden only by explicit decisions, never
  // merely because Sheesh's Phone is in the foreground (that used to swap in a
  // second, separately rendered in-app Rumi).
  assert.ok(svc.includes('val hidden = RumiPrefs.isHidden(this) || hiddenForCurrentApp || hiddenForCapture'));
  assert.ok(!/RumiPrefs\.isHidden\(this\) \|\| appInForeground/.test(svc));
  // The old double-tap interaction panel is permanently removed. Utilities
  // remain available from the long-press quick-action catalog.
  const toolkitPrefs = read('android/app/src/main/java/com/awwsheeshh/sheeshsphone/RumiToolkitPreferences.kt');
  assert.ok(!svc.includes('showInteractionPanel') && !svc.includes('dismissInteractionPanel'));
  assert.ok(!plugin.includes('openInteractionPanel'));
  assert.ok(toolkitPrefs.includes('"Screenshot"') && toolkitPrefs.includes('"To-do"') && toolkitPrefs.includes('"Quick action"'));
  assert.ok(svc.includes('now - lastTapAtMs in 1L..320L') && svc.includes('Double tap never opens an interface'));
  assert.ok(svc.includes('toolkitController?.openMainToolkit()'));
  assert.ok(fs.existsSync(path.join(ROOT, 'android/app/src/main/java/com/awwsheeshh/sheeshsphone/RumiSharedOverlayView.kt')));
  assert.ok(toolkitPrefs.includes('ACTION_SCREENSHOT') && toolkitPrefs.includes('ACTION_TODO') && toolkitPrefs.includes('ACTION_QUICK'));
  const mainActivity = read('android/app/src/main/java/com/awwsheeshh/sheeshsphone/MainActivity.kt');
  const toolkitController = read('android/app/src/main/java/com/awwsheeshh/sheeshsphone/RumiToolkitController.kt');
  const shytLyfCss = read('web/css/shyt-lyf-redesign.css');
  assert.ok(toolkitController.includes('launchExternalApp(context.packageName, "open_shytlyf_todo")'));
  assert.ok(mainActivity.includes('dispatchShytLyfTodoIntent(intent)') && mainActivity.includes("window.ShytphoneLyf.showTab('todo')"));
  assert.ok(shytLyfCss.includes('--lyf-bg:#cfd2df') && shytLyfCss.includes('#e5a51f') && shytLyfCss.includes('#a697d3'));

  assert.ok(plugin.includes('handleOnStart') && plugin.includes('handleOnStop'));
  assert.ok(plugin.includes('fun openAppInfo') && plugin.includes('fun syncState'));
  assert.ok(view.includes('#FBB7C6') && view.includes('#7B4A3A') && view.includes('#EA4A4F'));
  assert.ok(companion.includes('NAV_H = 12') && companion.includes('syncNativeRumi'));

  // Rumi 2.0 Context Engine, Permissions & Privacy Guarantees
  for (const fn of [
    'openNotificationListenerSettings',
    'openUsageAccessSettings',
    'openAccessibilitySettings',
    'getContextSettings',
    'updateContextSettings',
    'getAppProfiles',
    'saveAppProfile',
    'getContextState',
    'reportInAppTyping'
  ]) {
    assert.equal(typeof win.SheeshPlatform.rumiOverlay[fn], 'function');
  }
  assert.ok(manifest.includes('RumiNotificationListenerService'));
  assert.ok(manifest.includes('RumiTypingAccessibilityService'));
  assert.ok(manifest.includes('RumiBootReceiver'));
  assert.ok(manifest.includes('PACKAGE_USAGE_STATS'));

  const a11yXml = read('android/app/src/main/res/xml/rumi_accessibility_config.xml');
  const a11ySvc = read('android/app/src/main/java/com/awwsheeshh/sheeshsphone/RumiTypingAccessibilityService.kt');
  const notifSvc = read('android/app/src/main/java/com/awwsheeshh/sheeshsphone/RumiNotificationListenerService.kt');
  assert.ok(a11yXml.includes('android:canRetrieveWindowContent="false"'));
  assert.ok(a11ySvc.includes('event.isPassword') && !a11ySvc.includes('event.getText') && !a11ySvc.includes('rootInActiveWindow'));
  assert.ok(!notifSvc.includes('EXTRA_TEXT') && !notifSvc.includes('EXTRA_TITLE'));

  const html = read('web/index.html');
  assert.ok(html.includes('id="rumiCtxEnabled"'));
  assert.ok(html.includes('id="rumiActivityToggles"'));
  assert.ok(html.includes('id="rumiProfileList"'));
  assert.ok(html.includes('id="rumiPermissionsCard"'));
  assert.ok(html.includes('id="rumiPrivacySummary"'));

  // Rumi Radial Toolkit bridge, manifest, privacy & Settings UI checks
  for (const fn of [
    'getToolkitConfig',
    'saveToolkitSlots',
    'restoreToolkitDefaults',
    'openDeviceAdminSettings',
    'consumeQuickNoteDirty',
    'addQuickNotesListener'
  ]) {
    assert.equal(typeof win.SheeshPlatform.rumiOverlay[fn], 'function');
  }
  assert.ok(manifest.includes('FOREGROUND_SERVICE_MEDIA_PROJECTION'));
  assert.ok(manifest.includes('RumiDeviceAdminReceiver'));
  assert.ok(manifest.includes('RumiScreenshotConsentActivity'));
  assert.ok(manifest.includes('android.permission.CAMERA'));
  assert.ok(svc.includes('ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA)') && svc.includes('fun toggleTorch()'));
  assert.ok(fs.existsSync(path.join(ROOT, 'android/app/src/main/res/xml/rumi_device_admin.xml')));
  assert.ok(fs.existsSync(path.join(ROOT, 'android/app/src/main/java/com/awwsheeshh/sheeshsphone/RumiToolkitController.kt')));
  assert.ok(fs.existsSync(path.join(ROOT, 'android/app/src/main/java/com/awwsheeshh/sheeshsphone/RumiRadialLayout.kt')));
  assert.ok(fs.existsSync(path.join(ROOT, 'android/app/src/main/java/com/awwsheeshh/sheeshsphone/RumiToolkitActions.kt')));
  assert.ok(fs.existsSync(path.join(ROOT, 'android/app/src/main/java/com/awwsheeshh/sheeshsphone/RumiToolkitPreferences.kt')));
  assert.ok(fs.existsSync(path.join(ROOT, 'android/app/src/main/java/com/awwsheeshh/sheeshsphone/RumiToolkitAnimationController.kt')));
  assert.ok(html.includes('id="rumiToolkitCard"'));
  assert.ok(html.includes('id="rumiToolkitSlotList"'));
  assert.ok(html.includes('id="rumiToolkitRestoreBtn"'));
  assert.ok(html.includes('id="rumiPermDeviceAdminBadge"'));
  assert.ok(html.includes('id="rumiOpenDeviceAdminBtn"'));

  // Sheesh Backup Engine bridge, Settings UI, native files, and Future Feature Backup Rule enforcement
  assert.ok(win.SheeshPlatform.backup && typeof win.SheeshPlatform.backup === 'object');
  for (const fn of [
    'isNativeSupported',
    'getStatus',
    'createBackup',
    'listBackups',
    'inspectBackup',
    'restoreBackup',
    'deleteBackup',
    'exportBackupSaf',
    'importBackupSaf',
    'setScheduleConfig',
    'connectGoogleDrive',
    'disconnectGoogleDrive',
    'uploadBackupToDrive'
  ]) {
    assert.equal(typeof win.SheeshPlatform.backup[fn], 'function', `Missing SheeshPlatform.backup.${fn}`);
  }
  const browserBackupStatus = await win.SheeshPlatform.backup.getStatus();
  assert.equal(browserBackupStatus.ok, true);
  assert.equal(browserBackupStatus.formatVersion, 1);

  for (const uiId of [
    'backupOverviewCard',
    'backupRestorePointsCard',
    'backupScheduleCard',
    'backupDriveCard',
    'backupNowFullBtn',
    'backupNowIncBtn',
    'backupRestoreList',
    'backupFreqSeg',
    'backupDriveConnectBtn'
  ]) {
    assert.ok(html.includes(`id="${uiId}"`), `Missing Settings Backup UI element #${uiId}`);
  }

  for (const relPath of [
    'android/app/src/main/java/com/awwsheeshh/sheeshsphone/backup/BackupModels.kt',
    'android/app/src/main/java/com/awwsheeshh/sheeshsphone/backup/BackupModule.kt',
    'android/app/src/main/java/com/awwsheeshh/sheeshsphone/backup/BackupManifest.kt',
    'android/app/src/main/java/com/awwsheeshh/sheeshsphone/backup/BackupEncryptionManager.kt',
    'android/app/src/main/java/com/awwsheeshh/sheeshsphone/backup/BackupRegistry.kt',
    'android/app/src/main/java/com/awwsheeshh/sheeshsphone/backup/BackupSerializer.kt',
    'android/app/src/main/java/com/awwsheeshh/sheeshsphone/backup/BackupValidator.kt',
    'android/app/src/main/java/com/awwsheeshh/sheeshsphone/backup/BackupMigrationManager.kt',
    'android/app/src/main/java/com/awwsheeshh/sheeshsphone/backup/BackupStorageProvider.kt',
    'android/app/src/main/java/com/awwsheeshh/sheeshsphone/backup/LocalBackupProvider.kt',
    'android/app/src/main/java/com/awwsheeshh/sheeshsphone/backup/GoogleDriveBackupProvider.kt',
    'android/app/src/main/java/com/awwsheeshh/sheeshsphone/backup/BackupRestoreManager.kt',
    'android/app/src/main/java/com/awwsheeshh/sheeshsphone/backup/BackupEngine.kt',
    'android/app/src/main/java/com/awwsheeshh/sheeshsphone/backup/BackupModulesBuiltin.kt',
    'android/app/src/main/java/com/awwsheeshh/sheeshsphone/backup/AndroidBackupGateway.kt',
    'android/app/src/main/java/com/awwsheeshh/sheeshsphone/backup/BackupScheduler.kt',
    'android/app/src/main/java/com/awwsheeshh/sheeshsphone/backup/SheeshBackupPlugin.kt'
  ]) {
    assert.ok(fs.existsSync(path.join(ROOT, relPath)), `Missing backup engine file: ${relPath}`);
  }

  // Enforce Future Feature Backup Rule: every snapshot feature in platform-bridge.js must be covered in BackupModulesBuiltin.kt
  const bridgeSrc = read('web/js/platform-bridge.js');
  const builtinModulesSrc = read('android/app/src/main/java/com/awwsheeshh/sheeshsphone/backup/BackupModulesBuiltin.kt');
  const mainActSrc = read('android/app/src/main/java/com/awwsheeshh/sheeshsphone/MainActivity.kt');
  assert.ok(mainActSrc.includes('registerPlugin(SheeshBackupPlugin::class.java)'));
  const snapshotMatches = [...bridgeSrc.matchAll(/(?:load|save)FeatureSnapshot\('([^']+)'/g)].map(m => m[1]);
  const allSnapshotFeatures = [...new Set([...snapshotMatches, 'shytlyf', 'sheeshlyf', 'sheeshlyf2'])];
  for (const feat of allSnapshotFeatures) {
    assert.ok(
      builtinModulesSrc.includes(`"${feat}"`),
      `Future Feature Backup Rule violation: snapshot feature "${feat}" is not registered in BackupModulesBuiltin.kt`
    );
  }
});
