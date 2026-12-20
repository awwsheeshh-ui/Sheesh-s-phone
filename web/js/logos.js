/*
 * The one place an app logo is defined.
 *
 * Every surface that shows an app — the launcher grid, Shytstore listings, the
 * update card, an app's own header, the About screen — asks this file instead of
 * pointing at its own copy. That is why a store listing and the icon on the home
 * grid can never disagree again: there is only one answer per app.
 *
 * Adding a logo:
 *   1. drop the file in web/assets/logos/
 *   2. add one entry to LOGOS below
 *   3. use data-logo="<id>" in markup, or SheeshLogos.img()/art() from script
 * Nothing else in the repository may hardcode a logo path (tests/logo-registry.test.js).
 */
(function (root) {
  'use strict';
  if (root.SheeshLogos) return;

  var BASE = 'assets/logos/';

  /* id -> { name, file, ink }. `ink` is the colour the app already uses, so a
     listing can tint a border or a chip without guessing. */
  var LOGOS = {
    'sheesh-phone': { name: "Sheesh's Phone", file: 'sheesh-phone.png' },
    goals: { name: 'Goals', file: 'goals.png', ink: '#e0332b' },
    'syllabus-tracker': { name: 'Syllabus Tracker', file: 'syllabus-tracker.png' },
    neetmare: { name: 'NEETMARE', file: 'neetmare.png' },
    'music-v2': { name: 'Music Pro', file: 'music-v2.png' },
    'video-pro': { name: 'Video Pro', file: 'video-pro.svg' },
    notes: { name: 'Notes', file: 'notes.svg' },
    'notes-pro': { name: 'Notes Pro', file: 'notes-pro.svg' },
    toolbox: { name: 'Toolbox', file: 'toolbox.svg' },
    'manifest-it': { name: 'Manifest It', file: 'manifest-it.svg' },
    'lyf-pro': { name: "Sheesh's Lyf Pro", file: 'lyf-pro.png' },
    griply: { name: 'Griply', file: 'griply.png' },
    're-focus': { name: 'Re-Focus', file: 're-focus.png' }
  };

  /* Routes used inside the phone map onto the same logo ids, so callers can pass
     either an app route ("records") or a store id ("syllabus-tracker"). */
  var ROUTES = {
    records: 'syllabus-tracker',
    refocus: 're-focus',
    nightmare: 'neetmare',
    musicV2: 'music-v2',
    musicPro: 'music-v2',
    videoPro: 'video-pro',
    manifestIt: 'manifest-it',
    sheeshLyfPro: 'lyf-pro',
    shytlyf: 'lyf-pro',
    notes: 'notes',
    notesPro: 'notes-pro',
    toolbox: 'toolbox',
    goals: 'goals',
    griply: 'griply',
    about: 'sheesh-phone',
    'sheesh-phone': 'sheesh-phone'
  };

  function id(value) {
    var key = String(value == null ? '' : value).replace(/^remote:/, '');
    if (!key) return '';
    if (LOGOS[key]) return key;
    var route = ROUTES[key];
    return route && LOGOS[route] ? route : '';
  }

  function src(value) {
    var key = id(value);
    return key ? BASE + LOGOS[key].file : '';
  }

  function name(value) {
    var key = id(value);
    return key ? LOGOS[key].name : '';
  }

  function has(value) { return !!src(value); }

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* <img> for a logo. Sizes are CSS pixels; omit them to let the tile decide. */
  function img(value, opts) {
    opts = opts || {};
    var path = src(value);
    if (!path) return '';
    var attrs = ' src="' + esc(path) + '" alt="' + esc(opts.alt == null ? name(value) : opts.alt) + '"';
    if (opts.size) attrs += ' width="' + Number(opts.size) + '" height="' + Number(opts.size) + '"';
    attrs += ' decoding="async" loading="' + esc(opts.loading || 'lazy') + '"';
    attrs += ' class="app-logo' + (opts.cls ? ' ' + esc(opts.cls) : '') + '"';
    return '<img' + attrs + '>';
  }

  /* The full launcher tile art, so the grid and the store show the same picture. */
  function art(value, opts) {
    opts = opts || {};
    var path = src(value);
    if (!path) return '';
    return '<span class="app-art' + (opts.cls ? ' ' + esc(opts.cls) : '') + '">' +
      img(value, { alt: '', cls: 'app-logo-art' }) + '</span>';
  }

  /* Fill every empty [data-logo] element in a document. Markup stays readable:
     <span class="app-art" data-logo="goals"></span> */
  function fill(scope) {
    var doc = root.document;
    if (!doc) return;
    var host = scope || doc;
    var nodes = host.querySelectorAll ? host.querySelectorAll('[data-logo]') : [];
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (el.getAttribute('data-logo-filled') === '1') continue;
      var html = img(el.getAttribute('data-logo'), { alt: '' });
      if (!html) continue;
      el.innerHTML = html;
      el.setAttribute('data-logo-filled', '1');
    }
  }

  var api = { BASE: BASE, LOGOS: LOGOS, ROUTES: ROUTES, id: id, src: src, name: name, has: has, img: img, art: art, fill: fill };
  root.SheeshLogos = api;

  var doc = root.document;
  if (doc) {
    if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', function () { fill(); });
    else fill();
  }
})(typeof window !== 'undefined' ? window : globalThis);
