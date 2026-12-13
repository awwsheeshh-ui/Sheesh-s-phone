/*
 * Widget Gallery — Internal Home-screen Integration.
 *
 * Each home instance is a `.home-gw-widget` element inside the launcher's
 * `.app-grid`, with launcher id `gw:<instanceId>`. Because the launcher treats
 * it like any other movable item, drag-and-drop, page changes, edit mode and
 * layout persistence all keep working; this module only creates/updates/removes
 * elements and provides the long-press menu.
 */
(function (root) {
  'use strict';
  const WG = root.WidgetGallery;
  const { engine, registry, data, store } = WG;
  const doc = () => root.document;
  const els = new Map();   // instanceId -> {el, handle}

  const launcher = () => root.ShytphoneHomeWidgets || null;

  function applySize(el, cfg) {
    const s = registry.SIZES[cfg.size] || registry.SIZES.medium;
    el.dataset.widgetSize = cfg.size;
    el.style.gridColumn = 'span ' + s.cols;
    el.style.height = s.height + 'px';
    el.style.minHeight = s.height + 'px';
    el.style.maxHeight = s.height + 'px';
    el.dataset.type = cfg.type;
  }
  function onTap(inst) {
    const type = inst.cfg.type, kind = registry.TYPES[type].kind;
    if (kind === 'connected') data.openSource(type);
    else if (type === 'analog' || type === 'digital') root.ShytphoneOpenApp && root.ShytphoneOpenApp('clock');
  }
  function ensureEl(inst) {
    let rec = els.get(inst.id);
    if (rec && rec.el.isConnected) return rec.el;
    const el = doc().createElement('div');
    el.className = 'home-gw-widget'; el.dataset.launcherId = 'gw:' + inst.id; el.dataset.gwId = inst.id;
    el.setAttribute('role', 'group'); el.setAttribute('aria-label', registry.getDesign(inst.cfg.designId).name + ' widget');
    applySize(el, inst.cfg);
    const handle = WG.mount(el, {
      interactive: true,
      get: () => { const i = store.instances.get(inst.id); return i ? { cfg: i.cfg, id: i.id, createdAt: i.createdAt } : null; },
      onTap: () => { const i = store.instances.get(inst.id); if (i) onTap(i); },
      onConfig: cfg => store.instances.update(inst.id, cfg)
    });
    els.set(inst.id, { el, handle });
    return el;
  }

  const home = {
    /** Called by the launcher before it restores the saved layout: create every saved widget on page 1. */
    mountAll(grid) {
      try { WG.migrateLegacy(); } catch (_) {}
      store.instances.list('home').forEach(inst => { const el = ensureEl(inst); if (grid && !el.parentElement) grid.appendChild(el); });
    },
    elementFor(id) { const r = els.get(id); return r ? r.el : null; },
    pageOf(id) { const el = home.elementFor(id), L = launcher(); return el && L && L.pageOf ? L.pageOf(el) : -1; },
    pageCount() { const L = launcher(); return L && L.pageCount ? L.pageCount() : 1; },
    /** Add a configured widget to the home screen on a chosen page. */
    install(cfg, pageIndex) {
      const inst = store.instances.add('home', cfg);
      const el = ensureEl(inst);
      const L = launcher();
      if (L && L.place) L.place(el, pageIndex == null ? L.pageCount() - 1 : pageIndex);
      else (doc().querySelector('.app-grid') || doc().body).appendChild(el);
      return inst;
    },
    remove(elOrId) {
      const id = typeof elOrId === 'string' ? elOrId : elOrId && elOrId.dataset && elOrId.dataset.gwId;
      if (!id) return false;
      return store.instances.remove(id);   // the store listener below removes the element and saves the layout
    },
    menu(el) {
      const id = el.dataset.gwId, inst = store.instances.get(id); if (!inst) return false;
      const d = registry.getDesign(inst.cfg.designId), L = launcher(), pages = home.pageCount(), at = L && L.pageOf ? L.pageOf(el) : 0;
      const back = doc().createElement('div'); back.className = 'launcher-context-backdrop';
      const pageBtns = Array.from({ length: pages }, (_, i) => '<button data-page="' + i + '"' + (i === at ? ' class="gw-menu-on"' : '') + '>' + (i + 1) + '</button>').join('');
      back.innerHTML = '<div class="launcher-context-menu gw-menu" role="menu"><div class="launcher-context-title">' + R_esc(d.name) + ' · ' + registry.TYPES[inst.cfg.type].label + '</div>' +
        '<button data-act="edit">Edit widget</button><button data-act="duplicate">Duplicate</button>' +
        '<div class="gw-menu-row"><span>Size</span>' + registry.SIZE_IDS.filter(s => d.sizes.includes(s)).map(s => '<button data-size="' + s + '"' + (s === inst.cfg.size ? ' class="gw-menu-on"' : '') + '>' + registry.SIZES[s].label[0] + '</button>').join('') + '</div>' +
        (pages > 1 ? '<div class="gw-menu-row"><span>Page</span>' + pageBtns + '</div>' : '') +
        '<button data-act="remove" class="danger">Remove from home</button><button data-act="cancel">Cancel</button></div>';
      doc().body.appendChild(back);
      back.addEventListener('click', e => {
        if (e.target === back) { back.remove(); return; }
        const b = e.target.closest('button'); if (!b) return;
        back.remove();
        if (b.dataset.size) { store.instances.update(id, engine.patch(inst.cfg, 'size', b.dataset.size)); return; }
        if (b.dataset.page !== undefined) { L && L.place && L.place(el, +b.dataset.page); return; }
        const act = b.dataset.act;
        if (act === 'edit') WG.ui && WG.ui.editInstance(id);
        else if (act === 'duplicate') { const copy = store.instances.duplicate(id); if (copy) { const ne = ensureEl(copy); L && L.place && L.place(ne, L.pageOf ? Math.max(0, L.pageOf(el)) : 0); } }
        else if (act === 'remove') home.remove(id);
      });
      return true;
    }
  };
  const R_esc = s => WG.render.esc(s);

  // Keep elements in step with the store (edit, resize, remove, restore).
  store.on(what => {
    if (what !== 'instances' && what !== 'reload') return;
    const live = new Set(store.instances.list('home').map(i => i.id));
    els.forEach((rec, id) => {
      if (!live.has(id)) { rec.handle.destroy(); const L = launcher(); rec.el.remove(); els.delete(id); L && L.save && L.save(); return; }
      const inst = store.instances.get(id); applySize(rec.el, inst.cfg); rec.handle.draw();
      const L = launcher(); L && L.rebalance && L.rebalance();
    });
    store.instances.list('home').forEach(inst => { if (!els.has(inst.id)) ensureEl(inst); });
  });
  WG.home = home;
})(typeof globalThis !== 'undefined' ? globalThis : this);
