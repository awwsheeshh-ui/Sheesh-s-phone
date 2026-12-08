import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadRumi, memoryPersistence } from './rumi-load.mjs';
const Core = loadRumi('rumi-memory-core.js'), I = loadRumi('rumi-intents.js'), Act = loadRumi('rumi-actions.js');
const Out = loadRumi('rumi-outbox.js'), Pol = loadRumi('rumi-policy.js'), Chat = loadRumi('rumi-chat.js');
const plain = x => JSON.parse(JSON.stringify(x));

// ------------------------------------------------------------------ outbox
test('outbox: stable ids, duplicate protection, lease, retry with backoff, failure and expiry', async () => {
  let t = 1000; const p = memoryPersistence();
  const ob = Out.createOutbox({ persistence: p, now: () => t, maxAttempts: 2 });
  const a = await ob.enqueue({ dedupeKey: 'k1', text: 'Hello', actions: ['start_study', 'rm_rf', 'dismiss'] });
  assert.equal(a.entry.id, 'o:k1'); assert.deepEqual(plain(a.entry.actions), ['start_study', 'dismiss']);
  assert.equal((await ob.enqueue({ dedupeKey: 'k1', text: 'Hello again' })).duplicate, true);
  assert.equal(ob.list().length, 1);
  let calls = 0;
  await ob.pump(async () => { calls++; return { ok: false, error: 'overlay_down' }; });
  assert.equal(calls, 1); assert.equal((await ob.claimDue()).length, 0, 'not due until backoff passes');
  t += 31_000; await ob.pump(async () => { calls++; return { ok: false }; });
  assert.equal(ob.list()[0].state, 'failed', 'gives up after maxAttempts');
  await ob.enqueue({ dedupeKey: 'k2', text: 'Stale', ttlMs: 60_000 }); t += 120_000;
  assert.equal((await ob.claimDue()).length, 0); assert.equal(ob.list().find(e => e.id === 'o:k2').state, 'expired');
  // survives restart
  const ob2 = Out.createOutbox({ persistence: p, now: () => t }); await ob2.claimDue(); assert.ok(ob2.list().length >= 2);
});

test('outbox: delivered is not acked; ack records the action; lapsed lease is retried', async () => {
  let t = 0; const ob = Out.createOutbox({ now: () => t });
  await ob.enqueue({ dedupeKey: 'a', text: 'x' }); const [e] = await ob.claimDue();
  await ob.markDelivered(e.id); assert.equal(ob.list()[0].state, 'delivered');
  await ob.ack(e.id, 'start_study'); assert.equal(ob.list()[0].state, 'acked'); assert.equal(ob.list()[0].ackAction, 'start_study');
  await ob.enqueue({ dedupeKey: 'b', text: 'y' }); await ob.claimDue(); t += 61_000; await ob.sweep();
  assert.equal(ob.list().find(x => x.id === 'o:b').state, 'pending');
});

test('outbox: bubble actions run only from the allow-list', async () => {
  const ob = Out.createOutbox({}); let ran = [];
  assert.equal((await ob.dispatchAction('start_study', { start_study: () => ran.push('study') })).ok, true);
  assert.equal((await ob.dispatchAction('eval', { eval: () => ran.push('bad') })).error, 'action_not_allowed');
  assert.deepEqual(ran, ['study']);
  assert.deepEqual(plain(Out.BUBBLE_ACTIONS).sort(), ['dismiss', 'open_chat', 'open_memory', 'open_tasks', 'pause_nudges', 'snooze_reminder', 'start_study']);
});

// ------------------------------------------------------- bubble quick actions
// PR #26 shipped the outbox, the allow-list and the delivery ledger but never
// drew the buttons, so a nudge could ask a question nobody could answer on the
// overlay. These assert the buttons exist, are filtered on both sides, and that
// the only two ids with side effects go through code that already existed.
const svc = () => readFileSync('android/app/src/main/java/com/awwsheeshh/sheeshsphone/RumiFloatingService.kt', 'utf8');
const sched = () => readFileSync('android/app/src/main/java/com/awwsheeshh/sheeshsphone/RumiReminderScheduler.kt', 'utf8');
const rplugin = () => readFileSync('android/app/src/main/java/com/awwsheeshh/sheeshsphone/RumiPlugin.kt', 'utf8');
const kcode = src => src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:])\/\/.*$/gm, '$1');

