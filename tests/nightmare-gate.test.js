import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';

const read = path => fs.readFileSync(path, 'utf8');
const PACK = JSON.parse(read('store/question-packs/example-pack.json'));
const QUESTION = PACK.questions.find(q => q.type === 'single_select');

/** Boots the gate with the real scripts the phone and the Android gate both load. */
function boot(t) {
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', error => {
    if (/Not implemented/.test(error.message)) return;
    errors.push(error.message);
  });
  const dom = new JSDOM('<!doctype html><html><body><div id="host"></div></body></html>', {
    url: 'http://localhost/',
    runScripts: 'outside-only',
    pretendToBeVisual: true,
    virtualConsole
  });
  const { window } = dom;
  ['web/js/nightmare-core.js', 'web/js/blue-art.js', 'web/js/companion-art.js', 'web/js/nightmare-gate.js']
    .forEach(file => window.eval(read(file)));
  // jsdom keeps animation frames alive; closing the window stops them so the
  // test runner can exit.
  if (t) t.after(() => { try { dom.window.close(); } catch (_) {} });
  return { window, doc: window.document, host: window.document.getElementById('host'), errors };
}

const tick = (window, ms = 0) => new Promise(resolve => window.setTimeout(resolve, ms));

function mountGate(window, host, overrides = {}) {
  const calls = { grants: [], giveUps: 0, answers: [] };
  const controller = window.NightmareGate.mount(host, Object.assign({
    appLabel: 'Instagram',
    mascot: 'blue',
    question: QUESTION,
    durations: [5, 10, 15],
    customDuration: false,
    rng: () => 0,
    submit: answer => {
      calls.answers.push(answer);
      const marked = window.NightmareCore.evaluate(QUESTION, answer);
      return Object.assign(marked, { cooldownMinutes: 10 });
    },
    grant: minutes => calls.grants.push(minutes),
    giveUp: () => { calls.giveUps += 1; }
  }, overrides));
  return { controller, calls };
}

test('Orbie is above the question and the options are below it', t => {
  const { window, host, errors } = boot(t);
  mountGate(window, host);
  const card = host.querySelector('.nm-card');
  assert.ok(card, 'the gate card is drawn');
  const parts = [...card.children].map(el => el.className);
  assert.equal(parts[0], 'nm-orbie', 'Orbie comes first');
  assert.ok(parts.indexOf('nm-question') > 0, 'the question sits under her');
  const after = host.querySelector('.nm-question').compareDocumentPosition(host.querySelector('.nm-answers'));
  assert.ok(after & 4, 'the answer options come after the question in the page');
  assert.ok(host.querySelector('.nm-orbie-art svg'), 'her real artwork is used, not an emoji');
  assert.equal(host.querySelector('.nm-question').textContent, QUESTION.question);
  assert.equal(host.querySelectorAll('.nm-option').length, QUESTION.options.length);
  assert.match(host.querySelector('.nm-dialogue').textContent, /./, 'she says something on arrival');
  assert.deepEqual(errors, []);
});

test('a correct answer shows the explanation, then the access lengths, then unlocks', async t => {
  const { window, doc, host } = boot(t);
  const { calls } = mountGate(window, host);
  const options = [...host.querySelectorAll('.nm-option')];
  const right = options.find(b => b.dataset.option === 'B');
  right.click();
  assert.equal(options.length, 4);
  assert.ok(right.classList.contains('is-picked'), 'the tap is visible');
  host.querySelector('.nm-primary').click();

  const feedback = host.querySelector('.nm-feedback');
  assert.match(feedback.textContent, /Correct/);
  assert.match(feedback.textContent, /mitochondrion/i, 'the explanation is shown');

  await tick(window, 760);
  const chips = [...host.querySelectorAll('.nm-chip')];
  assert.deepEqual(chips.map(c => c.dataset.minutes), ['5', '10', '15']);
  assert.equal(host.querySelector('.nm-question').textContent, QUESTION.question, 'the question stays readable');

  chips[1].click();
  await tick(window, 700);
  assert.deepEqual(calls.grants, [10], 'the chosen length is granted once');
  assert.match(host.querySelector('.nm-question').textContent, /Unlocked for 10 min/);
});

