/* Rumi's Home redesign: pet care, daily rewards, moments, personality draft and
 * wardrobe looks. Drives the real index.html + scripts in jsdom. */
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';

const active = new Set();
afterEach(() => { for (const d of active) { d.window.close(); active.delete(d); } });

const SCRIPTS = ['launcher', 'app', 'notification-shade', 'companion-art', 'rumi-wardrobe-art', 'companion-brain', 'companion', 'rumi-home', 'rumi-daily-core', 'rumi-daily'];
const KEY = 'shytphone:user:123:shytphone-rumi-home-profile-v1';

function boot({ storage = {}, nativeProfile = null } = {}) {
  const errors = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => errors.push(e));
  const dom = new JSDOM(readFileSync('web/index.html', 'utf8'), { url: 'https://shytphone.test/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc });
  active.add(dom);
  const { window } = dom;
  window.Telegram = { WebApp: { initDataUnsafe: { user: { id: 123 } }, ready() {}, expand() {}, BackButton: { show() {}, hide() {}, onClick() {} }, showAlert() {}, Serverless: { call: (n, i, cb) => cb(null, { ok: true }) } } };
  window.confirm = () => true; window.alert = () => {}; window.prompt = () => null;
  for (const [k, v] of Object.entries(storage)) window.localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
  const actions = [];
  const writes = [];
  if (nativeProfile !== false) {
    window.SheeshPlatform = {
      isNativeAndroid: false,
      rumiOverlay: {
        isSupported: () => false,
        getStatus: async () => ({ running: true }),
        getContextSettings: async () => ({}),
        getHomeProfile: async () => nativeProfile || { status: 'empty' },
        saveHomeProfile: async p => { writes.push(p); return { ok: true }; },
        performAction: async a => { actions.push(a); return { ok: true }; },
        addStatusListener: () => () => {},
      },
    };
  }
  for (const f of SCRIPTS) window.eval(readFileSync(`web/js/${f}.js`, 'utf8'));
  return { dom, window, errors, actions, writes, d: window.document };
}
const profileOf = window => JSON.parse(window.localStorage.getItem(KEY));
const hoursAgo = h => Date.now() - h * 3600000;
const clickAction = (d, name) => d.querySelector(`[data-rh-action="${name}"]`).click();

test('the pet starts healthy and renders all four meters accessibly', async () => {
  const { window, d, errors } = boot();
  await window.RumiHome.open();
  const bars = [...d.querySelectorAll('#rhMeters [role="progressbar"]')];
  assert.equal(bars.length, 4);
  for (const bar of bars) {
    const now = Number(bar.getAttribute('aria-valuenow'));
    assert.ok(now >= 0 && now <= 100, bar.getAttribute('aria-label') + ' within range');
    assert.ok(bar.getAttribute('aria-label'));
  }
  assert.equal(d.querySelector('#rhHomeCharacter .sc-art') !== null, true, 'character art is drawn on the home page');
  assert.deepEqual(errors, []);
});

test('needs decay with real time instead of timers, and sleep restores energy', async () => {
  const stale = { version: 1, pet: { fullness: 90, happy: 90, energy: 90, bond: 0, updatedAt: hoursAgo(10), sleeping: false } };
  const { window } = boot({ storage: { [KEY]: stale } });
  await window.RumiHome.ready();
  const pet = window.RumiHome.getPet();
  assert.equal(pet.fullness, 50, '4%/h over 10h');
  assert.equal(pet.happy, 60, '3%/h over 10h');
  assert.equal(pet.energy, 70, '2%/h over 10h');

  const asleep = boot({ storage: { [KEY]: { version: 1, pet: { fullness: 80, happy: 80, energy: 40, updatedAt: hoursAgo(2), sleeping: true } } } });
  await asleep.window.RumiHome.ready();
  assert.equal(asleep.window.RumiHome.getPet().energy, 68, 'sleeping regenerates 14%/h');
  assert.equal(asleep.window.RumiHome.getPet().sleeping, true);

  const rested = boot({ storage: { [KEY]: { version: 1, pet: { fullness: 80, happy: 80, energy: 40, updatedAt: hoursAgo(8), sleeping: true } } } });
  await rested.window.RumiHome.ready();
  assert.equal(rested.window.RumiHome.getPet().energy, 100);
  assert.equal(rested.window.RumiHome.getPet().sleeping, false, 'she wakes by herself when fully rested');
});

test('corrupt pet data is sanitised instead of crashing the page', async () => {
  const { window, errors } = boot({ storage: { [KEY]: { version: 1, pet: { fullness: 'lots', happy: 9999, energy: -50, bond: 'x', updatedAt: 'never', lastCareDay: 'yesterday', sleeping: 'yes' }, moments: [{ t: 'bad', text: 5 }, { t: 5, text: 'ok', icon: 'toolongicon' }] } } });
  await window.RumiHome.open();
  const pet = window.RumiHome.getPet();
  assert.equal(pet.happy, 100);
  assert.equal(pet.energy, 0);
  assert.equal(pet.bond, 0);
  assert.equal(pet.sleeping, false);
  assert.equal(pet.lastCareDay, '');
  assert.equal(window.RumiHome.getProfile().moments.length, 1);
  assert.deepEqual(errors, []);
});

test('Pet raises happiness and bond, shows a line, persists and tells the native Rumi', async () => {
  const { window, d, actions } = boot({ storage: { [KEY]: { version: 1, pet: { fullness: 80, happy: 50, energy: 80, updatedAt: Date.now(), sleeping: false } } } });
  await window.RumiHome.open();
  clickAction(d, 'pet');
  const pet = window.RumiHome.getPet();
  assert.equal(pet.happy, 59);
  assert.ok(pet.bond >= 2, 'bond grows');
  assert.ok(d.getElementById('rhBubble').textContent.length > 3, 'she answers with a speech bubble');
  assert.ok(d.getElementById('rhBubble').classList.contains('is-on'));
  assert.ok(d.querySelectorAll('#rhFx span').length > 0, 'hearts burst');
  assert.equal(profileOf(window).pet.happy, 59, 'saved to the profile');
  assert.deepEqual(actions, ['pet']);
  d.getElementById('rhHomeCharacter').click();
  assert.equal(window.RumiHome.getPet().happy, 68, 'tapping the character pets her too');
});

test('Feed opens a snack tray, each snack has its own effect and a full tummy refuses', async () => {
  const { window, d, actions } = boot({ storage: { [KEY]: { version: 1, pet: { fullness: 30, happy: 50, energy: 50, updatedAt: Date.now(), sleeping: false } } } });
  await window.RumiHome.open();
  const tray = d.getElementById('rhSnackTray');
  assert.equal(tray.hidden, true);
  clickAction(d, 'feed');
  assert.equal(tray.hidden, false);
  assert.equal(d.querySelector('[data-rh-action="feed"]').getAttribute('aria-expanded'), 'true');
  assert.equal(tray.querySelectorAll('[data-snack]').length, 4);
  tray.querySelector('[data-snack="cake"]').click();
  let pet = window.RumiHome.getPet();
  assert.equal(pet.fullness, 44);
  assert.equal(pet.happy, 68);
  assert.equal(tray.hidden, true, 'tray closes after choosing');
  assert.deepEqual(actions, ['feed']);
  assert.match(window.RumiHome.getProfile().moments[0].text, /cake slice/);

  clickAction(d, 'feed');
  tray.querySelector('[data-snack="milk"]').click();
  assert.equal(window.RumiHome.getPet().energy, 64);

  // stuff her, then she refuses and nothing changes
  const profile = window.RumiHome.getProfile();
  profile.pet.fullness = 100;
  window.localStorage.setItem(KEY, JSON.stringify(profile));
  const full = boot({ storage: { [KEY]: profile } });
  await full.window.RumiHome.open();
  const before = full.window.RumiHome.getPet();
  clickAction(full.d, 'feed');
  full.d.querySelector('#rhSnackTray [data-snack="berry"]').click();
  assert.equal(full.window.RumiHome.getPet().fullness, before.fullness);
  assert.equal(full.actions.length, 0, 'a refused snack does not animate the native Rumi');
  assert.ok(full.d.getElementById('rhBubble').textContent.length > 3);
});

test('Play costs energy, and she is too tired to play when exhausted', async () => {
  const { window, d } = boot({ storage: { [KEY]: { version: 1, pet: { fullness: 80, happy: 40, energy: 50, updatedAt: Date.now(), sleeping: false } } } });
  await window.RumiHome.open();
  clickAction(d, 'play');
  let pet = window.RumiHome.getPet();
  assert.equal(pet.happy, 55);
  assert.equal(pet.energy, 38);
  assert.equal(pet.fullness, 75);

  const tired = boot({ storage: { [KEY]: { version: 1, pet: { fullness: 80, happy: 40, energy: 5, updatedAt: Date.now(), sleeping: false } } } });
  await tired.window.RumiHome.open();
  clickAction(tired.d, 'play');
  assert.equal(tired.window.RumiHome.getPet().happy, 40, 'no change when too tired');
  assert.equal(tired.actions.length, 0);
});

test('Sleep toggles to Wake, blocks feeding and playing, and updates the scene', async () => {
  const { window, d, actions } = boot();
  await window.RumiHome.open();
  const scene = d.getElementById('rhScene');
  const sleepBtn = d.querySelector('[data-rh-action="sleep"]');
  assert.equal(scene.dataset.sleeping, 'false');
  sleepBtn.click();
  assert.equal(scene.dataset.sleeping, 'true');
  assert.match(sleepBtn.textContent, /Wake/);
  assert.equal(sleepBtn.getAttribute('aria-pressed'), 'true');
  assert.match(d.getElementById('rhMoodPill').textContent, /Sleeping/);
  const before = window.RumiHome.getPet();
  clickAction(d, 'play');
  clickAction(d, 'feed');
  assert.equal(d.getElementById('rhSnackTray').hidden, true, 'no snack tray while she sleeps');
  assert.equal(window.RumiHome.getPet().energy, before.energy);
  assert.match(d.getElementById('rhBubble').textContent, /sleeping|💤/i);
  sleepBtn.click();
  assert.equal(scene.dataset.sleeping, 'false');
  assert.match(sleepBtn.textContent, /Sleep/);
  assert.deepEqual(actions, ['sleep', 'wake']);
});

test('the daily gift can be opened once per day and persists the claim', async () => {
  const { window, d } = boot();
  await window.RumiHome.open();
  const btn = d.getElementById('rhGiftBtn');
  const bondBefore = window.RumiHome.getPet().bond;
  btn.click();
  const pet = window.RumiHome.getPet();
  assert.equal(pet.bond, bondBefore + 8);
  assert.ok(pet.lastGiftDay);
  assert.equal(btn.classList.contains('is-claimed'), true);
  assert.match(d.getElementById('rhGiftNote').textContent, /tomorrow/i);
  assert.match(window.RumiHome.getProfile().moments[0].text, /Daily gift/);
  btn.click();
  assert.equal(window.RumiHome.getPet().bond, bondBefore + 8, 'second claim does nothing');
  assert.equal(profileOf(window).pet.lastGiftDay, pet.lastGiftDay);
});

test('care streak extends across days, resets after a gap and is shown only while alive', async () => {
  const dayKey = offset => { const x = new Date(); x.setDate(x.getDate() + offset); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); };
  const cont = boot({ storage: { [KEY]: { version: 1, pet: { fullness: 80, happy: 80, energy: 80, updatedAt: Date.now(), streak: 4, lastCareDay: dayKey(-1) } } } });
  await cont.window.RumiHome.open();
  assert.equal(cont.d.getElementById('rhStreakNum').textContent, '4', 'still alive from yesterday');
  clickAction(cont.d, 'pet');
  assert.equal(cont.window.RumiHome.getPet().streak, 5);
  assert.match(cont.d.getElementById('rhStreakNote').textContent, /today/i);
  clickAction(cont.d, 'pet');
  assert.equal(cont.window.RumiHome.getPet().streak, 5, 'caring twice in a day counts once');

  const broken = boot({ storage: { [KEY]: { version: 1, pet: { fullness: 80, happy: 80, energy: 80, updatedAt: Date.now(), streak: 9, lastCareDay: dayKey(-3) } } } });
  await broken.window.RumiHome.open();
  assert.equal(broken.d.getElementById('rhStreakNum').textContent, '0', 'a broken streak is not displayed');
  clickAction(broken.d, 'pet');
  assert.equal(broken.window.RumiHome.getPet().streak, 1);
});