test('bubble buttons: native allow-list is exactly the web allow-list', () => {
  const src = kcode(svc());
  const routes = src.slice(src.indexOf('val BUBBLE_ROUTES = mapOf('), src.indexOf('val ALLOWED_BUBBLE_ACTIONS'));
  const native = [...routes.matchAll(/"(\w+)" to "(rumi-[\w-]+|todo|memory|study|nudges)"/g)].map(m => m[1])
    .concat(['dismiss', 'snooze_reminder']).sort();
  assert.deepEqual(native, plain(Out.BUBBLE_ACTIONS).sort(),
    'every id the web layer can enqueue has a native effect, and no native id is unreachable from web');
  assert.ok(src.includes('val ALLOWED_BUBBLE_ACTIONS: Set<String> = BUBBLE_ROUTES.keys + setOf("dismiss", "snooze_reminder")'));
});

test('bubble buttons: drawn from the validated payload, capped, and unknown ids dropped', () => {
  const src = kcode(svc());
  assert.ok(src.includes('private fun drawBubbleActions()'), 'the service draws a button row');
  assert.ok(src.includes('wrap.addView(row,'), 'the row is added to the speech card');
  assert.ok(/actions\.take\(3\)/.test(src), 'never more than three buttons');
  assert.ok(src.includes('if (o.optString("id") !in ALLOWED_BUBBLE_ACTIONS) null else o'), 'ids outside the allow-list never become buttons');
  assert.ok(src.includes('setOnClickListener { onBubbleAction(a) }'), 'each button is wired to one action');
  assert.ok(src.includes('pendingBubbleActions = parseBubbleActions(intent.getStringExtra(EXTRA_ACTIONS))'),
    'both the react and the daily-reminder intents can carry actions');
  assert.ok(src.includes('maxOf(durationMs, 12000L)'), 'an actionable bubble stays up long enough to be tapped');
  assert.ok(src.includes('bubbleActionsRow = null'), 'the row reference is cleared on teardown');
});

test('bubble buttons: snooze reuses the reminder action path and reports when it did nothing', () => {
  const src = kcode(svc());
  assert.ok(src.includes('RumiReminderActionReceiver.ACTION_SNOOZE'), 'snooze is the same action the notification uses');
  assert.ok(src.includes('RumiReminderScheduler.handleAction('), 'through the scheduler, not a private copy');
  assert.ok(src.includes('if (!applied) showBubble("Nothing to snooze'), 'a tap that could not act says so');
  const sc = kcode(sched());
  assert.ok(sc.includes('action: String): Boolean {'), 'handleAction reports whether it acted');
  assert.ok(sc.includes('?: return false') && sc.includes('!= generation) return false'), 'unknown or stale reminders are refused');
  assert.ok(sc.includes('if (item.optString("kind") != "task") return false'), 'only task reminders are snoozable');
});

test('bubble buttons: routes go through the existing deep-link channel; reminders carry their actions', () => {
  const src = kcode(svc());
  assert.ok(src.includes('putExtra("rumi_route", route)'), 'buttons deep-link with the route extra MainActivity already reads');
  assert.ok(src.includes('Intent.FLAG_ACTIVITY_NEW_TASK'), 'from a service context');
  const sc = kcode(sched());
  assert.ok(sc.includes('if (item.optString("kind") == "task")'), 'snooze is offered only where it can work');
  assert.ok(sc.includes('put(JSONObject().put("id", "dismiss")'), 'dismiss is always offered');
  assert.ok(sc.includes('put(JSONObject().put("id", "open_tasks")'), 'and a way to the list it came from');
  assert.ok(sc.includes('deliverBubble(app, prefs, message, actions.toString())'), 'actions travel with the bubble intent');
  assert.ok(sc.includes('putExtra(RumiFloatingService.EXTRA_ACTIONS, actionsJson)'), 'through the declared extra');
  const rp = kcode(rplugin());
  assert.ok(rp.includes('call.getArray("actions")'), 'the react plugin method forwards actions');
  assert.ok(rp.includes('if (id !in RumiFloatingService.ALLOWED_BUBBLE_ACTIONS) continue'), 'filtering again at the plugin boundary');
  assert.ok(rp.includes('minOf(arr.length(), 3)'), 'capped again at the boundary');
});

