import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';

const activeDoms = new Set();
afterEach(() => { for (const dom of activeDoms) { dom.window.close(); activeDoms.delete(dom); } });

function makeApp({ initial = {}, call, css = [], scripts = ['launcher', 'app'] } = {}) {
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', err => errors.push(err));
  const dom = new JSDOM(readFileSync('web/index.html', 'utf8'), { url: 'https://shytphone.test/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole });
  const { window } = dom;
  activeDoms.add(dom);
  const closeWindow = window.close.bind(window);
  window.close = () => { activeDoms.delete(dom); closeWindow(); };
  for (const [k, v] of Object.entries(initial)) window.localStorage.setItem(k, v);
  for (const href of css) {
    const style = window.document.createElement('style');
    style.textContent = readFileSync(href, 'utf8');
    window.document.head.appendChild(style);
  }
  window.Telegram = { WebApp: { initDataUnsafe: { user: { id: 123 } }, ready() {}, expand() {}, BackButton: { show() {}, hide() {}, onClick(fn) { window.__back = fn; } }, showAlert() {}, Serverless: { call: call || ((name, input, cb) => cb(null, name === 'preferences' ? { data: null, revision: 0 } : { ok: true })) } } };
  window.confirm = () => true;
  window.alert = () => {};
  window.prompt = () => null;
  for (const file of scripts) window.eval(readFileSync(`web/js/${file}.js`, 'utf8'));
  return { dom, window, errors };
}

const galleryPayload = {
  items: [
    { id: 'g1', dataUrl: 'data:image/png;base64,iVBORw0KGgo=', caption: 'still.png', mimeType: 'image/png' },
    { id: 'g2', dataUrl: 'data:video/mp4;base64,AAAAIGZ0eXA=', caption: 'clip.mp4', mimeType: 'video/mp4' }
  ],
  count: 2,
  indexedCount: 2,
  nextOffset: null,
  failedCount: 0
};

test('Gallery renders videos next to photos and keeps both in one grid', async () => {
  const { dom, window, errors } = makeApp({
    call(name, input, cb) {
      if (name === 'gallery') cb(null, galleryPayload);
      else if (name === 'preferences') cb(null, { data: null, revision: 0 });
      else cb(null, {});
    }
  });
  const d = window.document;
  d.querySelector('[data-open="gallery"]').click();
  await new Promise(resolve => setImmediate(resolve));

  const cards = [...d.querySelectorAll('#galleryGrid .gallery-item')];
  assert.equal(cards.length, 2, 'both media items render in the single grid');
  assert.ok(cards[0].querySelector('img'), 'photo card keeps an <img>');
  assert.equal(cards[0].querySelector('img').getAttribute('src'), galleryPayload.items[0].dataUrl);
  assert.ok(cards[1].querySelector('video'), 'video card renders a <video> thumbnail');
  assert.equal(cards[1].querySelector('video').getAttribute('src'), galleryPayload.items[1].dataUrl);
  assert.match(d.getElementById('galleryStatus').textContent, /2 items loaded/);
  assert.match(d.getElementById('galleryStatus').textContent, /1 video/);
  assert.equal(errors.length, 0);
  dom.window.close();
});

test('Gallery viewer swaps in the video element for video items', async () => {
  const { dom, window } = makeApp({
    call(name, input, cb) {
      if (name === 'gallery') cb(null, galleryPayload);
      else if (name === 'preferences') cb(null, { data: null, revision: 0 });
      else cb(null, {});
    }
  });
  const d = window.document;
  d.querySelector('[data-open="gallery"]').click();
  await new Promise(resolve => setImmediate(resolve));

  const cards = [...d.querySelectorAll('#galleryGrid .gallery-item')];
  cards[1].click();
  const viewer = d.getElementById('galleryViewer');
  const video = d.getElementById('galleryViewerVideo');
  const img = d.getElementById('galleryViewerImage');
  assert.equal(viewer.classList.contains('hidden'), false, 'viewer opens');
  assert.equal(video.hidden, false, 'video element is used');
  assert.equal(video.getAttribute('src'), galleryPayload.items[1].dataUrl);
  assert.equal(img.hidden, true, 'the image element steps aside');

  d.getElementById('galleryViewerClose').click();
  assert.equal(viewer.classList.contains('hidden'), true, 'viewer closes');
  assert.equal(video.hasAttribute('src'), false, 'video source is released on close');
  dom.window.close();
});

test('gallery-pro no longer re-renders the grid from its own localStorage store', async () => {
  const legacy = [{ id: 'img_1', url: 'data:image/png;base64,LEGACY', name: 'Legacy 1' }];
  const { dom, window, errors } = makeApp({
    initial: { 'shytphone-gallery-pro-v1': JSON.stringify(legacy) },
    scripts: ['launcher', 'app', 'gallery-pro'],
    call(name, input, cb) {
      if (name === 'gallery') cb(null, galleryPayload);
      else if (name === 'preferences') cb(null, { data: null, revision: 0 });
      else cb(null, {});
    }
  });
  const d = window.document;
  d.querySelector('[data-open="gallery"]').click();
  await new Promise(resolve => setImmediate(resolve));

  const cards = [...d.querySelectorAll('#galleryGrid .gallery-item')];
  assert.equal(cards.length, 2, 'the real gallery survives the legacy script');
  assert.ok(!d.getElementById('galleryGrid').textContent.includes('Legacy 1'), 'legacy inventory is not painted as a second gallery');
  assert.equal(errors.length, 0);
  dom.window.close();
});

test('the Toolbox work screen stays hidden until a tool is picked', () => {
  const { dom, window } = makeApp({ css: ['web/css/toolbox.css'] });
  const d = window.document;
  const work = d.getElementById('toolboxWork');
  assert.ok(work.classList.contains('hidden'));
  assert.equal(window.getComputedStyle(work).display, 'none', '#toolboxWork.hidden must collapse the panel');
  work.classList.remove('hidden');
  assert.notEqual(window.getComputedStyle(work).display, 'none', 'removing the class shows it again');
  dom.window.close();
});

test('removed launcher shortcuts stay hidden even though .app-icon is display:flex', () => {
  const { dom, window } = makeApp({ css: ['web/css/app.css'] });
  const d = window.document;
  const icon = d.querySelector('.app-grid > .app-icon[data-open]');
  assert.ok(icon);
  icon.hidden = true;
  assert.equal(window.getComputedStyle(icon).display, 'none', 'the hidden attribute wins over .app-icon{display:flex}');
  dom.window.close();
});