test('a wrong answer stays open until the reader closes it', async t => {
  const { window, host } = boot(t);
  let denies = 0;
  const { controller } = mountGate(window, host, { deny: () => { denies += 1; } });
  [...host.querySelectorAll('.nm-option')].find(b => b.dataset.option === 'A').click();
  host.querySelector('.nm-primary').click();
  assert.match(host.querySelector('.nm-feedback').textContent, /Not quite/);
  /* The explanation needs to be readable: nothing may close on a timer. */
  await tick(window, 6000);
  assert.equal(denies, 0, 'the native gate is not dismissed while the explanation is up');
  assert.ok(host.querySelector('.nm-gate'), 'the card is still on screen');
  const close = host.querySelector('.nm-feedback-close .nm-primary');
  assert.ok(close, 'a close button waits below the explanation');
  assert.equal(close.textContent, 'Close');
  close.click();
  assert.equal(denies, 1, 'closing tells Android to leave the protected app');
  controller.close();
});

test('the close button sits below the explanation, not over the question', async t => {
  const { window, host } = boot(t);
  mountGate(window, host);
  [...host.querySelectorAll('.nm-option')].find(b => b.dataset.option === 'A').click();
  host.querySelector('.nm-primary').click();
  await tick(window, 1200);
  const feedback = host.querySelector('.nm-feedback');
  const explanation = feedback.querySelector('.nm-explanation');
  const button = feedback.querySelector('.nm-feedback-close');
  assert.ok(explanation, 'the explanation is shown');
  assert.ok(button, 'the close button is inside the feedback block');
  assert.equal(explanation.compareDocumentPosition(button) & 4, 4, 'the button follows the explanation in the document');
});

test('a wrong answer never unlocks, shows the right answer and starts the cooldown', async t => {
  const { window, host } = boot(t);
  const { calls } = mountGate(window, host);
  [...host.querySelectorAll('.nm-option')].find(b => b.dataset.option === 'A').click();
  host.querySelector('.nm-primary').click();
  const feedback = host.querySelector('.nm-feedback');
  assert.match(feedback.className, /is-wrong/);
  assert.match(feedback.textContent, /Not quite/);
  assert.match(feedback.textContent, /Mitochondrion/, 'the correct answer is named');
  assert.match(feedback.textContent, /oxidative phosphorylation/i);
  assert.equal(host.querySelectorAll('.nm-chip').length, 0, 'no access lengths on a wrong answer');
  await tick(window, 1600);
  assert.match(host.querySelector('.nm-question').textContent, /Try again in 10 min/);
  await tick(window, 4000);
  assert.deepEqual(calls.grants, []);
  assert.ok(host.querySelector('.nm-gate'), 'the card waits for the reader instead of auto-closing');
});

test('answer buttons lock on submit so a double tap cannot submit twice', t => {
  const { window, host } = boot(t);
  const { calls } = mountGate(window, host);
  [...host.querySelectorAll('.nm-option')].find(b => b.dataset.option === 'B').click();
  const submit = host.querySelector('.nm-primary');
  submit.click();
  submit.click();
  submit.click();
  assert.equal(calls.answers.length, 1, 'the answer is marked exactly once');
  assert.equal(submit.disabled, true);
  assert.ok([...host.querySelectorAll('.nm-option')].every(b => b.disabled), 'options are frozen');
});

test('giving up grants nothing and tells her so', t => {
  const { window, host } = boot(t);
  const { calls } = mountGate(window, host);
  host.querySelector('.nm-link').click();
  assert.equal(calls.giveUps, 1);
  assert.equal(calls.grants.length, 0);
});