test('bond levels up with a celebration and a moment entry', async () => {
  const { window, d } = boot({ storage: { [KEY]: { version: 1, pet: { fullness: 80, happy: 40, energy: 80, bond: 17, updatedAt: Date.now(), lastCareDay: '2000-01-01' } } } });
  await window.RumiHome.open();
  assert.match(d.querySelector('.rh-meter-bond').textContent, /Lv 1/);
  clickAction(d, 'pet'); // 17 + 2 + 3 (first care today) = 22 -> level 2
  assert.match(d.getElementById('rhLevelPill').textContent, /Lv 2/);
  assert.match(d.getElementById('rhBubble').textContent, /Level up/);
  assert.ok(window.RumiHome.getProfile().moments.some(m => /Lv 2/.test(m.text)));
});

test('little moments are listed, capped at ten, escaped and clearable', async () => {
  const hostile = { version: 1, moments: [{ t: Date.now(), icon: '<b>', text: '<img src=x onerror=alert(1)>' }] };
  const { window, d } = boot({ storage: { [KEY]: hostile } });
  await window.RumiHome.open();
  const list = d.getElementById('rhMoments');
  assert.equal(list.querySelector('img'), null, 'moment text is escaped');
  assert.match(list.textContent, /<img/);
  for (let i = 0; i < 14; i++) { window.RumiHome.getProfile(); d.querySelector('[data-rh-action="sleep"]').click(); }
  assert.equal(window.RumiHome.getProfile().moments.length, 10);
  d.getElementById('rhClearMoments').click();
  assert.equal(window.RumiHome.getProfile().moments.length, 0);
  assert.match(list.textContent, /Nothing yet/);
  assert.equal(d.getElementById('rhClearMoments').hidden, true);
  assert.deepEqual(profileOf(window).moments, []);
});

