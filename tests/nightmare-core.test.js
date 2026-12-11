import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

/* nightmare-core.js is a classic script: run it against a tiny fake window. */
const source = fs.readFileSync('web/js/nightmare-core.js', 'utf8');
const win = {};
new Function('window', source)(win);
const C = win.NightmareCore;
const cases = JSON.parse(fs.readFileSync('tests/fixtures/nightmare-cases.json', 'utf8'));

const say = (...messages) => messages.forEach(m => console.log('   ', m));

test('the engine boots with no settings and protects nothing', () => {
  const s = C.normalizeSettings(null);
  assert.equal(s.enabled, false);
  assert.deepEqual(s.protectedApps, []);
  assert.deepEqual(s.durations, [5, 10, 15, 30]);
  assert.equal(s.cooldownMinutes, 10);
  assert.equal(C.isProtected(s, 'com.instagram.android'), false);
});

test('settings are cleaned instead of trusted', () => {
  const s = C.normalizeSettings({
    enabled: 'yes',
    protectedApps: ['com.instagram.android', ' com.instagram.android ', '', null, 'com.google.android.youtube'],
    durations: [30, 5, 5, 0, -2, 400, 'abc', 15],
    cooldownMinutes: 999,
    customDuration: false
  });
  assert.equal(s.enabled, true);
  assert.deepEqual(s.protectedApps, ['com.instagram.android', 'com.google.android.youtube']);
  assert.deepEqual(s.durations, [5, 15, 30]);
  assert.equal(s.cooldownMinutes, 180);
  assert.equal(s.customDuration, false);
});

test('the question bank starts empty and never invents questions', () => {
  assert.deepEqual(C.activeQuestions([]), []);
  assert.equal(C.selectQuestion([], {}), null);
  assert.equal(C.gateDecision({}, { enabled: true, protectedApps: ['x'] }, 'x', 1000).reason, 'question');
  /* an empty bank still gates: nothing is unlocked, and the caller has no question to show */
  assert.equal(C.selectQuestion(C.activeQuestions([{ pack_id: 'p', enabled: true, questions: [] }]), {}), null);
});

test('a valid pack is accepted and every supported type is kept', () => {
  const pack = JSON.parse(fs.readFileSync('store/question-packs/example-pack.json', 'utf8'));
  const result = C.validatePack(pack);
  assert.deepEqual(result.errors, []);
  assert.equal(result.ok, true);
  const types = new Set(result.pack.questions.map(q => q.type));
  assert.deepEqual([...types].sort(), [...C.TYPES].sort(), 'the example pack exercises every renderer');
});

test('the published NEET starter questions pass the actual engine validator', () => {
  const pack = JSON.parse(fs.readFileSync('store/question-packs/neet-biology-starter.json', 'utf8'));
  const result = C.validatePack(pack);
  assert.equal(result.ok, true, result.errors.join('; '));
  assert.equal(result.pack.questions.length, pack.questions.length);
  assert.ok(result.pack.questions.every(q => C.evaluate(q, q.correct_answers).correct), 'every published answer key marks correct');
  assert.ok(result.pack.questions.every(q => !C.evaluate(q, q.correct_answers.map(answer => answer + '-wrong')).correct), 'modified answer keys do not mark correct');
});

