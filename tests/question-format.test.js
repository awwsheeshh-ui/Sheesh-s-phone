import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';

const read = path => fs.readFileSync(path, 'utf8');

/** Loads the formatter the way the gate page does: a plain browser script that
    only needs `window`. Running it in this realm keeps the assertions simple. */
const sandbox = {};
new Function('window', read('web/js/question-format.js'))(sandbox);
const QF = sandbox.QuestionFormat;

const asText = html => {
  const doc = new JSDOM('<!doctype html><body><div id="x">' + html + '</div>').window.document;
  return doc.getElementById('x').textContent.replace(/\s+/g, ' ').trim();
};

const PACKS = ['neet-biology-pyq-2005-2026', 'neet-biology-starter', 'example-pack']
  .map(name => ({ name, pack: JSON.parse(read(`store/question-packs/${name}.json`)) }));

test('a "match List-I with List-II" question becomes a two-column table', () => {
  const parsed = QF.parse('Match List-I with List-II. List-I A. Family B. Genus C. Class List-II I. Sapindales II. Dicotyledonae III. Anacardiaceae Choose the correct answer from the options given below.');
  assert.equal(parsed.kind, 'match');
  assert.equal(parsed.stem, 'Match List-I with List-II.');
  assert.deepEqual(parsed.columns.left.map(item => item.marker), ['A', 'B', 'C']);
  assert.deepEqual(parsed.columns.left.map(item => item.text), ['Family', 'Genus', 'Class']);
  assert.deepEqual(parsed.columns.right.map(item => item.marker), ['I', 'II', 'III']);
  assert.deepEqual(parsed.columns.right.map(item => item.text), ['Sapindales', 'Dicotyledonae', 'Anacardiaceae']);
  assert.match(parsed.tail, /Choose the correct answer/);
});

test('pipes, dashes and dropped dots all still produce aligned columns', () => {
  const piped = QF.parse('Match List I with List II List - I | List - II A. Citric acid cycle | I. Cytoplasm B. Glycolysis | II. Mitochondrial matrix Choose the correct option.');
  assert.equal(piped.kind, 'match');
  assert.equal(piped.columns.left[0].text, 'Citric acid cycle');
  assert.equal(piped.columns.right[1].text, 'Mitochondrial matrix');

  const dashed = QF.parse('Match the Column - I with Column - II : (a) P - wave — (i) Depolarisation of ventricles (b) QRS complex — (ii) Repolarisation of ventricles (c) T - wave — (iii) Coronary ischemia (d) Reduction in size — (iv) Depolarisation of atria (v) Repolarisation of atria Select the correct option.');
  assert.equal(dashed.kind, 'match');
  assert.equal(dashed.columns.left.length, 4);
  assert.equal(dashed.columns.right.length, 5, 'the extra right-hand item keeps its own row');

  const bare = QF.parse('Match List-I with List-II List - I List - II A Adenosine I Nitrogen base B Adenylic acid II Nucleotide C Adenine III Nucleoside D Alanine IV Amino acid Choose the option with all correct matches.');
  assert.equal(bare.kind, 'match');
  assert.deepEqual(bare.columns.left.map(item => item.text), ['Adenosine', 'Adenylic acid', 'Adenine', 'Alanine']);
  assert.deepEqual(bare.columns.right.map(item => item.text), ['Nitrogen base', 'Nucleotide', 'Nucleoside', 'Amino acid']);
});

test('column notes survive as column titles, instruction sentences do not', () => {
  const parsed = QF.parse('Match List I with List II : List - I (Sub Phases of Prophase I) | List - II (Specific Characters) A. Diakinesis | I. Synaptonemal complex formation B. Pachytene | II. Crossing over Choose the correct option.');
  assert.equal(parsed.columns.leftTitle, 'Sub Phases of Prophase I');
  assert.equal(parsed.columns.rightTitle, 'Specific Characters');

  const plain = QF.parse('Match Column-I with Column-II for housefly classification and select the correct option using the codes given below: Column-I: a. Family; b. Order Column-II: (i) Diptera; (ii) Arthropoda');
  assert.match(plain.stem, /housefly classification/);
  assert.equal(plain.columns.rightTitle, '', 'the instruction sentence is not a column note');
});

test('assertion/reason, statement pairs and lettered sets get their own blocks', () => {
  const assertion = QF.parse('Given below are two statements : One is labelled as Assertion A and the other is labelled as Reason R : Assertion A : ATP is used at two steps in glycolysis. Reason R : First ATP is used in converting glucose into glucose-6-phosphate. In the light of the above statements, choose the correct answer.');
  assert.equal(assertion.kind, 'assertion');
  assert.deepEqual(assertion.items.map(item => item.label), ['Assertion (A)', 'Reason (R)']);
  assert.match(assertion.items[0].text, /^ATP is used at two steps/);
  assert.match(assertion.items[1].text, /^First ATP is used/);
  assert.match(assertion.tail, /In the light of the above statements/);

  const statements = QF.parse('Given below are two statements: Statement I: Parenchyma is living but collenchyma is dead tissue. Statement II: Gymnosperms lack xylem vessels. In the light of the above statements, choose the most appropriate answer.');
  assert.equal(statements.kind, 'statements');
  assert.deepEqual(statements.items.map(item => item.label), ['Statement I', 'Statement II']);
  assert.match(statements.items[1].text, /^Gymnosperms lack xylem vessels/);

  const list = QF.parse('Read the following statements about the vascular bundles: (a) In roots, xylem and phloem are arranged in an alternate manner. (b) Conjoint closed vascular bundles do not possess cambium. (c) In open vascular bundles, cambium is present between xylem and phloem.');
  assert.equal(list.kind, 'list');
  assert.deepEqual(list.items.map(item => item.marker), ['a', 'b', 'c']);
});

