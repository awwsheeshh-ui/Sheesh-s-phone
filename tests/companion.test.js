import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';

await import('../web/js/companion-brain.js');
await import('../web/js/companion-art.js');
const { create: createBrain, MOODS, FREQ, LINES } = globalThis.ShytCompanionBrain;
const Art = globalThis.ShytCompanionArt;

function seeded(seed = 7) { let s = seed; return () => (s = (s * 16807) % 2147483647) / 2147483647; }

test('brain: spontaneous behaviour respects its cooldown', () => {
  let t = 1_000_000;
  const brain = createBrain({ rng: seeded(), now: () => t, frequency: 'normal', hour: () => 14 });
  const first = brain.randomTick({});
  assert.ok(first, 'first tick may act');
  let acted = 0;
  for (let i = 0; i < 50; i++) { t += 1000; if (brain.randomTick({})) acted++; } // 50 s later: still inside 0.8 * min gap (36 s)? only after 36 s
  assert.ok(acted <= 1, 'cannot act again within the hard cooldown window, acted=' + acted);
});

test('brain: speech bubbles are rate limited per frequency', () => {
  let t = 5_000_000;
  const brain = createBrain({ rng: seeded(3), now: () => t, frequency: 'calm', hour: () => 14 });
  let bubbles = 0;
  for (let i = 0; i < 400; i++) { t += 20_000; const c = brain.randomTick({}); if (c?.say) bubbles++; }
  const hours = (400 * 20_000) / 3_600_000;
  const maxExpected = Math.ceil((hours * 3_600_000) / FREQ.calm.bubble) + 1;
  assert.ok(bubbles <= maxExpected, `bubbles ${bubbles} <= ${maxExpected}`);
});

test('brain: every interaction yields a valid mood and short copy', () => {
  const brain = createBrain({ rng: seeded(11), now: () => 2_000_000 });
  for (const type of ['tap', 'doubleTap', 'longPress', 'pet', 'hug', 'feed', 'play', 'dance', 'talk', 'drop', 'lift', 'wake', 'returned']) {
    const r = brain.interact(type, { early: false });
    assert.ok(MOODS.includes(r.mood), type + ' -> ' + r.mood);
    if (r.say) assert.ok(r.say.length <= 60, 'bubble copy stays short: ' + r.say);
  }
  const early = brain.interact('wake', { early: true });
  assert.equal(early.mood, 'angry', 'being woken early causes a tantrum');
});

test('brain: poking her too often triggers a tantrum, then a cooldown', () => {
  let t = 3_000_000;
  const brain = createBrain({ rng: seeded(5), now: () => t });
  let tantrum = 0;
  for (let i = 0; i < 8; i++) { t += 300; if (brain.interact('tap').tantrum) tantrum++; }
  assert.equal(tantrum, 1);
});

test('brain: notifications never receive or echo content and speech is throttled', () => {
  let t = 9_000_000;
  const brain = createBrain({ rng: () => 0.9, now: () => t });
  const out = [];
  for (let i = 0; i < 5; i++) { t += 5000; out.push(brain.onNotification({ title: 'TOP-SECRET', body: 'TOP-SECRET' })); }
  assert.ok(out.every(o => o.look));
  assert.ok(out.some(o => o.many), 'several notifications make her curious');
  assert.ok(out.filter(o => o.say).length <= 1, 'at most one line per minute');
  const all = Object.values(LINES).flat().join(' ');
  assert.equal(/secret|notification title|notification body/i.test(all), false);
  assert.equal(brain.onNotification.length, 0, 'handler takes no notification data');
});

test('brain: affection decays when ignored and persists via serialize/hydrate', () => {
  let t = 0;
  const brain = createBrain({ now: () => t });
  brain.touch(40, 0);
  const high = brain.currentAffection(t);
  t += 60 * 60000;
  assert.ok(brain.currentAffection(t) < high);
  const copy = createBrain({ now: () => t, state: brain.serialize() });
  assert.equal(copy.serialize().affection, brain.serialize().affection);
});

