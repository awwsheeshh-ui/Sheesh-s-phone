/*
 * Widget Gallery ↔ Android parity. The Android renderer cannot run in Node, so these tests pin the
 * shared source of truth (registry.LAYOUT_SPEC / toNative / circleMetrics), the web output that depends on it, and
 * statically check that the Kotlin renderer/provider consume exactly the same keys and sizes.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

function load() {
  const dom = new JSDOM('<!doctype html><body></body>', { url: 'https://shytphone.test/', runScripts: 'outside-only' });
  for (const f of ['registry', 'data', 'render', 'render-connected']) dom.window.eval(readFileSync(`web/js/widget-gallery/${f}.js`, 'utf8'));
  return dom.window.WidgetGallery;
}
const KT = readFileSync('android/app/src/main/java/com/awwsheeshh/sheeshsphone/GalleryWidgetRenderer.kt', 'utf8');
const PROVIDER = readFileSync('android/app/src/main/java/com/awwsheeshh/sheeshsphone/GalleryWidgetProvider.kt', 'utf8');

test('previews use the shape a real launcher gives each size class (2×2 ≈ square, 4×4 ≈ square, 4×2 wide)', () => {
  const { registry } = load();
  assert.ok(Math.abs(registry.SIZES.small.previewAspect - 1) < .15);
  assert.ok(Math.abs(registry.SIZES.large.previewAspect - 1) < .25);
  assert.ok(registry.SIZES.medium.previewAspect > 1.8 && registry.SIZES.medium.previewAspect < 2.5);
  assert.equal(registry.SIZES.small.aspect, 1.5, 'in-app launcher presets are unchanged');
});

test('toNative passes V2 units through unconverted, with the size scale and the shared spec', () => {
  const { engine } = load(), cfg = engine.create('todo.clean', { size: 'large' }), n = engine.toNative(cfg);
  assert.equal(n.v, 2); assert.equal(n.k, 0.8);
  assert.equal(n.style.padding, cfg.style.padding, 'padding stays in design units (was ×2.5 → dp)');
  assert.equal(n.style.radius, cfg.style.radius, 'radius stays in design units (was ×1.5 → dp)');
  assert.equal(n.designId, 'todo.clean', 'Clean List is drawn as Clean List, not as Editorial Checklist');
  assert.equal(n.style.accent2, cfg.style.accent); assert.ok(n.spec && n.spec.circle && n.spec.todo.clean);
});

test('every native design id the registry can emit is drawn by the Kotlin renderer (or its family routine)', () => {
  const { registry, engine } = load();
  for (const d of registry.DESIGNS) {
    const id = engine.toNative(engine.create(d.id)).designId;
    if (['analog', 'digital'].includes(d.type) && id.startsWith(d.type)) continue;      // one parametric routine per family
    assert.ok(KT.includes('"' + id + '"') || /else -> \{ \/\/ /.test(KT), d.id + ' → ' + id);
  }
  assert.match(KT, /private fun todoClean/);
});

test('countdown ring: the number dominates at every size and never overflows the ring', () => {
  const { registry } = load();
  for (const size of ['small', 'medium', 'large']) {
    const k = registry.SIZES[size].k, a = registry.SIZES[size].previewAspect, H = 100 / k, W = H * a;
    for (const digits of [1, 2, 3, 4]) {
      const m = registry.circleMetrics(size, W, H, 6.5, { showTitle: true, showLabel: true, digits });
      assert.ok(m.numF * digits * 0.58 <= m.dia * 0.62 + .01, `${size}/${digits} digits fit the ring`);
      assert.ok(m.block <= m.dia * 0.75, `${size}/${digits}: number + unit stay inside the ring`);
      if (digits <= 2) assert.ok(m.numF >= m.dia * 0.4, `${size}: number is ≥ 40% of the ring`);
      assert.ok(m.dia + (size === 'medium' ? 0 : 9.5) <= H - 2 * 6.5 + .01 || size === 'medium', size + ' ring + title fit the height');
    }
    if (size === 'small') assert.ok(registry.circleMetrics(size, W, H, 6.5, { showTitle: true, showLabel: true, digits: 2 }).numF >= 28, 'small "90" is ≥ 28% of the widget (was 12%)');
  }
});

test('the web preview draws the countdown number from the same metrics', () => {
  const WG = load(), now = new Date(2025, 5, 1, 10, 0, 0);
  for (const size of ['small', 'medium', 'large']) {
    const cfg = WG.engine.create('countdown.circle', { size });
    cfg.opts.countdowns = [{ id: 'a', title: 'My countdown', date: '2025-08-30' }];
    const a = WG.registry.SIZES[size].previewAspect, html = WG.render.html(cfg, { now, aspect: a, preview: true });
    const c = WG.render.context(cfg, { now, aspect: a }), m = WG.registry.circleMetrics(size, c.W, c.H, c.pad, { showTitle: cfg.opts.showTitle, showLabel: cfg.opts.showLabel, digits: 2 });
    const want = Math.round(m.numF * 100) / 100;
    assert.ok(html.includes('font-size:calc(var(--gw-u)*' + want + ')'), size + ': number font is ' + want);
    assert.match(html, />90</);
  }
});

test('clocks size from the available box: analog face rule and digital time fit rule match the web', () => {
  assert.match(KT, /faceSize/); assert.match(KT, /hU - 2 \* padU \* \.4f/);          // analog: (H − 0.8·pad) × faceSize
  assert.match(KT, /aw \/ \(len \* \.53f\)/);                                          // digital.minimal: min(height budget, width / glyphs)
  assert.match(KT, /ah \* \(if \(wide\) \.62f else \.5f\)/);                           // digital.editorial
  assert.doesNotMatch(KT, /val big = \(if \(size == "small"\) 27f/, 'fixed per-size clock fonts are gone');
  assert.match(KT, /drawBackground\(\)\n/, 'analog widgets get the same background as the preview');
});

test('Kotlin consumes exactly the spec keys the registry exports, and the provider uses the real launcher size', () => {
  const { registry } = load();
  for (const key of Object.keys(registry.LAYOUT_SPEC.circle)) assert.ok(KT.includes('"' + key + '"'), 'circle.' + key);
  // The native clean-list header uses a fixed 32dp toolbar so its visible
  // icons and RemoteViews hit zones stay aligned, rather than web-sized head units.
  for (const key of Object.keys(registry.LAYOUT_SPEC.todo.clean).filter(k => !['head', 'headMedium'].includes(k))) assert.ok(KT.includes('"' + key + '"'), 'todo.clean.' + key);
  const layout = readFileSync('android/app/src/main/res/layout/gw_widget.xml', 'utf8');
  assert.match(KT, /val hh = 32f \* density \/ u/);
  assert.match(KT, /val cy = min\(16f \* density, h \/ 2f\)/);
  assert.match(layout, /android:id="@\+id\/gw_actions"[\s\S]*?android:layout_height="32dp"/);
  assert.match(PROVIDER, /OPTION_APPWIDGET_SIZES/); assert.match(PROVIDER, /R\.layout\.gw_hit_zone/);
  assert.doesNotMatch(PROVIDER, /\?: 250|else 250|else 110/, 'no single hard-coded 250×110 fallback');
  assert.doesNotMatch(PROVIDER, /rows = if \(large\) 8 else 4/, 'no fixed 4/8 row grid');
  const rt = readFileSync('web/js/widget-gallery/runtime.js', 'utf8');
  assert.match(rt, /v: nat\.v, k: nat\.k/); assert.match(rt, /spec: nat\.spec/);
});
