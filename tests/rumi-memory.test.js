import test from 'node:test';
import assert from 'node:assert/strict';
import { loadRumi, memoryPersistence } from './rumi-load.mjs';
const Core = loadRumi('rumi-memory-core.js');
const plain = x => JSON.parse(JSON.stringify(x));
let n = 0, clock = 1_700_000_000_000;
const make = (seed) => { const p = memoryPersistence(seed); const s = Core.createMemoryStore({ persistence: p, now: () => (clock += 1000), uid: () => 'm' + (++n) }); return { p, s }; };

test('defaults: implicit learning OFF and every category is "ask"', async () => {
  const { s } = make(); await s.init();
  const st = s.getSettings();
  assert.equal(st.implicitLearning, false);
  for (const c of Core.CATEGORIES) assert.equal(st.categories[c], 'ask');
  assert.equal(st.allowSensitiveInPrompt, false);
});

test('explicit "remember that" saves immediately and survives a restart', async () => {
  const { p, s } = make(); await s.init();
  const r = await s.remember('Remember that I study best at night');
  assert.equal(r.ok, true); assert.equal(r.memory.text, 'I study best at night');
  assert.equal(r.memory.source, 'explicit');
  const s2 = Core.createMemoryStore({ persistence: p }); await s2.init();
  assert.equal(s2.list().length, 1);
  assert.equal(s2.list()[0].text, 'I study best at night');
});

test('duplicates are not stored twice; edit, pin and search work', async () => {
  const { s } = make(); await s.init();
  const a = await s.remember('I prefer dark mode');
  assert.equal((await s.remember('i prefer dark mode!')).duplicate, true);
  await s.update(a.memory.id, { text: 'I prefer dark mode in the evening', category: 'preference' });
  await s.pin(a.memory.id, true);
  assert.equal(s.get(a.memory.id).pinned, true);
  assert.equal(s.search('dark evening')[0].id, a.memory.id);
  assert.equal(s.list({ category: 'goal' }).length, 0);
});

test('credentials are refused; other sensitive text is explicit-only and kept private', async () => {
  const { p, s } = make(); await s.init();
  const pw = await s.remember('remember my password is hunter2');
  assert.equal(pw.ok, false); assert.equal(pw.error, 'credential_refused');
  const card = await s.remember('my card number is 4111 1111 1111 1111');
  assert.equal(card.ok, true); assert.equal(card.memory.private, true); assert.equal(card.memory.sensitive, true);
  assert.equal((p.data.memories || []).length, 0, 'sensitive memory must not be in the backup-eligible partition');
  assert.equal(p.data.private.length, 1);
  const health = await s.remember('I take medication for anxiety');
  assert.equal(health.memory.private, true);
  assert.ok(Core.detectSensitive('my email is a@b.com').includes('contact'));
});

test('sensitive memories are NOT provided to the model unless the user allows it', async () => {
  const { s } = make(); await s.init();
  await s.remember('my doctor prescribed medication for my allergies');
  await s.remember('I like green tea');
  assert.deepEqual(plain(s.retrieve('medication allergies tea').items.map(i => i.text)), ['I like green tea']);
  await s.setAllowSensitiveInPrompt(true);
  assert.equal(s.retrieve('medication allergies').items.length, 1);
});

test('deleting removes content from every store (no tombstone, no hash)', async () => {
  const { p, s } = make(); await s.init();
  const a = await s.remember('My locker code hint is the blue door');
  const b = await s.remember('I am afraid of therapy sessions');
  await s.remove(a.memory.id); await s.remove(b.memory.id);
  const dump = JSON.stringify(p.data);
  assert.ok(!dump.includes('blue door') && !dump.includes('therapy'), 'deleted text must not remain anywhere');
  assert.equal(p.data.settings === undefined || p.data.settings.suppressed.length === 0, true);
  assert.equal(s.list().length, 0);
});

test('"don\'t suggest again" is a separate, visible rule and is removable', async () => {
  const { p, s } = make(); await s.init();
  await s.setImplicitLearning(true);
  const a = await s.remember('I like loud music');
  await s.remove(a.memory.id, { suppress: true });
  assert.equal(s.getSettings().suppressed[0].text, 'I like loud music');
  assert.equal((await s.propose({ category: 'preference', text: 'I like loud music' })).reason, 'suppressed');
  await s.removeSuppression(s.getSettings().suppressed[0].id);
  assert.equal((await s.propose({ category: 'preference', text: 'I like loud music' })).status, 'inboxed');
});

