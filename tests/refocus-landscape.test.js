import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';

const read = p => fs.readFileSync(p, 'utf8');
const css = read('web/css/refocus.css');

/** The declarations inside the phone-landscape media query only. */
function landscapeBlock() {
  const start = css.indexOf('@media(orientation:landscape) and (min-width:600px){');
  assert.notEqual(start, -1, 'the landscape media query exists');
  let depth = 0, i = css.indexOf('{', start);
  const from = i;
  for (; i < css.length; i += 1) {
    if (css[i] === '{') depth += 1;
    if (css[i] === '}') { depth -= 1; if (depth === 0) break; }
  }
  return css.slice(from, i + 1);
}

function boot() {
  const dom = new JSDOM('<!doctype html><html><body><section class="app-view" id="refocusView"></section></body></html>',
    { url: 'https://shytphone.test/', runScripts: 'outside-only', pretendToBeVisual: true });
  const { window } = dom;
  window.localStorage.setItem('shytphone:guest:shytphone-refocus-v1', JSON.stringify({ onboarded: true }));
  window.eval(read('web/js/refocus.js'));
  window.ShytphoneRefocus.open();
  const root = window.document.getElementById('refocusView');
  const tab = name => root.querySelector(`[data-act="tab"][data-arg="${name}"]`)
    ?.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  return { window, root, tab, close: () => window.close() };
}

const direct = (root, sel) => [...root.children].filter(el => el.matches(sel));
const classes = root => [...root.children].map(el => el.className);

test('every tab screen exposes the rows the landscape grid places', () => {
  const { root, tab, close } = boot();
  try {
    // focus home: mascot + CTA share the top row, ring and cards fill the body
    assert.deepEqual(classes(root.querySelector('.rf-screen')), ['rf-homehead', 'rf-scroll', 'rf-ctawrap', 'rf-nav']);
    for (const name of ['schedule', 'stats', 'blocks']) {
      tab(name);
      const screen = root.querySelector('.rf-screen');
      assert.equal(direct(screen, '.rf-nav').length, 1, `${name}: the rail is a screen row`);
      assert.equal(direct(screen, '.rf-scroll').length, 1, `${name}: the scroll area is a screen row`);
      assert.equal(direct(screen, '.rf-nav')[0].closest('.rf-scroll'), null, `${name}: the rail is never inside the scroll area`);
      assert.equal(direct(screen, '.rf-scroll')[0].querySelector('.rf-nav'), null, `${name}: the scroll area never contains the rail`);
      // A nested toolbar would fall into an implicit grid row and reintroduce
      // the overlap this layout is fixing.
      const nestedToolbar = root.querySelector('.rf-scroll > .rf-top, .rf-scroll > .rf-homehead, .rf-scroll > .rf-ctawrap, .rf-scroll > .rf-utabs');
      assert.equal(nestedToolbar, null, `${name}: header/action rows stay outside the scroll area`);
    }
    tab('stats');
    assert.ok(direct(root.querySelector('.rf-screen'), '.rf-utabs').length === 1, 'stats keeps the Daily/Weekly strip as its own row');
    assert.equal(root.querySelector('.rf-scroll .rf-utabs'), null, 'the strip is not scrolled away with the content');
  } finally { close(); }
});

test('landscape turns the bottom tab bar into a left rail', () => {
  const block = landscapeBlock();
  assert.match(block, /#refocusView:has\(\.rf-nav\)\{[^}]*display:grid/, 'tab screens become a two-column grid');
  assert.match(block, /#refocusView \.rf-screen:has\(\.rf-nav\)\{[^}]*display:contents/, 'animated screen wrapper does not break the grid');
  assert.match(block, /grid-template-areas:"rail top" "rail tabs" "rail body" "rail cta"/, 'header, tab strip, body and action rows are named');
  assert.match(block, /#refocusView \.rf-nav\{[^}]*grid-area:rail/, 'the tab bar is the rail');
  assert.match(block, /#refocusView \.rf-nav\{[^}]*flex-direction:column/, 'its buttons stack vertically');
  assert.match(block, /width:clamp\(84px,12vw,112px\)/, 'the rail is narrow enough to leave the content room');
  assert.match(block, /#refocusView \.rf-navpill\.solo\{margin-top:auto\}/, 'Blocks sits at the bottom of the rail');
  assert.match(block, /#refocusView \.rf-scroll\{[^}]*min-height:0/, 'the body can shrink, so it scrolls instead of pushing the rows off screen');
  assert.match(block, /#refocusView \.rf-scroll\{[^}]*overflow-y:auto/, 'the body scrolls');
  // The old design sized the content column with fr units that overflowed; the
  // rail + minmax(0,1fr) column cannot overflow horizontally.
  assert.match(block, /grid-template-columns:auto minmax\(0,1fr\)/);
  assert.doesNotMatch(block, /minmax\(260px,\.82fr\)/, 'the overflowing two-column home grid is gone');
});

test('landscape reflows focus home instead of stacking it', () => {
  const block = landscapeBlock();
  assert.match(block, /#refocusView:has\(\.rf-nav\):has\(\.rf-homehead\)\{[^}]*grid-template-areas:"rail top" "rail body"/, 'home drops the separate action row');
  assert.match(block, /#refocusView:has\(\.rf-homehead\) \.rf-ctawrap\{[^}]*grid-area:top[^}]*justify-self:end/, 'the start-timer CTA moves into the header row');
  assert.match(block, /#refocusView:has\(\.rf-homehead\) \.rf-cta\{[^}]*width:auto/, 'the CTA shrinks to its content instead of overflowing');
  assert.match(block, /#refocusView:has\(\.rf-homehead\) \.rf-scroll\{[^}]*display:grid[^}]*grid-template-columns:minmax\(0,\.92fr\) minmax\(0,1\.08fr\)/, 'ring and cards sit side by side');
  assert.match(block, /#refocusView \.rf-ringbtn\{[^}]*grid-column:1/, 'the ring takes the left column');
});

test('landscape keeps the full-screen screens usable in a short viewport', () => {
  const block = landscapeBlock();
  assert.match(block, /#refocusView \.rf-stage\{[^}]*grid-template-columns:minmax\(0,1fr\) minmax\(0,1fr\)/, 'the timer keeps its two-column stage');
  assert.match(block, /#refocusView \.rf-circle\{[^}]*min\(56vh/, 'the timer circle scales with the short landscape height');
  assert.match(block, /#refocusView \.rf-summary\{[^}]*display:grid/, 'the summary is a two-column split');
  assert.match(block, /#refocusView \.rf-book\{[^}]*max-height:none/, 'the stamp book keeps usable height');
  assert.match(block, /#refocusView \.rf-edit\{[^}]*grid-template-columns:minmax\(0,1fr\) minmax\(220px,\.8fr\)/, 'the stamp editor splits preview and actions');
  assert.match(block, /#refocusView \.rf-back\{[^}]*align-items:center/, 'sheets are centred dialogs rather than bottom sheets');
  assert.match(block, /#refocusView \.rf-sheet\{[^}]*max-width:min\(760px,94%\)/, 'dialogs are wide but never edge to edge');
});

test('the standalone app ships the same stylesheet', () => {
  assert.equal(read('refocus-standalone/src/main/assets/public/css/refocus.css'), css);
});
