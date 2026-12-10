import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// A stray line in this file once made the browser drop the main #journal2View rule
// (colours, background, variables), leaving Journal 2 unreadable.
test('journal2.css is well formed and keeps its root rule', () => {
  const css = fs.readFileSync('web/css/journal2.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.equal(css.split('{').length, css.split('}').length, 'balanced braces');
  assert.doesNotMatch(css, /\*\//, 'no stray comment terminator');
  const root = css.split('\n').find(l => l.startsWith('#journal2View{'));
  assert.ok(root, 'root rule starts on its own line');
  assert.match(root, /--jr-paper:/);
  assert.match(root, /--jr-ink:/);
  for (const line of css.split('\n').filter(l => l.trim())) assert.match(line.trim(), /^[#.@\[*:a-zA-Z]/, 'every line starts a rule: ' + line.slice(0, 60));
});
