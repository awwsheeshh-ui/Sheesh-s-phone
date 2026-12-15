/*
 * Widget Gallery — Widget Instance Manager, live mounting, Android bridge
 * client and one-time migration of the retired Widgets / Widget Pro settings.
 *
 * Storage follows the project convention: account-scoped localStorage keys
 * (`shytphone:guest:` / `shytphone:user:<id>:`) that are registered with the
 * preferences sync and the BackupModule key prefixes.
 */
(function (root) {
  'use strict';
  const WG = root.WidgetGallery;
  const { engine, registry, time, data, render: R } = WG;

  const KEYS = {
    instances: 'shytphone-widget-gallery-instances-v1',
    designs: 'shytphone-widget-gallery-designs-v1',
    prefs: 'shytphone-widget-gallery-prefs-v1',
    migrated: 'shytphone-widget-gallery-migrated-v1'
  };
  const fullKey = k => data.scopePrefix() + k;
  const readJson = (k, d) => { try { const v = JSON.parse(root.localStorage.getItem(fullKey(k))); return v == null ? d : v; } catch (_) { return d; } };
  function writeJson(k, v) {
    try { root.localStorage.setItem(fullKey(k), JSON.stringify(v)); } catch (e) { return false; }
    try { if (root.ShytphonePreferences && root.ShytphonePreferences.changed) root.ShytphonePreferences.changed(k); else (root.__shytphonePrefQueue = root.__shytphonePrefQueue || []).push(k); } catch (_) {}
    return true;
  }

  /* ================================================== instance / design store */
  const listeners = new Set();
  const emit = (what) => listeners.forEach(fn => { try { fn(what); } catch (_) {} });
  const now = () => new Date().toISOString();
  let cache = null;
  function load() {
    if (cache) return cache;
    const inst = readJson(KEYS.instances, { items: [] }), des = readJson(KEYS.designs, { items: [] }), pr = readJson(KEYS.prefs, {});
    cache = {
      instances: (inst.items || []).filter(i => i && i.id && registry.getDesign(i.cfg && i.cfg.designId)).map(i => Object.assign({}, i, { cfg: engine.normalize(i.cfg) })),
      designs: (des.items || []).filter(d => d && d.id && registry.getDesign(d.cfg && d.cfg.designId)).map(d => Object.assign({}, d, { cfg: engine.normalize(d.cfg) })),
      prefs: { favs: Array.isArray(pr.favs) ? pr.favs : [], recents: Array.isArray(pr.recents) ? pr.recents : [] }
    };
    return cache;
  }
  const persist = (which) => {
    const c = load();
    if (which === 'instances') writeJson(KEYS.instances, { version: 1, items: c.instances });
    if (which === 'designs') writeJson(KEYS.designs, { version: 1, items: c.designs });
    if (which === 'prefs') writeJson(KEYS.prefs, c.prefs);
    emit(which);
  };

  const instances = {
    list(dest) { return load().instances.filter(i => !dest || i.dest === dest); },
    get(id) { return load().instances.find(i => i.id === id) || null; },
    /** Create an installed widget. Each instance owns a private copy of its configuration. */
    add(dest, cfg, extra) {
      const inst = Object.assign({ id: engine.uid('wi'), dest, cfg: engine.normalize(engine.clone(cfg)), createdAt: now(), updatedAt: now() }, extra || {});
      load().instances.push(inst); persist('instances'); return inst;
    },
    update(id, cfg, extra) {
      const i = this.get(id); if (!i) return null;
      i.cfg = engine.normalize(engine.clone(cfg)); i.updatedAt = now(); Object.assign(i, extra || {}); persist('instances'); return i;
    },
    duplicate(id) {
      const i = this.get(id); if (!i) return null;
      return this.add(i.dest, i.cfg, { name: i.name ? i.name + ' copy' : '' });
    },
    /** Removes the widget only. The to-do / habit / goal / syllabus data it displayed is never touched. */
    remove(id) { const c = load(); const n = c.instances.length; c.instances = c.instances.filter(i => i.id !== id); if (c.instances.length !== n) persist('instances'); return c.instances.length !== n; }
  };
  const designs = {
    list() { return load().designs; },
    get(id) { return load().designs.find(d => d.id === id) || null; },
    save(cfg, name, id) {
      const c = load(); let d = id && this.get(id);
      if (d) { d.cfg = engine.normalize(engine.clone(cfg)); d.name = name || d.name; d.updatedAt = now(); }
      else { d = { id: engine.uid('sd'), name: name || registry.getDesign(cfg.designId).name, cfg: engine.normalize(engine.clone(cfg)), fav: false, createdAt: now(), updatedAt: now() }; c.designs.unshift(d); }
      persist('designs'); return d;
    },
    duplicate(id) { const d = this.get(id); return d ? this.save(d.cfg, d.name + ' copy') : null; },
    remove(id) { const c = load(); c.designs = c.designs.filter(d => d.id !== id); persist('designs'); },
    toggleFav(id) { const d = this.get(id); if (!d) return false; d.fav = !d.fav; persist('designs'); return d.fav; }
  };
  const prefs = {
    isFav(designId) { return load().prefs.favs.includes(designId); },
    toggleFav(designId) { const p = load().prefs; const i = p.favs.indexOf(designId); if (i >= 0) p.favs.splice(i, 1); else p.favs.unshift(designId); persist('prefs'); return i < 0; },
    favs() { return load().prefs.favs.slice(); },
    touchRecent(designId) { const p = load().prefs; p.recents = [designId].concat(p.recents.filter(x => x !== designId)).slice(0, 10); persist('prefs'); },
    recents() { return load().prefs.recents.slice(); }
  };
  WG.store = { KEYS, instances, designs, prefs, on(fn) { listeners.add(fn); return () => listeners.delete(fn); }, reload() { cache = null; emit('reload'); } };

  /* ======================================================= live mounting */
  const mounts = new Set();
  let ticker = 0, hooked = false;
  function drawRec(rec) {
    const el = rec.el; const v = rec.opts.get(); if (!v) return;
    // Lay the widget out for the box it really occupies (preview stage, home cell), not an assumed shape.
    const bw = el.clientWidth, bh = el.clientHeight, aspect = bw > 20 && bh > 20 ? bw / bh : 0;
    const html = R.html(Object.assign({}, v.cfg, { createdAt: v.createdAt }), { preview: !!rec.opts.preview, id: v.id, loading: !!rec.loading, aspect });
    if (html !== rec.last) { rec.last = html; el.innerHTML = html; }
  }
  function ensureTicker() {
    if (ticker) return;
    ticker = root.setInterval(() => {
      if (root.document && root.document.hidden) return;
      mounts.forEach(rec => {
        if (!rec.el.isConnected) { if (rec.seen) mounts.delete(rec); return; }
        rec.seen = true;
        const v = rec.opts.get(); if (v && R.needsTick(v.cfg)) drawRec(rec);
      });
    }, 1000);
    if (!hooked) {
      hooked = true;
      data.onDataChange(() => { mounts.forEach(rec => { if (rec.el.isConnected) { const v = rec.opts.get(); if (v && registry.TYPES[v.cfg.type].kind === 'connected') drawRec(rec); } }); Android.schedulePush(); });
    }
  }
  /* -------------------------------------------------------------- overlays */
  const D = () => root.document;
  /** Small non-blocking message, usable from the home screen as well as from the gallery. */
  function flash(msg) {
    let t = D().querySelector('.gw-flash'); if (!t) { t = D().createElement('div'); t.className = 'gw-flash'; t.setAttribute('role', 'status'); D().body.appendChild(t); }
    t.textContent = msg; t.classList.add('on'); clearTimeout(flash.t); flash.t = root.setTimeout(() => t.classList.remove('on'), 2200);
  }
  const ymdOf = d => time.ymd(d);
  /**
   * Quick task creation: a bottom sheet with title, date, priority and list. It never opens the
   * To-Do app; the task is created through ShytphoneTodos.create like any other task.
   */
  function quickAdd(cfg) {
    return new Promise(resolve => {
      const lists = (data.adapters.todo.lists && data.adapters.todo.lists()) || [];
      const today = new Date(), tomorrow = new Date(Date.now() + 86400000);
      const wrap = D().createElement('div'); wrap.className = 'gw-prompt gw-qa';
      const listId = cfg && cfg.opts && cfg.opts.listId && cfg.opts.listId !== 'all' ? cfg.opts.listId : '';
      wrap.innerHTML = '<form class="gw-prompt-card" role="dialog" aria-label="New task"><div class="gw-qa-grab"></div><b>New task</b>' +
        '<input type="text" name="title" maxlength="140" placeholder="What needs doing?" autocomplete="off" aria-label="Task title">' +
        '<div class="gw-qa-row" data-group="due"><button type="button" data-due="' + ymdOf(today) + '" class="on">Today</button><button type="button" data-due="' + ymdOf(tomorrow) + '">Tomorrow</button><button type="button" data-due="">No date</button><label class="gw-qa-date"><input type="date" name="date" aria-label="Pick a date"></label></div>' +
        '<div class="gw-qa-row" data-group="priority"><span>Priority</span><button type="button" data-pr="none" class="on">None</button><button type="button" data-pr="low">Low</button><button type="button" data-pr="medium">Med</button><button type="button" data-pr="high">High</button></div>' +
        (lists.length > 1 ? '<div class="gw-qa-row"><span>List</span><select name="list" aria-label="List">' + lists.map(l => '<option value="' + R.esc(l.id) + '"' + (l.id === listId ? ' selected' : '') + '>' + R.esc(l.name) + '</option>').join('') + '</select></div>' : '') +
        '<div class="gw-qa-actions"><button type="button" data-no>Cancel</button><button type="submit">Add task</button></div></form>';
      let due = ymdOf(today), priority = 'none';
      const done = v => { wrap.remove(); resolve(v); };
      wrap.addEventListener('click', e => {
        if (e.target === wrap || e.target.closest('[data-no]')) return done(null);
        const d = e.target.closest('[data-due]'), p = e.target.closest('[data-pr]');
        if (d) { due = d.dataset.due; wrap.querySelectorAll('[data-due]').forEach(x => x.classList.toggle('on', x === d)); wrap.querySelector('[type=date]').value = ''; }
        if (p) { priority = p.dataset.pr; wrap.querySelectorAll('[data-pr]').forEach(x => x.classList.toggle('on', x === p)); }
      });
      wrap.querySelector('[type=date]').addEventListener('input', e => { if (e.target.value) { due = e.target.value; wrap.querySelectorAll('[data-due]').forEach(x => x.classList.remove('on')); } });
      wrap.querySelector('form').addEventListener('submit', e => {
        e.preventDefault(); const f = e.currentTarget, title = f.elements.title.value.trim();
        if (!title) { f.elements.title.focus(); f.classList.add('gw-shake'); root.setTimeout(() => f.classList.remove('gw-shake'), 400); return; }
        done({ title, due, priority, listId: f.elements.list ? f.elements.list.value : listId });
      });
      D().body.appendChild(wrap); wrap.querySelector('input[name=title]').focus();
    });
  }
  /** Legacy single-field prompt (kept for other callers). */
  function promptText(title, placeholder) { return quickAdd().then(r => r ? r.title : ''); }
  function refreshRec(rec) {
    if (rec.loading) return;
    rec.loading = true; drawRec(rec);
    const wait = new Promise(r => root.setTimeout(r, 650));
    const sync = new Promise(r => data.act('todo', 'refresh', r));
    Promise.all([sync, wait]).then(([ok]) => { rec.loading = false; drawRec(rec); Android.schedulePush(); flash(ok === false ? 'Could not reach the To-Do app' : 'Tasks updated · ' + (tp => tp.hh + ':' + tp.mm)(time.timeParts(new Date(), false))); });
  }
  function onClick(e, rec) {
    const hit = e.target.closest && e.target.closest('[data-gw]');
    const v = rec.opts.get(); if (!v) return;
    if (hit && rec.opts.interactive) {
      e.stopPropagation(); e.preventDefault();
      const act = hit.dataset.gw, id = hit.dataset.id;
      const safe = rec.opts.interactive === 'safe';   // editor preview: header actions work, task taps don't change real data
      if (act === 'todo-toggle' || act === 'habit-toggle') { if (safe) { flash('Preview — tap tasks on your home screen widget'); return; } data.act(v.cfg.type, 'toggle', id); drawRec(rec); Android.schedulePush(); }
      else if (act === 'todo-add') quickAdd(v.cfg).then(r => { if (r) { const ok = data.act('todo', 'add', r.title, r); drawRec(rec); Android.schedulePush(); flash(ok ? 'Task added' : 'Could not add the task'); } });
      else if (act === 'todo-refresh') refreshRec(rec);
      else if (act === 'todo-settings') { if (rec.opts.onSettings) rec.opts.onSettings(); else if (WG.ui && WG.ui.editInstance && v.id) WG.ui.editInstance(v.id); }
      else if (act === 'quote-fav' && rec.opts.onConfig) { const next = engine.clone(v.cfg); const q = next.opts.quotes.find(x => x.id === id); if (q) { q.fav = !q.fav; rec.opts.onConfig(next); drawRec(rec); } }
      return;
    }
    if (rec.opts.onTap) rec.opts.onTap(e);
  }
  /** Render a widget into `el` and keep it live. opts.get() → {cfg, id, createdAt}. */
  WG.flash = flash; WG.quickAdd = quickAdd; WG.promptText = promptText;
  WG.mount = function (el, opts) {
    const rec = { el, opts, last: '', seen: false };
    el.classList.add('gw-host'); el.classList.toggle('gw-static', !opts.interactive);
    el.addEventListener('click', e => onClick(e, rec));
    mounts.add(rec); ensureTicker(); drawRec(rec);
    return { draw: () => drawRec(rec), destroy: () => mounts.delete(rec) };
  };


  /* ============================================================ Android bridge */
  const Android = {
    plugin() { return root.Capacitor && root.Capacitor.Plugins && root.Capacitor.Plugins.SheeshWidgets || null; },
    available() { const C = root.Capacitor; return !!(C && C.isNativePlatform && C.isNativePlatform() && this.plugin() && this.plugin().syncInstances); },
    payload() {
      const items = instances.list('android').map(i => {
        const cfg = i.cfg, kind = registry.TYPES[cfg.type].kind, nat = engine.toNative(cfg);
        return { id: i.id, name: i.name || registry.getDesign(cfg.designId).name, type: cfg.type, v: nat.v, k: nat.k, designId: nat.designId, sourceDesignId: nat.sourceDesignId, size: cfg.size, style: nat.style, opts: nat.opts, spec: nat.spec, createdAt: i.createdAt, data: kind === 'connected' ? data.adapters[cfg.type].read(cfg.opts) : null };
      });
      return { version: 2, generatedAt: Date.now(), instances: items };
    },
    timer: 0,
    schedulePush() { if (!this.available()) return; clearTimeout(this.timer); this.timer = root.setTimeout(() => this.push(), 400); },
    push() { if (!this.available()) return Promise.resolve(null); return Promise.resolve(this.plugin().syncInstances({ payload: JSON.stringify(this.payload()) })).catch(() => null); },
    /** Ask the launcher to pin a native widget bound to this instance. */
    async pin(instanceId) {
      const i = instances.get(instanceId);
      if (!i) return { ok: false, message: 'That widget no longer exists.' };
      if (!this.available()) return { ok: false, message: 'Android home-screen widgets are only available in the installed Android app.' };
      await this.push();
      try {
        const res = await this.plugin().pinWidget({ instanceId, size: i.cfg.size });
        if (res && res.requested) return { ok: true, message: 'Confirm the placement on your home screen.' };
        if (res && res.supported === false) return { ok: true, manual: true, message: 'Your launcher can’t pin widgets directly. Long-press the home screen → Widgets → Sheesh’s Phone → Widget Gallery, then choose “' + (registry.getDesign(i.cfg.designId).name) + '”.' };
        return { ok: false, message: 'The launcher did not show a pin dialog. Add it from the launcher’s widget list.' };
      } catch (e) { return { ok: false, message: 'Could not request the widget: ' + (e && e.message || e) }; }
    },
    async bindings() { if (!this.available()) return null; try { const r = await this.plugin().getBindings(); return r && r.bindings || {}; } catch (_) { return null; } },
    /** Apply taps made on the Android widgets (checkbox toggles) to the real apps. */
    async drain() {
      if (!this.available() || !this.plugin().drainActions) return 0;
      let n = 0;
      try {
        const res = await this.plugin().drainActions();
        (res && res.actions || []).forEach(a => {
          if (a.type === 'todo.toggle') { const t = data.adapters.todo.all().find(x => x.id === a.id); if (t && !!t.completed !== !!a.completed && data.adapters.todo.toggle(a.id)) n++; }
          if (a.type === 'habit.toggle') { const hh = data.adapters.habit.read({}).habits.find(x => x.id === a.id); if (hh && a.date === time.ymd(new Date()) && hh.done !== !!a.done && data.adapters.habit.toggle(a.id)) n++; }
        });
      } catch (_) {}
      if (n) this.schedulePush();
      return n;
    },
    start() {
      if (!this.available()) return;
      const sync = () => { this.drain().then(() => this.push()); };
      sync();
      root.document.addEventListener('visibilitychange', () => { if (!root.document.hidden) sync(); });
      try { root.Capacitor.Plugins.App && root.Capacitor.Plugins.App.addListener('resume', sync); } catch (_) {}
      store.on(w => { if (w === 'instances') this.schedulePush(); });
    }
  };
  const store = WG.store;
  WG.android = Android;

  /* ====================================================== legacy migration */
  /** Carry the old Widgets / Widget Pro home-screen widgets over so nobody's home screen loses them. */
  WG.migrateLegacy = function () {
    if (readJson(KEYS.migrated, null)) return [];
    const layoutKey = 'shytphone-launcher-layout-v3';
    const layout = readJson(layoutKey, null), flat = Array.isArray(layout) ? layout.flat() : null;
    const created = [], map = {};
    const add = (legacyId, cfg) => { const inst = instances.add('home', cfg, { migratedFrom: legacyId }); created.push(inst); map[legacyId] = 'gw:' + inst.id; };
    try {
      const todoStyle = readJson('shytphone-widget-todo-v2', null);
      if ((flat && flat.includes('widget-todo')) || (!flat && todoStyle !== null)) {
        const legacyTodoStyle = todoStyle || {};
        const l = legacyTodoStyle.layout || 'standard';
        const design = /sticky|checklist/.test(l) ? 'todo.checklist' : /card/.test(l) ? 'todo.cards' : 'todo.clean';
        add('widget-todo', engine.create(design, { size: ['small', 'medium', 'large'].includes(legacyTodoStyle.size) ? legacyTodoStyle.size : 'medium', style: { primary: legacyTodoStyle.bg || '#e889b0', accent: legacyTodoStyle.bg || '#e889b0', bgOpacity: Math.round((legacyTodoStyle.alpha == null ? 1 : legacyTodoStyle.alpha) * 100), radius: Math.min(32, Math.max(0, Math.round((Number(legacyTodoStyle.radius) || 20) / 1.5))) } }));
      }
      if (flat && flat.includes('widget-countdown')) {
        const cd = readJson('shytphone-countdown-v1', {}), many = readJson('shytphone-countdowns-v1', null);
        const list = many && Array.isArray(many.items) && many.items.length ? many.items : [cd];
        const st = cd.style || 'classic', design = st === 'ring' ? 'countdown.circle' : st === 'ticket' ? 'countdown.card' : st === 'glass' ? 'countdown.circle' : 'countdown.minimal';
        add('widget-countdown', engine.create(design, { size: ['small', 'medium', 'large'].includes(cd.size) ? cd.size : 'medium', opts: { countdowns: list.filter(x => x && x.date).map(x => ({ id: x.id || engine.uid('cd'), title: x.title || 'Countdown', date: x.date })) } }));
      }
      if (flat && flat.includes('widget-clock')) {
        const ck = readJson('shytphone-clock-widget-v1', {}), type = ck.type || 'digital';
        const design = type === 'analog' ? 'analog.classic' : type === 'flip' ? 'digital.flip' : type === 'text' ? 'digital.editorial' : 'digital.minimal';
        add('widget-clock', engine.create(design, { size: ['small', 'medium', 'large'].includes(ck.size) ? ck.size : 'medium', opts: { showDate: ck.showDate !== false } }));
      }
      if (Array.isArray(layout) && Object.keys(map).length) writeJson(layoutKey, layout.map(page => (Array.isArray(page) ? page : []).map(id => map[id] || id)));
    } catch (e) { /* never block start-up on migration */ }
    writeJson(KEYS.migrated, { at: now(), created: created.map(i => i.id) });
    return created;
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
