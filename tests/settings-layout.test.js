/* Settings and Orbies layout regressions: readable contrast in every theme,
 * compact update buttons, comfortable touch targets, sane alignment. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const CSS_FILES = ['app.css', 'shyt-lyf-redesign.css', 'journal.css', 'goals.css', 'refocus.css', 'lyf-pro.css', 'music.css', 'music-v2.css', 'companion.css', 'rumi-home.css', 'rumi-daily.css'];
const css = CSS_FILES.map(f => readFileSync(`web/css/${f}`, 'utf8')).join('\n');
const html = readFileSync('web/index.html', 'utf8');

function boot(theme) {
  const dom = new JSDOM(html, { url: 'https://shytphone.test/', runScripts: 'outside-only', pretendToBeVisual: true });
  const { window } = dom;
  const style = window.document.createElement('style');
  style.textContent = css;
  window.document.head.appendChild(style);
  window.document.body.setAttribute('data-theme', theme);
  window.document.documentElement.setAttribute('data-theme', theme);
  // Reveal what the audit must inspect: the two settings surfaces, every
  // Orbies page, and update buttons that are hidden until they are needed.
  for (const id of ['settingsView', 'rumiHomeView']) window.document.getElementById(id)?.classList.remove('hidden');
  window.document.querySelectorAll('[data-rh-panel]').forEach(p => { p.classList.remove('hidden'); p.removeAttribute('hidden'); });
  window.document.querySelectorAll('.updater-actions button.hidden, .updater-progress-wrap.hidden, .updater-changelog.hidden').forEach(b => b.classList.remove('hidden'));
  return dom;
}

// jsdom does not resolve var() in computed colours.
function resolveVars(value, el, window) {
  return String(value ?? '').replace(/var\(\s*(--[\w-]+)\s*(?:,\s*([^)]*))?\)/g, (m, name, fallback) => {
    for (let node = el; node && node.nodeType === 1; node = node.parentElement) {
      const v = window.getComputedStyle(node).getPropertyValue(name).trim();
      if (v) return v.startsWith('var(') ? resolveVars(v, node, window) : v;
    }
    return fallback ? resolveVars(fallback.trim(), el, window) : m;
  });
}
function parseColor(str) {
  if (!str) return null;
  const m = /rgba?\(([^)]+)\)/.exec(String(str).trim());
  if (m) { const p = m[1].split(',').map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; }
  const h = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(String(str).trim());
  if (!h) return null;
  let hex = h[1];
  if (hex.length <= 4) hex = hex.split('').map(c => c + c).join('');
  return { r: parseInt(hex.slice(0, 2), 16), g: parseInt(hex.slice(2, 4), 16), b: parseInt(hex.slice(4, 6), 16), a: hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1 };
}
const luminance = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
const contrast = (a, b) => { const l1 = luminance(a), l2 = luminance(b); const [hi, lo] = l1 > l2 ? [l1, l2] : [l2, l1]; return (hi + 0.05) / (lo + 0.05); };
const over = (fg, bg) => ({ r: fg.r * fg.a + bg.r * (1 - fg.a), g: fg.g * fg.a + bg.g * (1 - fg.a), b: fg.b * fg.a + bg.b * (1 - fg.a), a: 1 });

function backgroundCandidates(el, window) {
  const layers = [];
  for (let node = el; node && node.nodeType === 1; node = node.parentElement) {
    const cs = window.getComputedStyle(node);
    const image = resolveVars(cs.backgroundImage, node, window) || '';
    if (image && image !== 'none') {
      const stops = [...image.matchAll(/#[0-9a-f]{3,8}\b|rgba?\([^)]+\)/gi)].map(m => parseColor(m[0])).filter(Boolean);
      if (stops.length) layers.push(stops);
    }
    const bg = parseColor(resolveVars(cs.backgroundColor, node, window));
    if (bg && bg.a > 0) layers.push([bg]);
  }
  let candidates = [{ r: 255, g: 255, b: 255, a: 1 }];
  for (let i = layers.length - 1; i >= 0; i--) {
    const next = [];
    for (const base of candidates) for (const stop of layers[i]) next.push(stop.a >= 1 ? stop : over(stop, base));
    candidates = next.slice(0, 32);
  }
  return candidates;
}
function worstContrast(el, window) {
  const fg = parseColor(resolveVars(window.getComputedStyle(el).color, el, window));
  if (!fg) return null;
  let worst = Infinity;
  for (const bg of backgroundCandidates(el, window)) {
    const r = contrast(fg.a >= 1 ? fg : over(fg, bg), bg);
    if (r < worst) worst = r;
  }
  return worst;
}
const ownText = el => [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
function isDisplayed(el, window) {
  for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
    if (window.getComputedStyle(n).display === 'none' || n.hasAttribute('hidden')) return false;
  }
  return true;
}
function isLargeText(el, window) {
  const cs = window.getComputedStyle(el);
  const size = parseFloat(cs.fontSize) || 16;
  const weight = parseInt(cs.fontWeight, 10) || 400;
  return size >= 24 || (size >= 18.66 && weight >= 700);
}

for (const theme of ['dark', 'light']) {
  test(`Settings and Orbies text meets WCAG AA contrast in the ${theme} theme`, () => {
    const dom = boot(theme);
    const { window } = dom;
    // The audit does not mutate the DOM after boot. jsdom recalculates the
    // entire large stylesheet for every getComputedStyle call, so reuse each
    // element's snapshot during this audit instead of redoing it for every
    // descendant and ancestor. Keep other tests uncached because they mutate.
    const getComputedStyle = window.getComputedStyle.bind(window);
    const styles = new WeakMap();
    window.getComputedStyle = element => {
      if (!styles.has(element)) styles.set(element, getComputedStyle(element));
      return styles.get(element);
    };
    const failures = [];
    for (const id of ['settingsView', 'rumiHomeView']) {
      for (const el of window.document.getElementById(id).querySelectorAll('*')) {
        if (!ownText(el) || !isDisplayed(el, window)) continue;
        const ratio = worstContrast(el, window);
        if (ratio === null) continue;
        const need = isLargeText(el, window) ? 3 : 4.5;
        if (ratio < need) failures.push(`${id} <${el.tagName.toLowerCase()} class="${el.className}" id="${el.id}"> "${el.textContent.trim().slice(0, 40)}" ${ratio.toFixed(2)}:1 < ${need}:1`);
      }
    }
    dom.window.close();
    assert.deepEqual(failures, [], 'unreadable text:\n' + failures.join('\n'));
  });
}

test('update buttons are compact, sit several per row and stay comfortable to tap', () => {
  const dom = boot('dark');
  const { window } = dom;
  const d = window.document;
  const actions = d.querySelector('#updaterCard .updater-actions');
  const cs = window.getComputedStyle(actions);
  assert.equal(cs.display, 'grid');
  assert.match(cs.gridTemplateColumns, /repeat\(2,/, 'two compact columns instead of one full-width button per row');
  for (const b of actions.querySelectorAll('button')) {
    const s = window.getComputedStyle(b);
    const minHeight = parseFloat(s.minHeight);
    assert.ok(minHeight >= 40 && minHeight <= 44, `${b.id || b.textContent.trim()} min-height ${minHeight}px is compact yet tappable`);
    assert.ok(parseFloat(s.paddingTop) <= 8 && parseFloat(s.paddingBottom) <= 8, `${b.id || b.textContent.trim()} keeps compact vertical padding`);
    assert.ok(parseFloat(s.fontSize) <= 13.5, 'smaller label');
  }
  assert.match(window.getComputedStyle(d.getElementById('updateCheckButton')).gridColumn, /1\s*\/\s*-1/, 'the primary action takes a full row');
  assert.equal(window.getComputedStyle(d.getElementById('updateNotificationsButton')).gridColumn, 'auto', 'the notifications button pairs with the current update action');
  assert.equal(d.querySelectorAll('#updaterCard .updater-actions button').length, 6);
  dom.window.close();
});

test('update controls that do not apply to the current state are hidden', () => {
  // The updater paints state with the `hidden` class. Without a rule for it,
  // Download / Cancel / Retry / Install plus the changelog and progress box all
  // stayed on screen at once, which is what made the bottom of Settings a wall
  // of update controls.
  const dom = boot('dark');
  const { window } = dom;
  const d = window.document;
  const targets = ['updateDownloadButton', 'updateCancelButton', 'updateRetryButton', 'updateInstallButton', 'updateCheckButton', 'updateNotificationsButton', 'updateChangelogWrap', 'updateProgressWrap'];
  for (const id of targets) {
    const el = d.getElementById(id);
    assert.ok(el, `${id} exists`);
    el.classList.add('hidden');
    assert.equal(window.getComputedStyle(el).display, 'none', `${id} must disappear when the updater marks it hidden`);
    el.classList.remove('hidden');
    assert.notEqual(window.getComputedStyle(el).display, 'none', `${id} must come back when it applies`);
  }
  dom.window.close();
});

test('secondary update controls are readable on the light updater card', () => {
  const dom = boot('light');
  const { window } = dom;
  const d = window.document;
  const resolve = el => resolveVars(window.getComputedStyle(el).color, el, window);
  for (const id of ['updateDownloadButton', 'updateCancelButton', 'updateRetryButton', 'updateInstallButton', 'updateNotificationsButton']) {
    const colour = parseColor(resolve(d.getElementById(id)));
    assert.ok(luminance(colour) < 0.2, `${id} must use dark text on the light card, got ${resolve(d.getElementById(id))}`);
  }
  for (const sel of ['#updateChangelogWrap', '#updateProgressWrap']) {
    const colour = parseColor(resolve(d.querySelector(sel)));
    assert.ok(luminance(colour) < 0.2, `${sel} must use dark text in the light theme`);
  }
  dom.window.close();
});

test('Settings controls keep comfortable touch targets and sane alignment', () => {
  const dom = boot('dark');
  const { window } = dom;
  const d = window.document;
  const px = (el, prop) => parseFloat(window.getComputedStyle(el)[prop]);
  // toggles
  const toggle = d.querySelector('#settingsView .settings-toggle');
  assert.equal(px(toggle, 'width'), 50);
  assert.equal(px(toggle, 'height'), 30);
  // the action column follows its content instead of a fixed 54px track
  assert.match(window.getComputedStyle(d.querySelector('#settingsView .settings-card')).gridTemplateColumns, /42px minmax\(0, ?1fr\) auto/);
  const action = d.querySelector('#settingsView .settings-action');
  assert.ok(px(action, 'minHeight') >= 38, 'the Orbies action is a comfortable target');
  assert.equal(window.getComputedStyle(action).whiteSpace, 'nowrap', 'its label never wraps into a narrow column');
  // button rows
  for (const b of d.querySelectorAll('#settingsView .sc-btn-row button')) assert.ok(px(b, 'minHeight') >= 40, b.id + ' min-height');
  // Orbies tabs and the shortcut button
  for (const t of d.querySelectorAll('#rumiHomeView .rh-tab')) assert.ok(px(t, 'minHeight') >= 40, 'tab ' + t.dataset.rhTab + ' is tappable');
  const shortcut = d.getElementById('rhAddShortcut');
  assert.ok(px(shortcut, 'width') >= 40 && px(shortcut, 'height') >= 40, 'Add to Home Screen is a comfortable target');
  dom.window.close();
});

test('section headings and cards keep a consistent vertical rhythm', () => {
  const dom = boot('dark');
  const { window } = dom;
  const d = window.document;
  const titles = [...d.querySelectorAll('#settingsView .sc-settings-title')];
  assert.ok(titles.length >= 4, 'Settings is grouped under headings');
  for (const t of titles) {
    const cs = window.getComputedStyle(t);
    assert.ok(parseFloat(cs.marginTop) >= 20 || t === titles[0], 'groups are separated: ' + t.textContent.trim());
    assert.ok(parseFloat(cs.marginBottom) >= 10, 'heading sits close to its own group');
  }
  for (const card of d.querySelectorAll('#settingsView .settings-card, #settingsView .sc-settings-card')) {
    assert.equal(window.getComputedStyle(card).marginBottom, '10px', 'cards use one consistent gap');
  }
  dom.window.close();
});

test('settings group bars use the theme surface, never a white fallback', () => {
  // Regression: the group bars were painted with
  // color-mix(var(--surface,#fff) 94%, …) while --surface was never defined, so
  // every theme silently fell back to WHITE and the dark theme rendered
  // light-grey bars with light-grey headers (unreadable). The groups are built
  // by app.js as <details class="settings-group">, so model one here.
  for (const theme of ['dark', 'light']) {
    const dom = boot(theme);
    const { window } = dom;
    const d = window.document;
    const group = d.createElement('details');
    group.className = 'settings-group';
    group.open = true;
    const summary = d.createElement('summary');
    summary.textContent = 'About & Updates';
    const card = d.createElement('section');
    card.className = 'settings-card';
    card.innerHTML = '<span class="settings-icon">✦</span><div><strong>Thing</strong><small>Explanation text</small></div>';
    group.append(summary, card);
    d.getElementById('settingsView').appendChild(group);
    const bg = resolveVars(window.getComputedStyle(group).backgroundColor, group, window);
    const colour = parseColor(bg);
    assert.ok(colour, `group background resolves to a colour in ${theme}, got "${bg}"`);
    const lum = luminance(colour);
    if (theme === 'dark') assert.ok(lum < 0.06, `dark-theme group bar must stay dark, luminance ${lum}`);
    else assert.ok(lum > 0.8, `light-theme group bar must stay light, luminance ${lum}`);
    for (const el of [summary, card.querySelector('strong'), card.querySelector('small')]) {
      const ratio = worstContrast(el, window);
      assert.ok(ratio === null || ratio >= 4.5, `"${el.textContent}" contrast ${ratio} in ${theme}`);
    }
    dom.window.close();
  }
});

test('both themes define every surface and text token', () => {
  // Regression: --surface was consumed with a #fff fallback but never declared,
  // which is how the white bars shipped. The theme blocks must keep declaring
  // the full token set the settings surfaces rely on.
  const tokens = ['--bg', '--card', '--surface', '--text', '--muted', '--accent', '--pink'];
  const root = css.match(/:root\{([^}]*)\}/);
  const light = css.match(/body\[data-theme="light"\]\{([^}]*)\}/);
  assert.ok(root && light, 'theme blocks exist');
  for (const token of tokens) {
    assert.ok(new RegExp(token + '\\s*:').test(root[1]), `:root defines ${token}`);
    assert.ok(new RegExp(token + '\\s*:').test(light[1]), `light theme defines ${token}`);
  }
});