test('invalid packs are rejected with a reason, never partially installed', () => {
  const base = {
    schema_version: 1,
    pack_id: 'bio-pack',
    pack_name: 'Biology',
    version: 1,
    minimum_engine_version: '1.0.0',
    questions: [{
      id: 'q1', type: 'single_select', question: 'Q?', explanation: 'Because.',
      options: [{ id: 'A', text: 'a' }, { id: 'B', text: 'b' }], correct_answers: ['A']
    }]
  };
  const broken = [
    [{ schema_version: 2 }, /schema_version/],
    [{ pack_id: 'Bad ID!' }, /pack_id/],
    [{ pack_name: '' }, /pack_name/],
    [{ version: 0 }, /version/],
    [{ minimum_engine_version: '9.0.0' }, /needs NEETMARE/],
    [{ questions: [] }, /at least one/],
    [{ questions: [{ id: 'q1', type: 'essay', question: 'Q?', explanation: 'e', options: [{ id: 'A', text: 'a' }], correct_answers: ['A'] }] }, /unsupported type/],
    [{ questions: [{ id: 'q1', type: 'single_select', question: '', explanation: 'e', options: [{ id: 'A', text: 'a' }], correct_answers: ['A'] }] }, /missing question text/],
    [{ questions: [{ id: 'q1', type: 'single_select', question: 'Q?', explanation: '', options: [{ id: 'A', text: 'a' }], correct_answers: ['A'] }] }, /missing explanation/],
    [{ questions: [{ id: 'q1', type: 'single_select', question: 'Q?', explanation: 'e', options: [{ id: 'A', text: 'a' }], correct_answers: ['B'] }] }, /not an option/],
    [{ questions: [{ id: 'q1', type: 'multi_select', question: 'Q?', explanation: 'e', options: [{ id: 'A', text: 'a' }], correct_answers: [] }] }, /correct_answers/],
    [{ questions: [{ id: 'q1', type: 'numerical', question: 'Q?', explanation: 'e', correct_answers: ['six'] }] }, /must be a number/],
    [{ questions: [{ id: 'q1', type: 'match_pairs', question: 'Q?', explanation: 'e', options: [{ id: 'L1', text: 'a' }], matches: [{ id: 'R1', text: 'b' }], correct_answers: ['L1=R9'] }] }, /unknown right item/]
  ];
  broken.forEach(([patch, pattern]) => {
    const result = C.validatePack(Object.assign({}, base, patch));
    assert.equal(result.ok, false, 'expected rejection for ' + JSON.stringify(patch).slice(0, 60));
    assert.ok(result.errors.some(e => pattern.test(e)), 'missing reason ' + pattern + ' in ' + result.errors.join(' | '));
    assert.equal(result.pack, null, 'a rejected pack carries no payload');
  });
  say('12 malformed packs rejected without a payload');
});

test('duplicate question ids are rejected', () => {
  const q = { id: 'dup', type: 'single_select', question: 'Q?', explanation: 'e', options: [{ id: 'A', text: 'a' }], correct_answers: ['A'] };
  const result = C.validatePack({
    schema_version: 1, pack_id: 'dup-pack', pack_name: 'Dup', version: 1,
    minimum_engine_version: '1.0.0', questions: [q, Object.assign({}, q)]
  });
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(e => /duplicate question id/.test(e)));
});

test('marking matches the shared fixtures for every question type', () => {
  let checked = 0;
  cases.questions.forEach(question => {
    const result = C.validatePack({
      schema_version: 1, pack_id: 'fixture-' + question.id, pack_name: 'Fixtures', version: 1,
      minimum_engine_version: cases.engine_version, questions: [question]
    });
    assert.equal(result.ok, true, question.id + ': ' + result.errors.join('; '));
    const stored = result.pack.questions[0];
    question.cases.forEach(entry => {
      const marked = C.evaluate(stored, entry.answer);
      assert.equal(marked.correct, entry.correct, question.id + ' answer ' + JSON.stringify(entry.answer));
      assert.equal(C.expectedText(stored), entry.expectedText, question.id + ' expected text');
      checked += 1;
    });
  });
  assert.ok(checked >= 15, 'every type has at least a right and a wrong case');
  say(checked + ' marked answers agree with the fixtures');
});