test('pet state rides along with the native Home profile and restores from it', async () => {
  const { window, d, writes } = boot();
  await window.RumiHome.open();
  clickAction(d, 'pet');
  await new Promise(r => setTimeout(r, 10));
  const last = writes.at(-1);
  assert.ok(last.pet && last.pet.bond >= 2, 'pet is part of the synced profile');
  assert.ok(JSON.stringify(last).length < 32768, 'stays within the native 32 KB profile limit');

  const restored = { ownerAccountId: '123', rumiName: 'Backup Rumi', personalities: ['sweet'], pet: { fullness: 66, happy: 77, energy: 88, bond: 45, updatedAt: Date.now(), streak: 3 }, moments: [{ t: Date.now(), icon: '💗', text: 'Restored memory' }] };
  const next = boot({ nativeProfile: { status: 'owned', profile: restored } });
  await next.window.RumiHome.ready();
  assert.equal(next.window.RumiHome.getPet().bond, 45);
  assert.equal(next.window.RumiHome.getProfile().moments[0].text, 'Restored memory');
  assert.equal(next.writes.length, 0, 'restoring never writes back at startup');
  await next.window.RumiHome.open();
  assert.match(next.d.getElementById('rhMoments').textContent, /Restored memory/);

  const legacy = boot({ nativeProfile: { status: 'owned', profile: { ownerAccountId: '123', rumiName: 'Old', personalities: ['sweet'] } } });
  await legacy.window.RumiHome.ready();
  assert.equal(legacy.window.RumiHome.getPet().fullness, 80, 'profiles from before the redesign get a fresh pet');
});