test('bubble buttons: outbox actions reach the overlay with a human label', () => {
  const ui = readFileSync('web/js/rumi-chat-ui.js', 'utf8');
  assert.ok(ui.includes('actions: (e.actions || []).slice(0, 3).map(id => ({ id, label:'), 'delivery maps ids to {id,label}');
  assert.ok(ui.includes("open_chat: 'Chat'") && ui.includes("snooze_reminder: 'Snooze'"), 'labels are readable, not ids');
  const bridge = readFileSync('web/js/platform-bridge.js', 'utf8');
  assert.ok(bridge.includes('await p.react(opts || {})'), 'react passes the payload through untouched');
});

// ------------------------------------------------------------------ policy
const at = (h, m = 0) => new Date(2026, 11, 7, h, m); // Monday
const settings = (over = {}) => ({ enabled: true, studyWindows: [{ days: [1], start: '18:00', end: '20:00' }], labels: { 'com.social': { label: 'distracting', name: 'ChatterGram' }, 'com.notes': { label: 'study', name: 'Notes' } }, ...over });
const sample = (now, pkg, min, back = 0) => ({ at: now.getTime() - back, packages: [{ pkg, ms: min * 60000 }] });
const hot = now => [sample(now, 'com.social', 12, 15 * 60000), sample(now, 'com.social', 13, 0)];

test('policy: OFF by default and does nothing when disabled', () => {
  assert.equal(Pol.defaultSettings().enabled, false);
  assert.equal(Pol.evaluate({ now: at(18, 30), settings: settings({ enabled: false }), samples: hot(at(18, 30)) }).reasons[0], 'disabled');
});

test('policy: sends a transparent, non-accusatory nudge only for a user-labelled app, repeatedly over threshold, inside a study window', () => {
  const now = at(18, 30), r = Pol.evaluate({ now, settings: settings(), samples: hot(now) });
  assert.equal(r.send, true);
  assert.match(r.explanation, /You labelled ChatterGram as “distracting”/); assert.match(r.explanation, /can’t tell me what you were actually doing/);
  assert.match(r.explanation, /Cooldown 45 min/);
  assert.ok(!/wast|lazy|should be ashamed|procrastinat/i.test(r.nudge.text + r.explanation));
  assert.deepEqual(plain(r.nudge.actions), ['start_study', 'dismiss', 'pause_nudges']);
});

test('policy: unlabelled apps are neutral; study apps and a single sample never trigger', () => {
  const now = at(18, 30);
  assert.equal(Pol.evaluate({ now, settings: settings(), samples: [sample(now, 'com.unknown', 14, 900000), sample(now, 'com.unknown', 14)] }).reasons[0], 'below_threshold');
  assert.equal(Pol.evaluate({ now, settings: settings(), samples: [sample(now, 'com.social', 14)] }).reasons[0], 'not_enough_samples');
  assert.equal(Pol.evaluate({ now, settings: settings(), samples: [sample(now, 'com.notes', 14, 900000), { at: now.getTime(), packages: [{ pkg: 'com.notes', ms: 600000 }, { pkg: 'com.social', ms: 60000 }] }] }).reasons[0], 'study_app_active');
});