test('prose stays prose and the rendered markup keeps every word', () => {
  const prose = 'Which one of the following animals is correctly matched with its particular named taxonomic category?';
  assert.equal(QF.classify(prose), 'plain');
  assert.equal(asText(QF.html(prose)), prose);

  const src = 'Match List-I with List-II. List-I A. Family B. Genus List-II I. Sapindales II. Dicotyledonae Choose the correct answer from the options given below.';
  const shown = asText(QF.html(src));
  ['Match List-I with List-II.', 'A. Family', 'I. Sapindales', 'B. Genus', 'II. Dicotyledonae', 'Choose the correct answer from the options given below.']
    .forEach(part => assert.ok(shown.includes(part), 'the table keeps "' + part + '"'));
});

test('question text is escaped, never injected', () => {
  const html = QF.html('Match List-I with List-II. List-I A. <img src=x onerror=alert(1)> B. Two List-II I. <script>bad()</script> II. Fine');
  assert.ok(!html.includes('<img'), 'notes are escaped');
  assert.ok(!html.includes('<script'), 'list items are escaped');
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
});

test('every match question in the shipped packs renders as a table, not a wall of text', () => {
  let tables = 0;
  const failures = [];
  for (const { name, pack } of PACKS) {
    for (const question of pack.questions || []) {
      if (!/\bmatch\b/i.test(question.question)) continue;
      const parsed = QF.parse(question.question);
      const headless = question.question.trim().length < 200; // the options carry the pairs
      if (parsed.kind === 'match') {
        tables += 1;
        const rows = parsed.columns.left.length;
        assert.ok(rows >= 2, `${name}/${question.id}: a table needs rows`);
        assert.ok(parsed.columns.right.length >= rows, `${name}/${question.id}: both columns are filled`);
        assert.ok(parsed.columns.right.length - rows <= 2, `${name}/${question.id}: columns are aligned`);
        if (parsed.columns.leftTitle || parsed.columns.rightTitle) {
          assert.ok(parsed.columns.leftTitle.length < 60 && parsed.columns.rightTitle.length < 60, `${name}/${question.id}: titles stay short`);
        }
      } else if (!headless) {
        failures.push(`${name}/${question.id} (${parsed.kind}): ${question.question.slice(0, 90)}`);
      }
    }
  }
  assert.ok(tables >= 150, `expected the match questions of the PYQ pack to become tables, saw ${tables}`);
  assert.deepEqual(failures, [], 'long match questions must not fall back to a paragraph');
});

test('every shipped question keeps its words in the formatted output', () => {
  const words = text => new Set((String(text).match(/[A-Za-z]{4,}/g) || []).map(word => word.toLowerCase()));
  const problems = [];
  for (const { name, pack } of PACKS) {
    for (const question of pack.questions || []) {
      const parsed = QF.parse(question.question);
      if (parsed.kind === 'plain') continue;
      const shown = words([
        'Column I Column II List Column',  // headers are relabelled, never dropped
        parsed.stem,
        parsed.tail,
        parsed.columns ? [...parsed.columns.left, ...parsed.columns.right].map(item => item.text).join(' ') : '',
        parsed.columns ? parsed.columns.leftTitle + ' ' + parsed.columns.rightTitle : '',
        parsed.items.map(item => (item.label || item.marker || '') + ' ' + item.text).join(' ')
      ].join(' '));
      const missing = [...words(question.question)].filter(word => !shown.has(word));
      if (missing.length) problems.push(`${name}/${question.id}: ${missing.slice(0, 5).join(', ')}`);
    }
  }
  assert.deepEqual(problems, [], 'formatting must not swallow parts of a question');
});

test('the gate card draws the table with two aligned columns', t => {
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', error => {
    if (/Not implemented/.test(error.message)) return;
    throw new Error(error.message);
  });
  const dom = new JSDOM('<!doctype html><html><body><div id="host"></div></body></html>', {
    url: 'http://localhost/',
    runScripts: 'outside-only',
    pretendToBeVisual: true,
    virtualConsole
  });
  t.after(() => { try { dom.window.close(); } catch (_) {} });
  const { window } = dom;
  for (const file of ['web/js/question-format.js', 'web/js/nightmare-core.js', 'web/js/blue-art.js', 'web/js/companion-art.js', 'web/js/nightmare-gate.js']) {
    window.eval(read(file));
  }
  const host = window.document.getElementById('host');
  const question = PACKS[0].pack.questions.find(item => /List-I/.test(item.question));
  window.NightmareGate.mount(host, {
    appLabel: 'Instagram',
    mascot: 'blue',
    question,
    durations: [5, 10],
    rng: () => 0,
    submit: () => ({ correct: false, expected: '', explanation: '' }),
    grant: () => {},
    giveUp: () => {}
  });

  const heading = host.querySelector('.nm-question');
  assert.ok(heading, 'the question is on the card');
  const table = heading.querySelector('.nm-qtable');
  assert.ok(table, 'a match question is drawn as a table');
  assert.equal(table.querySelectorAll('.nm-qhead span').length, 2, 'two column headers');
  const rows = [...table.querySelectorAll('.nm-qrow')];
  assert.ok(rows.length >= 3, 'each pair gets a row');
  rows.forEach(row => assert.equal(row.children.length, 2, 'every row holds both columns'));
  assert.ok(rows.every(row => row.children[0].textContent.trim() && row.children[1].textContent.trim()), 'no empty cells');
  assert.ok(table.querySelector('.nm-qmark'), 'the letter/roman keys are shown');
  assert.equal(heading.tagName, 'DIV', 'a block of markup is not squeezed into an h1');
  assert.equal(heading.getAttribute('role'), 'heading');
});