test('implicit learning: off by default → nothing is extracted or inboxed', async () => {
  const { s } = make(); await s.init();
  assert.deepEqual(plain(s.extractCandidates('I love hiking and I usually wake at 6')), []);
  assert.equal((await s.propose({ category: 'preference', text: 'Likes hiking' })).reason, 'learning_off');
  assert.equal(s.listInbox().length, 0);
});

test('implicit learning when enabled: Ask → inbox, review approve/reject; sensitive never proposed', async () => {
  const { s } = make(); await s.init(); await s.setImplicitLearning(true);
  const c = s.extractCandidates('I love hiking in the hills');
  assert.equal(c.length, 1);
  const r = await s.propose(c[0]); assert.equal(r.status, 'inboxed');
  assert.equal(s.list().length, 0, 'inbox items are not memories until approved');
  const ok = await s.approve(r.memory.id, { text: 'Loves hiking in the hills' });
  assert.equal(ok.created, true); assert.equal(s.list()[0].text, 'Loves hiking in the hills');
  assert.deepEqual(plain(s.extractCandidates('I take medication for depression')), []);
  assert.equal((await s.propose({ category: 'fact', text: 'Has depression and takes medication' })).reason, 'sensitive');
  assert.equal((await s.propose({ category: 'fact', text: 'Email me at x@y.com' })).reason, 'sensitive');
  const rej = await s.propose({ category: 'habit', text: 'Usually: reads before bed' });
  await s.reject(rej.memory.id); assert.equal(s.listInbox().length, 0);
});

test('per-category modes: off ignores, auto saves directly (non-sensitive only)', async () => {
  const { s } = make(); await s.init(); await s.setImplicitLearning(true);
  await s.setCategoryMode('goal', 'off'); await s.setCategoryMode('habit', 'auto');
  assert.equal((await s.propose({ category: 'goal', text: 'Goal: learn piano' })).reason, 'category_off');
  assert.equal((await s.propose({ category: 'habit', text: 'Usually: walks at 7' })).status, 'saved');
  assert.equal((await s.propose({ category: 'habit', text: 'Usually: takes antidepressant medication' })).reason, 'sensitive');
  assert.equal((await s.setCategoryMode('nope', 'auto')).ok, false);
});

test('retrieval: pinned first, relevance ranking, budget honoured and labelled "Provided"', async () => {
  const { s } = make(); await s.init();
  await s.remember('Exam on organic chemistry is in March'); const p = await s.remember('Call me Sheesh', { pinned: true });
  await s.remember('I like chemistry podcasts'); await s.remember('Cats are great');
  const r = s.retrieve('help with chemistry exam', { budgetChars: 120 });
  assert.equal(r.items[0].id, p.memory.id);
  assert.ok(r.usedChars <= 120);
  assert.ok(r.items.some(i => /organic/.test(i.text)));
  assert.ok(!r.items.some(i => /Cats/.test(i.text)));
  assert.match(r.label, /^Provided to Rumi for this reply$/);
  assert.ok(!/used/i.test(r.label));
  await s.markProvided(r.items.map(i => i.id));
  assert.equal(s.get(p.memory.id).providedCount, 1);
});

test('corrupt storage does not crash and clearAll wipes everything', async () => {
  const { p, s } = make({ memories: 'garbage', private: [{ id: 1 }], inbox: null, settings: { implicitLearning: 'yes' } });
  await s.init(); assert.equal(s.list().length, 0); assert.equal(s.getSettings().implicitLearning, false);
  await s.remember('I like tea'); await s.clearAll();
  assert.equal(JSON.stringify(p.data).includes('tea'), false);
});

test('private memories never enter a prompt, whatever the sensitive toggle says', async () => {
  const { s } = make(); await s.init();
  await s.remember('I keep my flat key under the blue pot', { private: true });
  await s.remember('I prefer green tea in the evenings');
  await s.setAllowSensitiveInPrompt(true);
  const r = s.retrieve('flat key blue pot evenings tea');
  assert.ok(r.items.every(i => !i.text.includes('flat key')), 'the private note is not provided even with the toggle on');
  assert.ok(r.items.some(i => i.text.includes('green tea')), 'the public note still is');
  const off = s.retrieve('flat key blue pot', );
  assert.equal(off.items.filter(i => i.text.includes('flat key')).length, 0);
});

test('near-duplicate memories are not provided twice', async () => {
  const { s } = make(); await s.init();
  await s.remember('I study best at night in the library');
  clock += 5000;
  await s.remember('I study best at night in the library room');
  const r = s.retrieve('study best night library');
  assert.equal(r.items.length, 1, 'the second, near-identical note adds nothing to the prompt');
});