test('policy: quiet hours, outside study time, cooldown, daily limit, pause and missing usage access all suppress', () => {
  const now = at(18, 30), s = settings();
  assert.equal(Pol.evaluate({ now: at(23), settings: s, samples: hot(at(23)) }).reasons[0], 'quiet_hours');
  assert.equal(Pol.evaluate({ now: at(12), settings: s, samples: hot(at(12)) }).reasons[0], 'outside_study_time');
  assert.equal(Pol.evaluate({ now, settings: s, samples: hot(now), state: { lastNudgeAt: now.getTime() - 10 * 60000 } }).reasons[0], 'cooldown');
  assert.equal(Pol.evaluate({ now, settings: s, samples: hot(now), state: { sentToday: { date: '2026-12-07', count: 3 } } }).reasons[0], 'daily_limit');
  assert.equal(Pol.evaluate({ now, settings: settings({ pausedUntil: now.getTime() + 1000 }), samples: hot(now) }).reasons[0], 'paused');
  assert.equal(Pol.evaluate({ now, settings: s, samples: hot(now), usageAvailable: false }).reasons[0], 'no_usage_access');
  // an active study session counts as study time even outside a window
  assert.equal(Pol.evaluate({ now: at(12), settings: s, samples: hot(at(12)), studySession: { endsAt: at(13).getTime() } }).send, true);
});

test('policy: settings are sanitised', () => {
  const c = Pol.cleanSettings({ enabled: 'yes', cooldownMin: 1, dailyLimit: 999, labels: { 'bad pkg!': { label: 'distracting' }, 'ok.pkg': { label: 'evil' } } });
  assert.equal(c.enabled, false); assert.equal(c.cooldownMin, 10); assert.equal(c.dailyLimit, 12); assert.equal(Object.keys(c.labels).length, 0);
});

// ------------------------------------------------------------------ chat + persona unification
function chatWorld({ aiStatus = { state: 'idle' }, events = [] } = {}) {
  let id = 0; const mem = Core.createMemoryStore({ persistence: memoryPersistence() });
  const sent = []; let handler = () => {};
  const ai = { getStatus: async () => aiStatus, on(h) { handler = h; return () => { handler = () => {}; }; }, async send(text) { sent.push(text); setTimeout(() => { events.forEach(([n, d]) => handler(n, d)); }, 0); return { ok: true }; } };
  const todos = []; const adapters = { memory: mem, todos: { list: () => todos, createFromRumi: (p, rid) => { const t = { id: 't1', ...p }; todos.push(t); return { ok: true, created: true, task: t }; }, update: () => ({}), removeFromRumi: () => ({ ok: true }) } };
  const actions = Act.createActionEngine({ adapters, uid: () => 'u' + (++id) }), p = memoryPersistence();
  const chat = Chat.createChat({ memory: mem, actions, intents: I, ai, persistence: p, getProfile: () => ({ userName: 'Sheesh', personalities: ['playful'], intensity: 3 }), uid: () => 'c' + (++id) });
  return { chat, mem, sent, p, todos };
}

test('chat: commands work with NO model available, and open chat says honestly that the model is unavailable', async () => {
  const w = chatWorld({ aiStatus: { state: 'failed', message: 'init failed' } }); await w.mem.init();
  const a = await w.chat.send('add task buy milk'); assert.equal(a.message.meta.type, 'action'); assert.equal(w.todos.length, 1);
  const b = await w.chat.send('remember that I like tea'); assert.equal(w.mem.list().length, 1); assert.equal(b.message.meta.type, 'action');
  const c = await w.chat.send('how are you today?');
  assert.equal(c.message.meta.type, 'model_unavailable'); assert.match(c.message.text, /Model failed to start/); assert.match(c.message.text, /still/);
  assert.equal(w.sent.length, 0, 'nothing is sent to a model that is not ready');
});

test('chat: with a ready model the turn carries context and memories, labelled as PROVIDED (not "used")', async () => {
  const w = chatWorld({ aiStatus: { state: 'ready', gate: 'not_run' }, events: [['aiToken', { text: 'Hi ' }], ['aiToken', { text: 'there' }], ['aiDone', {}]] }); await w.mem.init();
  await w.mem.remember('I like green tea'); await w.mem.remember('my doctor prescribed medication', {});
  const r = await w.chat.send('suggest a green tea break');
  assert.equal(r.message.text, 'Hi there'); assert.equal(r.message.meta.type, 'ai');
  assert.match(w.sent[0], /I like green tea/); assert.ok(!/medication/.test(w.sent[0]), 'sensitive memory withheld');
  assert.match(w.sent[0], /Sheesh/); assert.equal(r.message.meta.providedLabel, 'Provided to Rumi for this reply');
  assert.equal(r.message.meta.model.verified, false, 'never claims device verification');
  assert.ok(!JSON.stringify(r.message).includes('"used'));
});

