import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';

const ASSET_ROOT = 'syllabus-tracker-standalone/src/main/assets/public';
const KEY = 'shytphone:guest:progress-records-v1';

/**
 * Boots the standalone app exactly as the APK does: the bundled index.html plus
 * the bundled scripts, in a DOM with localStorage but no phone shell.
 */
function boot(seed) {
  const html = fs.readFileSync(`${ASSET_ROOT}/index.html`, 'utf8');
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', error => {
    // jsdom has no alert/file-download implementation; the app guards both.
    if (/Not implemented/.test(error.message)) return;
    errors.push(error.message);
  });
  const dom = new JSDOM(html, { url: 'http://localhost/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole });
  const { window } = dom;
  if (seed) window.localStorage.setItem(KEY, JSON.stringify(seed));
  window.Shytphone = { showHome() {} };
  window.eval(fs.readFileSync(`${ASSET_ROOT}/js/records-model.js`, 'utf8'));
  window.eval(fs.readFileSync(`${ASSET_ROOT}/js/records.js`, 'utf8'));
  return { dom, window, doc: window.document, errors };
}

const stored = window => JSON.parse(window.localStorage.getItem(KEY) || '{}');

test('the bundled standalone app renders the Syllabus Tracker home', () => {
  const { doc, window, errors } = boot();
  const view = doc.getElementById('recordsView');
  assert.ok(view, 'the root view exists');
  const text = view.textContent;
  assert.match(text, /Syllabus Tracker/);
  assert.match(text, /Study tools/);
  assert.match(text, /Templates/);
  assert.match(text, /Subject defaults/);
  assert.match(text, /Export data/);
  assert.match(text, /Import data/);
  assert.doesNotMatch(view.innerHTML, /undefined|\[object Object\]/, 'no broken interpolation');
  assert.deepEqual(errors, []);
  assert.equal(typeof window.ShytphoneRecords.open, 'function');
  assert.equal(typeof window.ShytphoneRecords.exportData, 'function');
});

test('a template is created in the standalone app and persisted to its own storage', () => {
  const { doc, window, errors } = boot();
  doc.querySelector('[data-templates]').click();
  assert.match(doc.getElementById('recordsView').textContent, /No templates yet/);

  doc.querySelector('[data-new-template]').click();
  const sheet = doc.querySelector('.rc-overlay');
  assert.ok(sheet, 'the editor sheet opened');
  sheet.querySelector('[name=name]').value = 'bio default';

  for (const task of ['Reading', 'PYQ']) {
    sheet.querySelector('[data-add-template-task]').click();
    const input = sheet.querySelector('.rc-quick-task');
    input.value = task;
    input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  }
  sheet.querySelector('[data-save]').click();

  const db = stored(window);
  assert.equal(db.templates.length, 1);
  assert.equal(db.templates[0].name, 'bio default');
  assert.deepEqual(db.templates[0].tasks, ['Reading', 'PYQ']);

  // The list re-renders with the new template and its tasks.
  const view = doc.getElementById('recordsView');
  assert.match(view.textContent, /bio default/);
  assert.match(view.textContent, /Reading, PYQ/);
  assert.deepEqual(errors, []);
});

test('a chapter task template applies without touching the template afterwards', () => {
  const { doc, window, errors } = boot({
    schemaVersion: 2,
    syllabi: [{ id: 's1', name: 'NEET 2027', mode: 'all', chapters: [{ id: 'c1', name: 'Cell cycle', subtasks: [] }] }],
    templates: [{ id: 'tpl1', name: 'bio default', tasks: ['Reading', 'PYQ'] }],
    subjectDefaults: {},
    trackers: [],
    revisionItems: [],
    marksTests: [],
  });

  doc.querySelector('[data-kind=syllabus]').click();
  doc.querySelector('[data-chapter="c1"]').click();
  doc.querySelector('[data-add-task]').click();
  const sheet = doc.querySelector('.rc-overlay');
  const select = sheet.querySelector('[name=tpl]');
  assert.ok(select, 'the template picker is offered');
  select.value = 'tpl1';
  select.dispatchEvent(new window.Event('change'));
  assert.match(sheet.querySelector('[data-tpl-preview]').textContent, /Reading/, 'the preview lists the template tasks');
  sheet.querySelector('[data-save]').click();

  const db = stored(window);
  const tasks = db.syllabi[0].chapters[0].subtasks;
  assert.deepEqual(tasks.map(t => t.name), ['Reading', 'PYQ']);
  assert.deepEqual(tasks.map(t => t.fromTemplate), ['tpl1', 'tpl1']);
  assert.deepEqual(db.templates[0].tasks, ['Reading', 'PYQ'], 'the template is not modified');
  assert.deepEqual(errors, []);
});

test('export produces a complete backup and import merges it back idempotently', () => {
  const { doc, window, errors } = boot({
    schemaVersion: 2,
    syllabi: [{ id: 's1', name: 'NEET 2027', mode: 'all', chapters: [] }],
    templates: [{ id: 'tpl1', name: 'bio default', tasks: ['Reading'] }],
    subjectDefaults: { biology: { templateId: 'tpl1', enabled: true } },
    marksTests: [],
    trackers: [],
    revisionItems: [],
  });

  doc.querySelector('[data-export]').click();
  const exportSheet = doc.querySelector('.rc-overlay');
  const json = exportSheet.querySelector('[name=json]').value;
  const payload = JSON.parse(json);
  assert.equal(payload.app, 'syllabus-tracker');
  assert.equal(payload.data.templates[0].name, 'bio default');
  assert.equal(payload.data.subjectDefaults.biology.templateId, 'tpl1');
  exportSheet.querySelector('[data-cancel]').click();

  // Import a backup that carries a second template and syllabus.
  const incoming = JSON.stringify({
    data: {
      schemaVersion: 2,
      syllabi: [{ id: 's2', name: 'JEE 2027', mode: 'all', chapters: [] }],
      templates: [{ id: 'tpl2', name: 'phy default', tasks: ['Numericals'] }],
      subjectDefaults: { physics: { templateId: 'tpl2', enabled: true } },
    },
  });
  window.ShytphoneRecords.importData();
  const importSheet = doc.querySelector('.rc-overlay');
  importSheet.querySelector('[name=json]').value = incoming;
  importSheet.querySelector('[data-save]').click();

  const db = stored(window);
  assert.deepEqual(db.templates.map(t => t.name).sort(), ['bio default', 'phy default']);
  assert.deepEqual(db.syllabi.map(s => s.name).sort(), ['JEE 2027', 'NEET 2027']);
  assert.equal(db.subjectDefaults.physics.templateId, 'tpl2');

  // Importing the same payload again changes nothing.
  const before = JSON.stringify(db);
  window.ShytphoneRecords.importData();
  const again = doc.querySelector('.rc-overlay');
  again.querySelector('[name=json]').value = incoming;
  again.querySelector('[data-save]').click();
  assert.equal(JSON.stringify(stored(window)), before);
  assert.deepEqual(errors, []);
});
