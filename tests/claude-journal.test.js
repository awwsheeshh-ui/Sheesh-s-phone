import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { JSDOM, VirtualConsole } from 'jsdom';

const read = path => readFileSync(path, 'utf8');

// --- the Claude Journal endpoint, driven against an in-memory store ---------
const endpointSource = read('tgcloud/endpoints/claude_journal.js')
  .replace(/^import .*;\n/gm, '')
  .replace('export default async function', 'async function endpoint');

class EndpointError extends Error {
  constructor(description) { super(description); this.description = description; }
}

function makeStore() {
  const rows = new Map(); // table -> Map(userId -> row)
  const tableOf = name => {
    if (!rows.has(name)) rows.set(name, new Map());
    return rows.get(name);
  };
  const db = {
    select() {
      const q = {};
      const b = {
        from(t) { q.t = t; return b; },
        // `eq()` is stubbed to carry the userId so this fake can filter like
        // the real builder instead of returning an arbitrary row.
        where(cond) { q.userId = cond?.userId; return b; },
        async get() {
          const rows = [...tableOf(q.t).values()];
          if (q.userId === undefined) return rows[0] ?? null;
          return rows.find(row => row.userId === q.userId) ?? null;
        },
      };
      return b;
    },
    insert(t) {
      const store = tableOf(t);
      const b = {};
      b.values = v => { b.v = v; return b; };
      b.onConflictDoNothing = () => b;
      b.onConflictDoUpdate = o => { b.upd = o.set ?? o; return b; };
      b.returning = () => b;
      b.run = async () => {
        const existing = store.get(b.v.userId);
        if (existing) store.set(b.v.userId, { ...existing, ...(b.upd || {}), ...b.v });
        else store.set(b.v.userId, { ...b.v });
        return [{ ...store.get(b.v.userId) }];
      };
      return b;
    },
    update(t) {
      const store = tableOf(t);
      const b = {};
      b.set = v => { b.v = v; return b; };
      b.where = () => b;
      b.returning = () => b;
      b.run = async () => {
        const [id, row] = [...store.entries()][0] ?? [];
        if (!row) return [];
        store.set(id, { ...row, ...b.v });
        return [{ ...store.get(id) }];
      };
      return b;
    },
  };
  // saveLegacy compares against a known `updatedAt`
  const sandbox = {
    __out: {}, db, EndpointError,
    and: () => ({}), eq: (column, userId) => ({ userId }), sql: () => ({}),
    requireUser: ctx => ctx?.initData?.user?.id,
    userClaudeJournal: 'user_claude_journal',
    saveLegacy: async (table, column, userId, data, expected) => {
      const store = tableOf(table);
      const row = store.get(userId);
      if (expected === 0 && row) return { ok: false, conflict: true };
      if (typeof expected === 'number' && expected !== 0 && row && row.updatedAt !== expected) {
        return { ok: false, conflict: true };
      }
      const updatedAt = Math.max(Date.now(), (expected || 0) + 1);
      store.set(userId, { userId, [column]: data, updatedAt });
      return { ok: true, updatedAt };
    },
    Number, Array, JSON, String, Date,
  };
  runInNewContext(`${endpointSource}\n;__out.fn = endpoint;`, sandbox);
  return { endpoint: sandbox.__out.fn, rows, store: tableOf };
}

const as = id => ({ initData: { user: { id } } });
const page = (id, title) => ({ id, title, content: 'body', date: '2026-12-05' });

test('Claude Journal saves and loads its own pages', async () => {
  const { endpoint, store } = makeStore();
  const empty = await endpoint({ action: 'load' }, as(7));
  // Objects from the vm realm fail deepEqual, so compare fields.
  assert.equal(empty.updatedAt, 0);
  assert.equal(Array.isArray(empty.entries), true);
  assert.equal(empty.entries.length, 0);

  const saved = await endpoint({ action: 'save', entries: [page('p1', 'Mine')], expectedUpdatedAt: 0 }, as(7));
  assert.equal(saved.ok, true);
  assert.equal(saved.count, 1);

  const loaded = await endpoint({ action: 'load' }, as(7));
  assert.equal(loaded.entries[0].title, 'Mine');
  assert.ok(loaded.updatedAt > 0);
  assert.equal(store('user_claude_journal').size, 1);
});

test('Claude Journal never touches the Journal snapshot', async () => {
  const { endpoint, store } = makeStore();
  store('user_journal').set(7, { userId: 7, entries: [page('studio', 'Studio page')], updatedAt: 5 });

  await endpoint({ action: 'save', entries: [page('c1', 'Claude page')], expectedUpdatedAt: 0 }, as(7));

  const journalRow = store('user_journal').get(7);
  assert.equal(journalRow.entries[0].title, 'Studio page', 'the Journal app copy is untouched');
  assert.equal(journalRow.updatedAt, 5);
  assert.equal(store('user_claude_journal').get(7).entries[0].title, 'Claude page');
});