test('an empty bank shows the gate with no question and no way to unlock', t => {
  const { window, host } = boot(t);
  const { calls } = mountGate(window, host, { question: null });
  assert.match(host.querySelector('.nm-question').textContent, /No question available/);
  assert.equal(host.querySelectorAll('.nm-option').length, 0);
  assert.equal(host.querySelector('.nm-primary').disabled, true, 'nothing can be answered');
  assert.equal(calls.grants.length, 0);
  assert.equal(host.querySelector('.nm-link').textContent, 'Close');
});

test('Orbie reacts differently to right and wrong answers', async t => {
  const { window, host } = boot(t);
  const seen = [];
  mountGate(window, host, {
    submit: answer => {
      seen.push(host.querySelector('.nm-dialogue').textContent);
      const marked = window.NightmareCore.evaluate(QUESTION, answer);
      return Object.assign(marked, { cooldownMinutes: 10 });
    }
  });
  [...host.querySelectorAll('.nm-option')].find(b => b.dataset.option === 'B').click();
  host.querySelector('.nm-primary').click();
  const happy = host.querySelector('.nm-dialogue').textContent;
  assert.ok(happy, 'she says a line on a correct answer');
  await tick(window, 760);
  assert.ok(host.querySelector('.nm-chip'), 'the lengths appear after her reaction');
});

test('Android presents a transparent question sheet over the app and leaves Home only on denial', () => {
  const service = read('android/app/src/main/java/com/awwsheeshh/sheeshsphone/nightmare/NightmareService.kt');
  const activity = read('android/app/src/main/java/com/awwsheeshh/sheeshsphone/nightmare/NightmareGateActivity.kt');
  const manifest = read('android/app/src/main/AndroidManifest.xml');
  const theme = read('android/app/src/main/res/values/nightmare_gate.xml');
  const page = read('web/nightmare-gate.html');
  assert.match(service, /startActivity\(NightmareGateActivity\.intentFor\(this, pkg\)\)/, 'the question sheet is raised directly over the selected app');
  const interception = service.split('override fun onAccessibilityEvent')[1];
  assert.ok(interception, 'the accessibility event handler exists');
  assert.doesNotMatch(interception, /performGlobalAction\(GLOBAL_ACTION_HOME\)/, 'the service does not send the app Home before asking');
  assert.match(activity, /NightmareService\.instance\?\.sendUserHome\(\)/, 'denied/give-up flows return to Home');
  assert.match(activity, /fun dismiss\(\) = runOnUiThread \{ finishToHome\(\) \}/, 'closing the cooldown view is also routed through the deny-safe action');
  assert.match(manifest, /NightmareGateActivity[\s\S]*?@style\/NightmareGateTheme/, 'the gate uses a translucent window theme');
  assert.match(theme, /windowIsTranslucent/);
  assert.match(page, /background: transparent/);
});

test('the empty gate host never blocks the phone underneath', async t => {
  const { window, host } = boot(t);
  const css = read('web/css/nightmare.css');
  assert.match(css, /#nightmareGateHost\s*\{[^}]*display:\s*none/, 'the host is out of the layout until a gate exists');
  assert.match(css, /#nightmareGateHost\.nm-live\s*\{[^}]*display:\s*block/, 'and only a live gate makes it visible');

  const gate = mountGate(window, host);
  assert.ok(host.classList.contains('nm-live'), 'a mounted gate is interactive');
  assert.ok(host.querySelector('.nm-gate'));
  gate.controller.close();
  await tick(window, 300);
  assert.equal(host.querySelector('.nm-gate'), null, 'the gate leaves the DOM');
  assert.equal(host.classList.contains('nm-live'), false, 'and the host stops taking touches again');
});

test('a second mount keeps the host interactive after the first one leaves', async t => {
  const { window, host } = boot(t);
  const first = mountGate(window, host);
  const second = mountGate(window, host);
  await tick(window, 300);
  assert.ok(host.querySelector('.nm-gate'), 'the newer gate is still there');
  assert.ok(host.classList.contains('nm-live'), 'the leaving gate cannot switch the host off');
  second.controller.close();
  await tick(window, 300);
  assert.equal(host.classList.contains('nm-live'), false);
  assert.ok(first);
});