test('a newer pack replaces the old one, but a download never overwrites a manual pack', () => {
  const pack = (version, id = 'bio-pack') => ({
    schema_version: 1, pack_id: id, pack_name: 'Bio', version,
    minimum_engine_version: '1.0.0',
    questions: [{ id: 'q' + version, type: 'single_select', question: 'Q?', explanation: 'e', options: [{ id: 'A', text: 'a' }], correct_answers: ['A'] }]
  });
  let library = [];
  library = C.mergePack(library, C.validatePack(pack(1)).pack, { source: 'manual' }).library;
  const download = C.mergePack(library, C.validatePack(pack(2)).pack, { source: 'shytstore' });
  assert.equal(download.ok, false);
  assert.equal(download.reason, 'manual-pack-kept');
  assert.equal(download.library[0].version, 1);

  library = C.mergePack([], C.validatePack(pack(1)).pack, { source: 'shytstore' }).library;
  const upgrade = C.mergePack(library, C.validatePack(pack(2)).pack, { source: 'shytstore' });
  assert.equal(upgrade.ok, true);
  assert.equal(upgrade.replaced, true);
  assert.equal(upgrade.library[0].version, 2);

  const older = C.mergePack(upgrade.library, C.validatePack(pack(1)).pack, { source: 'shytstore' });
  assert.equal(older.ok, false);
  assert.equal(older.reason, 'older-version');

  const disabled = C.setPackEnabled(upgrade.library, 'bio-pack', false);
  assert.equal(C.activeQuestions(disabled).length, 0);
  assert.equal(C.removePack(disabled, 'bio-pack').length, 0);
});

test('question choice avoids recent questions and honours filters', () => {
  const pack = C.validatePack(JSON.parse(fs.readFileSync('store/question-packs/example-pack.json', 'utf8'))).pack;
  const all = C.activeQuestions([pack]);
  const first = C.selectQuestion(all, { rng: () => 0 });
  assert.ok(first);
  const again = C.selectQuestion(all, { recent: [first.id], rng: () => 0.999 });
  assert.notEqual(again.id, first.id, 'the previous question is skipped while others exist');
  const bio = C.selectQuestion(all, { filters: { subject: 'Biology' }, rng: () => 0 });
  assert.equal(bio.subject, 'Biology');
  const none = C.selectQuestion(all, { filters: { subject: 'Astrology' } });
  assert.equal(none, null);
  /* a history covering everything still returns a question rather than nothing */
  const everything = C.selectQuestion(all, { recent: all.map(q => q.id) });
  assert.ok(everything);
});

test('access is per app, wall-clock based and expires without a timer', () => {
  const now = 1_700_000_000_000;
  let access = C.grant({}, 'com.instagram.android', 15, now);
  assert.equal(C.unlockedUntil(access, 'com.instagram.android', now + 1000), now + 15 * 60000);
  assert.equal(C.unlockedUntil(access, 'com.google.android.youtube', now + 1000), 0, 'other apps stay locked');
  assert.equal(C.unlockedUntil(access, 'com.instagram.android', now + 15 * 60000), 0, 'the grant expires exactly on time');
  assert.deepEqual(C.purge(access, now + 20 * 60000).grants, {});

  const settings = { enabled: true, protectedApps: ['com.instagram.android', 'com.google.android.youtube'] };
  assert.equal(C.gateDecision(access, settings, 'com.instagram.android', now + 60000).reason, 'granted');
  access = C.startCooldown(access, 'com.google.android.youtube', 10, now);
  const cool = C.gateDecision(access, settings, 'com.google.android.youtube', now + 60000);
  assert.equal(cool.gate, true);
  assert.equal(cool.reason, 'cooldown');
  assert.equal(cool.cooldownUntil, now + 10 * 60000);
  assert.equal(C.gateDecision(access, { enabled: false, protectedApps: [] }, 'com.google.android.youtube', now).reason, 'disabled');
  assert.equal(C.gateDecision(access, settings, 'com.example.notes', now).reason, 'unprotected');
});

test('Orbie has a line and an expression for every gate event', () => {
  const events = ['gate_enter', 'question_presented', 'answer_waiting', 'answer_correct', 'answer_wrong',
    'answer_explanation', 'access_duration_selection', 'access_granted', 'user_gave_up', 'cooldown_started',
    'access_expired', 'gate_exit'];
  events.forEach(event => {
    assert.ok(C.REACTIONS[event], event + ' is configured');
    const beat = C.reaction(event, () => 0);
    assert.equal(beat.event, event);
    assert.ok(beat.expression, event + ' has an expression');
    assert.equal(typeof beat.skippable, 'boolean');
  });
  for (const banned of [/idiot/i, /stupid/i, /pathetic/i, /loser/i, /shame/i]) {
    const text = JSON.stringify(C.REACTIONS);
    assert.doesNotMatch(text, banned, 'Orbie is never insulting');
  }
});
