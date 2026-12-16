import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

function load() {
  const dom = new JSDOM('<!doctype html><body></body>', { url: 'https://shytphone.test/', runScripts: 'outside-only' });
  for (const f of ['registry', 'data', 'render', 'render-connected']) dom.window.eval(readFileSync(`web/js/widget-gallery/${f}.js`, 'utf8'));
  return dom.window.WidgetGallery;
}
const LEGACY_NATIVE = ['todo.clean', 'analog.bold', 'digital.stack', 'todo.checklist', 'todo.cards', 'todo.focus', 'todo.ring', 'habit.rings', 'habit.streak', 'habit.week', 'habit.focus', 'goal.bars', 'goal.spotlight', 'goal.roadmap', 'goal.trophy', 'syllabus.bars', 'syllabus.rings', 'syllabus.columns', 'syllabus.numbers', 'countdown.minimal', 'countdown.circle', 'countdown.card', 'countdown.calendar', 'analog.classic', 'analog.minimal', 'analog.modern', 'analog.orbit', 'digital.flip', 'digital.minimal', 'digital.display', 'digital.editorial', 'quote.editorial', 'quote.postcard', 'quote.plain', 'quote.poster', 'timeprogress.rings', 'timeprogress.bars', 'timeprogress.grid', 'timeprogress.type'];

test('V1 stored configurations are migrated without losing the user\'s choices', () => {
  const { engine } = load();
  const v1 = { v: 1, type: 'todo', designId: 'todo.cards', size: 'large', style: { accent: '#ff0000', bg: '#101010', padding: 14, spacing: 6, radius: 24, text: '#eeeeee' }, opts: { title: 'Exams', quickAdd: false } };
  const out = engine.normalize(v1);
  assert.equal(out.v, 3); assert.equal(out.size, 'large');
  assert.equal(out.style.primary, '#ff0000', 'old accent becomes the primary colour');
  assert.equal(out.style.bg, '#101010'); assert.equal(out.opts.title, 'Exams'); assert.equal(out.opts.quickAdd, false);
  assert.equal(out.style.radius, 16); assert.ok(out.style.padding < 14);
  assert.deepEqual(engine.normalize(out), out, 'normalising a V3 config is stable');
});

test('every to-do design has a header with add, refresh and settings in every size it supports', () => {
  const WG = load();
  for (const d of WG.registry.designsOf('todo')) for (const size of d.sizes) {
    const html = WG.render.html(WG.engine.create(d.id, { size }), { preview: true, id: 't' });
    for (const a of ['todo-add', 'todo-refresh', 'todo-settings']) assert.ok(html.includes('data-gw="' + a + '"'), `${d.id}/${size} has ${a}`);
    const off = WG.render.html(WG.engine.patch(WG.engine.create(d.id, { size }), 'opts.quickAdd', false), { preview: true });
    assert.ok(!off.includes('todo-add') && off.includes('todo-refresh'), 'the + button can be hidden');
    assert.ok(!/Widget error/.test(html), d.id);
  }
  const loading = WG.render.html(WG.engine.create('todo.clean'), { preview: true, loading: true });
  assert.match(loading, /gw-loading/); assert.match(loading, /gw-ibtn[^"]* spin/);
});

test('two widgets from one design keep independent configuration', () => {
  const { engine } = load();
  const base = engine.create('todo.clean');
  const a = engine.applyPalette(base, 'rose'), b = engine.patch(engine.applyPalette(base, 'midnight'), 'opts.filter', 'upcoming');
  assert.notEqual(a.style.primary, b.style.primary); assert.equal(a.opts.filter, 'all'); assert.equal(b.opts.filter, 'upcoming');
  assert.equal(base.style.primary, engine.create('todo.clean').style.primary, 'the source config is never mutated');
});

test('each widget type declares its own editor tabs and every option belongs to one', () => {
  const { registry } = load();
  assert.deepEqual(Array.from(registry.tabsFor('todo').map(t => t.id)), ['style', 'layout', 'content', 'colours', 'background', 'advanced']);
  assert.deepEqual(Array.from(registry.tabsFor('analog').map(t => t.id)), ['face', 'hands', 'dial', 'colours', 'background', 'advanced']);
  assert.ok(registry.tabsFor('goal').some(t => t.id === 'progress'));
  for (const d of registry.DESIGNS) { const ids = registry.tabsFor(d.type).map(t => t.id); for (const o of registry.optsFor(d.id)) assert.ok(ids.includes(o.tab), `${d.id}.${o.k} → ${o.tab}`); }
  assert.ok(registry.DESIGNS.filter(d => d.type === 'todo').length >= 6);
});

test('contrast helpers and the Android mapping', () => {
  const { engine, registry } = load();
  assert.equal(engine.readable('#ffffff'), '#111216'); assert.equal(engine.readable('#101010'), '#ffffff');
  const bad = engine.patch(engine.patch(engine.create('todo.clean'), 'style.bg', '#ffffff'), 'style.text', '#f0f0f0');
  assert.ok(engine.contrastIssues(bad).length >= 1);
  for (const d of registry.DESIGNS) { const n = engine.toNative(engine.create(d.id)); assert.ok(LEGACY_NATIVE.includes(n.designId), d.id + ' → ' + n.designId); assert.ok(n.style.radius >= 0); assert.equal(n.v, 2); }
  assert.equal(engine.toNative(engine.create('todo.clean')).style.accent, engine.create('todo.clean').style.primary);
});

test('analog clock faces fill the widget and show the current time', () => {
  const WG = load(), now = new Date(2025, 5, 1, 10, 10, 30);
  const html = WG.render.html(WG.engine.create('analog.classic', { size: 'small' }), { now, preview: true });
  assert.match(html, /rotate\(305\.00 100 100\)/, 'hour hand at 10:10 = 305°');
  assert.match(html, /rotate\(63\.00 100 100\)/, 'minute hand at 10:10:30 = 63°');
  assert.match(html, /showing 10:10/); assert.match(html, /gw-clock/); assert.match(html, /width:calc\(var\(--gw-u\)\*(8\d|9\d)/, 'face uses ≥80 units of the 100-unit height');
});