test('chat: model error is reported honestly and history persists/migrates the Daily conversation once', async () => {
  const w = chatWorld({ aiStatus: { state: 'ready' }, events: [['aiError', { code: 'oom', message: 'out of memory' }]] }); await w.mem.init();
  const r = await w.chat.send('tell me a story'); assert.equal(r.message.meta.type, 'ai_error'); assert.match(r.message.text, /oom/);
  const daily = [{ id: 'd1', who: 'user', text: 'hi', at: 1 }, { id: 'd2', who: 'rumi', text: 'hello', at: 2 }];
  assert.equal((await w.chat.migrateDaily(daily)).migrated, 2);
  assert.equal((await w.chat.migrateDaily(daily)).already, true);
  const again = Chat.createChat({ memory: w.mem, actions: Act.createActionEngine({}), intents: I, persistence: w.p });
  await again.load(); assert.ok(again.history().some(m => m.id === 'daily:d1')); assert.equal(again.history().filter(m => m.id.startsWith('daily:')).length, 2);
});

test('persona unification: one canonical persona in Kotlin, none duplicated in web code', () => {
  const kt = readFileSync(new URL('../rumi-ai/src/main/java/com/awwsheeshh/rumi/ai/RumiPersona.kt', import.meta.url), 'utf8');
  const rt = readFileSync(new URL('../rumi-ai/src/main/java/com/awwsheeshh/rumi/ai/RumiAiRuntime.kt', import.meta.url), 'utf8');
  assert.equal((kt.match(/You are Rumi/g) || []).length, 1);
  assert.ok(!/You are Rumi/.test(rt), 'runtime must reference RumiPersona, not redefine it');
  assert.match(rt, /RumiPersona\.SYSTEM_INSTRUCTION/);
  for (const f of ['rumi-chat.js', 'rumi-actions.js', 'rumi-memory-core.js', 'rumi-policy.js', 'rumi-chat-ui.js']) assert.ok(!/You are Rumi/i.test(readFileSync(new URL('../web/js/' + f, import.meta.url), 'utf8')), f);
});

test('no second overlay or companion is introduced by the new web modules', () => {
  for (const f of ['rumi-chat.js', 'rumi-chat-ui.js', 'rumi-outbox.js', 'rumi-policy.js']) {
    const src = readFileSync(new URL('../web/js/' + f, import.meta.url), 'utf8');
    assert.ok(!/TYPE_APPLICATION_OVERLAY|addView\(|WindowManager|startFloating/.test(src), f);
  }
});

test('bubble quick actions are tappable: the bubble window stops passing touches through while it carries buttons', () => {
  // Device run: buttons rendered, every tap fell through to the cat below,
  // because the speech-bubble window is FLAG_NOT_TOUCHABLE by design.
  const s = svc();
  assert.ok(s.includes('private fun applyBubbleTouchability(touchable: Boolean)'), 'the flag switcher exists');
  assert.ok(/bubbleActionsRow = row\s*\n\s*applyBubbleTouchability\(true\)/.test(s), 'buttons flip the window touchable');
  assert.ok(/wrap\.visibility = View\.GONE\s*\n\s*applyBubbleTouchability\(false\)/.test(s), 'hiding restores pass-through');
  assert.ok(/onBubbleAction[\s\S]{0,220}?applyBubbleTouchability\(false\)/.test(s), 'acting restores pass-through');
  const creates = s.match(/FLAG_NOT_TOUCHABLE/g) || [];
  assert.equal(creates.length, 2, 'NOT_TOUCHABLE appears only at window creation and inside the switcher');
});