test('Journal and Claude Journal load independently', async () => {
  const { endpoint, store } = makeStore();
  store('user_journal').set(9, { userId: 9, entries: [page('s', 'Only in Journal')], updatedAt: 3 });
  store('user_claude_journal').set(9, { userId: 9, entries: [page('c', 'Only in Claude Journal')], updatedAt: 4 });
  const loaded = await endpoint({ action: 'load' }, as(9));
  assert.equal(loaded.entries.length, 1);
  assert.equal(loaded.entries[0].title, 'Only in Claude Journal');
});

test('a stale Claude Journal write is refused instead of overwriting a newer copy', async () => {
  const { endpoint } = makeStore();
  await endpoint({ action: 'save', entries: [page('p1', 'First')], expectedUpdatedAt: 0 }, as(7));
  const { updatedAt } = await endpoint({ action: 'load' }, as(7));
  await endpoint({ action: 'save', entries: [page('p1', 'Second')], expectedUpdatedAt: updatedAt }, as(7));
  const stale = await endpoint({ action: 'save', entries: [page('p1', 'Stale')], expectedUpdatedAt: updatedAt }, as(7));
  assert.equal(stale.ok, false);
  assert.equal(stale.conflict, true);
  const loaded = await endpoint({ action: 'load' }, as(7));
  assert.equal(loaded.entries[0].title, 'Second', 'the newer page survives');
});

test('Claude Journal rejects oversized and malformed payloads', async () => {
  const { endpoint } = makeStore();
  await assert.rejects(endpoint({ action: 'save', entries: 'nope' }, as(7)), /Invalid Claude Journal payload/);
  await assert.rejects(endpoint({ action: 'save', entries: Array(501).fill(page('p', 'x')) }, as(7)), /Invalid Claude Journal payload/);
  await assert.rejects(endpoint({ action: 'save', entries: [{ id: 'x', title: 't', content: 'c', date: 'd', sketch: 'x'.repeat(260001) }] }, as(7)), /too large or invalid/);
  await assert.rejects(endpoint({ action: 'save', entries: [page('x', 'ok')], expectedUpdatedAt: -1 }, as(7)), /Invalid sync version/);
  await assert.rejects(endpoint({ action: 'nonsense' }, as(7)), /Unknown Claude Journal action/);
});

test('each account keeps its own Claude Journal', async () => {
  const { endpoint } = makeStore();
  await endpoint({ action: 'save', entries: [page('a', 'Account A')], expectedUpdatedAt: 0 }, as(1));
  const b = await endpoint({ action: 'load' }, as(2));
  assert.equal(b.entries.length, 0, 'a different Telegram account sees nothing');
});

// --- the two apps coexist in the shipped front-end ------------------------
test('Notebook Studio is kept and Claude Journal is added beside it', () => {
  const html = read('web/index.html');
  // Both stylesheets and both scripts are present.
  assert.ok(html.includes('/css/journal-studio.css'), 'Notebook Studio stylesheet stays');
  assert.ok(html.includes('/css/journal.css'), 'Claude Journal stylesheet is added');
  assert.ok(html.includes('/js/journal-studio.js'), 'Notebook Studio script stays');
  assert.ok(html.includes('/js/claude-journal.js'), 'Claude Journal script is added');
  assert.ok(html.includes('/js/claude-journal-editor.js'), 'Claude Journal editor is added');
  // Two distinct views, two distinct tiles.
  assert.ok(html.includes('id="journalView"'));
  assert.ok(html.includes('id="claudeJournalView"'));
  assert.ok(html.includes('data-open="journal"'));
  assert.ok(html.includes('data-open="claudeJournal"'));
  assert.ok(html.includes('<b>Claude Journal</b>'));
  // The stray duplicated Journal fragment that shipped in main is gone.
  assert.equal(html.includes('✦</span><b>Journal Arena</b></button><span class="app-art journal-art">'), false,
    'no leftover duplicate Journal markup');
});

test('Claude Journal is scoped away from the Journal app in code and storage', () => {
  const journal = read('web/js/claude-journal.js');
  const editor = read('web/js/claude-journal-editor.js');
  const assets = read('web/js/claude-journal-assets.js');
  const css = read('web/css/journal.css');
  const all = journal + editor + assets;

  // Distinct DOM root, globals and endpoint.
  assert.ok(journal.includes("getElementById('claudeJournalView')"));
  assert.equal(all.includes("getElementById('journalView')"), false, 'never renders into the Journal view');
  assert.ok(all.includes('window.ShytphoneClaudeJournal'));
  assert.equal(/window\.ShytphoneJournal(?!Art)/.test(all.replace(/ShytphoneClaudeJournal/g, '')), false,
    'never overwrites the Journal globals');
  assert.ok(journal.includes("endpoint = 'claude_journal'"), 'talks to its own endpoint');

  // Distinct storage namespace: no plain shytphone-journal-* keys.
  const legacyKeys = [...all.matchAll(/'shytphone-journal-[a-z-]+'/g)].map(m => m[0]);
  assert.deepEqual(legacyKeys, [], 'no storage key from the old app is reused: ' + legacyKeys.join(', '));
  assert.ok(journal.includes("'shytphone-claude-journal-local-v1'"));

  // The live Notebook Studio cache is never imported.
  assert.equal(journal.includes('takeStudioCache'), false, 'does not migrate the other app\'s cache');
  assert.equal(journal.includes("'shytphone-journal-studio-local-v1'"), false);

  // CSS is scoped so it cannot restyle the Journal app.
  assert.ok(css.includes('#claudeJournalView'), 'styles are scoped to the new view');
  assert.equal(css.includes('#journalView{'), false, 'does not style the Journal view');
});