test('opening Rumi Home never writes to the stores by itself', async () => {
  const { window, writes } = boot({ nativeProfile: { status: 'owned', profile: { ownerAccountId: '123', rumiName: 'Keep me' } } });
  await window.RumiHome.open();
  await window.RumiHome.open('wardrobe');
  assert.equal(writes.length, 0);
});

test('personality edits are a draft: nothing changes until Save, and Discard reverts', async () => {
  const { window, d } = boot();
  await window.RumiHome.open('personality');
  const save = d.getElementById('rhSavePersonality');
  const discard = d.getElementById('rhDiscardPersonality');
  assert.equal(discard.disabled, true, 'nothing to discard yet');
  d.querySelector('[data-trait="sassy"]').click();
  d.querySelector('[data-trait="playful"]').click();
  assert.equal(discard.disabled, false);
  assert.ok(save.classList.contains('has-changes'));
  assert.match(d.getElementById('rhTraitCount').textContent, /2 traits picked/);
  assert.deepEqual([...window.RumiHome.getProfile().personalities], ['playful', 'sweet'], 'profile is untouched before saving');

  // a wardrobe change in between must not wipe the draft
  d.querySelector('.rh-tab[data-rh-tab="wardrobe"]').click();
  d.querySelector('#rhWardrobeItems [data-item="cap"]').click();
  d.querySelector('.rh-tab[data-rh-tab="personality"]').click();
  assert.equal(d.querySelector('[data-trait="sassy"]').getAttribute('aria-pressed'), 'true', 'draft survives unrelated saves');

  discard.click();
  assert.equal(d.querySelector('[data-trait="sassy"]').getAttribute('aria-pressed'), 'false');
  assert.equal(d.querySelector('[data-trait="playful"]').getAttribute('aria-pressed'), 'true');
  assert.equal(discard.disabled, true);

  d.querySelector('[data-trait="shy"]').click();
  d.getElementById('rhRumiName').value = 'Mochi';
  d.getElementById('rhUserName').value = 'Sheesh';
  d.getElementById('rhPersonalityIntensity').value = '5';
  save.click();
  const saved = profileOf(window);
  assert.deepEqual(saved.personalities, ['playful', 'sweet', 'shy']);
  assert.equal(saved.rumiName, 'Mochi');
  assert.equal(saved.intensity, 5);
  assert.match(d.getElementById('rhPersonalityFeedback').textContent, /Saved/);
  assert.match(d.getElementById('rhHeroName').textContent, /Mochi/);
  assert.match(d.getElementById('rhGreeting').textContent, /Sheesh/);
  assert.match(d.getElementById('rhHeaderEyebrow').textContent, /MOCHI/);
  assert.equal(discard.disabled, true, 'saved state is clean');
});

