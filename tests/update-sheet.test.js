import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';

/* The "New Update Available" sheet: rocket badge, version hand-off, scrollable
   release notes, a live download strip and the GitHub / Later / Install row. */

const activeDoms = new Set();
afterEach(() => { for (const dom of activeDoms) { dom.window.close(); activeDoms.delete(dom); } });

const RELEASE_STATE = {
  updateAvailable: true,
  installedVersionName: '1.1.383',
  latestVersionName: '1.1.384',
  changelog: "# Sheesh's Phone v1.1.384\n\n- Secret notes survive app updates\n- Explicit Save button in the note editor\n- Task capsule back in Shyt Lyf goals",
  critical: false,
  downloadReady: false,
  downloadActive: false,
  fileSize: 0,
  lastSuccessfulCheck: 1765000000000
};

function makeApp({ state = { ...RELEASE_STATE }, installResult = { installerLaunched: true } } = {}) {
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', err => errors.push(err));
  const dom = new JSDOM(readFileSync('web/index.html', 'utf8'), {
    url: 'https://shytphone.test/',
    runScripts: 'outside-only',
    pretendToBeVisual: true,
    virtualConsole
  });
  const { window } = dom;
  activeDoms.add(dom);
  const closeWindow = window.close.bind(window);
  window.close = () => { activeDoms.delete(dom); closeWindow(); };

  const calls = { download: 0, install: 0, cancel: 0 };
  const listeners = [];
  window.Capacitor = {
    isNativePlatform: () => true,
    Plugins: {
      SheeshUpdater: {
        async getState() { return state; },
        async checkForUpdates() { return state; },
        async downloadUpdate() { calls.download++; return { started: true }; },
        async cancelDownload() { calls.cancel++; return { cancelled: true }; },
        async installUpdate() { calls.install++; return installResult; },
        async getPreferences() { return { autoChecksEnabled: true, rumiAnnouncementsEnabled: true }; },
        async setPreferences() { return {}; },
        async requestNotificationPermission() { return { granted: true }; },
        addListener(name, callback) { if (name === 'updateProgress') listeners.push(callback); return { remove() {} }; }
      }
    }
  };

  window.Telegram = {
    WebApp: {
      initDataUnsafe: { user: { id: 123 } },
      ready() {}, expand() {},
      BackButton: { show() {}, hide() {}, onClick() {} },
      showAlert() {},
      Serverless: {
        call(name, input, cb) {
          const defaults = {
            preferences: { data: null, revision: 0 }, goals: { goals: [], tasks: [], revision: 0 },
            todos: { data: null, revision: 0 }, notes: { notes: [], updatedAt: 0 },
            journal: { entries: [], updatedAt: 0 }, shytlyf: { data: null, updatedAt: 0 }
          };
          cb(null, defaults[name] || { ok: true });
        }
      }
    }
  };
  window.confirm = () => true;
  window.alert = () => {};
  window.prompt = () => null;
  window.HTMLElement.prototype.scrollIntoView = function () {};
  for (const file of ['launcher', 'app']) window.eval(readFileSync(`web/js/${file}.js`, 'utf8'));
  return { dom, window, errors, calls, listeners, state };
}

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

