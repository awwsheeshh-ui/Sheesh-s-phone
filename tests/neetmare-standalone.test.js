import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { JSDOM, VirtualConsole } from 'jsdom';

const read = path => fs.readFileSync(path, 'utf8');
const publicRoot = 'neetmare-standalone/src/main/assets/public';
const scripts = ['js/nightmare-core.js', 'js/blue-art.js', 'js/companion-art.js', 'js/nightmare-gate.js', 'js/nightmare.js'];
const pack = JSON.parse(read('store/question-packs/neet-biology-starter.json'));

test('standalone NEETMARE is a separate GREY-only Android Shytstore app', async t => {
  const manifest = JSON.parse(read('store/manifest.json'));
  const app = manifest.apps.find(entry => entry.id === 'nightmare');
  assert.ok(app, 'NEETMARE remains the same Shytstore catalog item');
  assert.equal(app.platforms.internal.available, true, 'the Lyf system app remains available');
  assert.equal(app.platforms.android.packageName, 'com.awwsheeshh.neetmare');
  assert.equal(app.platforms.android.available, true, 'the signed standalone APK is published in Shytstore');
  assert.equal(app.platforms.android.status, 'available');
  /* The published version moves with every Shytstore release, so the entry is
     checked for internal consistency instead of a frozen number. */
  assert.match(app.version, /^\d+\.\d+\.\d+$/, 'the catalog entry carries a real version');
  assert.equal(
    app.platforms.android.apkUrl,
    `https://github.com/awwsheeshh-ui/Sheesh-s-phone/releases/download/neetmare-v${app.version}/neetmare-android-v${app.version}.apk`,
    'the Android URL and the catalog version describe the same release'
  );
  assert.match(app.platforms.android.sha256, /^[a-f0-9]{64}$/);
  assert.match(read('.github/workflows/build-neetmare.yml'), /platforms\.android\.available=true/);
  assert.match(read('.github/workflows/build-neetmare.yml'), /Publish standalone NEETMARE .* in Shytstore/);

  const errors = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', error => { if (!/Not implemented/.test(error.message)) errors.push(error.message); });
  const dom = new JSDOM(read(publicRoot + '/index.html'), {
    url: 'https://neetmare.test/', runScripts: 'outside-only', pretendToBeVisual: true,
    virtualConsole: vc,
    beforeParse(window) {
      window.Shytphone = { showHome() {} };
      window.Capacitor = { Plugins: { Nightmare: {
        async getStatus() {
          return {
            settings: { enabled: false, protectedApps: [], durations: [5, 10, 15, 30], cooldownMinutes: 10 },
            packs: [pack], access: { grants: {}, cooldowns: {} }, history: [],
            mascot: 'blue', deviceAdmin: false, available: true, permission: { accessibility: true }
          };
        },
        async saveSettings() { return {}; },
        async listInstalledApps() { return { apps: [] }; },
        async requestDeviceAdmin() { return { opened: true }; },
        async removeDeviceAdmin() { return { deviceAdmin: false }; }
      } } };
    }
  });
  t.after(() => dom.window.close());
  scripts.forEach(file => dom.window.eval(read(`${publicRoot}/${file}`)));
  await dom.window.NightmareApp.open();
  const { document } = dom.window;

  assert.match(document.querySelector('[data-antidelete]').textContent, /Enable/);
  document.querySelector('[data-antidelete]').click();
  assert.match(document.querySelector('.nm-sheet').textContent, /Device admin/);
  assert.match(document.querySelector('.nm-sheet').textContent, /deactivate it later in Android Settings/);
  document.querySelector('[data-cancel]').click();

  document.querySelector('[data-goto="rules"]').click();
  assert.match(document.querySelector('#nightmareView').textContent, /GREY is the fixed question companion/);
  assert.doesNotMatch(document.querySelector('#nightmareView').textContent, /Choose an Orbie|Switch companion|Equip this Orbie/);
  document.querySelector('[data-preview]').click();
  assert.ok(document.querySelector('.nm-orbie-art')?.classList.contains('nm-grey-art'), 'gate preview uses the fixed GREY treatment');
  assert.deepEqual(errors, []);
});

test('standalone APK declares its own gate and optional uninstall-protection Device admin', () => {
  const gradle = read('neetmare-standalone/build.gradle');
  const manifest = read('neetmare-standalone/src/main/AndroidManifest.xml');
  const plugin = read('neetmare-standalone/src/main/java/com/awwsheeshh/neetmare/nightmare/NightmarePlugin.kt');
  const receiver = read('neetmare-standalone/src/main/java/com/awwsheeshh/neetmare/NightmareDeviceAdminReceiver.kt');
  const policy = read('neetmare-standalone/src/main/res/xml/neetmare_device_admin.xml');
  assert.match(gradle, /applicationId "com\.awwsheeshh\.neetmare"/);
  assert.match(manifest, /\.nightmare\.NightmareService/);
  assert.match(manifest, /\.nightmare\.NightmareGateActivity/);
  assert.match(manifest, /\.NightmareDeviceAdminReceiver/);
  assert.match(plugin, /requestDeviceAdmin/);
  assert.match(plugin, /removeDeviceAdmin/);
  assert.match(plugin, /result\.put\("mascot", "grey"\)/);
  assert.match(receiver, /class NightmareDeviceAdminReceiver : DeviceAdminReceiver/);
  assert.match(policy, /<uses-policies\s*\/>/, 'no extra Device admin policy is requested');
  assert.doesNotMatch(plugin + receiver, /RumiPreferences|setMascot|OrbieSwitcher/);
});

test('committed NEETMARE Android assets stay synchronized with the Lyf web source', () => {
  const result = spawnSync(process.execPath, ['scripts/sync-standalone-neetmare.mjs', '--check'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr || result.stdout);
});
