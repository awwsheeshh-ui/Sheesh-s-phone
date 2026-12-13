// Home screen edit mode: long-press empty space to edit, select several apps, resize icons,
// group them in folders (3 patterns, 2 sizes), switch / add pages from a page strip,
// move apps to another page, and drag to the right edge to start a new page.
// It plugs into launcher.js (drag, layout storage) through window.ShytphoneLauncherEdit.
(() => {
  'use strict';
  const FOLDERS_KEY = 'shytphone-launcher-folders-v1', SIZES_KEY = 'shytphone-launcher-sizes-v1';
  const ITEM = '.app-grid>.app-icon,.app-grid>.home-gw-widget';
  let core = null, editing = false, folders = {}, sizes = {}, pressTimer = null, press = null, popup = null, menuEl = null;
  const selected = new Set();
  const ptr = {x: 0, y: 0};
  const $ = (s, r = document) => r.querySelector(s);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const hap = k => { try { const h = window.Telegram?.WebApp?.HapticFeedback; if (k === 'sel') h?.selectionChanged(); else h?.impactOccurred(k); } catch (_) {} };
  const isFolder = el => !!el?.classList.contains('launcher-folder');
  const isApp = el => !!el?.classList.contains('app-icon') && !isFolder(el);
  const idOf = el => core.itemId(el);
  const byId = id => [...document.querySelectorAll('.app-grid>*')].find(x => idOf(x) === id);
  const shown = g => [...g.children].filter(el => !el.hidden && !el.classList.contains('in-folder') && !/launcher-(placeholder|ghost|source-hidden)/.test(el.className));
  const save = () => { core.write(FOLDERS_KEY, folders); core.write(SIZES_KEY, sizes); core.saveLayout(); };

  // ---------- pages ----------
  function createPageEl(auto) {
    const sec = document.createElement('section'); sec.className = 'page'; if (auto) sec.dataset.auto = '1';
    const g = document.createElement('div'); g.className = 'app-grid'; sec.appendChild(g);
    document.getElementById('pages').appendChild(sec); core.pages.push(sec); core.grids.push(g);
    renderDots(); return g;
  }
  // Called while dragging at the right edge of the last page: only when that page has something on it.
  function addPage() {
    const last = core.grids[core.grids.length - 1];
    if (!last || !shown(last).length) return false;
    createPageEl(true); return true;
  }
  // Pages made by dragging are dropped again if nothing ended up on them.
  function trim() {
    for (let i = core.grids.length - 1; i > 0; i--) {
      const g = core.grids[i], sec = core.pages[i];
      if (sec.dataset.auto !== '1' || shown(g).length || g.querySelector('.launcher-placeholder')) continue;
      [...g.children].forEach(c => core.grids[i-1].appendChild(c));  // preserve order on the preceding page
      sec.remove(); core.pages.splice(i, 1); core.grids.splice(i, 1);
    }
    if (core.getPage() >= core.grids.length) core.setPage(core.grids.length - 1);
    renderDots(); if (editing) renderStrip();
  }
  /* Repair for a home screen that was split while its viewport was short: pack
     the apps back into as few pages as the current height holds, in order. */
  function tidyPages() {
    clearSelection(); closeMenu();
    const packed = core.tidy?.() || 0;
    trim(); renderStrip(); renderDots(); saveAndRecover();
    hap('light');
    flash(packed ? 'Pages tidied' : 'Pages already tidy');
  }
  function renderDots() {
    const vp = document.getElementById('viewport'); if (!vp) return;
    let d = $('.launcher-dots', vp); if (!d) { d = document.createElement('div'); d.className = 'launcher-dots'; vp.appendChild(d); }
    const n = core.grids.length, at = core.getPage();
    d.hidden = n < 2;
    d.innerHTML = Array.from({length: n}, (_, i) => `<i class="${i === at ? 'on' : ''}"></i>`).join('');
  }

  /* Saving an edit and recovering overflow belong together: a newly enlarged
     icon or a folder tile can push the page over its height, and the user's
     order must survive the rescue. */
  function saveAndRecover() {
    core.saveLayout();
    const moved = core.rebalance?.() || 0;
    if (moved) core.saveLayout();
    renderDots();
    return moved;
  }

  // ---------- sizes ----------
  function setSize(el, s) {
    if (s === 'M' || !s) { delete sizes[idOf(el)]; delete el.dataset.size; } else { sizes[idOf(el)] = s; el.dataset.size = s; }
    core.write(SIZES_KEY, sizes); saveAndRecover();
  }

  // ---------- folders ----------
  const PATTERNS = ['Grid', 'Dense', 'Row'];
  const cap = (f, big) => f.pattern === 1 ? 9 : f.pattern === 2 ? (big ? 6 : 3) : 4;
  function makeFolderEl(id, f) {
    const el = document.createElement('button'); el.type = 'button';
    el.className = 'app-icon launcher-folder'; el.dataset.launcherId = id;
    el.innerHTML = '<span class="app-art folder-art"></span><b></b>';
    core.grids[0].appendChild(el); drawFolder(el); return el;
  }
  function drawFolder(el) {
    const id = idOf(el), f = folders[id]; if (!f) return;
    const big = f.size === '2';
    if (big) el.dataset.size = 'L'; else delete el.dataset.size;
    const art = $('.folder-art', el); art.dataset.p = f.pattern || 0;
    const members = f.members.map(byId).filter(m => m && !m.hidden);
    art.innerHTML = members.slice(0, cap(f, big)).map(m => `<i class="fm">${m.querySelector('.app-art')?.outerHTML || ''}</i>`).join('');
    $('b', el).textContent = f.name || 'Folder';
  }
  function createFolder() {
    const apps = [...document.querySelectorAll('.app-grid>.app-icon')].filter(el => selected.has(el) && isApp(el));
    if (!apps.length) { flash('Select apps to group'); return; }
    const id = 'folder-' + Date.now().toString(36);
    folders[id] = {name: 'Folder', members: apps.map(idOf), pattern: 0, size: '1'};
    const el = makeFolderEl(id, folders[id]);
    apps[0].before(el);
    apps.forEach(a => a.classList.add('in-folder'));
    drawFolder(el); clearSelection(); save(); renderStrip(); hap('medium');
    openFolder(el, true);
  }
  // Dropping one app onto another groups them (the panel's "Create folder" does the same
  // for a multi-selection). Kept next to createFolder so both paths share the storage keys.
  function groupApps(source, target) {
    if (!source || !target || source === target) return false;
    if (!isApp(source) || !isApp(target)) return false;
    if (isFolder(target)) return addToFolder(target, source);
    if (isFolder(source) || isFolder(target)) return false;
    const id = 'folder-' + Date.now().toString(36);
    folders[id] = {name: 'Folder', members: [idOf(target), idOf(source)], pattern: 0, size: '1'};
    const el = makeFolderEl(id, folders[id]);
    (target.closest('.app-grid') || core.grids[0]).insertBefore(el, target);
    target.classList.add('in-folder'); source.classList.add('in-folder');
    drawFolder(el); save(); renderDots(); if (editing) renderStrip(); hap('medium');
    if (editing) openFolder(el, true);          // name it straight away
    return true;
  }
  function addToFolder(folderEl, item) {
    const id = idOf(folderEl), f = folders[id];
    if (!f || !isApp(item)) return false;
    if (f.members.includes(idOf(item))) return false;
    f.members.push(idOf(item)); item.classList.add('in-folder');
    drawFolder(folderEl); save(); if (editing) renderStrip(); hap('light');
    return true;
  }
  function ungroup(el) {
    const id = idOf(el), f = folders[id]; if (!f) return;
    let ref = el;
    f.members.map(byId).filter(Boolean).forEach(m => { m.classList.remove('in-folder'); ref.after(m); ref = m; });
    delete folders[id]; selected.delete(el); el.remove(); save(); updateBar(); if (editing) renderStrip();
  }
  function takeOut(folderEl, memberId) {
    const id = idOf(folderEl), f = folders[id], m = byId(memberId); if (!f || !m) return;
    f.members = f.members.filter(x => x !== memberId); m.classList.remove('in-folder'); folderEl.after(m);
    if (!f.members.length) { folderEl.remove(); delete folders[id]; } else drawFolder(folderEl);
    save();
  }
  function openFolder(el, rename) {
    closeMenu(); closePopup(true);
    const id = idOf(el), f = folders[id]; if (!f) return;
    const members = f.members.map(byId).filter(m => m && !m.hidden);
    popup = document.createElement('div'); popup.className = 'le-pop-backdrop';
    popup.innerHTML = `<div class="le-pop" role="dialog" aria-label="Folder"><div class="le-pop-head"><input maxlength="24" value="${esc(f.name)}" aria-label="Folder name"><button type="button" class="le-pop-edit" aria-label="Edit folder">Edit</button></div><div class="le-pop-grid">${members.map(m => `<button type="button" class="app-icon le-pop-item" data-m="${esc(idOf(m))}">${m.innerHTML}<i class="le-minus" aria-hidden="true">−</i></button>`).join('')}</div></div>`;
    document.body.appendChild(popup);
    const input = $('input', popup);
    popup.addEventListener('click', e => {
      if (e.target === popup) { closePopup(); return; }
      if (e.target.closest('.le-pop-edit')) { popup.classList.toggle('editing'); return; }
      const it = e.target.closest('.le-pop-item'); if (!it) return;
      const m = byId(it.dataset.m);
      if (popup.classList.contains('editing')) { takeOut(el, it.dataset.m); it.remove(); if (!folders[id]) closePopup(); return; }
      closePopup(); if (m) setTimeout(() => m.click(), 120);
    });
    popup._save = () => { const n = input.value.trim(); if (folders[id] && n && n !== folders[id].name) { folders[id].name = n; drawFolder(el); save(); } };
    requestAnimationFrame(() => { popup?.classList.add('open'); if (rename) { input.focus(); input.select(); } });
  }
  function closePopup(now) {
    const p = popup; if (!p) return; popup = null; p._save?.();
    if (now) p.remove(); else { p.classList.remove('open'); setTimeout(() => p.remove(), 220); }
  }
  function closeMenu() { menuEl?.remove(); menuEl = null; }
  function showFolderMenu(el) {
    closeMenu();
    const id = idOf(el), f = folders[id]; if (!f) return;
    const glyph = [
      '<svg viewBox="0 0 24 24"><rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="7" height="7" rx="2"/><rect x="13" y="13" width="7" height="7" rx="2"/></svg>',
      '<svg viewBox="0 0 24 24"><g>' + [4, 9.5, 15].flatMap(y => [4, 9.5, 15].map(x => `<rect x="${x}" y="${y}" width="5" height="5" rx="1.4"/>`)).join('') + '</g></svg>',
      '<svg viewBox="0 0 24 24"><rect x="3" y="8" width="5" height="8" rx="1.6"/><rect x="9.5" y="8" width="5" height="8" rx="1.6"/><rect x="16" y="8" width="5" height="8" rx="1.6"/></svg>'];
    menuEl = document.createElement('div'); menuEl.className = 'launcher-context-backdrop';
    menuEl.innerHTML = `<div class="launcher-context-menu le-foldermenu" role="menu"><div class="launcher-context-title">${esc(f.name)}</div><div class="le-patterns">${glyph.map((g, i) => `<button type="button" data-pattern="${i}" class="${(f.pattern || 0) === i ? 'on' : ''}" aria-label="${PATTERNS[i]} pattern">${g}</button>`).join('')}</div><button data-act="size">${f.size === '2' ? 'Shrink folder' : 'Expand folder'}</button><button data-act="open">Open folder</button><button data-act="rename">Rename</button><button data-act="ungroup">Ungroup</button><button data-act="cancel">Cancel</button></div>`;
    document.body.appendChild(menuEl);
    menuEl.addEventListener('click', e => {
      if (e.target === menuEl) { closeMenu(); return; }
      const p = e.target.closest('[data-pattern]');
      if (p) { f.pattern = +p.dataset.pattern; drawFolder(el); save(); closeMenu(); return; }
      const act = e.target.closest('[data-act]')?.dataset.act; if (!act) return;
      closeMenu();
      if (act === 'size') { f.size = f.size === '2' ? '1' : '2'; drawFolder(el); save(); }
      if (act === 'open') openFolder(el);
      if (act === 'rename') openFolder(el, true);
      if (act === 'ungroup') ungroup(el);
    });
  }

  // ---------- selection ----------
  function clearSelection() { selected.forEach(el => el.classList.remove('le-selected')); selected.clear(); updateBar(); }
  function toggle(item) {
    if (selected.has(item)) { selected.delete(item); item.classList.remove('le-selected'); } else { selected.add(item); item.classList.add('le-selected'); }
    hap('sel'); updateBar();
  }
  function updateBar() {
    if (!editing) return;
    const n = selected.size, c = $('.le-count');
    if (c) c.textContent = n ? `${n} selected` : 'Edit home screen';
    document.querySelectorAll('.le-actions [data-le="folder"],.le-actions [data-le="remove"],.le-actions [data-le="layout"]').forEach(b => { b.disabled = !n; });
    const cancel = $('.le-top [data-le="cancel"]'); if (cancel) cancel.textContent = n ? 'Clear' : 'Cancel';
  }
  function flash(msg) { const c = $('.le-count'); if (!c) return; c.textContent = msg; setTimeout(updateBar, 1400); }

  // ---------- edit mode UI ----------
  const ICONS = {
    widgets: '<svg viewBox="0 0 24 24"><rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="7" height="7" rx="2"/><path d="M16.5 13v7M13 16.5h7"/></svg>',
    layout: '<svg viewBox="0 0 24 24"><rect x="4" y="4" width="10" height="10" rx="3"/><rect x="16" y="4" width="4" height="4" rx="1.5"/><rect x="16" y="10" width="4" height="4" rx="1.5"/><rect x="4" y="16" width="16" height="4" rx="1.5"/></svg>',
    folder: '<svg viewBox="0 0 24 24"><path d="M4 7a2 2 0 0 1 2-2h4l2 2h6a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/><path d="M12 11v5M9.5 13.5h5"/></svg>',
    remove: '<svg viewBox="0 0 24 24"><path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12M10 11v5M14 11v5"/></svg>'};
  function enterEdit() {
    if (editing) return;
    editing = true; clearSelection(); closeMenu();
    document.body.classList.add('launcher-editing');
    document.querySelectorAll('.le-top,.le-panel').forEach(el => el.remove());   // a panel still fading out
    const dev = $('.device') || document.body;
    const top = document.createElement('div'); top.className = 'le-top';
    top.innerHTML = '<button type="button" data-le="cancel">Cancel</button><span class="le-count">Edit home screen</span><button type="button" data-le="done" class="le-done">Done</button>';
    const panel = document.createElement('div'); panel.className = 'le-panel';
    panel.innerHTML = `<div class="le-strip" role="list"></div><div class="le-actions">${[['widgets', 'Widgets'], ['layout', 'Icon size'], ['folder', 'Create folder'], ['remove', 'Remove']].map(([k, n]) => `<button type="button" data-le="${k}">${ICONS[k]}<span>${n}</span></button>`).join('')}</div>`;
    dev.append(top, panel);
    top.addEventListener('click', e => { const k = e.target.closest('[data-le]')?.dataset.le; if (k === 'done') exitEdit(); else if (k === 'cancel') { if (selected.size) clearSelection(); else exitEdit(); } });
    panel.addEventListener('click', onPanel);
    renderStrip(); updateBar(); hap('medium');
    window.__leTimer = setInterval(syncStrip, 250);
  }
  function exitEdit() {
    if (!editing) return;
    editing = false; clearInterval(window.__leTimer); clearSelection(); closeMenu();
    document.body.classList.remove('launcher-editing');
    document.querySelectorAll('.le-top,.le-panel').forEach(el => { el.classList.add('out'); setTimeout(() => el.remove(), 260); });
    // Recover overflow from the edited layout *before* scrolling is disabled,
    // so a page that no longer fits has its items moved instead of clipped.
    trim();
    saveAndRecover();
  }
  function onPanel(e) {
    const thumb = e.target.closest('.le-thumb');
    if (thumb) {
      if (e.target.closest('[data-del]')) { removePage(+thumb.dataset.i); return; }
      if (thumb.dataset.new !== undefined) { createPageEl(false); core.saveLayout(); core.setPage(core.grids.length - 1); renderStrip(); hap('light'); return; }
      core.setPage(+thumb.dataset.i); syncStrip(); return;
    }
    const k = e.target.closest('[data-le]')?.dataset.le; if (!k || e.target.closest('button')?.disabled) return;
    if (k === 'widgets') { exitEdit(); core.openManager(); }
    if (k === 'layout') sizeSheet();
    if (k === 'folder') createFolder();
    if (k === 'remove') removeSelected();
  }
  function removePage(i) {
    if (i < 1 || shown(core.grids[i]).length) return;
    [...core.grids[i].children].forEach(c => core.grids[0].appendChild(c));
    core.pages[i].remove(); core.pages.splice(i, 1); core.grids.splice(i, 1);
    if (core.getPage() >= core.grids.length) core.setPage(core.grids.length - 1);
    core.saveLayout(); renderDots(); renderStrip();
  }
  function renderStrip() {
    const strip = $('.le-strip'); if (!strip) return;
    const cell = el => el.matches('.home-gw-widget') ? '<i class="w"></i>' : `<i>${$('.app-art', el)?.outerHTML || ''}</i>`;
    strip.innerHTML = core.grids.map((g, i) => `<button type="button" class="le-thumb ${i === core.getPage() ? 'on' : ''}" data-i="${i}" role="listitem" aria-label="Page ${i + 1}"><span class="le-mini">${shown(g).slice(0, 16).map(cell).join('')}</span>${i > 0 && !shown(g).length ? '<span class="le-x" data-del aria-label="Delete empty page">×</span>' : ''}</button>`).join('') + '<button type="button" class="le-thumb le-new" data-new aria-label="Add page"><span>+</span></button>' + '<button type="button" class="le-thumb le-tidy" data-tidy aria-label="Tidy pages" title="Tidy pages">Tidy</button>';
  }
  function syncStrip() {
    const at = core.getPage();
    document.querySelectorAll('.le-thumb[data-i]').forEach(t => t.classList.toggle('on', +t.dataset.i === at));
    $('.le-thumb.on')?.scrollIntoView?.({inline: 'nearest', block: 'nearest'});
  }
  function removeSelected() {
    [...selected].forEach(el => {
      if (isFolder(el)) ungroup(el);
      else if (isApp(el)) window.ShytphoneLauncher?.remove(idOf(el));
      else if (el.classList.contains('home-gw-widget') && window.WidgetGallery?.home) { window.WidgetGallery.home.remove(el); }
      else { el.remove(); }
    });
    clearSelection(); save(); renderStrip(); hap('light');
  }
  function sizeSheet() {
    closeMenu();
    const items = [...selected].filter(el => isApp(el) || isFolder(el)); if (!items.length) { flash('Select apps first'); return; }
    menuEl = document.createElement('div'); menuEl.className = 'launcher-context-backdrop';
    menuEl.innerHTML = '<div class="launcher-context-menu le-sizemenu" role="menu"><div class="launcher-context-title">Icon size</div><div class="le-sizes"><button data-s="S"><i class="sz s"></i>Small</button><button data-s="M"><i class="sz m"></i>Medium</button><button data-s="L"><i class="sz l"></i>Large</button></div><button data-s="x">Cancel</button></div>';
    document.body.appendChild(menuEl);
    menuEl.addEventListener('click', e => {
      if (e.target === menuEl) { closeMenu(); return; }
      const s = e.target.closest('[data-s]')?.dataset.s; if (!s) return;
      closeMenu(); if (s === 'x') return;
      items.forEach(el => { if (isFolder(el)) { folders[idOf(el)].size = s === 'L' ? '2' : '1'; drawFolder(el); } else setSize(el, s); });
      save(); saveAndRecover(); renderStrip(); hap('light');
    });
  }

  // ---------- hooks used by launcher.js ----------
  // While a drag is over the page strip the item drops onto that page (or a new one).
  function dropTarget() {
    if (!editing) return null;
    const t = document.elementFromPoint(ptr.x, ptr.y)?.closest('.le-thumb');
    if (!t) return null;
    return t.dataset.new !== undefined ? 'new' : +t.dataset.i;
  }
  const moveSet = item => selected.has(item) && selected.size > 1 ? [...document.querySelectorAll('.app-grid>*')].filter(el => selected.has(el)) : [item];
  function dropOn(tgt, item) {
    let idx = tgt; if (tgt === 'new') { createPageEl(false); idx = core.grids.length - 1; }
    const g = core.grids[idx]; moveSet(item).forEach(el => g.appendChild(el));
    core.setPage(idx); hap('light');
  }
  // Dragging one selected app brings the other selected ones along.
  function afterMove(item) {
    if (editing && item && selected.has(item) && selected.size > 1) {
      let ref = item; moveSet(item).filter(el => el !== item).forEach(el => { ref.after(el); ref = el; });
    }
    trim(); saveAndRecover();
  }
  function decorateMenu(menu, item) {
    if (!isApp(item)) return;
    const cur = item.dataset.size || 'M', title = $('.launcher-context-title', menu); if (!title) return;
    const row = document.createElement('div'); row.className = 'le-sizerow';
    row.innerHTML = '<span>Icon size</span>' + ['S', 'M', 'L'].map(s => `<button type="button" data-size="${s}" class="${s === cur ? 'on' : ''}">${s}</button>`).join('');
    title.after(row);
    row.addEventListener('click', e => { const s = e.target.closest('[data-size]')?.dataset.size; if (!s) return; setSize(item, s); core.closeItemMenu(); hap('light'); });
  }
  function menu(item) {
    if (editing) return true;                       // taps select while editing, no menu
    if (isFolder(item)) { showFolderMenu(item); return true; }
    return false;
  }

  function wire() {
    document.addEventListener('pointermove', e => { ptr.x = e.clientX; ptr.y = e.clientY; if (editing && window.__shytphoneDragging) { const t = document.elementFromPoint(ptr.x, ptr.y)?.closest('.le-thumb'); document.querySelectorAll('.le-thumb.drop').forEach(x => x !== t && x.classList.remove('drop')); t?.classList.add('drop'); } }, true);
    document.addEventListener('pointerup', () => document.querySelectorAll('.le-thumb.drop').forEach(x => x.classList.remove('drop')), true);
    document.addEventListener('click', e => {
      const tidy = e.target.closest('[data-tidy]');
      if (tidy) { e.preventDefault(); tidyPages(); return; }
      const item = e.target.closest(ITEM); if (!item) return;
      if (editing) { e.preventDefault(); e.stopImmediatePropagation(); toggle(item); return; }
      if (isFolder(item)) { e.preventDefault(); e.stopImmediatePropagation(); openFolder(item); }
    }, true);
    const vp = document.getElementById('viewport'); if (!vp) return;
    vp.addEventListener('pointerdown', e => {
      if (editing || (e.pointerType === 'mouse' && e.button !== 0)) return;
      if (!e.target.closest('.page') || e.target.closest('.app-grid>*,input,textarea,select,a,button')) return;
      clearTimeout(pressTimer); press = {x: e.clientX, y: e.clientY};
      pressTimer = setTimeout(() => { pressTimer = null; window.__launcherSuppressSwipeUntil = Date.now() + 700; enterEdit(); }, 520);
    }, {passive: true});
    vp.addEventListener('pointermove', e => { if (pressTimer && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 10) { clearTimeout(pressTimer); pressTimer = null; } }, {passive: true});
    ['pointerup', 'pointercancel'].forEach(t => vp.addEventListener(t, () => { clearTimeout(pressTimer); pressTimer = null; }, {passive: true}));
    new MutationObserver(() => { renderDots(); if (editing) syncStrip(); }).observe(document.getElementById('pages'), {attributes: true, attributeFilter: ['style']});
  }

  window.ShytphoneLauncherEdit = {
    // before launcher.js restores the saved layout: recreate pages and folders so ids resolve
    init(c) {
      core = c; folders = core.read(FOLDERS_KEY, {}); sizes = core.read(SIZES_KEY, {});
      const saved = core.read(core.LAYOUT_KEY, null);
      if (Array.isArray(saved)) while (core.grids.length < saved.length) createPageEl(false);
      Object.entries(folders).forEach(([id, f]) => { if (f && Array.isArray(f.members)) makeFolderEl(id, f); else delete folders[id]; });
      Object.entries(sizes).forEach(([id, s]) => { const el = byId(id); if (el && !isFolder(el)) el.dataset.size = s; });
    },
    ready() {
      Object.entries(folders).forEach(([id, f]) => {
        const el = byId(id), members = f.members.map(byId).filter(Boolean);
        if (!members.length) { el?.remove(); delete folders[id]; return; }
        members.forEach(m => m.classList.add('in-folder'));
        drawFolder(el);
      });
      wire(); renderDots();
    },
    addPage, trim, tidy: tidyPages, dropTarget, dropOn, afterMove, decorateMenu, menu, groupApps, addToFolder,
    back() { if (popup) { closePopup(); return true; } if (menuEl) { closeMenu(); return true; } if (editing) { exitEdit(); return true; } return false; },
    isEditing: () => editing,
    enter: enterEdit, exit: exitEdit
  };
})();
