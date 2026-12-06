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
  const pin = read('tgcloud/lib/pin.js');
  const crypto = read('tgcloud/lib/pbkdf2.js');
  const schema = read('tgcloud/schema.js');
  assert.ok(pin.includes('pbkdf2Sha256'), 'PIN rows are hashed with PBKDF2');
  assert.ok(pin.includes('getRandomValues'), 'each save mints a random salt');
  assert.ok(crypto.includes('PBKDF2-HMAC-SHA256'), 'the portable PRF is PBKDF2-HMAC-SHA256');
  assert.ok(schema.includes("table('app_lock_settings'"));
  assert.ok(schema.includes("pin_hash"));
  assert.ok(schema.includes("iterations: integer('iterations')"), 'the iteration count is stored per row');
});

test('all existing data endpoints enforce the central access gate', () => {
  for (const name of readdirSync('tgcloud/endpoints').filter(name => name.endsWith('.js') && name !== 'access.js')) {
    const source = read('tgcloud/endpoints/' + name);
    assert.ok(source.includes("from '../lib/auth.js'"), name + ' imports central auth');
    assert.ok(source.includes('await requireUser(ctx)'), name + ' awaits access verification');
  }
});

test('bot uploads silently ignore strangers but never gate the owner', () => {
  const handler = read('tgcloud/handlers/message.js');
  const lib = read('tgcloud/lib/access.js');
  const auth = read('tgcloud/lib/auth.js');
  assert.ok(handler.includes('isAppUserAllowedAndUnlocked'));
  assert.ok(handler.includes("if (userId !== APP_OWNER_ID && !(await isAppUserAllowedAndUnlocked(userId))) return;"),
    'the owner is never gated out of their own DM commands');
  // An account that dialed in once is remembered; approval is an optional grant.
  assert.ok(lib.includes('member?.enabled || member?.unlocked'), 'a remembered unlock is enough for the bot');
  assert.ok(auth.includes('!member?.enabled && !member?.unlocked'), 'sync endpoints accept a remembered unlock');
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
  assert.ok(ui.includes('if (!status.allowed && !status.unlocked && !status.ownerWorkspace)'), 'approval, remembered unlock, or owner workspace bypasses the lock');
  assert.ok(ui.includes('showLock()'));
  assert.ok(ui.includes('Pending · opened the lock screen'));
  assert.ok(ui.includes('Approved · access granted'));
  assert.ok(endpoint.includes('if (member?.unlocked)'), 'a successful PIN remains a sticky unlock');
});

test('Omnitrix mobile lock keeps the dial fully visible and avoids continuous glitch effects', () => {
  const html = read('web/omnitrix-lockscreen.html');
  assert.ok(html.includes('viewBox="-524 -740 1048 1480"'), 'SVG viewBox includes the full strap');
  assert.ok(html.includes('aspect-ratio:1048 / 1480'), 'stage matches the complete SVG aspect ratio');
  assert.ok(html.includes('if (!bolts.length && !sparks.length)'), 'idle canvas skips particle rendering');
  assert.ok(html.includes("--font-hud:'Rubik Glitch'"), 'original digit font is restored');
  assert.ok(html.includes('if (!bolts.length && !sparks.length)'), 'idle canvas skips particle rendering');
});

test('the lock screen explains why a correct-looking code was refused', () => {
  const html = read('web/omnitrix-lockscreen.html');
  // Every refusal reason has to be reachable from the data the parent sends,
  // otherwise the user only ever sees a blank "Access denied".
  const start = html.indexOf('const reasonFor = data => {');
  assert.ok(start > 0, 'reasonFor exists in the lock screen');
  const end = html.indexOf('\n  };', start) + 4;
  const box = { __out: {}, String, Math, Number };
  new Script(`${html.slice(start, end)}\n__out.reasonFor = reasonFor;`).runInNewContext(box);
  const reasonFor = box.__out.reasonFor;
  assert.equal(reasonFor({ code: 'PIN_LOCKED', retryAfter: 42 }), 'Too many attempts — wait 42s');
  assert.equal(reasonFor({ code: 'PIN_LOCKED' }), 'Too many attempts — wait 60s');
  assert.match(reasonFor({ code: 'PIN_NOT_CONFIGURED' }), /No code set/);
  assert.match(reasonFor({ code: 'PIN_ROW_INVALID' }), /Lock damaged/);
  assert.match(reasonFor({ code: 'PIN_VERIFY_FAILED' }), /Verification failed/);
  assert.equal(reasonFor({ code: 'PIN_UNAVAILABLE' }), 'Access service unavailable');
  assert.equal(reasonFor({ code: 'PIN_WRONG' }), 'Wrong DNA signature');
  assert.equal(reasonFor({}), 'Wrong DNA signature', 'unknown reasons fall back safely');
  assert.equal(reasonFor(undefined), 'Wrong DNA signature', 'a missing payload does not throw');
});