test('art: one body for every expression and no duplicated identity features', () => {
  const svg = Art.svg();
  for (const needle of ['sc-body', 'sc-forelock', 'sc-bow', 'sc-ear-l', 'sc-ear-r', 'sc-whiskers', 'sc-feet', '#7b4a3a']) assert.ok(svg.includes(needle), needle);
  assert.equal((svg.match(/class="sc-body"/g) || []).length, 1);
  assert.equal((svg.match(/class="sc-bow"/g) || []).length, 1);
  for (const e of ['idle', 'happy', 'angry', 'sad', 'sleepy', 'sleeping', 'surprised', 'mischievous', 'love', 'bored']) assert.ok(Art.EXPRESSIONS.includes(e), e);
  const css = readFileSync('web/css/companion.css', 'utf8');
  for (const e of Art.EXPRESSIONS) assert.ok(css.includes(`data-expr="${e}"`), 'css covers ' + e);
});

/* -------- integration against the real index.html -------- */
const active = new Set();
afterEach(() => { for (const d of active) { d.window.close(); active.delete(d); } });

function boot({ storage = {}, userId = 123, nativeProfile = { status: 'empty' }, nativeReadError = false, nativePlugin = true } = {}) {
  const errors = [];
  const vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push(e));
  const dom = new JSDOM(readFileSync('web/index.html', 'utf8'), { url: 'https://shytphone.test/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc });
  active.add(dom);
  const { window } = dom;
  for (const [k, v] of Object.entries(storage)) window.localStorage.setItem(k, v);
  window.Telegram = { WebApp: { initDataUnsafe: { user: { id: userId } }, ready() {}, expand() {}, BackButton: { show() {}, hide() {}, onClick() {} }, showAlert() {}, Serverless: { call: (n, i, cb) => cb(null, { ok: true }) } } };
  const nativeWrites=[];
  if(nativePlugin)window.SheeshPlatform={rumiOverlay:{isSupported:()=>false,getHomeProfile:async accountId=>{if(nativeReadError)throw new Error('native read failed');return typeof nativeProfile==='function'?nativeProfile(accountId):nativeProfile},saveHomeProfile:async(profile,accountId)=>{nativeWrites.push({profile,accountId});return {ok:true}}}};
  window.confirm = () => true; window.alert = () => {}; window.prompt = () => null;
  for (const f of ['launcher', 'app', 'notification-shade', 'companion-art', 'rumi-wardrobe-art', 'companion-brain', 'companion', 'rumi-home', 'rumi-daily-core', 'rumi-daily']) window.eval(readFileSync(`web/js/${f}.js`, 'utf8'));
  return { dom, window, errors, nativeWrites };
}
const KEY = 'shytphone:user:123:shytphone-companion-v2';

test('companion mounts into the real launcher without breaking it', () => {
  const { window, errors } = boot();
  const d = window.document;
  assert.ok(d.getElementById('shy-companion'), 'companion element');
  assert.equal(d.querySelectorAll('#shy-companion').length, 1);
  assert.ok(d.querySelector('#shy-companion .sc-art'));
  assert.equal(d.querySelectorAll('#shy-companion [data-action]').length, 9);
  assert.deepEqual([...d.querySelectorAll('#shy-companion [data-action]')].map(b => b.dataset.action), ['daily', 'dance', 'play', 'pet', 'hug', 'feed', 'sleep', 'talk', 'hide']);
  d.querySelector('[data-open="settings"]').click();
  assert.equal(d.getElementById('settingsView').classList.contains('hidden'), false, 'launcher still opens apps');
  assert.ok(d.getElementById('shy-companion'), 'still present while an app is open');
  assert.equal(errors.length, 0, errors.map(e => e.message).join('; '));
});

test('companion settings persist per account and toggle behaviour', () => {
  const { window } = boot();
  const d = window.document, C = window.ShytphoneCompanion;
  d.getElementById('scBubbles').click(); d.getElementById('scRandom').click();
  d.querySelector('[data-sc-freq="chatty"]').click();
  const saved = JSON.parse(window.localStorage.getItem(KEY));
  assert.equal(saved.opts.bubbles, false); assert.equal(saved.opts.random, false); assert.equal(saved.opts.frequency, 'chatty');
  d.getElementById('scEnabled').click();
  assert.equal(d.getElementById('shy-companion').classList.contains('is-disabled'), true);
  assert.equal(JSON.parse(window.localStorage.getItem(KEY)).opts.enabled, false);
  // a fresh load reads the saved state
  const again = boot({ storage: { [KEY]: window.localStorage.getItem(KEY) } });
  assert.equal(again.window.document.getElementById('shy-companion').classList.contains('is-disabled'), true);
  assert.equal(again.window.ShytphoneCompanion.getState().opts.frequency, 'chatty');
  assert.ok(C);
});

test('a saved sleeping state restores the capsule and wake works', async () => {
  const { window, errors } = boot({ storage: { [KEY]: JSON.stringify({ v: 2, opts: { enabled: true, random: true, bubbles: true, frequency: 'normal' }, sleeping: true, sleepAt: Date.now() - 600000 }) } });
  const root = window.document.getElementById('shy-companion');
  assert.ok(root.classList.contains('is-sleeping') && root.classList.contains('has-pod'));
  window.ShytphoneCompanion.wake();
  await new Promise(r => setTimeout(r, 1300));
  assert.equal(window.ShytphoneCompanion.getState().sleeping, false);
  assert.equal(JSON.parse(window.localStorage.getItem(KEY)).sleeping, false);
  assert.equal(errors.length, 0, errors.map(e => e.message).join('; '));
  window.ShytphoneCompanion.destroy();
});

test('notification events never put their content in the speech bubble', () => {
  const { window } = boot();
  const d = window.document;
  for (let i = 0; i < 4; i++) window.dispatchEvent(new window.CustomEvent('shytphone:notification-added', { detail: { title: 'TOP-SECRET', body: 'TOP-SECRET' } }));
  assert.equal(/SECRET/.test(d.querySelector('.sc-bubble').textContent), false);
  assert.equal(/SECRET/.test(d.getElementById('shy-companion').outerHTML), false);
  window.ShytphoneCompanion.destroy();
});

test('destroy() removes the element and its listeners cleanly', () => {
  const { window } = boot();
  window.ShytphoneCompanion.destroy();
  assert.equal(window.document.getElementById('shy-companion'), null);
  assert.equal(window.__shyCompanionLoaded, false);
});

test('Rumi Home opens with editable identity and a working wardrobe preview', async () => {
  const { window } = boot();
  const d = window.document;
  d.querySelector('[data-open="rumiHome"]').click();
  await window.RumiHome.open();
  assert.equal(d.getElementById('rumiHomeView').classList.contains('hidden'), false);
  assert.equal(d.getElementById('settingsView').querySelector('#rumiNativeToggle'), null, 'native Rumi controls no longer live in general Settings');
  assert.ok(d.getElementById('rumiHomeView').querySelector('#rumiNativeToggle'), 'native Rumi controls live in Rumi Home');
  d.querySelector('[data-rh-tab="personality"].rh-tab').click();
  d.getElementById('rhRumiName').value = 'Mochi';
  d.getElementById('rhUserName').value = 'Sheesh';
  d.getElementById('rhSavePersonality').click();
  const profile = JSON.parse(window.localStorage.getItem('shytphone:user:123:shytphone-rumi-home-profile-v1'));
  assert.equal(profile.rumiName, 'Mochi');
  assert.equal(profile.userName, 'Sheesh');
  d.querySelector('.rh-tab[data-rh-tab="wardrobe"]').click();
  d.querySelector('#rhWardrobeItems [data-item="beanie"]').click();
  const updated = JSON.parse(window.localStorage.getItem('shytphone:user:123:shytphone-rumi-home-profile-v1'));
  assert.equal(updated.wardrobe.headwear, 'beanie');
  assert.ok(d.querySelector('#shy-companion .sc-wardrobe-overlay'), 'floating in-app Rumi receives wardrobe layers');
  window.ShytphoneCompanion.destroy();
});

test('Rumi Home startup restores native backup data over stale or empty browser storage', async () => {
  const restored={ownerAccountId:'123',rumiName:'Backup Rumi',userName:'Backup User',useUserName:true,personalities:['sweet','curious'],intensity:4,wardrobe:{headwear:'beanie',outfit:'hoodie'},outfits:[{name:'Backup Look',wardrobe:{glasses:'round',outfit:'dress'}}]};
  const staleKey='shytphone:user:123:shytphone-rumi-home-profile-v1';
  const stale={version:1,rumiName:'Stale Browser',userName:'Old Name',personalities:['sassy'],wardrobe:{headwear:'cap'},outfits:[]};
  const withStale=boot({storage:{[staleKey]:JSON.stringify(stale)},nativeProfile:{status:'owned',profile:restored}});
  await withStale.window.RumiHome.ready();
  assert.equal(withStale.window.RumiHome.getProfile().rumiName,'Backup Rumi');
  assert.equal(withStale.window.RumiHome.getProfile().userName,'Backup User');
  assert.deepEqual([...withStale.window.RumiHome.getProfile().personalities],['sweet','curious']);
  assert.equal(withStale.window.RumiHome.getProfile().wardrobe.headwear,'beanie');
  assert.equal(withStale.window.RumiHome.getProfile().outfits[0].name,'Backup Look');
  assert.equal(JSON.parse(withStale.window.localStorage.getItem(staleKey)).rumiName,'Backup Rumi');
  assert.equal(withStale.nativeWrites.length,0,'restored native state is not overwritten during startup');

  const emptyBrowser=boot({nativeProfile:{status:'owned',profile:restored}});
  await emptyBrowser.window.RumiHome.ready();
  assert.equal(emptyBrowser.window.RumiHome.getProfile().rumiName,'Backup Rumi');
  assert.equal(emptyBrowser.window.RumiHome.getProfile().wardrobe.outfit,'hoodie');
  assert.equal(emptyBrowser.window.RumiHome.getProfile().outfits[0].wardrobe.glasses,'round');
  withStale.window.ShytphoneCompanion.destroy();
  emptyBrowser.window.ShytphoneCompanion.destroy();
});

test('Rumi Home startup never crosses account boundaries or overwrites unreadable native backups', async () => {
  const native={status:'owned',profile:{ownerAccountId:'123',rumiName:'Private Account',userName:'Owner',personalities:['sweet'],wardrobe:{headwear:'beanie'},outfits:[]}};
  const other=boot({userId:456,nativeProfile:native});
  await other.window.RumiHome.ready();
  assert.equal(other.window.RumiHome.getProfile().rumiName,'Rumi');
  assert.equal(other.nativeWrites.length,0);
  const unreadable=boot({nativeProfile:native,nativeReadError:true});
  await unreadable.window.RumiHome.ready();
  assert.equal(unreadable.nativeWrites.length,0,'a failed read must not trigger a default-profile write');
  const legacy=boot({nativeProfile:{status:'legacy_unbound',profile:{rumiName:'Legacy Backup',personalities:['sweet']}}});
  await legacy.window.RumiHome.ready();
  assert.equal(legacy.nativeWrites.length,0,'unbound legacy backup data stays intact');
  const malformed=boot({nativeProfile:{status:'malformed'}});
  await malformed.window.RumiHome.ready();
  assert.equal(malformed.nativeWrites.length,0,'malformed native data is not replaced by defaults');
  const noPlugin=boot({nativePlugin:false});
  await noPlugin.window.RumiHome.ready();
  assert.equal(noPlugin.window.RumiHome.getProfile().rumiName,'Rumi');
  other.window.ShytphoneCompanion.destroy();
  unreadable.window.ShytphoneCompanion.destroy();
  legacy.window.ShytphoneCompanion.destroy();
  malformed.window.ShytphoneCompanion.destroy();
  noPlugin.window.ShytphoneCompanion.destroy();
});

test('Rumi Home identity and wardrobe storage are isolated by active account', async () => {
  const first = boot();
  first.window.RumiHome.save();
  first.window.document.getElementById('rhRumiName').value = 'Account One';
  first.window.document.getElementById('rhSavePersonality').click();
  assert.ok(first.window.localStorage.getItem('shytphone:user:123:shytphone-rumi-home-profile-v1'));
  const second = boot({ userId: 456 });
  assert.equal(second.window.RumiHome.getProfile().rumiName, 'Rumi');
  assert.equal(second.window.localStorage.getItem('shytphone:user:456:shytphone-rumi-home-profile-v1'), null);
  first.window.ShytphoneCompanion.destroy();
  second.window.ShytphoneCompanion.destroy();
});

test('selected Rumi personality traits contribute their own dialogue', () => {
  const { window } = boot();
  const brain = window.ShytCompanionBrain.create({ rng: () => 0.999 });
  brain.setPersonalities(['sassy']);
  assert.match(brain.line('sassy'), /Bold choice|That’s certainly|I would never/);
});

test('Rumi daily companion opens from the existing floating service and confirms To-do intents', () => {
  const { window, errors } = boot();
  const d = window.document;
  let created = null;
  window.ShytphoneTodos = {
    list: () => [],
    createFromRumi: (task, requestId) => { created = {task, requestId}; return {ok:true,task:{...task,id:'todo-test'}}; },
    open: () => {},
  };
  d.querySelector('#shy-companion [data-action="daily"]').click();
  assert.equal(d.getElementById('rumiDailyChat').classList.contains('hidden'), false);
  window.RumiIntegration.send('Study physics tomorrow at 7 PM for 45 minutes');
  assert.equal(created, null, 'Rumi asks for confirmation before writing a task');
  const save = [...d.querySelectorAll('#rdActions button')].find(button => button.textContent === 'Add to To-do');
  assert.ok(save, 'confirmation action is offered');
  save.click();
  assert.ok(created, 'confirmed task is written through the existing To-do adapter');
  assert.equal(created.task.completed, false, 'Rumi never marks a task complete');
  assert.equal(created.task.title, 'physics');
  assert.equal(created.task.dueTime, '19:00');
  assert.equal(created.task.duration, 45);
  assert.equal(errors.length, 0, errors.map(e => e.message).join('; '));
});

test('native reminder reconciliation delivers bubble reminders without notification permission', async () => {
  const { dom, window, errors } = boot();
  let latest = null;
  window.SheeshPlatform = {
    isNativeAndroid: true,
    getRumiReminderStatus: async () => ({supported:true,notificationsEnabled:false}),
    syncRumiReminders: async (accountId, reminders, policy) => { latest={accountId,reminders,policy};return {ok:true}; },
  };
  const tomorrow = new Date(Date.now()+86400000).toISOString().slice(0,10);
  window.ShytphoneTodos = {list:()=>[
    {id:'active',title:'Read a chapter',due:tomorrow,dueTime:'18:00',completed:false},
    {id:'done',title:'Already complete',due:tomorrow,dueTime:'18:00',completed:true},
  ]};
  window.RumiIntegration.startFocus(1);
  await window.RumiIntegration.reconcileNativeReminders();
  assert.equal(latest.accountId,'123');
  assert.equal(Array.from(latest.reminders,x=>x.kind).sort().join(','),'checkin,study,task');
  assert.ok(latest.reminders.some(x=>x.id==='task:active'&&x.route==='todo'));
  assert.ok(!latest.reminders.some(x=>x.id==='task:done'));
  assert.equal(latest.policy.integrations.todoReminders,true);
  assert.ok(latest.reminders.length > 0,'bubble reminders do not depend on Android notification permission');
  assert.equal(Object.hasOwn(latest.policy,'notificationsEnabled'),false,'notification permission is not part of Rumi reminder policy');
  assert.equal(errors.length,0,errors.map(e=>e.message).join('; '));
  dom.window.close();
});
