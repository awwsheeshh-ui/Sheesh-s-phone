(function () {
  const STORAGE_KEY = 'shytphone-gallery-pro-v1';
  const ALBUMS_KEY = 'shytphone-gallery-albums-v1';

  let items = [];
  let albums = [];
  let activeFilter = 'all'; // 'all' | 'fav' | albumId
  let selectMode = false;
  const selected = new Set();
  let viewingId = null;

  function loadStore() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) items = parsed;
      }
    } catch (_) {}
    try {
      const rawA = localStorage.getItem(ALBUMS_KEY);
      if (rawA) {
        const parsedA = JSON.parse(rawA);
        if (Array.isArray(parsedA)) albums = parsedA;
      }
    } catch (_) {}
  }

  function saveStore() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(items)); } catch (_) {}
    try { localStorage.setItem(ALBUMS_KEY, JSON.stringify(albums)); } catch (_) {}
  }

  function addImages(dataUrls, namePrefix = 'Media') {
    let added = 0;
    for (const url of dataUrls) {
      if (typeof url !== 'string' || (!url.startsWith('data:image/') && !url.startsWith('data:video/'))) continue;
      items.unshift({
        id: 'img_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
        url,
        kind: url.startsWith('data:video/') ? 'video' : 'image',
        name: `${namePrefix} ${items.length + 1}`,
        fav: false,
        albumId: activeFilter !== 'all' && activeFilter !== 'fav' ? activeFilter : null,
        ts: Date.now()
      });
      added++;
    }
    if (added > 0) {
      saveStore();
      render();
    }
    return added;
  }

  function readFiles(files) {
    const list = Array.from(files || []).filter(f => f.type && (f.type.startsWith('image/') || f.type.startsWith('video/')));
    if (!list.length) return;
    Promise.all(list.map(f => new Promise(resolve => {
      const r = new FileReader();
      r.onload = () => resolve(typeof r.result === 'string' ? r.result : null);
      r.onerror = () => resolve(null);
      r.readAsDataURL(f);
    }))).then(urls => {
      addImages(urls.filter(Boolean));
    });
  }

  function filteredItems() {
    if (activeFilter === 'fav') return items.filter(i => i.fav);
    if (activeFilter !== 'all') return items.filter(i => i.albumId === activeFilter);
    return items;
  }

  function ensureToolbar() {
    const view = document.getElementById('galleryView');
    if (!view || document.getElementById('galleryProBar')) return;
    const status = document.getElementById('galleryStatus');
    const bar = document.createElement('div');
    bar.id = 'galleryProBar';
    bar.style.cssText = 'display:flex;align-items:center;gap:6px;padding:6px 14px;overflow-x:auto;border-bottom:1px solid rgba(255,255,255,0.08);';
    status?.insertAdjacentElement('afterend', bar);

    const selBar = document.getElementById('gallerySelectionBar');
    if (selBar && !document.getElementById('gallerySelectionFav')) {
      const favBtn = document.createElement('button');
      favBtn.id = 'gallerySelectionFav';
      favBtn.type = 'button';
      favBtn.textContent = '♥ Fav';
      favBtn.onclick = () => {
        for (const it of items) if (selected.has(it.id)) it.fav = !it.fav;
        saveStore(); render();
      };

      const albBtn = document.createElement('button');
      albBtn.id = 'gallerySelectionAlbum';
      albBtn.type = 'button';
      albBtn.textContent = '📁 Album';
      albBtn.onclick = () => {
        const name = prompt('Album name:');
        if (!name || !name.trim()) return;
        let alb = albums.find(a => a.name.toLowerCase() === name.trim().toLowerCase());
        if (!alb) {
          alb = { id: 'alb_' + Date.now(), name: name.trim() };
          albums.push(alb);
        }
        for (const it of items) if (selected.has(it.id)) it.albumId = alb.id;
        saveStore(); render();
      };

      const shareBtn = document.createElement('button');
      shareBtn.id = 'gallerySelectionShare';
      shareBtn.type = 'button';
      shareBtn.textContent = '↗ Share';
      shareBtn.onclick = () => shareItems(items.filter(i => selected.has(i.id)));

      selBar.appendChild(favBtn);
      selBar.appendChild(albBtn);
      selBar.appendChild(shareBtn);
    }
  }

  async function shareItems(list) {
    if (!list.length) return;
    try {
      if (navigator.share) {
        const files = await Promise.all(list.map(async (it, idx) => {
          const res = await fetch(it.url);
          const blob = await res.blob();
          return new File([blob], `photo_${idx + 1}.jpg`, { type: blob.type || 'image/jpeg' });
        }));
        if (navigator.canShare?.({ files })) {
          await navigator.share({ files, title: 'Shared from Sheesh\'s Phone' });
          return;
        }
      }
    } catch (_) {}
    alert(`Ready to share ${list.length} photo(s).`);
  }

  function renderToolbar() {
    ensureToolbar();
    const bar = document.getElementById('galleryProBar');
    if (!bar) return;
    bar.innerHTML = '';
    const mkBtn = (label, active, onClick) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.style.cssText = `padding:5px 11px;border-radius:999px;border:none;font-size:12px;cursor:pointer;white-space:nowrap;${active ? 'background:#7c5cff;color:#fff;font-weight:600;' : 'background:rgba(255,255,255,0.08);color:inherit;'}`;
      b.onclick = onClick;
      return b;
    };
    bar.appendChild(mkBtn(`All (${items.length})`, activeFilter === 'all', () => { activeFilter = 'all'; render(); }));
    bar.appendChild(mkBtn(`♥ Favourites (${items.filter(i => i.fav).length})`, activeFilter === 'fav', () => { activeFilter = 'fav'; render(); }));
    for (const alb of albums) {
      bar.appendChild(mkBtn(alb.name, activeFilter === alb.id, () => { activeFilter = alb.id; render(); }));
    }
    bar.appendChild(mkBtn('+ Album', false, () => {
      const name = prompt('New album name:');
      if (!name || !name.trim()) return;
      albums.push({ id: 'alb_' + Date.now(), name: name.trim() });
      saveStore(); render();
    }));
    bar.appendChild(mkBtn(selectMode ? 'Done' : 'Select', selectMode, () => {
      selectMode = !selectMode;
      if (!selectMode) selected.clear();
      render();
    }));
  }

  function render() {
    loadStore();
    renderToolbar();
    const grid = document.getElementById('galleryGrid');
    const empty = document.getElementById('galleryEmpty');
    const selBar = document.getElementById('gallerySelectionBar');
    const selCount = document.getElementById('gallerySelectionCount');
    if (!grid) return;

    const list = filteredItems();
    grid.innerHTML = '';
    if (empty) empty.classList.toggle('hidden', list.length > 0);
    if (selBar) selBar.classList.toggle('hidden', !selectMode);
    if (selCount) selCount.textContent = `${selected.size} selected`;

    for (const it of list) {
      const card = document.createElement('div');
      card.style.cssText = 'position:relative;aspect-ratio:1/1;border-radius:10px;overflow:hidden;background:rgba(255,255,255,0.05);cursor:pointer;';
      const img = document.createElement('img');
      img.src = it.url;
      img.alt = it.name || 'Photo';
      img.style.cssText = 'width:100%;height:100%;object-fit:cover;display:block;';
      card.appendChild(img);

      if (it.fav) {
        const heart = document.createElement('span');
        heart.textContent = '♥';
        heart.style.cssText = 'position:absolute;bottom:6px;right:6px;color:#ff5c8a;font-size:14px;text-shadow:0 1px 3px rgba(0,0,0,0.7);';
        card.appendChild(heart);
      }

      if (selectMode) {
        const chk = document.createElement('span');
        const isSel = selected.has(it.id);
        chk.textContent = isSel ? '✓' : '';
        chk.style.cssText = `position:absolute;top:6px;right:6px;width:22px;height:22px;border-radius:50%;border:2px solid #fff;display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:700;${isSel ? 'background:#7c5cff;color:#fff;' : 'background:rgba(0,0,0,0.45);'}`;
        card.appendChild(chk);
      }

      card.onclick = () => {
        if (selectMode) {
          if (selected.has(it.id)) selected.delete(it.id); else selected.add(it.id);
          render();
        } else {
          openViewer(it);
        }
      };
      grid.appendChild(card);
    }
  }

  function openViewer(it) {
    viewingId = it.id;
    const viewer = document.getElementById('galleryViewer');
    const img = document.getElementById('galleryViewerImage');
    const cap = document.getElementById('galleryViewerCaption');
    if (!viewer || !img) return;
    img.src = it.url;
    if (cap) cap.textContent = `${it.name || 'Photo'} ${it.fav ? '♥' : ''}`;
    viewer.classList.remove('hidden');
  }

  function bindEvents() {
    const view = document.getElementById('galleryView');
    if (view && !view.dataset.proBound) {
      view.dataset.proBound = '1';
      view.addEventListener('dragover', e => { e.preventDefault(); view.style.outline = '2px dashed #7c5cff'; });
      view.addEventListener('dragleave', () => { view.style.outline = ''; });
      view.addEventListener('drop', e => {
        e.preventDefault();
        view.style.outline = '';
        if (e.dataTransfer?.files?.length) readFiles(e.dataTransfer.files);
      });
    }

    const delBtn = document.getElementById('gallerySelectionDelete');
    if (delBtn && !delBtn.dataset.proBound) {
      delBtn.dataset.proBound = '1';
      delBtn.addEventListener('click', () => {
        if (!selected.size) return;
        items = items.filter(i => !selected.has(i.id));
        selected.clear();
        selectMode = false;
        saveStore();
        render();
      });
    }

    const cancelBtn = document.getElementById('gallerySelectionCancel');
    if (cancelBtn && !cancelBtn.dataset.proBound) {
      cancelBtn.dataset.proBound = '1';
      cancelBtn.addEventListener('click', () => {
        selected.clear();
        selectMode = false;
        render();
      });
    }

    window.addEventListener('sheesh-gallery-import', e => {
      const imgs = e?.detail?.images;
      if (Array.isArray(imgs) && imgs.length) {
        loadStore();
        addImages(imgs, 'Shared');
        window.ShytphoneOpenApp?.('gallery');
      }
    });
  }

  window.ShytphoneGalleryPro = { render, addImages, readFiles, bindEvents };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => { bindEvents(); render(); });
  } else {
    bindEvents(); render();
  }
})();