test('the voice preview reflects the unsaved picks, name and intensity', async () => {
  const { window, d } = boot();
  await window.RumiHome.open('personality');
  d.getElementById('rhUserName').value = 'Sheesh';
  d.getElementById('rhUserName').dispatchEvent(new window.Event('input'));
  d.querySelectorAll('[data-trait]').forEach(b => { if (b.getAttribute('aria-pressed') === 'true') b.click(); });
  d.querySelector('[data-trait="shy"]').click();
  const shyPool = ['Ah— t-thank you…', '*blushes* …that’s nice.', 'Um… thank you for the food', 'I’ll… eat it quietly, okay?', 'Ehehe… that was fun, actually.', 'C-can we do that again?', 'For… me? Really? Thank you…'];
  for (let i = 0; i < 12; i++) {
    d.getElementById('rhVoiceShuffle').click();
    const line = d.getElementById('rhVoiceLine').textContent;
    assert.ok(shyPool.some(p => line.includes(p)), 'only shy lines: ' + line);
  }
  d.getElementById('rhPersonalityIntensity').value = '1';
  d.getElementById('rhPersonalityIntensity').dispatchEvent(new window.Event('input'));
  assert.equal(d.getElementById('rhIntensityValue').textContent, 'Gentle');
  assert.equal(/!/.test(d.getElementById('rhVoiceLine').textContent), false, 'gentle intensity never shouts');
  assert.deepEqual([...window.RumiHome.getProfile().personalities], ['playful', 'sweet'], 'preview does not save');
});

test('wardrobe: pick items, see them worn, save a named look, wear it, delete it', async () => {
  const { window, d } = boot();
  await window.RumiHome.open('wardrobe');
  assert.match(d.getElementById('rhWorn').textContent, /Nothing on yet/);
  d.querySelector('#rhWardrobeItems [data-item="beanie"]').click();
  d.querySelector('#rhWardrobeCategories [data-category="outfit"]').click();
  d.querySelector('#rhWardrobeItems [data-item="hoodie"]').click();
  assert.match(d.getElementById('rhWorn').textContent, /Beanie/);
  assert.match(d.getElementById('rhWorn').textContent, /Hoodie/);
  assert.ok(d.querySelector('#rhWardrobeCategories [data-category="headwear"] i'), 'categories with a piece show a dot');
  assert.equal(d.getElementById('rhWardrobeLookName').textContent, '2 items selected');
  assert.match(d.getElementById('rhLookSummary').textContent, /Beanie · Hoodie/);

  d.getElementById('rhOutfitName').value = 'Cozy day';
  d.getElementById('rhOutfitForm').dispatchEvent(new window.Event('submit', { cancelable: true, bubbles: true }));
  assert.equal(profileOf(window).outfits[0].name, 'Cozy day');
  assert.equal(d.getElementById('rhOutfitName').value, '');
  assert.equal(d.getElementById('rhSavedCount').textContent, '1 / 20');
  assert.equal(d.getElementById('rhWardrobeLookName').textContent, 'Cozy day', 'matching saved look is named');
  assert.ok(d.querySelector('.rh-saved-row.is-current'));
  assert.equal(d.querySelector('[data-wear="0"]').disabled, true, 'cannot re-wear what she already wears');

  d.getElementById('rhClearWardrobe').click();
  assert.deepEqual(profileOf(window).wardrobe, {});
  assert.match(d.getElementById('rhWardrobeFeedback').textContent, /removed/i);
  d.querySelector('[data-wear="0"]').click();
  assert.equal(profileOf(window).wardrobe.headwear, 'beanie');
  assert.equal(profileOf(window).wardrobe.outfit, 'hoodie');
  d.querySelector('[data-delete="0"]').click();
  assert.equal(profileOf(window).outfits.length, 0);
  assert.match(d.getElementById('rhSavedOutfits').textContent, /No saved outfits/);
  assert.match(d.getElementById('rhWardrobeFeedback').textContent, /Deleted/);
});

