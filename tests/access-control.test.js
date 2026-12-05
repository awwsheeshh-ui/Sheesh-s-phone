import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { Script } from 'node:vm';

const read = path => readFileSync(path, 'utf8');

test('Omnitrix screen keeps its dial effects and contains no demo PIN', () => {
  const html = read('web/omnitrix-lockscreen.html');
  for (const marker of ['id="lock"', 'id="fx"', 'id="pips"', 'id="wipe"', 'omnitrix:verify', 'omnitrix:unlocked']) assert.ok(html.includes(marker), marker);
  assert.equal(html.includes("const CODE = '1010'"), false);
  assert.equal(html.includes("entry === CODE"), false);
  assert.ok(html.includes('let ac = null'), 'AudioContext is declared before use');
  assert.ok(html.includes('if (!CONFIG.SOUND) return null'), 'sound setting is respected');
  assert.ok(html.includes('#dg.on{opacity:1;animation:none}'), 'digit display does not strobe');
  assert.ok(html.includes('.scanScroll{animation:none}'), 'SVG scan layer stays stable on mobile');
});

test('shared Omnitrix code is salted and PBKDF2-hashed on the server', () => {
  const endpoint = read('tgcloud/endpoints/access.js');
  const schema = read('tgcloud/schema.js');
  assert.ok(endpoint.includes('PBKDF2'));
  assert.ok(endpoint.includes('crypto.subtle.deriveBits'));
  assert.ok(endpoint.includes('crypto.getRandomValues'));
  assert.ok(schema.includes("table('app_lock_settings'"));
  assert.ok(schema.includes("pin_hash"));
});

test('all existing data endpoints enforce the central access gate', () => {
  for (const name of readdirSync('tgcloud/endpoints').filter(name => name.endsWith('.js') && name !== 'access.js')) {
    const source = read('tgcloud/endpoints/' + name);
    assert.ok(source.includes("from '../lib/auth.js'"), name + ' imports central auth');
    assert.ok(source.includes('await requireUser(ctx)'), name + ' awaits access verification');
  }
});

test('bot uploads silently ignore users without unlocked access', () => {
  const handler = read('tgcloud/handlers/message.js');
  assert.ok(handler.includes('isAppUserAllowedAndUnlocked'));
  assert.ok(handler.includes('if (!(await isAppUserAllowedAndUnlocked(userId))) return;'));
});

test('owner manager can revoke and re-approve members without changing the lock UI', () => {
  const ui = read('web/js/access.js');
  const endpoint = read('tgcloud/endpoints/access.js');
  assert.ok(ui.includes('Access Manager'));
  assert.ok(ui.includes('revokeMember'));
  assert.ok(ui.includes('approveMember'));
  assert.ok(endpoint.includes("action === 'revokeMember'"));
  assert.ok(endpoint.includes("action === 'setPin'"));
  assert.ok(endpoint.includes('api.sendMessage'));
  assert.ok(endpoint.includes('appAccessVisits'));
  assert.ok(ui.includes('if (!status.allowed || !status.unlocked)'));
  assert.ok(ui.includes('showLock()'));
  assert.ok(ui.includes('Pending · opened the lock screen'));
});

test('Omnitrix mobile lock keeps the dial fully visible and avoids continuous glitch effects', () => {
  const html = read('web/omnitrix-lockscreen.html');
  assert.ok(html.includes('viewBox="-524 -740 1048 1480"'), 'SVG viewBox includes the full strap');
  assert.ok(html.includes('aspect-ratio:1048 / 1480'), 'stage matches the complete SVG aspect ratio');
  assert.ok(html.includes('if (!bolts.length && !sparks.length)'), 'idle canvas skips particle rendering');
  assert.ok(html.includes("--font-hud:'Rubik Glitch'"), 'original digit font is restored');
  assert.ok(html.includes('if (!bolts.length && !sparks.length)'), 'idle canvas skips particle rendering');
});

test('Omnitrix inline JavaScript parses before runtime', () => {
  const html = read('web/omnitrix-lockscreen.html');
  const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)];
  assert.ok(scripts.length, 'lock screen has an inline script');
  for (const match of scripts) new Script(match[1]);
});

test('Omnitrix restores the original Rubik Glitch number font without reintroducing heavy effects', () => {
  const html = read('web/omnitrix-lockscreen.html');
  assert.ok(html.includes('family=Rubik+Glitch'), 'original number font is loaded');
  assert.ok(html.includes("--font-hud:'Rubik Glitch'"), 'digits use the original HUD font');
  assert.ok(html.includes('@keyframes ambientBreath'), 'subtle ambient background motion is present');
  assert.ok(html.includes('@keyframes ambientOrbit'), 'slow ambient orbit is present');
});

test('owner PIN update handles both first-time setup and subsequent changes atomically', () => {
  const endpoint = read('tgcloud/endpoints/access.js');
  assert.ok(endpoint.includes('db.insert(appLockSettings).values({ id: 1, ...values })'));
  assert.ok(endpoint.includes('onConflictDoUpdate({ target: appLockSettings.id, set: values })'));
});

test('access member profiles retain Telegram first and last names', () => {
  const schema = read('tgcloud/schema.js');
  const endpoint = read('tgcloud/endpoints/access.js');
  const ui = read('web/js/access.js');
  for (const field of ["firstName: text('first_name')","lastName: text('last_name')","username: text('username')"]) assert.ok(schema.includes(field), field);
  assert.ok(endpoint.includes("firstName: String(profile.first_name || '').slice(0, 64)"));
  assert.ok(endpoint.includes('...profileFields(visit)'));
  assert.ok(ui.includes('member.firstName') && ui.includes('member.lastName'));
});

test('owner PIN save uses atomic upsert and reports server-side failures safely', () => {
  const endpoint = read('tgcloud/endpoints/access.js');
  const ui = read('web/js/access.js');
  assert.ok(endpoint.includes('onConflictDoUpdate({ target: appLockSettings.id, set: values })'));
  assert.ok(endpoint.includes("stage = 'database-write'"));
  assert.ok(endpoint.includes("console.error('Omnitrix owner PIN save failed'"));
  assert.ok(endpoint.includes("PIN_SAVE_"));
  assert.ok(endpoint.includes("secure hashing is unavailable"));
  assert.ok(endpoint.includes("database could not save it"));
  assert.ok(endpoint.includes("PIN generated securely"));
  assert.ok(ui.includes('result?.ok') && ui.includes('result?.configured'));
  assert.ok(ui.includes("button.textContent = 'Saving…'"));
});

test('Omnitrix background has restrained Ben 10 green dark dust motion', () => {
  const html = read('web/omnitrix-lockscreen.html');
  assert.ok(html.includes('@keyframes dustDrift'));
  assert.ok(html.includes('rgba(182,242,60,.34)'));
  assert.ok(html.includes('48s linear infinite'));
});


test('owner can set Omnitrix code by private bot DM without retaining the PIN message', () => {
  const handler = read('tgcloud/handlers/message.js');
  assert.ok(handler.includes("userId === APP_OWNER_ID"));
  assert.ok(handler.includes('/setcode'));
  assert.ok(handler.includes('api.deleteMessage'));
  assert.ok(handler.includes('appLockSettings'));
  assert.ok(handler.includes('PBKDF2'));
  assert.ok(handler.includes('onConflictDoUpdate'));
  assert.ok(handler.includes('so the code was not changed'));
});