test('the parent frame forwards the refusal reason to the lock screen', () => {
  const ui = read('web/js/access.js');
  assert.ok(ui.includes("code: retryAfter > 0 ? 'PIN_LOCKED' : 'PIN_WRONG'"), 'wrong code vs cooldown are distinguished');
  assert.ok(ui.includes("code: error.code || 'PIN_VERIFY_FAILED'"), 'endpoint failures keep their code');
  assert.ok(ui.includes('reply({ ok: true })'), 'a granted unlock carries no failure code');
});

test('Omnitrix inline JavaScript parses before runtime', () => {
  const html = read('web/omnitrix-lockscreen.html');
  const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)];
  assert.ok(scripts.length, 'lock screen has an inline script');
  for (const match of scripts) new Script(match[1]);
});

test('Omnitrix restores the original Rubik Glitch number font without reintroducing heavy effects', () => {
  const html = read('web/omnitrix-lockscreen.html');
  const fontsCss = read('web/css/fonts.css');
  assert.ok(html.includes('/css/fonts.css'), 'offline bundled fonts stylesheet is loaded');
  assert.ok(fontsCss.includes("font-family: 'Rubik Glitch'") && fontsCss.includes('rubik-glitch-latin-400-normal.woff2'), 'original Rubik Glitch font is bundled offline');
  assert.ok(html.includes("--font-hud:'Rubik Glitch'"), 'digits use the original HUD font');
  assert.ok(html.includes('@keyframes ambientBreath'), 'subtle ambient background motion is present');
  assert.ok(html.includes('@keyframes ambientOrbit'), 'slow ambient orbit is present');
});

test('owner PIN update handles both first-time setup and subsequent changes atomically', () => {
  const pin = read('tgcloud/lib/pin.js');
  assert.ok(pin.includes('db.insert(appLockSettings).values({ id: 1, ...payload })'));
  assert.ok(pin.includes('onConflictDoUpdate({ target: appLockSettings.id, set: payload })'));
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
  const pin = read('tgcloud/lib/pin.js');
  const ui = read('web/js/access.js');
  assert.ok(pin.includes('onConflictDoUpdate({ target: appLockSettings.id, set: payload })'));
  assert.ok(pin.includes("console.error('Omnitrix PIN save failed'"));
  assert.ok(pin.includes("'PIN_SAVE_DATABASE_FAILED'"));
  assert.ok(pin.includes("'PIN_SAVE_RANDOM_UNAVAILABLE'"));
  assert.ok(pin.includes("'PIN_SAVE_HASH_FAILED'"));
  // The endpoint turns the PinError into an EndpointError carrying the code.
  assert.ok(endpoint.includes('throw new EndpointError(error?.message'));
  assert.ok(endpoint.includes("{ code }"));
  assert.equal(endpoint.includes('crypto.subtle'), false, 'no runtime-specific crypto gate');
  assert.ok(ui.includes('result?.ok') && ui.includes('result?.configured'));
  assert.ok(ui.includes("button.textContent = 'Saving…'"));
  assert.ok(ui.includes('PIN_SAVE_DATABASE_FAILED'), 'the UI explains each failure code');
  assert.ok(ui.includes('error.code'));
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
  assert.ok(handler.includes('so the code was not changed'));
  // The DM path shares the same storage as Access Manager instead of its own copy.
  assert.ok(handler.includes("from '../lib/pin.js'"));
  assert.ok(handler.includes('savePin(setCodeMatch[1])'));
  assert.equal(handler.includes('appLockSettings'), false, 'no duplicated upsert in the handler');
  assert.equal(handler.includes('crypto.subtle'), false, 'no runtime-specific crypto in the handler');
  const deleteAt = handler.indexOf('api.deleteMessage');
  const saveAt = handler.indexOf('savePin(setCodeMatch[1])');
  assert.ok(deleteAt < saveAt, 'the secret message is deleted before the code is saved');
});

test('sync endpoints let in an account that dialed in, even unapproved', async () => {
  const { runInNewContext } = await import('node:vm');
  const source = read('tgcloud/lib/auth.js')
    .replace(/^import .*;$/gm, '')
    .replaceAll('export ', '');
  const make = row => {
    const sandbox = {
      __out: {}, APP_OWNER_ID: 1, EndpointError: class extends Error {},
      appAccessMembers: 'appAccessMembers', eq: () => ({}),
      db: { select: () => ({ from: () => ({ where: () => ({ get: async () => row }) }) }) },
    };
    runInNewContext(source + '\n;__out.fn = requireUser;', sandbox);
    return sandbox.__out.fn;
  };
  const ctx = id => ({ initData: { user: { id } } });

  // The reported failure: dialed in via the lock screen, no approval.
  assert.equal(await make({ userId: 222, enabled: false, unlocked: true })(ctx(222)), 222,
    'a remembered unlock is enough to sync');
  // Approval alone still works.
  assert.equal(await make({ userId: 222, enabled: true, unlocked: false })(ctx(222)), 222);
  // Revoked, or never dialed in, is still refused.
  await assert.rejects(make({ userId: 222, enabled: false, unlocked: false })(ctx(222)), /access is unavailable/);
  await assert.rejects(make(null)(ctx(222)), /access is unavailable/);
});