test('wardrobe: empty looks are refused, default names are used, the limit holds and Surprise always dresses her', async () => {
  const { window, d } = boot();
  await window.RumiHome.open('wardrobe');
  const submit = () => d.getElementById('rhOutfitForm').dispatchEvent(new window.Event('submit', { cancelable: true, bubbles: true }));
  submit();
  assert.equal(profileOf(window)?.outfits?.length ?? 0, 0);
  assert.match(d.getElementById('rhWardrobeFeedback').textContent, /Pick at least one item/);

  d.querySelector('#rhWardrobeItems [data-item="beanie"]').click();
  submit();
  assert.equal(profileOf(window).outfits[0].name, 'Look 1');

  for (let i = 0; i < 25; i++) {
    d.getElementById('rhRandomOutfit').click();
    assert.ok(Object.keys(window.RumiHome.getProfile().wardrobe).length >= 1, 'Surprise never leaves her bare');
    d.getElementById('rhOutfitName').value = 'n' + i;
    submit();
  }
  assert.equal(profileOf(window).outfits.length, 20, 'capped at 20 saved looks');
  assert.match(d.getElementById('rhWardrobeFeedback').textContent, /up to 20/);
});

test('wardrobe changes reach the floating companion overlay', async () => {
  const { window, d } = boot();
  await window.RumiHome.open('wardrobe');
  d.querySelector('#rhWardrobeCategories [data-category="glasses"]').click();
  d.querySelector('#rhWardrobeItems [data-item="round"]').click();
  assert.ok(d.querySelector('#shy-companion .sc-wardrobe-overlay'));
  assert.ok(d.querySelector('#rhWardrobeCharacter .rh-accessory-layer').innerHTML.includes('circle'), 'glasses are drawn in the mirror');
  assert.ok(d.querySelector('#rhHomeCharacter .rh-accessory-layer').innerHTML.includes('circle'), 'and on the home page');
  window.ShytphoneCompanion.destroy();
});

test('tabs use the WAI-ARIA arrow-key pattern and the scene follows the time of day', async () => {
  const { window, d } = boot();
  await window.RumiHome.open();
  const tabs = d.querySelector('.rh-tabs');
  const press = key => tabs.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  press('ArrowRight');
  assert.equal(window.RumiHome.getActivePage(), 'personality');
  press('ArrowLeft'); press('ArrowLeft');
  assert.equal(window.RumiHome.getActivePage(), 'companion', 'wraps around');
  press('ArrowRight');
  assert.equal(window.RumiHome.getActivePage(), 'home');
  assert.ok(['dawn', 'day', 'dusk', 'night'].includes(d.getElementById('rhScene').dataset.tod));
  assert.match(d.getElementById('rhTodLabel').textContent, /GOOD|LATE/);
  for (const t of d.querySelectorAll('.rh-tab')) assert.equal(t.getAttribute('role'), 'tab');
});

test('the redesign keeps the Companion tab wired and ships no external dependencies', async () => {
  const html = readFileSync('web/index.html', 'utf8');
  const css = readFileSync('web/css/rumi-home.css', 'utf8');
  const js = readFileSync('web/js/rumi-home.js', 'utf8');
  for (const id of ['scEnabled', 'scRandom', 'scBubbles', 'scReset', 'scSleep', 'scWake', 'rumiNativeToggle']) assert.ok(html.includes('id="' + id + '"'), id + ' still exists');
  assert.equal(/https?:\/\//.test(css.replace(/\/\*[\s\S]*?\*\//g, '')), false, 'no remote assets in CSS');
  assert.equal(/https?:\/\/(?!www\.w3\.org)/.test(js), false, 'no remote calls in JS');
  assert.equal(/\bsetInterval\b/.test(js), false, 'no polling timers: needs are projected from timestamps');
  assert.equal(/\bprompt\(/.test(js), false, 'no blocking prompt() dialogs');
});
