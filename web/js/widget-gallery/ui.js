/*
 * Widget Gallery V2 — app UI.
 *   Discover (featured · recent · favourites · every category) · Search · Category browsing ·
 *   My widgets · Saved designs · Favourites · and the live Widget Editor.
 *
 * The UI never renders widgets itself: every preview is `WG.mount()` of the real renderer, inside a
 * stage that has the true aspect ratio of the widget size, so previews are never cropped.
 * The editor is generated from the registry's per-widget tab schema (registry.TABS / optsFor).
 */
(function (root) {
  'use strict';
  const WG = root.WidgetGallery;
  const { engine, registry, store, data } = WG;
  const esc = WG.render.esc;
  const doc = () => root.document;
  const TYPES = registry.TYPES;

  const state = { tab: 'discover', query: '', cat: '', studio: null, sheet: null };
  let view = null, mounts = [], toastTimer = 0, offStore = null, liveHandle = null;

  /* ------------------------------------------------------------ icons */
  const I = (p, extra) => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + p + (extra || '') + '</svg>';
  const ICON = {
    back: I('<path d="M15 5l-7 7 7 7"/>'),
    search: I('<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/>'),
    close: I('<path d="M6 6l12 12M18 6L6 18"/>'),
    todo: I('<path d="M5 7.5l1.6 1.6L9.5 6M5 14l1.6 1.6L9.5 12.5M12.5 8h7M12.5 14.5h7M5 20h.01M12.5 20h7"/>'),
    habit: I('<circle cx="12" cy="12" r="8.5"/><path d="m8.5 12.3 2.4 2.4 4.6-5"/>'),
    goal: I('<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1" fill="currentColor"/>'),
    syllabus: I('<path d="M4.5 5.5c2.7-.8 5.3-.5 7.5 1v13c-2.2-1.5-4.8-1.8-7.5-1zM19.5 5.5c-2.7-.8-5.3-.5-7.5 1v13c2.2-1.5 4.8-1.8 7.5-1z"/>'),
    countdown: I('<rect x="4" y="5.5" width="16" height="14.5" rx="3"/><path d="M8 3.5v4M16 3.5v4M4 10.5h16"/>'),
    analog: I('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>'),
    digital: I('<rect x="3.5" y="7" width="17" height="10" rx="2.5"/><path d="M9 10.5v3M15 10.5v3M12 10.8h.01M12 13.2h.01"/>'),
    quote: I('<path d="M9.5 8.5C7 9 5.5 11 5.5 13.5V16h4v-4h-2.4M18.5 8.5C16 9 14.5 11 14.5 13.5V16h4v-4h-2.4"/>'),
    timeprogress: I('<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5A8.5 8.5 0 0 1 20.5 12H12z" fill="currentColor" opacity=".35"/>'),
    plus: I('<path d="M12 5v14M5 12h14"/>'),
    home: I('<path d="M4 11l8-6.5 8 6.5M6.5 9.5V19h11V9.5"/>'),
    android: I('<rect x="6" y="3.5" width="12" height="17" rx="2.5"/><path d="M10.5 17.5h3"/>'),
    trash: I('<path d="M5 7h14M9.5 7V4.5h5V7M7 7l.8 12.5h8.4L17 7"/>'),
    copy: I('<rect x="8.5" y="8.5" width="11" height="11" rx="2.5"/><path d="M15.5 8.5V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7.5a2 2 0 0 0 2 2h2.5"/>'),
    edit: I('<path d="m4.5 16.5-.8 3.8 3.8-.8L19 8 16 5z"/>'),
    reset: I('<path d="M4.5 12a7.5 7.5 0 1 0 2.4-5.5L4.5 9M4.5 4.5V9H9"/>'),
    save: I('<path d="M5 4.5h11l3 3V19a1 1 0 0 1-1 1H5.5a1 1 0 0 1-1-1V5.5a1 1 0 0 1 .5-1z"/><path d="M8 4.5v5h7v-5M8 20v-6h8v6"/>'),
    check: I('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
    star: I('<path d="M12 3l2.4 5.2 5.6.7-4.1 3.9 1 5.6L12 15.6 7.1 18.4l1-5.6L4 8.9l5.6-.7z"/>'),
    chevron: I('<path d="M9 6l6 6-6 6"/>'),
    image: I('<rect x="4" y="5" width="16" height="14" rx="3"/><circle cx="9" cy="10" r="1.6"/><path d="m5 17 5-4.5 3.5 3L16 13l3 3"/>'),
    mine: I('<rect x="4" y="5" width="16" height="12" rx="3"/><path d="M8 21h8M12 17v4"/>')
  };
  const heart = on => '<svg viewBox="0 0 24 24" width="100%" height="100%" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-7.5-10A4.4 4.4 0 0 1 12 7.7a4.4 4.4 0 0 1 7.5 2.8c0 5.4-7.5 10-7.5 10z" fill="' + (on ? 'currentColor' : 'none') + '" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>';

  /* ------------------------------------------------------------ helpers */
  const cfgCache = new Map();
  const defaultCfg = id => { if (!cfgCache.has(id)) cfgCache.set(id, engine.create(id)); return cfgCache.get(id); };
  const hex6 = v => { let h = String(v || '#000000').replace('#', ''); if (h.length === 3 || h.length === 4) h = h.split('').map(c => c + c).join(''); return '#' + (h + '000000').slice(0, 6); };
  const aspect = size => registry.SIZES[size].previewAspect || registry.SIZES[size].aspect;
  function toast(msg, action) {
    if (!view) return;
    let t = view.querySelector('.wgx-toast'); if (!t) { t = doc().createElement('div'); t.className = 'wgx-toast'; t.setAttribute('role', 'status'); view.appendChild(t); }
    t.innerHTML = '<span>' + esc(msg) + '</span>' + (action ? '<button>' + esc(action.label) + '</button>' : '');
    t.classList.add('on'); if (action) t.querySelector('button').onclick = () => { t.classList.remove('on'); action.run(); };
    clearTimeout(toastTimer); toastTimer = root.setTimeout(() => t.classList.remove('on'), action ? 6500 : 3000);
  }
  function sheet(html, onClick) {
    closeSheet();
    const s = doc().createElement('div'); s.className = 'wgx-sheet'; s.innerHTML = '<div class="wgx-sheet-card" role="dialog" aria-modal="true">' + html + '</div>';
    s.addEventListener('click', e => { if (e.target === s) closeSheet(); else onClick && onClick(e, s); });
    view.appendChild(s); state.sheet = s; return s;
  }
  function closeSheet() { if (state.sheet) { state.sheet.remove(); state.sheet = null; return true; } return false; }
  function ask(title, body, ok, danger) {
    return new Promise(res => { sheet('<h3>' + esc(title) + '</h3><p>' + esc(body) + '</p><div class="wgx-sheet-actions"><button data-v="0">Cancel</button><button data-v="1" class="primary' + (danger === false ? '' : ' danger') + '">' + esc(ok) + '</button></div>', (e, s) => { const b = e.target.closest('[data-v]'); if (b) { closeSheet(); res(b.dataset.v === '1'); } }); });
  }
  function askText(title, value, ok) {
    return new Promise(res => { const s = sheet('<h3>' + esc(title) + '</h3><input class="wgx-input" maxlength="40" value="' + esc(value || '') + '"><div class="wgx-sheet-actions"><button data-v="0">Cancel</button><button data-v="1" class="primary">' + esc(ok) + '</button></div>', e => { const b = e.target.closest('[data-v]'); if (b) { const v = s.querySelector('input').value.trim(); closeSheet(); res(b.dataset.v === '1' ? v : null); } }); s.querySelector('input').focus(); });
  }
  const info = (title, body) => sheet('<h3>' + esc(title) + '</h3><p>' + esc(body) + '</p><div class="wgx-sheet-actions"><button data-v class="primary">OK</button></div>', e => { if (e.target.closest('[data-v]')) closeSheet(); });
  const unmountAll = () => { mounts.forEach(m => m.destroy()); mounts = []; liveHandle = null; };

  /* ------------------------------------------------------------ previews (properly fitted) */
  /**
   * A preview stage: the wallpaper panel sizes itself around a box that has the exact aspect
   * ratio of the widget, so the real renderer fills it completely — nothing is clipped or stretched.
   */
  function pv(kind, ref, size, extra) {
    return '<div class="wgx-pv" data-size="' + size + '" style="--ar:' + aspect(size) + ';--refw:' + registry.SIZES[size].refW + 'px"><div class="wgx-pv-in" data-' + kind + '="' + esc(ref) + '"' + (extra || '') + '></div></div>';
  }
  function mountPreviews() {
    view.querySelectorAll('[data-prev-design]').forEach(el => {
      const id = el.dataset.prevDesign, size = el.dataset.size; if (el.__m) return; el.__m = 1;
      mounts.push(WG.mount(el, { preview: true, interactive: false, get: () => ({ cfg: size ? engine.patch(defaultCfg(id), 'size', size) : defaultCfg(id), id: 'p-' + id }) }));
    });
    view.querySelectorAll('[data-prev-saved]').forEach(el => {
      const id = el.dataset.prevSaved; if (el.__m) return; el.__m = 1;
      mounts.push(WG.mount(el, { preview: true, interactive: false, get: () => { const s = store.designs.get(id); return s ? { cfg: s.cfg, id: 'ps-' + id } : null; } }));
    });
    view.querySelectorAll('[data-prev-inst]').forEach(el => {
      const id = el.dataset.prevInst; if (el.__m) return; el.__m = 1;
      mounts.push(WG.mount(el, { preview: true, interactive: false, get: () => { const i = store.instances.get(id); return i ? { cfg: i.cfg, id: i.id, createdAt: i.createdAt } : null; } }));
    });
  }
  const typeBadge = d => TYPES[d.type].label;
  function designCard(d, o) {
    o = o || {}; const fav = store.prefs.isFav(d.id), size = d.defaultSize;
    return '<article class="wgx-card" data-open-design="' + d.id + '" tabindex="0" role="button" aria-label="' + esc(d.name + ', ' + typeBadge(d)) + '" data-w="' + size + '"><div class="wgx-wall" data-type="' + d.type + '">' + pv('prev-design', d.id, size, ' data-size="' + size + '"') + '</div>' +
      '<div class="wgx-meta"><div class="wgx-meta-t"><b>' + esc(d.name) + '</b><span>' + typeBadge(d) + ' · ' + esc(d.tag) + '</span></div><button class="wgx-fav' + (fav ? ' on' : '') + '" data-fav="' + d.id + '" aria-label="' + (fav ? 'Remove from favourites' : 'Add to favourites') + '" aria-pressed="' + fav + '">' + heart(fav) + '</button></div></article>';
  }
  const savedCard = s => {
    const d = registry.getDesign(s.cfg.designId);
    return '<article class="wgx-card" data-open-saved="' + s.id + '" tabindex="0" role="button" data-w="' + s.cfg.size + '"><div class="wgx-wall" data-type="' + d.type + '">' + pv('prev-saved', s.id, s.cfg.size, ' data-size="' + s.cfg.size + '"') + '</div><div class="wgx-meta"><div class="wgx-meta-t"><b>' + esc(s.name) + '</b><span>' + typeBadge(d) + ' · ' + esc(d.name) + ' · ' + registry.SIZES[s.cfg.size].label + '</span></div><button class="wgx-fav' + (s.fav ? ' on' : '') + '" data-fav-saved="' + s.id + '" aria-label="Favourite" aria-pressed="' + !!s.fav + '">' + heart(s.fav) + '</button></div>' +
      '<div class="wgx-card-act"><button data-saved-act="dup" data-id="' + s.id + '">' + ICON.copy + 'Duplicate</button><button data-saved-act="del" data-id="' + s.id + '" class="danger">' + ICON.trash + 'Delete</button></div></article>';
  };
  const rail = (cards, cls) => '<div class="wgx-rail' + (cls ? ' ' + cls : '') + '">' + cards + '</div>';
  const section = (title, sub, body, more) => '<section class="wgx-sec"><div class="wgx-sec-h"><div><h3>' + title + '</h3>' + (sub ? '<p>' + esc(sub) + '</p>' : '') + '</div>' + (more || '') + '</div>' + body + '</section>';

  /* ------------------------------------------------------------ gallery screens */
  const TABS = [['discover', 'Discover'], ['mine', 'Widgets'], ['saved', 'Saved'], ['favs', 'Favourites']];
  function shell(inner, o) {
    o = o || {};
    return '<div class="wgx-main"><header class="wgx-head"><button class="back-btn" ' + (o.back || 'data-close') + ' aria-label="Back">' + ICON.back + '</button><div><p class="eyebrow">' + esc(o.eyebrow || 'WIDGET GALLERY') + '</p><h2>' + esc(o.title || 'Discover') + '</h2></div></header>' + inner + '</div>';
  }
  const searchBar = () => '<label class="wgx-search">' + ICON.search + '<input data-search type="search" placeholder="Search designs…" value="' + esc(state.query) + '" aria-label="Search widgets" enterkeyhint="search">' + (state.query ? '<button data-clear-search aria-label="Clear search">' + ICON.close + '</button>' : '') + '</label>';
  const tabBar = () => '<nav class="wgx-tabs-top" role="tablist">' + TABS.map(t => '<button role="tab" aria-selected="' + (state.tab === t[0]) + '" class="' + (state.tab === t[0] ? 'on' : '') + '" data-tab="' + t[0] + '">' + t[1] + '</button>').join('') + '</nav>';
  const chips = () => '<div class="wgx-chips" role="group" aria-label="Categories"><button class="' + (!state.cat ? 'on' : '') + '" data-cat="">All</button>' + registry.TYPE_IDS.map(t => '<button class="' + (state.cat === t ? 'on' : '') + '" data-cat="' + t + '">' + ICON[t] + TYPES[t].label + '</button>').join('') + '</div>';

  function drawDiscover() {
    const q = state.query.trim();
    let body = '';
    if (q || state.cat) {
      const list = registry.search(q, { type: state.cat });
      body = '<div class="wgx-count">' + list.length + (list.length === 1 ? ' design' : ' designs') + (q ? ' for “' + esc(q) + '”' : '') + (state.cat ? ' in ' + TYPES[state.cat].label : '') + '</div>' +
        (list.length ? '<div class="wgx-grid">' + list.map(d => designCard(d)).join('') + '</div>' : '<div class="wgx-none"><b>Nothing matches</b><span>Try another word, or clear the search.</span><button data-clear-search>Clear search</button></div>');
    } else {
      const feat = registry.DESIGNS.filter(d => d.featured), recents = store.prefs.recents().map(registry.getDesign).filter(Boolean).slice(0, 8), favs = store.prefs.favs().map(registry.getDesign).filter(Boolean);
      body = section('Featured', 'Hand-picked starting points', rail(feat.map(d => designCard(d)).join(''))) +
        (recents.length ? section('Recently viewed', '', rail(recents.map(d => designCard(d)).join(''))) : '') +
        (favs.length ? section('Your favourites', '', rail(favs.map(d => designCard(d)).join('')), '<button class="wgx-all" data-go="favs">All ' + favs.length + ICON.chevron + '</button>') : '') +
        registry.TYPE_IDS.map(t => { const ds = registry.designsOf(t); return section('<span class="wgx-sec-i">' + ICON[t] + '</span>' + TYPES[t].label, TYPES[t].blurb, rail(ds.map(d => designCard(d)).join('')), '<button class="wgx-all" data-cat="' + t + '">All ' + ds.length + ICON.chevron + '</button>'); }).join('');
    }
    return shell(searchBar() + tabBar() + chips() + '<div class="wgx-scroll">' + body + '</div>');
  }
  const destBadge = i => '<span class="wgx-badge ' + i.dest + '">' + (i.dest === 'android' ? ICON.android + 'Android' : ICON.home + 'Home') + '</span>';
  function drawMine() {
    const list = store.instances.list(), android = WG.android.available();
    const body = list.length ? list.map(i => {
      const d = registry.getDesign(i.cfg.designId);
      return '<article class="wgx-inst"><div class="wgx-wall" data-type="' + d.type + '">' + pv('prev-inst', i.id, i.cfg.size, ' data-size="' + i.cfg.size + '"') + '</div><div class="wgx-inst-b"><div><b>' + esc(i.name || d.name) + '</b><span>' + typeBadge(d) + ' · ' + registry.SIZES[i.cfg.size].label + '</span>' + destBadge(i) + '</div>' +
        '<div class="wgx-inst-act"><button data-inst="edit" data-id="' + i.id + '" class="primary">' + ICON.edit + 'Edit</button><button data-inst="dup" data-id="' + i.id + '">' + ICON.copy + 'Duplicate</button>' + (i.dest === 'home' && android ? '<button data-inst="toandroid" data-id="' + i.id + '">' + ICON.android + 'To Android</button>' : '') + (i.dest === 'android' && android ? '<button data-inst="repin" data-id="' + i.id + '">' + ICON.android + 'Place again</button>' : '') + '<button data-inst="remove" data-id="' + i.id + '" class="danger">' + ICON.trash + 'Remove</button></div></div></article>';
    }).join('') : '<div class="wgx-none"><b>No widgets yet</b><span>Pick a design in Discover, customise it and add it to your home screen.</span><button data-go="discover">Browse designs</button></div>';
    return shell(tabBar() + '<div class="wgx-scroll"><div class="wgx-list">' + body + '</div></div>', { title: 'My widgets' });
  }
  function drawSaved() {
    const list = store.designs.list();
    return shell(tabBar() + '<div class="wgx-scroll">' + (list.length ? '<div class="wgx-grid">' + list.map(savedCard).join('') + '</div>' : '<div class="wgx-none"><b>No saved designs</b><span>Use “Save design” in the editor to keep a look and reuse it for any number of widgets.</span><button data-go="discover">Browse designs</button></div>') + '</div>', { title: 'Saved designs' });
  }
  function drawFavs() {
    const ds = store.prefs.favs().map(registry.getDesign).filter(Boolean), ss = store.designs.list().filter(s => s.fav);
    return shell(tabBar() + '<div class="wgx-scroll">' + (ds.length || ss.length ? '<div class="wgx-grid">' + ds.map(d => designCard(d)).join('') + ss.map(savedCard).join('') + '</div>' : '<div class="wgx-none"><b>No favourites yet</b><span>Tap the heart on any design to keep it here.</span><button data-go="discover">Browse designs</button></div>') + '</div>', { title: 'Favourites' });
  }
  function drawMain() {
    unmountAll();
    view.innerHTML = state.tab === 'mine' ? drawMine() : state.tab === 'saved' ? drawSaved() : state.tab === 'favs' ? drawFavs() : drawDiscover();
    mountPreviews();
  }

  /* ------------------------------------------------------------ editor controls */
  const field = (label, inner, cls) => '<div class="wgx-f' + (cls ? ' ' + cls : '') + '"><span class="wgx-fl">' + esc(label) + '</span>' + inner + '</div>';
  const getPath = (cfg, path) => path.startsWith('style.') ? cfg.style[path.slice(6)] : cfg.opts[path.slice(5)];
  const rangeCtl = (cfg, label, path, min, max, step, unit, inv) => {
    const raw = getPath(cfg, path), v = inv ? 100 - raw : raw, shown = Math.round(v * 10) / 10;
    return '<label class="wgx-rng"><span>' + esc(label) + '</span><output>' + shown + (unit || '') + '</output><input type="range" data-path="' + path + '"' + (inv ? ' data-inv="1"' : '') + ' data-unit="' + esc(unit || '') + '" min="' + min + '" max="' + max + '" step="' + (step || 1) + '" value="' + v + '" style="--p:' + ((v - min) / (max - min) * 100).toFixed(1) + '%"></label>';
  };
  const toggleCtl = (label, path, on) => '<label class="wgx-sw"><span>' + esc(label) + '</span><input type="checkbox" data-path="' + path + '"' + (on ? ' checked' : '') + '><i></i></label>';
  const selectCtl = (label, path, choices, val) => '<label class="wgx-sel"><span>' + esc(label) + '</span><select data-path="' + path + '">' + choices.map(c => '<option value="' + esc(c[0]) + '"' + (c[0] === val ? ' selected' : '') + '>' + esc(c[1]) + '</option>').join('') + '</select></label>';
  const segCtl = (path, choices, val) => '<div class="wgx-seg" role="group">' + choices.map(c => '<button data-set="' + path + '" data-val="' + esc(c[0]) + '" class="' + (c[0] === val ? 'on' : '') + '" aria-pressed="' + (c[0] === val) + '">' + esc(c[1]) + '</button>').join('') + '</div>';
  function colorCtl(cfg, label, path, auto) {
    const v = getPath(cfg, path), shown = v || (path === 'style.headerText' ? engine.headerText(cfg.style) : path === 'style.iconColor' ? engine.iconColor(cfg.style) : path === 'style.progress' ? engine.progressColor(cfg.style) : cfg.style.text);
    return '<div class="wgx-col"><label class="wgx-colour"><input type="color" data-path="' + path + '" value="' + hex6(shown) + '" aria-label="' + esc(label) + '"><i style="background:' + esc(shown) + '"></i><span>' + esc(label) + '</span><code>' + esc(hex6(shown)) + '</code></label>' + (auto && v ? '<button class="wgx-auto" data-auto="' + path + '">Auto</button>' : '') + '</div>';
  }
  const PICK = {
    habitPicker: () => data.adapters.habit.list().map(x => [x.id, x.title]), goalPicker: () => data.adapters.goal.list().map(x => [x.id, x.title]),
    subjectPicker: () => [['biology', 'Biology'], ['physics', 'Physics'], ['chemistry', 'Chemistry']], periodPicker: () => [['day', 'Day'], ['week', 'Week'], ['month', 'Month'], ['year', 'Year']]
  };
  function optCtl(cfg, x) {
    const path = 'opts.' + x.k, v = cfg.opts[x.k];
    switch (x.t) {
      case 'toggle': return toggleCtl(x.label, path, v);
      case 'select': return selectCtl(x.label, path, x.choices, v);
      case 'text': return '<label class="wgx-txt"><span>' + esc(x.label) + '</span><input type="text" data-path="' + path + '" maxlength="' + (x.max || 40) + '" value="' + esc(v) + '"></label>';
      case 'range': return rangeCtl(cfg, x.label, path, x.min, x.max, x.step, x.unit);
      case 'color': return colorCtl(cfg, x.label, path, true).replace('data-auto="' + path + '"', 'data-auto="' + path + '"');
      case 'todoList': return selectCtl(x.label, path, [['all', 'All lists']].concat((data.adapters.todo.lists() || []).map(l => [l.id, l.name])), v);
      case 'habitPicker': case 'goalPicker': case 'subjectPicker': case 'periodPicker': {
        const items = PICK[x.t](); if (!items.length) return field(x.label, '<p class="wgx-hint">Nothing to pick yet — it will appear here once it exists in the app.</p>');
        return field(x.label, '<div class="wgx-pick">' + items.map(it => '<button data-pick="' + path + '" data-val="' + esc(it[0]) + '" class="' + (v.includes(it[0]) ? 'on' : '') + '" aria-pressed="' + v.includes(it[0]) + '">' + esc(it[1]) + '</button>').join('') + '</div>');
      }
      case 'countdowns': return field(x.label, '<div class="wgx-edit">' + v.map((cd, i) => '<div class="wgx-edit-row" data-cd="' + i + '"><input type="text" maxlength="40" value="' + esc(cd.title) + '" data-cd-f="title" placeholder="Event name" aria-label="Event name"><input type="datetime-local" value="' + esc(cd.date.length === 10 ? cd.date + 'T00:00' : cd.date) + '" data-cd-f="date" aria-label="Date and time">' + (v.length > 1 ? '<button data-cd-del="' + i + '" aria-label="Remove countdown">' + ICON.trash + '</button>' : '') + '</div>').join('') + (v.length < 8 ? '<button class="wgx-add" data-cd-add>' + ICON.plus + 'Add countdown</button>' : '') + '</div>');
      case 'quotes': return field(x.label, '<div class="wgx-edit">' + v.map((q, i) => '<div class="wgx-edit-row q" data-q="' + i + '"><textarea maxlength="280" rows="2" data-q-f="text" placeholder="Quote" aria-label="Quote">' + esc(q.text) + '</textarea><input type="text" maxlength="60" value="' + esc(q.author) + '" data-q-f="author" placeholder="Author" aria-label="Author"><div class="wgx-edit-act"><button data-q-fav="' + i + '" class="' + (q.fav ? 'on' : '') + '" aria-label="Favourite" aria-pressed="' + q.fav + '">' + heart(q.fav) + '</button>' + (v.length > 1 ? '<button data-q-del="' + i + '" aria-label="Remove quote">' + ICON.trash + '</button>' : '') + '</div></div>').join('') + (v.length < 60 ? '<button class="wgx-add" data-q-add>' + ICON.plus + 'Add quote</button>' : '') + '</div>');
    }
    return '';
  }
  const BLOCKS = {
    typography(cfg) {
      const s = cfg.style;
      return '<div class="wgx-card-p"><h4>Typography</h4>' + field('Typeface', '<div class="wgx-fonts">' + Object.keys(registry.FONTS).map(k => '<button data-set="style.font" data-val="' + k + '" class="' + (s.font === k ? 'on' : '') + '" style="font-family:' + registry.FONTS[k].css.replace(/"/g, '&quot;') + '" aria-pressed="' + (s.font === k) + '">Aa<small>' + registry.FONTS[k].label + '</small></button>').join('') + '</div>') +
        rangeCtl(cfg, 'Text size', 'style.fontSize', 70, 140, 5, '%') + rangeCtl(cfg, 'Weight', 'style.fontWeight', 300, 900, 100, '') +
        field('Alignment', segCtl('style.align', [['left', 'Left'], ['center', 'Centre'], ['right', 'Right']], s.align)) + '</div>';
    },
    shape(cfg) { return '<div class="wgx-card-p"><h4>Shape</h4>' + rangeCtl(cfg, 'Corner radius', 'style.radius', 0, 32, 1, '') + rangeCtl(cfg, 'Border width', 'style.borderWidth', 0, 6, 1, 'px') + (cfg.style.borderWidth ? colorCtl(cfg, 'Border colour', 'style.borderColor') : '') + selectCtl('Shadow', 'style.shadow', [['none', 'None'], ['soft', 'Soft'], ['medium', 'Medium'], ['strong', 'Strong']], cfg.style.shadow) + '</div>'; },
    palettes(cfg) {
      return '<div class="wgx-card-p"><h4>Colour themes</h4><div class="wgx-pal">' + registry.PALETTES.map(p => { const on = p.primary === cfg.style.primary && p.bg === cfg.style.bg; return '<button data-palette="' + p.id + '" class="' + (on ? 'on' : '') + '" aria-label="' + esc(p.label) + ' theme" aria-pressed="' + on + '"><i style="background:linear-gradient(135deg,' + p.primary + ' 50%,' + p.bg + ' 50%)"></i><span>' + esc(p.label) + '</span></button>'; }).join('') + '</div></div>';
    },
    colours(cfg) {
      const fields = registry.COLOUR_FIELDS[cfg.type] || [], issues = engine.contrastIssues(cfg);
      return '<div class="wgx-card-p"><h4>Custom colours</h4><div class="wgx-colours">' + fields.map(f => colorCtl(cfg, f[1].replace(' (auto)', ''), 'style.' + f[0], /auto/.test(f[1]))).join('') + '</div>' +
        (issues.length ? issues.map((x, i) => '<div class="wgx-warn" role="alert"><span>' + esc(x.msg) + '</span><button data-fix="' + i + '">Fix</button></div>').join('') : '<p class="wgx-ok">' + ICON.check + 'Text contrast looks good</p>') + '</div>';
    },
    background(cfg) {
      const s = cfg.style;
      return '<div class="wgx-card-p"><h4>Background</h4>' + segCtl('style.bgMode', [['solid', 'Solid'], ['gradient', 'Gradient'], ['image', 'Image']], s.bgMode) +
        (s.bgMode !== 'image' ? colorCtl(cfg, s.bgMode === 'gradient' ? 'Gradient start' : 'Background colour', 'style.bg') : '') + (s.bgMode === 'gradient' ? colorCtl(cfg, 'Gradient end', 'style.bg2') + rangeCtl(cfg, 'Angle', 'style.gradAngle', 0, 360, 5, '°') : '') +
        (s.bgMode === 'image' ? '<label class="wgx-upload">' + ICON.image + '<span>' + (s.bgImage ? 'Change image' : 'Choose image') + '</span><input type="file" accept="image/*" data-bgfile></label>' + (s.bgImage ? rangeCtl(cfg, 'Darken image', 'style.imageDim', 0, 80, 5, '%') : '<p class="wgx-hint">Pick a photo to use behind the widget.</p>') : '') +
        rangeCtl(cfg, 'Transparency', 'style.bgOpacity', 0, 100, 5, '%', true) + '</div>';
    },
    spacing(cfg) { return '<div class="wgx-card-p"><h4>Spacing</h4>' + rangeCtl(cfg, 'Padding', 'style.padding', 0, 14, 0.5, '') + rangeCtl(cfg, 'Item spacing', 'style.spacing', 0, 10, 0.5, '') + '</div>'; },
    opacity(cfg) { return '<div class="wgx-card-p"><h4>Opacity</h4>' + rangeCtl(cfg, 'Widget opacity', 'style.opacity', 25, 100, 5, '%') + '</div>'; }
  };
  function panelHtml(cfg, tabId) {
    const tab = registry.tabsFor(cfg.type).find(t => t.id === tabId) || registry.tabsFor(cfg.type)[0];
    const opts = registry.optsFor(cfg.designId).filter(x => x.tab === tab.id);
    const toggles = opts.filter(x => x.t === 'toggle'), others = opts.filter(x => x.t !== 'toggle');
    const optsHtml = (others.length || toggles.length) ? '<div class="wgx-card-p"><h4>' + esc(tab.label) + ' options</h4>' + others.map(x => optCtl(cfg, x)).join('') + (toggles.length ? '<div class="wgx-sws">' + toggles.map(x => optCtl(cfg, x)).join('') + '</div>' : '') + '</div>' : '';
    const first = tab.id === 'layout' || tab.id === 'content' || tab.id === 'face' || tab.id === 'hands' || tab.id === 'dial' || tab.id === 'progress';
    return (first ? optsHtml : '') + tab.blocks.map(b => BLOCKS[b](cfg)).join('') + (first ? '' : optsHtml) +
      (tab.id === 'layout' || tab.id === 'face' ? '<p class="wgx-hint">Size: ' + registry.SIZES[cfg.size].label + ' · ' + registry.SIZES[cfg.size].android + ' cells. Each size has its own layout.</p>' : '');
  }

  /* ------------------------------------------------------------ editor */
  function studioHtml() {
    const st = state.studio, cfg = st.cfg, d = registry.getDesign(cfg.designId), edit = !!st.instanceId, android = WG.android.available();
    const sizes = registry.SIZE_IDS.filter(s => d.sizes.includes(s)), tabs = registry.tabsFor(cfg.type);
    if (!tabs.some(t => t.id === st.tab)) st.tab = tabs[0].id;
    const ds = registry.designsOf(cfg.type), fav = store.prefs.isFav(d.id);
    return '<div class="wgx-studio"><header class="wgx-head"><button class="back-btn" data-studio-back aria-label="Back">' + ICON.back + '</button><div class="wgx-head-t"><p class="eyebrow">' + (edit ? 'EDIT WIDGET' : 'CUSTOMISE') + ' · ' + esc(TYPES[cfg.type].label.toUpperCase()) + '</p><h2>' + esc(d.name) + '<i class="wgx-dirty" ' + (st.dirty ? '' : 'hidden') + ' title="Unsaved changes"></i></h2></div><button class="wgx-fav lg' + (fav ? ' on' : '') + '" data-fav="' + d.id + '" aria-label="Favourite" aria-pressed="' + fav + '">' + heart(fav) + '</button></header>' +
      '<section class="wgx-stage" aria-label="Live preview"><div class="wgx-live" data-size="' + cfg.size + '" style="--ar:' + aspect(cfg.size) + '"><div class="gw-host" data-live></div></div></section>' +
      '<div class="wgx-scroll studio-scroll"><div class="wgx-sizes" role="group" aria-label="Widget size">' + sizes.map(s => '<button data-size="' + s + '" class="' + (cfg.size === s ? 'on' : '') + '" aria-pressed="' + (cfg.size === s) + '">' + registry.SIZES[s].label + '<small>' + registry.SIZES[s].android + '</small></button>').join('') + '</div>' +
      '<div class="wgx-designs" role="listbox" aria-label="Designs">' + ds.map(x => '<button role="option" class="wgx-dz' + (x.id === cfg.designId ? ' on' : '') + '" data-design="' + x.id + '" aria-selected="' + (x.id === cfg.designId) + '"><div class="wgx-wall mini" data-type="' + x.type + '">' + pv('prev-design', x.id, x.defaultSize, ' data-size="' + x.defaultSize + '"') + '</div><b>' + esc(x.name) + '</b><span>' + esc(x.tag) + '</span></button>').join('') + '</div>' +
      '<nav class="wgx-tabs" role="tablist" aria-label="Customisation">' + tabs.map(t => '<button role="tab" aria-selected="' + (st.tab === t.id) + '" class="' + (st.tab === t.id ? 'on' : '') + '" data-stab="' + t.id + '">' + esc(t.label) + '</button>').join('') + '</nav>' +
      '<div class="wgx-panel" data-panel>' + panelHtml(cfg, st.tab) + '</div></div>' +
      '<footer class="wgx-actions"><div class="row"><button data-act="reset" class="ghost">' + ICON.reset + 'Reset</button><button data-act="save" class="ghost">' + ICON.save + (st.savedId ? 'Update design' : 'Save design') + '</button></div>' +
      '<div class="row main">' + (edit ? '<button data-act="update" class="primary">' + ICON.check + 'Update widget</button>' : '<button data-act="home" class="primary">' + ICON.home + 'Add to Home</button>') + (android ? '<button data-act="android" class="primary alt">' + ICON.android + (edit ? 'Add another to Android' : 'Add to Android') + '</button>' : '') + '</div></footer></div>';
  }
  function drawStudio() {
    unmountAll();
    view.innerHTML = studioHtml();
    const st = state.studio, el = view.querySelector('[data-live]');
    liveHandle = WG.mount(el, {
      preview: true, interactive: 'safe', onConfig: next => setCfg(next, true),
      onSettings: () => { const p = view.querySelector('[data-panel]'); p && p.scrollIntoView({ behavior: 'smooth', block: 'start' }); flashPanel(); },
      get: () => ({ cfg: state.studio.cfg, id: st.instanceId || 'live', createdAt: state.studio.createdAt })
    });
    mounts.push(liveHandle); mountPreviews();
  }
  function flashPanel() { const p = view.querySelector('[data-panel]'); if (p) { p.classList.remove('flash'); void p.offsetWidth; p.classList.add('flash'); } }
  const redrawPanel = () => { const p = view.querySelector('[data-panel]'); if (p) p.innerHTML = panelHtml(state.studio.cfg, state.studio.tab); };
  function bump() { const l = view.querySelector('.wgx-live'); if (l) { l.classList.remove('swap'); void l.offsetWidth; l.classList.add('swap'); } }
  /** Apply a configuration change: the live preview updates immediately, no save and no page reload. */
  function setCfg(cfg, panel, anim) {
    const st = state.studio; st.cfg = cfg; st.dirty = true; st.confirmed = false;
    const live = view.querySelector('.wgx-live'); if (live) { live.dataset.size = cfg.size; live.style.setProperty('--ar', aspect(cfg.size)); }
    const dot = view.querySelector('.wgx-dirty'); if (dot) dot.hidden = false;
    liveHandle && liveHandle.draw();
    if (anim) bump();
    if (panel) redrawPanel();
  }
  function openStudio(init) {
    const d = registry.getDesign(init.cfg.designId); store.prefs.touchRecent(d.id);
    state.studio = Object.assign({ tab: registry.tabsFor(d.type)[0].id, dirty: false, createdAt: new Date().toISOString() }, init); drawStudio();
  }
  function closeStudio() { state.studio = null; unmountAll(); draw(); }
  function editInstance(id) { const i = store.instances.get(id); if (!i) return; WG.ui.open(); openStudio({ cfg: engine.clone(i.cfg), instanceId: id, createdAt: i.createdAt }); }

  /* ---- install flows */
  function choosePage() {
    const n = WG.home.pageCount();
    if (n <= 1) return Promise.resolve(0);
    return new Promise(res => { sheet('<h3>Which home-screen page?</h3><div class="wgx-pages">' + Array.from({ length: n }, (_, i) => '<button data-page="' + i + '"><b>' + (i + 1) + '</b><span>Page ' + (i + 1) + '</span></button>').join('') + '<button data-page="new"><b>+</b><span>New page</span></button></div>', e => { const b = e.target.closest('[data-page]'); if (!b) return; closeSheet(); res(b.dataset.page === 'new' ? n : +b.dataset.page); }); });
  }
  async function addToHome() {
    const st = state.studio, page = await choosePage();
    const L = root.ShytphoneHomeWidgets; if (page >= WG.home.pageCount() && L && L.addPage) L.addPage();
    const inst = WG.home.install(engine.clone(st.cfg), page);
    st.dirty = false; st.instanceId = inst.id; drawStudio();
    const at = WG.home.pageOf(inst.id);
    toast('Added to your home screen' + (at >= 0 ? ' · page ' + (at + 1) : ''), { label: 'Show', run: () => { closeStudio(); WG.ui.close(); L && L.goto && L.goto(Math.max(0, at)); } });
  }
  async function addToAndroid() {
    const st = state.studio;
    const inst = store.instances.add('android', engine.clone(st.cfg));
    const r = await WG.android.pin(inst.id);
    if (!r.ok) store.instances.remove(inst.id); else { st.dirty = false; if (!st.instanceId) st.instanceId = inst.id; }
    sheet('<h3>' + (r.ok ? 'Almost there' : 'Couldn’t add the widget') + '</h3><p>' + esc(r.message) + '</p><div class="wgx-sheet-actions"><button data-v class="primary">OK</button></div>', e => { if (e.target.closest('[data-v]')) { closeSheet(); if (r.ok) drawStudio(); } });
  }
  async function saveDesign() {
    const st = state.studio, d = registry.getDesign(st.cfg.designId);
    const existing = st.savedId && store.designs.get(st.savedId);
    const name = existing ? existing.name : await askText('Name this design', d.name, 'Save');
    if (name === null) return;
    const s = store.designs.save(st.cfg, name || d.name, existing ? existing.id : undefined);
    st.savedId = s.id; if (!st.instanceId) st.dirty = false;
    const btn = view.querySelector('[data-act=save]'); if (btn) btn.lastChild.textContent = 'Update design';
    toast(existing ? 'Design updated' : 'Design saved to Saved designs');
  }
  async function updateWidget() {
    const st = state.studio; const i = store.instances.update(st.instanceId, st.cfg);
    if (!i) { toast('That widget no longer exists'); return; }
    st.dirty = false; const dot = view.querySelector('.wgx-dirty'); if (dot) dot.hidden = true;
    toast(i.dest === 'android' ? 'Widget updated — your launcher widget refreshes shortly' : 'Widget updated on your home screen');
  }
  async function resetStudio() {
    const st = state.studio;
    if (st.dirty && !(await ask('Reset to defaults?', 'Your unsaved changes to this widget will be lost. The content you typed (titles, dates, quotes) is kept.', 'Reset'))) return;
    st.cfg = engine.reset(st.cfg); st.dirty = false; st.confirmed = false; drawStudio(); toast('Restored the design defaults');
  }

  /* ------------------------------------------------------------ events */
  function pathSet(path, raw, el) {
    const st = state.studio; let v = raw;
    if (el && el.type === 'range') v = Number(raw);
    if (el && el.dataset && el.dataset.inv) v = 100 - Number(raw);
    if (path === 'style.fontWeight') v = Number(raw);
    const rerender = path === 'style.bgMode' || path === 'style.borderWidth' || path.startsWith('style.') && ['bg', 'text', 'primary', 'headerText'].includes(path.slice(6)) && el && el.type === 'color';
    const next = engine.patch(st.cfg, path, v);
    setCfg(next, path === 'style.bgMode' || path === 'style.borderWidth' || (el && el.type === 'color' && false));
    if (el && el.type === 'color') { const sw = el.parentElement.querySelector('i'), code = el.parentElement.querySelector('code'); if (sw) sw.style.background = el.value; if (code) code.textContent = el.value; refreshContrast(); }
    return rerender;
  }
  /** Update the contrast notice without redrawing the colour pickers (keeps the open picker alive). */
  function refreshContrast() {
    const st = state.studio, box = view.querySelector('.wgx-colours'); if (!box) return;
    const card = box.parentElement; card.querySelectorAll('.wgx-warn,.wgx-ok').forEach(n => n.remove());
    const issues = engine.contrastIssues(st.cfg);
    card.insertAdjacentHTML('beforeend', issues.length ? issues.map((x, i) => '<div class="wgx-warn" role="alert"><span>' + esc(x.msg) + '</span><button data-fix="' + i + '">Fix</button></div>').join('') : '<p class="wgx-ok">' + ICON.check + 'Text contrast looks good</p>');
    box.querySelectorAll('[data-auto]').forEach(() => {});
  }
  const fileToDataUrl = file => new Promise((resolve, reject) => { const fr = new FileReader(); fr.onerror = reject; fr.onload = () => { const img = new Image(); img.onerror = reject; img.onload = () => { const k = Math.min(1, 720 / Math.max(img.width, img.height)), c = doc().createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); resolve(c.toDataURL('image/jpeg', .78)); }; img.src = fr.result; }; fr.readAsDataURL(file); });

  function onInput(e) {
    const el = e.target;
    if (el.matches('[data-search]')) { state.query = el.value; clearTimeout(onInput.t); onInput.t = root.setTimeout(() => { const pos = el.selectionStart; drawMain(); const i = view.querySelector('[data-search]'); if (i) { i.focus(); try { i.setSelectionRange(pos, pos); } catch (_) {} } }, 200); return; }
    if (!state.studio) return;
    if (el.dataset.path) {
      if (el.type === 'range') { const out = el.parentElement.querySelector('output'); const shown = Math.round(Number(el.value) * 10) / 10; if (out) out.textContent = shown + (el.dataset.unit || ''); el.style.setProperty('--p', ((el.value - el.min) / (el.max - el.min) * 100).toFixed(1) + '%'); pathSet(el.dataset.path, el.value, el); }
      else if (el.type === 'color' || el.type === 'text') pathSet(el.dataset.path, el.value, el);
    }
    const cd = el.closest('[data-cd]'), q = el.closest('[data-q]');
    if (cd && el.dataset.cdF) { const next = engine.clone(state.studio.cfg); next.opts.countdowns[+cd.dataset.cd][el.dataset.cdF] = el.value; setCfg(engine.normalize(next), false); }
    if (q && el.dataset.qF) { const next = engine.clone(state.studio.cfg); next.opts.quotes[+q.dataset.q][el.dataset.qF] = el.value; setCfg(engine.normalize(next), false); }
  }
  async function onChange(e) {
    const el = e.target; if (!state.studio) return;
    if (el.dataset.path && (el.tagName === 'SELECT' || el.type === 'checkbox')) { pathSet(el.dataset.path, el.type === 'checkbox' ? el.checked : el.value, el); return; }
    if (el.matches('[data-bgfile]') && el.files[0]) { try { const url = await fileToDataUrl(el.files[0]); const next = engine.clone(state.studio.cfg); next.style.bgImage = url; next.style.bgMode = 'image'; setCfg(engine.normalize(next), true); } catch (_) { toast('That image could not be read.'); } }
  }
  const toggleIn = (arr, v) => arr.includes(v) ? arr.filter(x => x !== v) : arr.concat(v);
  async function onClick(e) {
    const t = e.target, $ = s => t.closest(s);
    let b;
    if ($('[data-close]') && !state.studio) { root.SheeshCloseApp && root.SheeshCloseApp(); return; }
    if ((b = $('[data-fav]'))) { e.stopPropagation(); const on = store.prefs.toggleFav(b.dataset.fav); view.querySelectorAll('[data-fav="' + b.dataset.fav + '"]').forEach(x => { x.classList.toggle('on', on); x.setAttribute('aria-pressed', on); x.innerHTML = heart(on); }); if (!state.studio) { if (state.tab === 'favs' || state.tab === 'discover') { const sc = view.querySelector('.wgx-scroll'), y = sc ? sc.scrollTop : 0; drawMain(); const n = view.querySelector('.wgx-scroll'); if (n) n.scrollTop = y; } } toast(on ? 'Added to favourites' : 'Removed from favourites'); return; }
    if ((b = $('[data-fav-saved]'))) { e.stopPropagation(); store.designs.toggleFav(b.dataset.favSaved); drawMain(); return; }
    if ((b = $('[data-saved-act]'))) {
      e.stopPropagation(); const id = b.dataset.id;
      if (b.dataset.savedAct === 'dup') { store.designs.duplicate(id); toast('Design duplicated'); drawMain(); }
      else if (await ask('Delete this design?', 'Widgets already created from it keep working.', 'Delete')) { store.designs.remove(id); toast('Design deleted'); drawMain(); }
      return;
    }
    if (!state.studio) {
      if ((b = $('[data-tab]'))) { state.tab = b.dataset.tab; state.cat = ''; state.query = ''; drawMain(); return; }
      if ((b = $('[data-go]'))) { state.tab = b.dataset.go; drawMain(); return; }
      if ((b = $('[data-cat]'))) { state.tab = 'discover'; state.cat = b.dataset.cat; drawMain(); const sc = view.querySelector('.wgx-scroll'); if (sc) sc.scrollTop = 0; const on = view.querySelector('.wgx-chips .on'); on && on.scrollIntoView && on.scrollIntoView({ inline: 'center', block: 'nearest' }); return; }
      if ($('[data-clear-search]')) { state.query = ''; drawMain(); return; }
      if ((b = $('[data-open-design]'))) { openStudio({ cfg: engine.create(b.dataset.openDesign) }); return; }
      if ((b = $('[data-open-saved]'))) { const s = store.designs.get(b.dataset.openSaved); if (s) openStudio({ cfg: engine.clone(s.cfg), savedId: s.id }); return; }
      if ((b = $('[data-inst]'))) { instAction(b.dataset.inst, b.dataset.id); return; }
      return;
    }
    const st = state.studio;
    if ($('[data-studio-back]')) { WG.ui.back(); return; }
    if ((b = $('[data-size]')) && b.closest('.wgx-sizes')) { setCfg(engine.patch(st.cfg, 'size', b.dataset.size), false, true); view.querySelectorAll('.wgx-sizes button').forEach(x => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-pressed', on); }); redrawPanel(); return; }
    if ((b = $('[data-design]'))) { if (b.dataset.design === st.cfg.designId) return; st.coloursTouched = !!st.coloursTouched; setCfg(engine.switchDesign(st.cfg, b.dataset.design, st.coloursTouched), false, true); drawStudio(); return; }
    if ((b = $('[data-stab]'))) { st.tab = b.dataset.stab; view.querySelectorAll('.wgx-tabs button').forEach(x => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-selected', on); }); redrawPanel(); b.scrollIntoView && b.scrollIntoView({ inline: 'center', block: 'nearest' }); return; }
    if ((b = $('[data-palette]'))) { st.coloursTouched = true; setCfg(engine.applyPalette(st.cfg, b.dataset.palette), true, true); return; }
    if ((b = $('[data-set]'))) { const p = b.dataset.set, v = b.dataset.val; setCfg(engine.patch(st.cfg, p, p === 'style.fontWeight' ? Number(v) : v), true); return; }
    if ((b = $('[data-auto]'))) { setCfg(engine.patch(st.cfg, b.dataset.auto, ''), true); return; }
    if ((b = $('[data-fix]'))) { const issue = engine.contrastIssues(st.cfg)[+b.dataset.fix]; if (issue) { let next = st.cfg; Object.keys(issue.fix).forEach(k => { next = engine.patch(next, k, issue.fix[k]); }); setCfg(next, true); } return; }
    if ((b = $('[data-pick]'))) { const p = b.dataset.pick, cur = getPath(st.cfg, p); setCfg(engine.patch(st.cfg, p, toggleIn(cur, b.dataset.val)), true); return; }
    if ((b = $('[data-cd-add]'))) { const next = engine.clone(st.cfg); next.opts.countdowns.push(engine.defaultCountdown()); setCfg(engine.normalize(next), true); return; }
    if ((b = $('[data-cd-del]'))) { const next = engine.clone(st.cfg); next.opts.countdowns.splice(+b.dataset.cdDel, 1); setCfg(engine.normalize(next), true); return; }
    if ((b = $('[data-q-add]'))) { const next = engine.clone(st.cfg); next.opts.quotes.push({ id: engine.uid('q'), text: 'A new quote', author: '', fav: false }); setCfg(engine.normalize(next), true); return; }
    if ((b = $('[data-q-del]'))) { const next = engine.clone(st.cfg); next.opts.quotes.splice(+b.dataset.qDel, 1); setCfg(engine.normalize(next), true); return; }
    if ((b = $('[data-q-fav]'))) { const next = engine.clone(st.cfg), q = next.opts.quotes[+b.dataset.qFav]; q.fav = !q.fav; setCfg(engine.normalize(next), true); return; }
    if ((b = $('[data-act]'))) {
      const a = b.dataset.act;
      if (a === 'reset') resetStudio(); else if (a === 'save') saveDesign(); else if (a === 'home') addToHome(); else if (a === 'android') addToAndroid(); else if (a === 'update') updateWidget();
    }
  }
  async function instAction(act, id) {
    const i = store.instances.get(id); if (!i) return;
    if (act === 'edit') editInstance(id);
    else if (act === 'dup') { const c = store.instances.duplicate(id); if (c && c.dest === 'home') { const L = root.ShytphoneHomeWidgets; const el = WG.home.elementFor(c.id); L && L.place && el && L.place(el, Math.max(0, WG.home.pageOf(id))); } toast('Widget duplicated'); drawMain(); }
    else if (act === 'remove') { if (await ask('Remove this widget?', i.dest === 'home' ? 'It will be removed from your home screen. Your data in the source app is not touched.' : 'It stops updating. Remove the widget itself from the Android launcher by long-pressing it there. Your data is not touched.', 'Remove')) { store.instances.remove(id); toast('Widget removed'); drawMain(); } }
    else if (act === 'toandroid' || act === 'repin') { const copy = act === 'toandroid' ? store.instances.add('android', i.cfg) : i; const r = await WG.android.pin(copy.id); if (!r.ok && act === 'toandroid') store.instances.remove(copy.id); toast(r.message); drawMain(); }
  }

  /* ------------------------------------------------------------ lifecycle */
  function draw() { if (state.studio) drawStudio(); else drawMain(); }
  function ensureView() {
    view = doc().getElementById('widgetGalleryView');
    if (view && !view.__wgx) {
      view.__wgx = true;
      view.addEventListener('input', onInput); view.addEventListener('change', onChange); view.addEventListener('click', e => { onClick(e); });
      view.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.wgx-card')) { e.preventDefault(); e.target.click(); } });
    }
    return view;
  }
  WG.ui = {
    open() { if (!ensureView()) return; view.classList.remove('hidden'); if (!offStore) offStore = store.on(w => { if (view && !view.classList.contains('hidden') && !state.studio && (w === 'instances' || w === 'reload') && state.tab === 'mine') drawMain(); }); draw(); },
    close() { if (view) view.classList.add('hidden'); unmountAll(); closeSheet(); },
    editInstance,
    /** Hardware/gesture back: returns true when the gallery handled it. */
    back() {
      if (!view || view.classList.contains('hidden')) return false;
      if (closeSheet()) return true;
      if (state.studio) { if (state.studio.dirty && !state.studio.confirmed) { state.studio.confirmed = true; toast('Unsaved changes — go back again to discard them'); return true; } closeStudio(); return true; }
      if (state.query) { state.query = ''; drawMain(); return true; }
      if (state.cat) { state.cat = ''; drawMain(); return true; }
      if (state.tab !== 'discover') { state.tab = 'discover'; drawMain(); return true; }
      return false;
    },
    _state: state
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
