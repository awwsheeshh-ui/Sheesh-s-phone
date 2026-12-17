import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const exists = rel => fs.existsSync(path.join(ROOT, rel));

/* The AI assistants are gone on purpose: no chat app, no model, no provider
   key, no AI store. These assertions keep a later change from quietly
   reintroducing one of them, and from leaving a dead reference behind. */
test('no AI assistant surfaces remain in the phone', () => {
  const html = read('web/index.html');
  const app = read('web/js/app.js');

  for (const route of ['orbiAi', 'claudeRumi']) {
    assert.doesNotMatch(html, new RegExp(`data-open="${route}"`), `no launcher tile for ${route}`);
    assert.doesNotMatch(app, new RegExp(`'${route}'`), `no route handling for ${route}`);
  }
  for (const id of ['rumiHubView', 'rumiAiView', 'rumiChatView', 'orbiProvidersView', 'claudeRumiView']) {
    assert.doesNotMatch(html, new RegExp(`id="${id}"`), `the ${id} screen is gone`);
    assert.ok(!app.includes(id), `app.js no longer references ${id}`);
  }

  /* The settings card that offered model downloads, providers and API keys. */
  assert.doesNotMatch(html, /rumiAiCard|rumiAiStatus|rumiAiGateBtn/, 'no AI card in Settings');
  assert.doesNotMatch(html, /data-rh-subtab="ai"|rhSubpanelAi/, 'no AI tab in the companion settings');
  assert.doesNotMatch(read('web/js/platform-bridge.js'), /rumiAi|orbiSecrets/, 'the native AI bridge is gone');

  /* Files that were the AI stack. */
  for (const file of [
    'web/js/rumi-ai.js', 'web/js/rumi-ai-hub.js', 'web/js/rumi-chat.js', 'web/js/rumi-chat-ui.js',
    'web/js/rumi-memory-core.js', 'web/js/rumi-intents.js', 'web/js/rumi-actions.js',
    'web/js/rumi-outbox.js', 'web/js/rumi-policy.js', 'web/js/rumi-ecosystem.js',
    'web/js/orbi/provider-core.js', 'web/js/claude-rumi/boot.js',
    'web/css/rumi-ai.css', 'web/css/rumi-chat.css',
    'rumi-ai/build.gradle', 'rumi2-ai/build.gradle'
  ]) {
    assert.equal(exists(file), false, `${file} is deleted`);
  }

  /* The Orbies and their daily companion stay. */
  for (const file of ['web/js/rumi-home.js', 'web/js/mascot.js', 'web/js/rumi-daily.js', 'web/js/rumi-daily-core.js']) {
    assert.ok(exists(file), `${file} still ships`);
  }
  assert.match(html, /data-open="rumiHome"/, 'the Orbies app is still on the home grid');
});

test('nothing in the build still depends on the removed AI modules', () => {
  const gradle = read('android/settings.gradle');
  assert.doesNotMatch(gradle, /rumi-ai|rumi2-ai/, 'the AI Gradle modules are not included');
  assert.doesNotMatch(read('android/app/build.gradle'), /project\(':rumi-?2?-?ai'\)/, 'and not depended on');

  const main = read('android/app/src/main/java/com/awwsheeshh/sheeshsphone/MainActivity.kt');
  assert.doesNotMatch(main, /RumiAiPlugin|OrbiSecretsPlugin|Rumi2Plugin/, 'no AI plugin is registered');

  for (const file of [
    'android/app/src/main/java/com/awwsheeshh/sheeshsphone/RumiAiPlugin.kt',
    'android/app/src/main/java/com/awwsheeshh/sheeshsphone/OrbiSecretsPlugin.kt',
    'android/app/src/main/java/com/awwsheeshh/sheeshsphone/rumi2/Rumi2Plugin.kt'
  ]) {
    assert.equal(exists(file), false, `${file} is deleted`);
  }

  /* The nudge worker used to read the model's snapshot through the AI module;
     it must stay self-contained so it still compiles and runs. */
  const nudge = read('android/app/src/main/java/com/awwsheeshh/sheeshsphone/RumiNudgeWorker.kt');
  assert.doesNotMatch(nudge, /com\.awwsheeshh\.rumi\.ai/, 'the nudge worker does not import the AI module');

  /* Backup no longer advertises modules that cannot be produced. */
  const backup = read('android/app/src/main/java/com/awwsheeshh/sheeshsphone/backup/BackupModulesBuiltin.kt');
  assert.doesNotMatch(backup, /rumi_ai_diagnostics|rumi2_state|RumiAiDiagnosticsBackupModule/,
    'the AI diagnostics and rumi2 backup modules are gone');
});