test('opening one journal app closes the others', () => {
  const app = read('web/js/app.js');
  const line = app.split('\n').find(l => l.includes("name === 'claudeJournal'"));
  assert.ok(line, 'the launcher handles the new app');
  assert.ok(line.includes('ShytphoneClaudeJournal?.open()'));
  assert.ok(line.includes("window.JournalArena?.close?.()"), 'closes Journal Arena');
  assert.ok(line.includes('ShytphoneJournalStudio?.close()'), 'closes Notebook Studio');
  assert.ok(app.includes("if (name === 'journal') { try { window.ShytphoneClaudeJournal?.close(); } catch (_) {} }"),
    'opening Journal closes Claude Journal');
  assert.ok(app.includes("try { window.ShytphoneClaudeJournal?.close(); } catch (_) {}"), 'home screen closes it');
  assert.ok(app.includes('claudeJournalView'), 'the view is hidden with the others');
});

// --- the app actually runs in a DOM --------------------------------------
test('real DOM: Claude Journal opens, renders and syncs without erroring', () => {
  const errors = [];
  const calls = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', error => errors.push(error));
  const dom = new JSDOM(read('web/index.html'), { url: 'https://shytphone.test/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc });
  const { window } = dom;
  window.Telegram = {
    WebApp: {
      initDataUnsafe: { user: { id: 123 } }, ready() {}, expand() {},
      BackButton: { show() {}, hide() {}, onClick() {} }, showAlert() {},
      Serverless: {
        call(name, input, cb) {
          calls.push({ name, input });
          const table = {
            preferences: { data: null, revision: 0 },
            goals: { goals: [], tasks: [], revision: 0 },
            todos: { data: null, revision: 0 },
            notes: { notes: [], updatedAt: 0 },
            journal: { entries: [], updatedAt: 0 },
            shytlyf: { data: null, updatedAt: 0 },
            claude_journal: { entries: [], updatedAt: 0 },
          };
          cb(null, table[name] ?? { ok: true });
        },
      },
    },
  };
  window.confirm = () => true; window.alert = () => {}; window.prompt = () => null;
  const ctx = new Proxy({ canvas: {} }, { get: (t, k) => (k in t ? t[k] : () => ({ addColorStop() {} })), set: () => true });
  window.HTMLCanvasElement.prototype.getContext = () => ctx;
  window.HTMLCanvasElement.prototype.toDataURL = () => '';
  for (const file of ['launcher', 'app', 'music', 'journal-studio', 'claude-journal-assets', 'claude-journal', 'claude-journal-editor']) {
    window.eval(read(`web/js/${file}.js`));
  }
  const d = window.document;

  // Notebook Studio is still installed alongside the new app.
  assert.equal(typeof window.ShytphoneJournalStudio, 'object', 'Notebook Studio stays loaded');
  assert.equal(typeof window.ShytphoneClaudeJournal, 'object', 'Claude Journal is loaded');

  d.querySelector('[data-open="claudeJournal"]').click();
  assert.equal(d.getElementById('claudeJournalView').classList.contains('hidden'), false, 'the view opens');

  // Regression: the markup used to ship an empty .jr-main that the script
  // duplicated, so two flex:1 rows split the screen and left a blank slab.
  const mains = d.querySelectorAll('#claudeJournalView .jr-main');
  assert.equal(mains.length, 1, 'exactly one .jr-main may exist');
  assert.ok(mains[0].children.length > 0, 'the single .jr-main is the rendered one');
  assert.equal(d.getElementById('journalView').classList.contains('hidden'), true, 'Journal stays closed');
  assert.match(d.getElementById('claudeJournalView').textContent, /My Journal/, 'the home screen renders');

  // It synced against its own endpoint and never the Journal one.
  assert.ok(calls.some(c => c.name === 'claude_journal' && c.input.action === 'load'), 'loads from claude_journal');
  assert.equal(calls.some(c => c.name === 'journal'), false, 'never calls the Journal endpoint');
  assert.equal(errors.length, 0, errors.map(e => e.message).join('; '));
  dom.window.close();
});

test('the home-screen widget is sized by the stylesheet, not left full-bleed', () => {
  // The widget sets its class in JS and is sized in CSS. If the two names
  // drift apart the widget renders unstyled: a full-width page slab.
  const js = read('web/js/claude-journal.js');
  const css = read('web/css/journal.css');
  const m = js.match(/el\.className = '([a-z-]+) '/);
  assert.ok(m, 'the widget still assigns a class');
  const cls = m[1];
  assert.match(css, new RegExp(`#journalHomeWidget\\.${cls}\\{`), `CSS must size #journalHomeWidget.${cls}`);
  assert.ok(css.includes(`.${cls} .jr-page-svg`), 'the page inside the widget is bounded');
});
