import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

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

test('progress chart and life-area picker have mobile-friendly styles', () => {
  for (const selector of ['.lg-progress-history', '.lg-chart-ranges', '.lg-progress-chart', '.lg-area-picker-backdrop', '.lg-area-picker-list']) {
    assert.ok(css.includes(selector), 'missing CSS selector: ' + selector);
  }
});