test('the update sheet has the new layout in markup and styles', () => {
  const html = readFileSync('web/index.html', 'utf8');
  const css = readFileSync('web/css/app.css', 'utf8');

  assert.ok(html.includes('class="updater-dialog ud-dialog"'), 'the dialog uses the new sheet class');
  for (const id of ['updateDialogSubtitle', 'updateDialogCurrent', 'updateDialogLatest', 'updateDialogChangelog',
    'updateDialogStatus', 'updateDialogStatusText', 'updateDialogStatusMeta', 'updateDialogProgressBar',
    'updateDialogDownload', 'updateDialogPrimaryLabel', 'updateDialogLater', 'updateDialogGithub']) {
    assert.ok(html.includes(`id="${id}"`), `missing sheet element #${id}`);
  }
  assert.match(html, /<h2 id="updateDialogTitle">New Update Available<\/h2>/);
  assert.match(html, /<p class="ud-subtitle" id="updateDialogSubtitle">Release Update<\/p>/);
  assert.match(html, /<ol class="ud-notes" id="updateDialogChangelog"/, 'release notes are an ordered list so they are numbered');
  assert.match(html, /id="updateDialogGithub" href="https:\/\/github\.com\/awwsheeshh-ui\/Sheesh-s-phone\/releases"/);
  assert.match(html, /class="ud-install" id="updateDialogDownload"/);

  assert.match(css, /\.ud-badge\{[^}]*border-radius:50%[^}]*radial-gradient/, 'rocket badge is a glowing circle');
  assert.match(css, /\.ud-notes\{[^}]*max-height:min\(30vh,214px\)[^}]*overflow-y:auto/, 'release notes scroll instead of growing the sheet');
  assert.match(css, /\.ud-notes li>\.ud-step\{[^}]*color:#8f82ff/, 'step numbers use the accent colour');
  assert.match(css, /\.ud-status\[data-kind=ready\]|\.ud-status\{[^}]*background:#14301f/, 'the downloaded strip is green');
  assert.match(css, /\.ud-status\[data-kind=busy\] \.ud-progress\{display:block\}/);
  assert.match(css, /\.ud-install\{[^}]*background:#5b5bf5/);
  assert.ok(css.includes('body[data-theme="light"] .updater-dialog.ud-dialog'), 'light theme is covered');
});

test('checking for an update opens the sheet with versions, numbered notes and an Install action', async () => {
  const { dom, window, errors } = makeApp();
  const d = window.document;

  window.dispatchEvent(new window.Event('sheesh-update-open'));
  await wait(420);

  const dialog = d.getElementById('updateDetailsDialog');
  assert.equal(dialog.open, true, 'the sheet opened after the release check');
  assert.equal(d.getElementById('updateDialogTitle').textContent, 'New Update Available');
  assert.equal(d.getElementById('updateDialogSubtitle').textContent, 'Release Update');
  assert.equal(d.getElementById('updateDialogCurrent').textContent, 'v1.1.383');
  assert.equal(d.getElementById('updateDialogLatest').textContent, 'v1.1.384');

  const notes = [...d.querySelectorAll('#updateDialogChangelog li')];
  assert.equal(notes.length, 3, 'one numbered line per release-note entry, without the release heading');
  assert.equal(notes[0].querySelector('.ud-step').textContent, '1.');
  assert.match(notes[0].textContent, /Secret notes survive app updates/);
  assert.equal(notes[2].textContent.startsWith('3.'), true);

  assert.equal(d.getElementById('updateDialogStatus').classList.contains('hidden'), true, 'no status strip before a download');
  assert.equal(d.getElementById('updateDialogPrimaryLabel').textContent, 'Install');
  assert.equal(errors.length, 0, errors.map(e => e.message).join('; '));
  dom.window.close();
});

test('an up-to-date phone still shows what its installed build changed', async () => {
  /* The report from the phone: Settings said "up to date · 1.1.436" and showed nothing
     else, so an update that HAD landed looked like it had not. The notes belong on screen
     whenever the installed build is the latest one, not only while a download is pending. */
  const notes = "# Sheesh's Phone 1.1.436\n\n- Habits answer complete, incomplete or unmarked\n- To-dos reorder on a long press";
  const { dom, window, errors } = makeApp({
    state: {
      ...RELEASE_STATE,
      updateAvailable: false,
      installedVersionName: '1.1.436',
      latestVersionName: '1.1.436',
      changelog: notes,
      lastSuccessfulCheck: 1765000000000
    }
  });
  const d = window.document;

  window.dispatchEvent(new window.Event('sheesh-update-open'));
  await wait(420);

  const wrap = d.getElementById('updateChangelogWrap');
  assert.equal(wrap.classList.contains('hidden'), false, 'the notes are on screen for an up-to-date build');
  assert.match(d.getElementById('updateChangelog').textContent, /Habits answer complete, incomplete or unmarked/);
  assert.equal(d.getElementById('updateReleaseVersion').textContent, '· 1.1.436', 'the notes name the build they describe');
  assert.match(d.getElementById('updateStatus').textContent, /up to date/i, 'the status still says there is nothing newer');
  assert.equal(d.getElementById('updateDownloadButton').classList.contains('hidden'), true, 'nothing is offered for download');
  assert.equal(errors.length, 0, errors.map(e => e.message).join('; '));
  dom.window.close();
});

test('notes cached for an older release are never passed off as the installed build', async () => {
  const { dom, window } = makeApp({
    state: {
      ...RELEASE_STATE,
      updateAvailable: false,
      installedVersionName: '1.1.436',
      latestVersionName: '1.1.435',
      changelog: "# Sheesh's Phone 1.1.435\n\n- Something from the previous build",
      lastSuccessfulCheck: 1765000000000
    }
  });
  const d = window.document;

  window.dispatchEvent(new window.Event('sheesh-update-open'));
  await wait(420);

  assert.equal(d.getElementById('updateChangelogWrap').classList.contains('hidden'), true, 'a stale cached change note stays hidden');
  dom.window.close();
});

test('the sheet downloads, shows progress, then launches the installer', async () => {
  const { dom, window, calls, listeners } = makeApp();
  const d = window.document;

  window.dispatchEvent(new window.Event('sheesh-update-open'));
  await wait(420);

  d.getElementById('updateDialogDownload').click();
  await wait(30);
  assert.equal(calls.download, 1, 'Install starts the secure download');
  assert.equal(d.getElementById('updateDialogPrimaryLabel').textContent, 'Downloading…');
  assert.equal(d.getElementById('updateDialogDownload').disabled, true);
  const status = d.getElementById('updateDialogStatus');
  assert.equal(status.classList.contains('hidden'), false);
  assert.equal(status.dataset.kind, 'busy');

  assert.ok(listeners.length > 0, 'the native progress listener is registered');
  for (const listener of listeners) listener({ state: 'downloading', percent: 42, downloadedBytes: 12582912, totalBytes: 31457280 });
  assert.match(d.getElementById('updateDialogStatusMeta').textContent, /42%/);
  assert.match(d.getElementById('updateDialogProgressBar').style.width, /^42/);

  for (const listener of listeners) listener({ state: 'ready', size: 31457280 });
  assert.match(d.getElementById('updateDialogStatusText').textContent, /^Downloaded! Launching installer/);
  assert.equal(status.dataset.kind, 'ready');
  await wait(400);
  assert.equal(calls.install, 1, 'the installer is launched automatically once the APK is verified');

  d.getElementById('updateDialogLater').click();
  assert.equal(d.getElementById('updateDetailsDialog').open, false, 'Later closes the sheet');
  dom.window.close();
});

test('an install-permission prompt is explained instead of silently closing', async () => {
  const { dom, window, calls, listeners } = makeApp({ installResult: { permissionRequired: true } });
  const d = window.document;

  window.dispatchEvent(new window.Event('sheesh-update-open'));
  await wait(420);
  d.getElementById('updateDialogDownload').click();
  await wait(30);
  assert.equal(calls.download, 1);

  for (const listener of listeners) listener({ state: 'ready', size: 1048576 });
  await wait(400);
  assert.equal(calls.install, 1, 'it still asks Android to install');
  assert.match(d.getElementById('updateDialogStatusText').textContent, /Allow Sheesh’s Phone to install updates/);
  assert.match(d.getElementById('updateDialogStatusMeta').textContent, /allow installs, then tap Install again/);
  assert.equal(d.getElementById('updateDialogDownload').disabled, false, 'the Install action stays available');
  assert.equal(d.getElementById('updateDialogPrimaryLabel').textContent, 'Install');
  dom.window.close();
});
