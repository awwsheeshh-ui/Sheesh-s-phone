import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';

const js = await readFile(new URL('../web/js/goals.js', import.meta.url), 'utf8');
const css = await readFile(new URL('../web/css/goals.css', import.meta.url), 'utf8');

test('goal detail script parses after UI enhancements', () => {
  assert.doesNotThrow(() => new Function(js));
});

test('goal overview renders a progress history chart with working range controls', () => {
  assert.match(js, /function progressChartMarkup\(g,range\)/);
  assert.match(js, /data-progress-range/);
  assert.match(js, /g\.progressRange=b\.dataset\.progressRange/);
  assert.match(js, /Progress over time/);
});

test('life-area breadcrumb opens a selectable picker instead of a numeric prompt', () => {
  assert.match(js, /function openAreaPicker/);
  assert.match(js, /data-pick-area/);
  assert.match(js, /data-goal-area/);
  assert.doesNotMatch(js, /Move goal to a life area:/);
});

test('linking an existing To-Do does not require a duplicate task title', () => {
  assert.match(js, /if\(!existing&&!title\)/);
  assert.match(js, /todoApi\(\)\?\.update\(existing,\{goalId:g\.id\}\)/);
});

test('Goals 2.0 has four detail sections, nested subgoals, and source-driven completion history', () => {
  for (const tab of ['overview', 'subgoals', 'tasks', 'achievements']) assert.match(js, new RegExp('data-tab="' + tab + '"'));
  assert.match(js, /function subgoalMarkup\(g\)/);
  assert.match(js, /data-subgoal-up/);
  assert.match(js, /replaceProgressSources/);
  assert.match(js, /progressSourceMode/);
  assert.match(js, /id:'complete:'\+ref/);
  assert.match(js, /tracker-linked sources use equal weight/i);
});

test('Goal detail renders four live sections and source events recalculate idempotently', () => {
  const dom = new JSDOM('<!doctype html><body><main id="goalsView" class="hidden"></main></body>', { url: 'https://goals.test/', runScripts: 'outside-only' });
  dom.window.eval(js);
  const api = dom.window.ShytphoneGoals;
  const made = api.createFromRumi({ title: 'Study biology' }, 'test-request');
  api.open();
  dom.window.document.querySelector('[data-goal-open="' + made.goal.id + '"]').click();
  const root = dom.window.document.querySelector('#goalsView');
  for (const tab of ['overview', 'subgoals', 'tasks', 'achievements']) assert.ok(root.querySelector('[data-tab="' + tab + '"]'));
  const first = api.replaceProgressSources(made.goal.id, [
    { ref: 'tracker:chapter:c1', title: 'Cell cycle', done: true },
    { ref: 'tracker:chapter:c1', title: 'Cell cycle', done: true }
  ]);
  assert.equal(first.progress, 100);
  const persisted = () => JSON.parse(dom.window.localStorage.getItem('shytphone:guest:shytphone-goals-v1')).find(g => g.id === made.goal.id);
  assert.equal(Object.keys(persisted().progressSources).filter(x => x === 'tracker:chapter:c1').length, 1);
  assert.equal(persisted().achievements.length, 1);
  api.replaceProgressSources(made.goal.id, [{ ref: 'tracker:chapter:c1', title: 'Cell cycle', done: false }]);
  assert.equal(persisted().progress, 0, 'reopen reverses the live contribution');
  api.replaceProgressSources(made.goal.id, [{ ref: 'tracker:chapter:c1', title: 'Cell cycle', done: false }]);
  assert.equal(persisted().achievements.length, 1, 'repeated sync cannot create duplicate achievements');
  dom.window.close();
});

test('progress chart and life-area picker have mobile-friendly styles', () => {
  for (const selector of ['.lg-progress-history', '.lg-chart-ranges', '.lg-progress-chart', '.lg-area-picker-backdrop', '.lg-area-picker-list']) {
    assert.ok(css.includes(selector), 'missing CSS selector: ' + selector);
  }
});
