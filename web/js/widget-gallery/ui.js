/*
 * Widget Gallery — app UI: Discover, Categories, My Collection, My Designs,
 * Favourites, and the Customization Studio with live preview.
 * It talks to the registry/engine/store/renderer only through `WidgetGallery.*`.
 */
(function (root) {
  'use strict';
  const WG = root.WidgetGallery;
  const { engine, registry, store, data } = WG;
  const esc = WG.render.esc;
  const doc = () => root.document;
  const TYPES = registry.TYPES;

  const state = { tab: 'discover', query: '', kind: '', tag: '', cat: '', studio: null, sheet: null };
  let view = null, mounts = [], toastTimer = 0, offStore = null;

  /* ------------------------------------------------------------ icons */
  const I = (p, extra) => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + p + (extra || '') + '</svg>';
  const ICON = {
    discover: I('<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5z"/>'),
    categories: I('<rect x="3.5" y="3.5" width="7" height="7" rx="2"/><rect x="13.5" y="3.5" width="7" height="7" rx="2"/><rect x="3.5" y="13.5" width="7" height="7" rx="2"/><rect x="13.5" y="13.5" width="7" height="7" rx="2"/>'),
    collection: I('<rect x="4" y="5" width="16" height="12" rx="3"/><path d="M8 21h8M12 17v4"/>'),
    designs: I('<path d="M12 3l2.4 5.2 5.6.7-4.1 3.9 1 5.6L12 15.6 7.1 18.4l1-5.6L4 8.9l5.6-.7z"/>'),
    favourites: I('<path d="M12 20.5s-7.5-4.6-7.5-10A4.4 4.4 0 0 1 12 7.7a4.4 4.4 0 0 1 7.5 2.8c0 5.4-7.5 10-7.5 10z"/>'),
    search: I('<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/>'),
    back: I('<path d="M15 5l-7 7 7 7"/>'),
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
    save: I('<path d="M5 4.5h11l3 3V19a1 1 0 0 1-1 1H5.5a1 1 0 0 1-1-1V5.5a1 1 0 0 1 .5-1z"/><path d="M8 4.5v5h7v-5M8 20v-6h8v6"/>')
  };
  const heartSvg = on => '<svg viewBox="0 0 24 24" width="100%" height="100%"><path d="M12 20.5s-7.5-4.6-7.5-10A4.4 4.4 0 0 1 12 7.7a4.4 4.4 0 0 1 7.5 2.8c0 5.4-7.5 10-7.5 10z" fill="' + (on ? 'currentColor' : 'none') + '" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>';

  /* ------------------------------------------------------------ helpers */
  const designCfgCache = new Map();
  const defaultCfg = id => { if (!designCfgCache.has(id)) designCfgCache.set(id, engine.create(id)); return designCfgCache.get(id); };
  function toast(msg, action) {
    let t = view.querySelector('.wgx-toast'); if (!t) { t = doc().createElement('div'); t.className = 'wgx-toast'; view.appendChild(t); }
    t.innerHTML = '<span>' + esc(msg) + '</span>' + (action ? '<button>' + esc(action.label) + '</button>' : '');
    t.classList.add('on'); if (action) t.querySelector('button').onclick = () => { t.classList.remove('on'); action.run(); };
    clearTimeout(toastTimer); toastTimer = root.setTimeout(() => t.classList.remove('on'), action ? 6500 : 3200);
  }
  function sheet(html, onClick) {
    closeSheet();
    const s = doc().createElement('div'); s.className = 'wgx-sheet'; s.innerHTML = '<div class="wgx-sheet-card" role="dialog">' + html + '</div>';
    s.addEventListener('click', e => { if (e.target === s) closeSheet(); else onClick && onClick(e, s); });
    view.appendChild(s); state.sheet = s; return s;
  }
  function closeSheet() { if (state.sheet) { state.sheet.remove(); state.sheet = null; return true; } return false; }
  function ask(title, body, ok) { return new Promise(res => { sheet('<h3>' + esc(title) + '</h3><p>' + esc(body) + '</p><div class="wgx-sheet-actions"><button data-v="0">Cancel</button><button data-v="1" class="primary danger">' + esc(ok) + '</button></div>', (e, s) => { const b = e.target.closest('[data-v]'); if (b) { closeSheet(); res(b.dataset.v === '1'); } }); }); }
  function askText(title, value, ok) {
    return new Promise(res => { const s = sheet('<h3>' + esc(title) + '</h3><input class="wgx-input" maxlength="40" value="' + esc(value || '') + '"><div class="wgx-sheet-actions"><button data-v="0">Cancel</button><button data-v="1" class="primary">' + esc(ok) + '</button></div>', (e) => { const b = e.target.closest('[data-v]'); if (b) { const v = s.querySelector('input').value.trim(); closeSheet(); res(b.dataset.v === '1' ? v : null); } }); s.querySelector('input').focus(); }); }
  const typeBadge = d => TYPES[d.type].label;
  const unmountAll = () => { mounts.forEach(m => m.destroy()); mounts = []; };

  /* ------------------------------------------------------------ preview cards */
  function stage(kind, ref, size) { return '<div class="wgx-stage" data-size="' + size + '"><div class="wgx-prev" data-' + kind + '="' + esc(ref) + '"></div></div>'; }
  function designCard(d, opts) {
    opts = opts || {};
    return '<article class="wgx-card' + (opts.wide ? ' wide' : '') + '" data-open-design="' + d.id + '" tabindex="0" role="button" aria-label="' + esc(d.name) + ', ' + typeBadge(d) + '">' + stage('prev', d.id, d.defaultSize) +
      '<div class="wgx-card-meta"><div><b>' + esc(d.name) + '</b><span>' + esc(typeBadge(d)) + ' · ' + esc(d.tag) + '</span></div><button class="wgx-fav' + (store.prefs.isFav(d.id) ? ' on' : '') + '" data-fav="' + d.id + '" aria-label="Favourite">' + heartSvg(store.prefs.isFav(d.id)) + '</button></div></article>';
  }
  const savedCard = s => { const d = registry.getDesign(s.cfg.designId); return '<article class="wgx-card" data-open-saved="' + s.id + '" tabindex="0" role="button">' + stage('prevsaved', s.id, s.cfg.size) + '<div class="wgx-card-meta"><div><b>' + esc(s.name) + '</b><span>' + esc(typeBadge(d)) + ' · ' + esc(d.name) + '</span></div><button class="wgx-fav' + (s.fav ? ' on' : '') + '" data-fav-saved="' + s.id + '" aria-label="Favourite">' + heartSvg(s.fav) + '</button></div></article>'; };
  const grid = cards => '<div class="wgx-grid">' + cards + '</div>';
  const section = (title, sub, inner, more) => '<section class="wgx-sec"><div class="wgx-sec-head"><div><h3>' + esc(title) + '</h3>' + (sub ? '<p>' + esc(sub) + '</p>' : '') + '</div>' + (more || '') + '</div>' + inner + '</section>';
  const empty = (title, text, cta) => '<div class="wgx-empty"><div class="wgx-empty-art">' + ICON.designs + '</div><h3>' + esc(title) + '</h3><p>' + esc(text) + '</p>' + (cta ? '<button class="primary" data-go="' + cta[0] + '">' + esc(cta[1]) + '</button>' : '') + '</div>';

  /* ------------------------------------------------------------ main screens */
  function filters() {
    const kinds = [['', 'All'], ['connected', 'App-connected'], ['independent', 'Independent']];
    return '<div class="wgx-chips">' + kinds.map(k => '<button class="' + (state.kind === k[0] ? 'on' : '') + '" data-kind="' + k[0] + '">' + k[1] + '</button>').join('') + '<i></i>' + registry.TAGS.map(t => '<button class="' + (state.tag === t ? 'on' : '') + '" data-tag="' + t + '">' + t + '</button>').join('') + '</div>';
  }
  function searchResults() {
    const list = registry.search(state.query, { kind: state.kind, tag: state.tag, type: state.cat });
    return filters() + (list.length ? grid(list.map(d => designCard(d)).join('')) : empty('Nothing matches', 'Try another word, or clear the filters.'));
  }
  function discover() {
    const featured = registry.DESIGNS.filter(d => d.featured), recents = store.prefs.recents().map(registry.getDesign).filter(Boolean);
    let out = section('Featured designs', 'Hand-picked starting points', '<div class="wgx-rail">' + featured.map(d => designCard(d, { wide: true })).join('') + '</div>');
    if (recents.length) out += section('Recently viewed', '', '<div class="wgx-rail">' + recents.slice(0, 6).map(d => designCard(d)).join('') + '</div>');
    registry.TYPE_IDS.forEach(t => { const ds = registry.designsOf(t); out += section(TYPES[t].label, TYPES[t].blurb, '<div class="wgx-rail">' + ds.map(d => designCard(d)).join('') + '</div>', '<button class="wgx-link" data-cat="' + t + '">All ' + ds.length + '</button>'); });
    return out;
  }
  function categories() {
    if (state.cat) {
      const t = TYPES[state.cat], ds = registry.search('', { type: state.cat, tag: state.tag });
      return '<div class="wgx-cat-head"><span class="wgx-cat-ic ' + t.kind + '">' + ICON[t.id] + '</span><div><h3>' + esc(t.label) + '</h3><p>' + esc(t.blurb) + '</p>' + (t.kind === 'connected' ? '<small>Connected to ' + esc(t.appLabel) + ' — shows your real data</small>' : '<small>Independent widget</small>') + '</div></div>' +
        '<div class="wgx-chips"><button class="' + (!state.tag ? 'on' : '') + '" data-tag="">All styles</button>' + registry.TAGS.map(g => '<button class="' + (state.tag === g ? 'on' : '') + '" data-tag="' + g + '">' + g + '</button>').join('') + '</div>' + (ds.length ? grid(ds.map(d => designCard(d)).join('')) : empty('No designs in that style', 'Pick another style.'));
    }
    const tile = id => { const t = TYPES[id], ds = registry.designsOf(id); return '<article class="wgx-tile" data-cat="' + id + '" tabindex="0" role="button"><div class="wgx-tile-prev">' + stage('prev', ds[0].id, ds[0].defaultSize) + '</div><div class="wgx-tile-meta"><span class="wgx-cat-ic ' + t.kind + '">' + ICON[id] + '</span><div><b>' + esc(t.label) + '</b><small>' + ds.length + ' designs · ' + (t.kind === 'connected' ? 'App-connected' : 'Independent') + '</small></div></div></article>'; };
    return section('App-connected', 'Reads and updates the apps you already use', '<div class="wgx-tiles">' + registry.TYPE_IDS.filter(t => TYPES[t].kind === 'connected').map(tile).join('') + '</div>') +
      section('Independent', 'Stand-alone widgets', '<div class="wgx-tiles">' + registry.TYPE_IDS.filter(t => TYPES[t].kind === 'independent').map(tile).join('') + '</div>');
  }
  function bindingsLabel(i, binds) {
    if (i.dest === 'home') { const p = WG.home.pageOf(i.id); return 'Home screen' + (p >= 0 ? ' · page ' + (p + 1) : ''); }
    if (!WG.android.available()) return 'Android · needs the Android app';
    if (!binds) return 'Android widget';
    const placed = Object.values(binds).includes(i.id); return placed ? 'Android · placed on launcher' : 'Android · waiting to be placed';
  }
  function collection(binds) {
    const list = store.instances.list();
    if (!list.length) return empty('Nothing installed yet', 'Pick a design, customise it, then add it to your home screen or Android launcher.', ['discover', 'Browse designs']);
    const card = i => { const d = registry.getDesign(i.cfg.designId); return '<article class="wgx-inst" data-inst="' + i.id + '"><div class="wgx-inst-stage">' + stage('previnst', i.id, i.cfg.size) + '</div><div class="wgx-inst-info"><div><b>' + esc(i.name || d.name) + '</b><span>' + esc(typeBadge(d)) + ' · ' + registry.SIZES[i.cfg.size].label + '</span><em class="' + i.dest + '">' + (i.dest === 'home' ? ICON.home : ICON.android) + esc(bindingsLabel(i, binds)) + '</em></div><div class="wgx-inst-actions"><button data-inst-act="edit" aria-label="Edit">' + ICON.edit + '<span>Edit</span></button><button data-inst-act="dup" aria-label="Duplicate">' + ICON.copy + '<span>Duplicate</span></button>' + (i.dest === 'home' ? '<button data-inst-act="toandroid">' + ICON.android + '<span>To Android</span></button>' : '<button data-inst-act="repin">' + ICON.android + '<span>Place again</span></button>') + '<button data-inst-act="remove" class="danger" aria-label="Remove">' + ICON.trash + '<span>Remove</span></button></div></div></article>'; };
    const home = list.filter(i => i.dest === 'home'), and = list.filter(i => i.dest === 'android');
    return (home.length ? section('On Sheesh’s Phone', 'Long-press a widget on the home screen to move or resize it', '<div class="wgx-list">' + home.map(card).join('') + '</div>') : '') +
      (and.length ? section('On your Android launcher', WG.android.available() ? 'Long-press a widget on the launcher to resize or remove it' : 'Placement needs the Android app', '<div class="wgx-list">' + and.map(card).join('') + '</div>') : '') +
      '<p class="wgx-note">Removing a widget never deletes the tasks, habits, goals or syllabus data it shows.</p>';
  }
  function myDesigns() {
    const list = store.designs.list();
    return list.length ? grid(list.map(savedCard).join('')) : empty('No saved designs', 'Customise any design and press “Save design” to keep your version here.', ['discover', 'Find a design']);
  }
  function favourites() {
    const ds = store.prefs.favs().map(registry.getDesign).filter(Boolean), sv = store.designs.list().filter(s => s.fav);
    if (!ds.length && !sv.length) return empty('No favourites yet', 'Tap the heart on any design to keep it close.', ['discover', 'Browse designs']);
    return (ds.length ? section('Designs', '', grid(ds.map(d => designCard(d)).join(''))) : '') + (sv.length ? section('My designs', '', grid(sv.map(savedCard).join(''))) : '');
  }
  const TITLES = { discover: ['Discover', 'WIDGET GALLERY'], categories: ['Categories', 'WIDGET GALLERY'], collection: ['My Collection', 'INSTALLED'], designs: ['My Designs', 'SAVED'], favourites: ['Favourites', 'WIDGET GALLERY'] };
  const NAV = [['discover', 'Discover'], ['categories', 'Categories'], ['collection', 'Collection'], ['designs', 'My Designs'], ['favourites', 'Favourites']];

  async function drawMain() {
    unmountAll();
    const searching = !!state.query.trim();
    const [title, eyebrow] = state.cat && state.tab === 'categories' && !searching ? [TYPES[state.cat].label, 'CATEGORY'] : TITLES[state.tab];
    const canBack = (state.cat && state.tab === 'categories') && !searching;
    const binds = state.tab === 'collection' ? await WG.android.bindings() : null;
    if (state.studio) return;
    const body = searching ? searchResults() : { discover, categories, collection: () => collection(binds), designs: myDesigns, favourites }[state.tab]();
    view.innerHTML = '<div class="wgx">' +
      '<header class="wgx-head"><button class="back-btn" ' + (canBack ? 'data-cat-back' : 'data-close') + ' aria-label="Back">←</button><div><p class="eyebrow">' + eyebrow + '</p><h2>' + esc(title) + '</h2></div></header>' +
      '<label class="wgx-search">' + ICON.search + '<input type="search" placeholder="Search designs, e.g. “flip”, “ring”, “minimal”" value="' + esc(state.query) + '" data-search>' + (state.query ? '<button data-clear-search aria-label="Clear">×</button>' : '') + '</label>' +
      '<main class="wgx-body">' + body + '</main>' +
      '<nav class="wgx-nav" aria-label="Widget Gallery">' + NAV.map(n => '<button class="' + (state.tab === n[0] && !searching ? 'on' : '') + '" data-tab="' + n[0] + '">' + ICON[n[0]] + '<span>' + n[1] + '</span></button>').join('') + '</nav></div>';
    mountPreviews();
  }
  function mountPreviews() {
    view.querySelectorAll('[data-prev],[data-prevsaved],[data-previnst]').forEach(el => {
      let get;
      if (el.dataset.prev) { const id = el.dataset.prev; get = () => ({ cfg: defaultCfg(id), id: 'p-' + id }); }
      else if (el.dataset.prevsaved) { const id = el.dataset.prevsaved; get = () => { const s = store.designs.get(id); return s ? { cfg: s.cfg, id: 'ps-' + id } : null; }; }
      else { const id = el.dataset.previnst; get = () => { const i = store.instances.get(id); return i ? { cfg: i.cfg, id: 'pi-' + id, createdAt: i.createdAt } : null; }; }
      const prevOnly = !el.dataset.previnst;
      mounts.push(WG.mount(el, { preview: prevOnly, interactive: false, get }));
    });
  }

  /* ------------------------------------------------------------ studio */
  const STYLE_HIDE = { analog: ['radius', 'padding', 'spacing', 'align', 'borderWidth', 'borderColor'] };
  const hidden = (type, k) => (STYLE_HIDE[type] || []).includes(k);
  const ctl = {
    range: (label, path, v, min, max, o) => { o = o || {}; const shown = o.inv ? 100 - v : v; return '<label class="wgx-ctl"><span>' + esc(label) + '<output>' + shown + (o.unit || '') + '</output></span><input type="range" min="' + min + '" max="' + max + '" step="' + (o.step || 1) + '" value="' + v + '" data-path="' + path + '"' + (o.inv ? ' data-inv="1"' : '') + (o.unit ? ' data-unit="' + o.unit + '"' : '') + '></label>'; },
    color: (label, path, v) => '<label class="wgx-ctl row"><span>' + esc(label) + '</span><input type="color" value="' + (/^#[0-9a-f]{6}$/i.test(v) ? v : '#' + String(v).slice(1).replace(/^(.)(.)(.)$/, '$1$1$2$2$3$3')) + '" data-path="' + path + '"></label>',
    seg: (label, path, v, choices) => '<div class="wgx-ctl"><span>' + esc(label) + '</span><div class="wgx-seg">' + choices.map(c => '<button type="button" class="' + (String(c[0]) === String(v) ? 'on' : '') + '" data-seg="' + path + '" data-v="' + c[0] + '">' + esc(c[1]) + '</button>').join('') + '</div></div>',
    select: (label, path, v, choices) => '<label class="wgx-ctl row"><span>' + esc(label) + '</span><select data-path="' + path + '">' + choices.map(c => '<option value="' + esc(c[0]) + '"' + (String(c[0]) === String(v) ? ' selected' : '') + '>' + esc(c[1]) + '</option>').join('') + '</select></label>',
    toggle: (label, path, v) => '<label class="wgx-ctl row"><span>' + esc(label) + '</span><input type="checkbox" class="wgx-switch" data-path="' + path + '"' + (v ? ' checked' : '') + '></label>',
    text: (label, path, v, max) => '<label class="wgx-ctl"><span>' + esc(label) + '</span><input type="text" class="wgx-input" maxlength="' + (max || 40) + '" value="' + esc(v) + '" data-path="' + path + '"></label>',
    group: (title, inner) => inner ? '<fieldset class="wgx-group"><legend>' + esc(title) + '</legend>' + inner + '</fieldset>' : ''
  };
  const WEIGHTS = [[300, 'Light'], [400, 'Regular'], [500, 'Medium'], [600, 'Semibold'], [700, 'Bold'], [800, 'Extra'], [900, 'Black']];

  function optControl(x, cfg) {
    const p = 'opts.' + x.k, v = cfg.opts[x.k], t = cfg.type;
    switch (x.t) {
      case 'toggle': return ctl.toggle(x.label, p, v);
      case 'text': return ctl.text(x.label, p, v, x.max);
      case 'date': return '<label class="wgx-ctl"><span>' + esc(x.label) + '</span><input type="date" class="wgx-input" value="' + esc(String(v).slice(0, 10)) + '" data-path="' + p + '">' + (x.hint ? '<small>' + esc(x.hint) + '</small>' : '') + '</label>';
      case 'select': return ctl.select(x.label, p, v, x.choices);
      case 'todoList': return ctl.select(x.label, p, v, [['all', 'All lists']].concat(data.adapters.todo.lists().map(l => [l.id, l.name])));
      case 'habitPicker': return pickList(x.label, p, v, data.adapters.habit.list().map(h => [h.id, h.title]), 'No habits yet — add some in Shyt Lyf.');
      case 'goalPicker': return pickList(x.label, p, v, data.adapters.goal.list().map(g => [g.id, g.title]), 'No goals yet — create one in Goals.');
      case 'subjectPicker': return pickList(x.label, p, v, [['biology', 'Biology'], ['physics', 'Physics'], ['chemistry', 'Chemistry']], '', true);
      case 'periodPicker': return pickList(x.label, p, v, [['day', 'Day'], ['week', 'Week'], ['month', 'Month'], ['year', 'Year']], '', true);
      case 'countdowns': return '<div class="wgx-ctl"><span>' + esc(x.label) + '</span><div class="wgx-lines">' + v.map((c, i) => '<div class="wgx-line" data-cd="' + i + '"><input class="wgx-input" maxlength="40" placeholder="Title" value="' + esc(c.title) + '" data-cd-f="title"><input type="datetime-local" class="wgx-input" value="' + esc(String(c.date).slice(0, 16)) + '" data-cd-f="date">' + (v.length > 1 ? '<button type="button" data-cd-del="' + i + '" aria-label="Remove countdown">' + ICON.trash + '</button>' : '') + '</div>').join('') + '</div>' + (v.length < 8 ? '<button type="button" class="wgx-add" data-cd-add>' + ICON.plus + 'Add countdown</button>' : '') + '</div>';
      case 'quotes': return '<div class="wgx-ctl"><span>' + esc(x.label) + '</span><div class="wgx-lines">' + v.map((q, i) => '<div class="wgx-line q" data-q="' + i + '"><textarea class="wgx-input" maxlength="280" rows="2" placeholder="Quote" data-q-f="text">' + esc(q.text) + '</textarea><input class="wgx-input" maxlength="60" placeholder="Author" value="' + esc(q.author) + '" data-q-f="author"><div class="wgx-line-btns"><button type="button" class="wgx-fav' + (q.fav ? ' on' : '') + '" data-q-fav="' + i + '" aria-label="Favourite quote">' + heartSvg(q.fav) + '</button>' + (v.length > 1 ? '<button type="button" data-q-del="' + i + '" aria-label="Remove quote">' + ICON.trash + '</button>' : '') + '</div></div>').join('') + '</div>' + (v.length < 60 ? '<button type="button" class="wgx-add" data-q-add>' + ICON.plus + 'Add quote</button>' : '') + '</div>';
    }
    return '';
  }
  function pickList(label, path, sel, items, emptyMsg, required) {
    if (!items.length) return '<div class="wgx-ctl"><span>' + esc(label) + '</span><small>' + esc(emptyMsg) + '</small></div>';
    return '<div class="wgx-ctl"><span>' + esc(label) + '</span><div class="wgx-picks">' + items.map(it => '<button type="button" class="' + (sel.includes(it[0]) ? 'on' : '') + '" data-pick="' + path + '" data-v="' + esc(it[0]) + '"' + (required ? ' data-required="1"' : '') + '>' + esc(it[1]) + '</button>').join('') + '</div></div>';
  }
  function panelStyle(cfg) {
    const s = cfg.style, t = cfg.type, H = k => !hidden(t, k);
    const pal = '<div class="wgx-palettes">' + registry.PALETTES.map(p => '<button type="button" data-pal="' + p.id + '" aria-label="' + p.label + ' palette" title="' + p.label + '" style="background:linear-gradient(135deg,' + p.bg + ' 50%,' + p.accent + ' 50%)"></button>').join('') + '</div>';
    const bgModes = [['solid', 'Solid'], ['gradient', 'Gradient']].concat(t === 'analog' ? [] : [['image', 'Image']]);
    const bg = ctl.seg('Background', 'style.bgMode', s.bgMode, bgModes) + ctl.color(s.bgMode === 'gradient' ? 'From' : 'Colour', 'style.bg', s.bg) +
      (s.bgMode === 'gradient' ? ctl.color('To', 'style.bg2', s.bg2) + ctl.range('Angle', 'style.gradAngle', s.gradAngle, 0, 360, { unit: '°', step: 5 }) : '') +
      (s.bgMode === 'image' ? '<div class="wgx-ctl"><span>Image</span><div class="wgx-img-row"><label class="wgx-add">Choose photo<input type="file" accept="image/*" data-bgfile hidden></label>' + (s.bgImage ? '<button type="button" class="wgx-add" data-bgclear>Remove</button>' : '') + '</div></div>' + ctl.range('Image darkening', 'style.imageDim', s.imageDim, 0, 80, { unit: '%' }) : '') +
      ctl.range('Background transparency', 'style.bgOpacity', s.bgOpacity, 0, 100, { inv: true, unit: '%' });
    const colours = ctl.color('Text', 'style.text', s.text) + ctl.color('Accent', 'style.accent', s.accent) + ctl.color('Progress indicators', 'style.progress', s.progress || s.accent) + (H('borderColor') ? ctl.color('Border', 'style.borderColor', s.borderColor) : '');
    const type = ctl.select('Typeface', 'style.font', s.font, Object.keys(registry.FONTS).map(k => [k, registry.FONTS[k].label])) + ctl.range('Text size', 'style.fontSize', s.fontSize, 70, 150, { unit: '%' }) + ctl.select('Weight', 'style.fontWeight', s.fontWeight, WEIGHTS) + (H('align') ? ctl.seg('Alignment', 'style.align', s.align, [['left', 'Left'], ['center', 'Centre'], ['right', 'Right']]) : '');
    const shape = (H('padding') ? ctl.range('Padding', 'style.padding', s.padding, 0, 36, { unit: 'px' }) : '') + (H('spacing') ? ctl.range('Spacing', 'style.spacing', s.spacing, 0, 28, { unit: 'px' }) : '') + (H('radius') ? ctl.range('Corner radius', 'style.radius', s.radius, 0, 48, { unit: 'px' }) : '') + (H('borderWidth') ? ctl.range('Border', 'style.borderWidth', s.borderWidth, 0, 6, { unit: 'px' }) : '') + ctl.seg('Shadow', 'style.shadow', s.shadow, [['none', 'None'], ['soft', 'Soft'], ['medium', 'Medium'], ['strong', 'Strong']]);
    return ctl.group('Colour themes', pal) + ctl.group('Background', bg) + ctl.group('Colours', colours) + ctl.group('Typography', type) + ctl.group('Shape & spacing', shape);
  }
  function panelLayout(cfg) {
    const d = registry.getDesign(cfg.designId), all = registry.optsFor(d.id);
    const size = ctl.seg('Widget size', 'size', cfg.size, d.sizes.map(s => [s, registry.SIZES[s].label])) + '<small class="wgx-hint">Home screen: ' + registry.SIZES[cfg.size].cols + ' column' + (registry.SIZES[cfg.size].cols > 1 ? 's' : '') + ' wide · Android launcher: ' + registry.SIZES[cfg.size].android + ' cells (resizable there)</small>';
    const vis = all.filter(x => x.vis).map(x => optControl(x, cfg)).join('');
    const other = all.filter(x => !x.vis && x.group === 'Layout').map(x => optControl(x, cfg)).join('');
    return ctl.group('Size', size) + ctl.group('Layout options', other) + ctl.group('Show or hide', vis);
  }
  function panelContent(cfg) {
    const t = TYPES[cfg.type], all = registry.optsFor(cfg.designId).filter(x => x.group === 'Content');
    const note = t.kind === 'connected' ? '<p class="wgx-conn">' + ICON[t.id] + '<span>Connected to <b>' + esc(t.appLabel) + '</b>. This widget reads your real data live and never keeps its own copy — removing it deletes nothing.</span></p>' : '';
    return note + (all.length ? ctl.group('Content', all.map(x => optControl(x, cfg)).join('')) : '<p class="wgx-hint">This design has no content settings.</p>');
  }
  function panelAdvanced(cfg) {
    const all = registry.optsFor(cfg.designId).filter(x => x.group === 'Advanced');
    return ctl.group('Advanced', ctl.range('Widget opacity', 'style.opacity', cfg.style.opacity, 25, 100, { unit: '%' }) + all.map(x => optControl(x, cfg)).join('')) + '<p class="wgx-hint">Background image and custom backgrounds are under Style → Background.</p>';
  }
  const PANELS = { style: panelStyle, layout: panelLayout, content: panelContent, advanced: panelAdvanced };

  function studioHtml() {
    const st = state.studio, d = registry.getDesign(st.cfg.designId), siblings = registry.designsOf(d.type);
    const edit = !!st.instanceId, canAndroid = true;
    return '<div class="wgx studio">' +
      '<header class="wgx-head"><button class="back-btn" data-studio-back aria-label="Back">←</button><div><p class="eyebrow">' + (edit ? 'EDIT INSTALLED WIDGET' : st.savedId ? 'EDIT SAVED DESIGN' : 'CUSTOMISE') + ' · ' + esc(TYPES[d.type].label).toUpperCase() + '</p><h2 data-studio-title>' + esc(d.name) + '</h2></div>' +
      '<button class="wgx-fav head' + (store.prefs.isFav(d.id) ? ' on' : '') + '" data-fav="' + d.id + '" aria-label="Favourite design">' + heartSvg(store.prefs.isFav(d.id)) + '</button></header>' +
      '<div class="wgx-live"><div class="wgx-wall"><div class="wgx-live-w" data-size="' + st.cfg.size + '"><div data-live></div></div></div>' +
      '<div class="wgx-size-seg">' + d.sizes.map(s => '<button class="' + (st.cfg.size === s ? 'on' : '') + '" data-seg="size" data-v="' + s + '">' + registry.SIZES[s].label + '</button>').join('') + '</div></div>' +
      '<div class="wgx-variants" role="listbox" aria-label="Designs">' + siblings.map(x => '<button class="' + (x.id === d.id ? 'on' : '') + '" data-variant="' + x.id + '"><span class="wgx-mini">' + stage('prev', x.id, x.defaultSize) + '</span><b>' + esc(x.name) + '</b><small>' + esc(x.tag) + '</small></button>').join('') + '</div>' +
      '<div class="wgx-tabs" role="tablist">' + [['style', 'Style'], ['layout', 'Layout'], ['content', 'Content'], ['advanced', 'Advanced']].map(t => '<button class="' + (st.tab === t[0] ? 'on' : '') + '" data-stab="' + t[0] + '" role="tab">' + t[1] + '</button>').join('') + '</div>' +
      '<div class="wgx-panel" data-panel>' + PANELS[st.tab](st.cfg) + '</div>' +
      '<footer class="wgx-actions"><div class="row"><button data-act="reset" class="ghost">' + ICON.reset + 'Reset</button><button data-act="save" class="ghost">' + ICON.save + (st.savedId ? 'Update design' : 'Save design') + '</button>' + (st.savedId ? '<button data-act="dupdesign" class="ghost">' + ICON.copy + 'Duplicate</button>' : '') + '</div>' +
      '<div class="row main">' + (edit ? '<button data-act="update" class="primary">' + ICON.save + 'Save changes</button>' : '<button data-act="home" class="primary">' + ICON.home + 'Add to Home</button><button data-act="android" class="primary alt">' + ICON.android + 'Add to Android</button>') + '</div></footer></div>';
  }
  let liveHandle = null;
  function drawStudio() {
    unmountAll(); liveHandle = null;
    const st = state.studio; view.innerHTML = studioHtml();
    const el = view.querySelector('[data-live]');
    liveHandle = WG.mount(el, { preview: true, interactive: false, get: () => ({ cfg: state.studio.cfg, id: 'live', createdAt: state.studio.createdAt }) });
    mounts.push(liveHandle); mountPreviews();
    const wrap = view.querySelector('.wgx-live-w'); wrap.style.setProperty('--w', registry.SIZES[st.cfg.size].cols);
  }
  const redrawPanel = () => { const p = view.querySelector('[data-panel]'); if (p) p.innerHTML = PANELS[state.studio.tab](state.studio.cfg); };
  function setCfg(cfg, panel) {
    state.studio.cfg = cfg; state.studio.dirty = true;
    const w = view.querySelector('.wgx-live-w'); if (w) w.dataset.size = cfg.size;
    liveHandle && liveHandle.draw();
    if (panel) redrawPanel();
  }
  function openStudio(init) {
    const d = registry.getDesign(init.cfg.designId); store.prefs.touchRecent(d.id);
    state.studio = Object.assign({ tab: 'style', dirty: false, createdAt: new Date().toISOString() }, init); state.tab = state.tab; drawStudio();
  }
  function closeStudio() {
    state.studio = null; draw();
  }

  /* ---- install flows */
  function choosePage() {
    const n = WG.home.pageCount();
    if (n <= 1) return Promise.resolve(0);
    return new Promise(res => { sheet('<h3>Which home-screen page?</h3><div class="wgx-pages">' + Array.from({ length: n }, (_, i) => '<button data-page="' + i + '"><b>' + (i + 1) + '</b><span>Page ' + (i + 1) + '</span></button>').join('') + '<button data-page="new"><b>+</b><span>New page</span></button></div>', (e) => { const b = e.target.closest('[data-page]'); if (!b) return; closeSheet(); res(b.dataset.page === 'new' ? n : +b.dataset.page); }); });
  }
  async function addToHome() {
    const st = state.studio, page = await choosePage();
    const L = root.ShytphoneHomeWidgets; if (page >= WG.home.pageCount() && L && L.addPage) L.addPage();
    const inst = WG.home.install(engine.clone(st.cfg), page);
    st.dirty = false;
    const at = WG.home.pageOf(inst.id);
    toast('Added to your home screen' + (at >= 0 ? ' · page ' + (at + 1) : ''), { label: 'Show', run: () => { closeStudio(); WG.ui.close(); L && L.goto && L.goto(Math.max(0, at)); } });
  }
  async function addToAndroid() {
    const st = state.studio;
    if (!WG.android.available()) { sheet('<h3>Android widgets</h3><p>Real launcher widgets are placed from the installed Sheesh’s Phone Android app. Open this gallery there to add this design to your Android home screen.</p><div class="wgx-sheet-actions"><button data-v class="primary">OK</button></div>', e => { if (e.target.closest('[data-v]')) closeSheet(); }); return; }
    const inst = store.instances.add('android', engine.clone(st.cfg));
    st.dirty = false;
    const r = await WG.android.pin(inst.id);
    if (!r.ok) store.instances.remove(inst.id);
    sheet('<h3>' + (r.ok ? 'Almost there' : 'Couldn’t add the widget') + '</h3><p>' + esc(r.message) + '</p><div class="wgx-sheet-actions"><button data-v class="primary">OK</button></div>', e => { if (e.target.closest('[data-v]')) closeSheet(); });
  }

  /* ------------------------------------------------------------ events */
  function pathSet(path, raw, el) {
    const st = state.studio; let v = raw;
    if (el && el.type === 'range') v = Number(raw); if (el && el.dataset && el.dataset.inv) v = 100 - Number(raw);
    if (path === 'style.fontWeight') v = Number(raw);
    if (path === 'style.progress' && v === st.cfg.style.accent) v = '';
    const rerender = path === 'style.bgMode' || path === 'size';
    setCfg(engine.patch(st.cfg, path, v), rerender);
    if (path === 'size') drawStudioKeep();
  }
  function drawStudioKeep() { const st = state.studio; const panel = st.tab; drawStudio(); }
  const fileToDataUrl = file => new Promise((resolve, reject) => { const fr = new FileReader(); fr.onerror = reject; fr.onload = () => { const img = new Image(); img.onerror = reject; img.onload = () => { const k = Math.min(1, 720 / Math.max(img.width, img.height)), c = doc().createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); resolve(c.toDataURL('image/jpeg', .78)); }; img.src = fr.result; }; fr.readAsDataURL(file); });

  function onInput(e) {
    const el = e.target;
    if (el.matches('[data-search]')) { state.query = el.value; clearTimeout(onInput.t); onInput.t = root.setTimeout(() => { const pos = el.selectionStart; draw().then(() => { const i = view.querySelector('[data-search]'); if (i) { i.focus(); i.setSelectionRange(pos, pos); } }); }, 180); return; }
    if (!state.studio) return;
    if (el.dataset.path) {
      if (el.type === 'range') { const out = el.parentElement.querySelector('output'); if (out) out.textContent = el.value + (el.dataset.unit || ''); pathSet(el.dataset.path, el.value, el); }
      else if (el.type === 'color' || el.type === 'text' || el.type === 'date') pathSet(el.dataset.path, el.value, el);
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
  async function onClick(e) {
    const t = e.target, $ = s => t.closest(s);
    let b;
    if ($('[data-close]') && !state.studio && !$('[data-cat-back]')) return;   // the app shell closes the view
    if ((b = $('[data-tab]'))) { state.tab = b.dataset.tab; state.cat = ''; state.query = ''; draw(); return; }
    if ((b = $('[data-go]'))) { state.tab = b.dataset.go; draw(); return; }
    if ((b = $('[data-kind]'))) { state.kind = b.dataset.kind; draw(); return; }
    if ((b = $('[data-tag]'))) { state.tag = state.tag === b.dataset.tag ? '' : b.dataset.tag; draw(); return; }
    if ($('[data-clear-search]')) { state.query = ''; draw(); return; }
    if ($('[data-cat-back]')) { state.cat = ''; state.tag = ''; draw(); return; }
    if ((b = $('[data-cat]'))) { state.tab = 'categories'; state.cat = b.dataset.cat; state.tag = ''; state.query = ''; draw(); return; }
    if ((b = $('[data-fav]'))) { e.stopPropagation(); const on = store.prefs.toggleFav(b.dataset.fav); b.classList.toggle('on', on); b.innerHTML = heartSvg(on); if (state.tab === 'favourites' && !state.studio) draw(); return; }
    if ((b = $('[data-fav-saved]'))) { e.stopPropagation(); store.designs.toggleFav(b.dataset.favSaved); draw(); return; }
    if ((b = $('[data-open-design]')) && !state.studio) { openStudio({ cfg: engine.create(b.dataset.openDesign) }); return; }
    if ((b = $('[data-open-saved]')) && !state.studio) { const s = store.designs.get(b.dataset.openSaved); if (s) openStudio({ cfg: engine.clone(s.cfg), savedId: s.id }); return; }
    if ((b = $('[data-inst-act]'))) { await instAction(b.dataset.instAct, $('[data-inst]').dataset.inst); return; }
    if (!state.studio) return;
    const st = state.studio;
    if ($('[data-studio-back]')) { WG.ui.back(); return; }
    if ((b = $('[data-variant]'))) { setCfg(engine.switchDesign(st.cfg, b.dataset.variant), false); store.prefs.touchRecent(b.dataset.variant); drawStudio(); return; }
    if ((b = $('[data-stab]'))) { st.tab = b.dataset.stab; view.querySelectorAll('[data-stab]').forEach(x => x.classList.toggle('on', x === b)); redrawPanel(); return; }
    if ((b = $('[data-seg]'))) { const path = b.dataset.seg; if (path === 'size') { setCfg(engine.patch(st.cfg, 'size', b.dataset.v), false); drawStudio(); } else { pathSet(path, b.dataset.v); b.parentElement.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); } return; }
    if ((b = $('[data-pal]'))) { const p = registry.PALETTES.find(x => x.id === b.dataset.pal), n = engine.clone(st.cfg); Object.assign(n.style, { bg: p.bg, bg2: p.bg2, text: p.text, accent: p.accent, progress: '' }); setCfg(engine.normalize(n), true); return; }
    if ($('[data-bgclear]')) { const n = engine.clone(st.cfg); n.style.bgImage = ''; n.style.bgMode = 'solid'; setCfg(engine.normalize(n), true); return; }
    if ((b = $('[data-pick]'))) {
      const path = b.dataset.pick, key = path.slice(5), cur = st.cfg.opts[key].slice(), i = cur.indexOf(b.dataset.v);
      if (i >= 0) { if (b.dataset.required && cur.length <= 1) return; cur.splice(i, 1); } else cur.push(b.dataset.v);
      const n = engine.clone(st.cfg); n.opts[key] = cur; setCfg(engine.normalize(n), true); return;
    }
    if ($('[data-cd-add]')) { const n = engine.clone(st.cfg); n.opts.countdowns.push(engine.defaultCountdown()); setCfg(engine.normalize(n), true); return; }
    if ((b = $('[data-cd-del]'))) { const n = engine.clone(st.cfg); n.opts.countdowns.splice(+b.dataset.cdDel, 1); setCfg(engine.normalize(n), true); return; }
    if ($('[data-q-add]')) { const n = engine.clone(st.cfg); n.opts.quotes.unshift({ id: engine.uid('q'), text: 'Write your own quote…', author: '', fav: false }); setCfg(engine.normalize(n), true); return; }
    if ((b = $('[data-q-del]'))) { const n = engine.clone(st.cfg); n.opts.quotes.splice(+b.dataset.qDel, 1); setCfg(engine.normalize(n), true); return; }
    if ((b = $('[data-q-fav]'))) { const n = engine.clone(st.cfg), q = n.opts.quotes[+b.dataset.qFav]; q.fav = !q.fav; setCfg(engine.normalize(n), true); return; }
    if ((b = $('[data-act]'))) {
      const act = b.dataset.act;
      if (act === 'reset') { setCfg(engine.reset(st.cfg), true); drawStudio(); toast('Back to the design defaults'); }
      else if (act === 'save') { const d = registry.getDesign(st.cfg.designId), name = await askText('Name this design', st.savedId ? store.designs.get(st.savedId).name : d.name + ' — mine', st.savedId ? 'Update' : 'Save'); if (name) { const s = store.designs.save(st.cfg, name, st.savedId); st.savedId = s.id; st.dirty = false; toast('Saved to My Designs'); drawStudio(); } }
      else if (act === 'dupdesign') { const c = store.designs.duplicate(st.savedId); if (c) { st.savedId = c.id; toast('Duplicated — you are editing the copy'); drawStudio(); } }
      else if (act === 'home') await addToHome();
      else if (act === 'android') await addToAndroid();
      else if (act === 'update') { store.instances.update(st.instanceId, st.cfg); st.dirty = false; toast('Widget updated'); }
    }
  }
  async function instAction(act, id) {
    const i = store.instances.get(id); if (!i) return;
    if (act === 'edit') editInstance(id);
    else if (act === 'dup') { const c = store.instances.duplicate(id); if (c && c.dest === 'home') { const L = root.ShytphoneHomeWidgets; const el = WG.home.elementFor(c.id); L && L.place && el && L.place(el, Math.max(0, WG.home.pageOf(id))); } toast('Widget duplicated'); draw(); }
    else if (act === 'remove') { if (await ask('Remove this widget?', i.dest === 'home' ? 'It will be removed from your home screen. Your data in the source app is not touched.' : 'It stops updating. Remove the widget itself from the Android launcher by long-pressing it there. Your data is not touched.', 'Remove')) { store.instances.remove(id); toast('Widget removed'); draw(); } }
    else if (act === 'toandroid' || act === 'repin') { const copy = act === 'toandroid' ? store.instances.add('android', i.cfg) : i; if (!WG.android.available()) { if (act === 'toandroid') store.instances.remove(copy.id); toast('Android widgets are placed from the Android app'); return; } const r = await WG.android.pin(copy.id); toast(r.message); draw(); }
  }
  function editInstance(id) {
    const i = store.instances.get(id); if (!i) return;
    WG.ui.open(); openStudio({ cfg: engine.clone(i.cfg), instanceId: id, createdAt: i.createdAt });
  }

  /* ------------------------------------------------------------ lifecycle */
  async function draw() { if (state.studio) { drawStudio(); return; } await drawMain(); }
  function ensureView() {
    view = doc().getElementById('widgetGalleryView');
    if (view && !view.__wgx) {
      view.__wgx = true;
      view.addEventListener('input', onInput); view.addEventListener('change', onChange); view.addEventListener('click', e => { onClick(e); });
      view.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.wgx-card,.wgx-tile')) { e.preventDefault(); e.target.click(); } });
    }
    return view;
  }
  WG.ui = {
    open() { if (!ensureView()) return; view.classList.remove('hidden'); if (!offStore) offStore = store.on(w => { if (view && !view.classList.contains('hidden') && !state.studio && (w === 'instances' || w === 'reload')) draw(); }); draw(); },
    close() { if (view) view.classList.add('hidden'); unmountAll(); closeSheet(); },
    editInstance,
    /** Hardware/gesture back: returns true when the gallery handled it. */
    back() {
      if (!view || view.classList.contains('hidden')) return false;
      if (closeSheet()) return true;
      if (state.studio) { if (state.studio.dirty && !state.studio.confirmed) { state.studio.confirmed = true; toast('You have unsaved changes — go back again to discard them'); return true; } closeStudio(); return true; }
      if (state.query) { state.query = ''; draw(); return true; }
      if (state.tab === 'categories' && state.cat) { state.cat = ''; draw(); return true; }
      return false;
    },
    _state: state
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
