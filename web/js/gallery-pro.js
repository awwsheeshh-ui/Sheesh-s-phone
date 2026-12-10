/*
 * Gallery — shared-media bridge.
 *
 * This file used to be a second, competing Gallery: it kept its own
 * `shytphone-gallery-pro-v1` localStorage copy and re-rendered `#galleryGrid`
 * from it, which wiped whatever `app.js` had just loaded from the real store.
 * Selection and delete were bound twice as a result.
 *
 * There is exactly one Gallery now (app.js + the platform bridge). This script
 * only handles the entry points that cannot live in app.js's own UI:
 *   - media dropped onto the Gallery
 *   - media handed over by the Android share sheet
 *   - one-time migration of the old localStorage inventory
 */
(function () {
  const LEGACY_KEY = 'shytphone-gallery-pro-v1';

  const platform = () => window.SheeshPlatform || null;
  const gallery = () => window.ShytphoneGallery || null;

  function setStatus(message, kind) {
    const el = document.getElementById('galleryStatus');
    if (!el || !message) return;
    el.textContent = message;
    el.dataset.kind = kind || 'info';
  }

  function fileToDataUrl(file) {
    return new Promise(resolve => {
      try {
        const reader = new FileReader();
        reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(file);
      } catch (_) { resolve(null); }
    });
  }

  async function addDataUrls(dataUrls, source) {
    const urls = (Array.isArray(dataUrls) ? dataUrls : []).filter(u => typeof u === 'string' && /^data:/.test(u));
    if (!urls.length) return { imported: 0, skipped: 0, failed: 0 };
    const importer = platform()?.importGalleryDataUrls;
    if (!importer) {
      setStatus('This build cannot store shared media yet.', 'warning');
      return { imported: 0, failed: urls.length };
    }
    setStatus('Adding ' + urls.length + ' ' + (source || 'item') + (urls.length === 1 ? '' : 's') + '…');
    let res = { imported: 0, skipped: 0, failed: 0 };
    try { res = await importer(urls) || res; }
    catch (error) { setStatus(error?.message || 'Could not add the shared media.', 'error'); return res; }
    gallery()?.reload();
    const parts = [];
    if (res.imported) parts.push('Added ' + res.imported + ' item' + (res.imported === 1 ? '' : 's'));
    const skipped = res.skippedDuplicates ?? res.skipped;
    if (skipped) parts.push(skipped + ' duplicate' + (skipped === 1 ? '' : 's') + ' skipped');
    if (res.failed) parts.push(res.failed + ' failed');
    setStatus(parts.length ? parts.join(' · ') : 'Nothing new to add', res.failed ? 'warning' : 'info');
    return res;
  }

  /* Old pro inventory → unified store, then the stale key is dropped so this
     never runs twice. */
  async function migrateLegacyStore() {
    let legacy = null;
    try { legacy = JSON.parse(localStorage.getItem(LEGACY_KEY) || 'null'); } catch (_) { return; }
    if (!Array.isArray(legacy) || !legacy.length) {
      try { localStorage.removeItem(LEGACY_KEY); } catch (_) {}
      return;
    }
    const urls = legacy.map(item => (typeof item === 'string' ? item : item?.url)).filter(Boolean);
    const res = await addDataUrls(urls, 'imported item');
    if (!res?.failed) {
      try { localStorage.removeItem(LEGACY_KEY); } catch (_) {}
    }
  }

  async function readDroppedFiles(files) {
    const list = Array.from(files || []).filter(f => f && f.type && (f.type.startsWith('image/') || f.type.startsWith('video/')));
    if (!list.length) {
      if (files && files.length) setStatus('Only photos and videos can be added to the Gallery.', 'warning');
      return;
    }
    const urls = (await Promise.all(list.map(fileToDataUrl))).filter(Boolean);
    await addDataUrls(urls, 'item');
  }

  async function shareSelection() {
    const items = (gallery()?.items() || []).filter(item => {
      const card = document.querySelector('.gallery-item.selected[data-gallery-id="' + item.id + '"]');
      return !!card;
    });
    if (!items.length) return;
    try {
      if (navigator.share) {
        const files = [];
        for (let i = 0; i < items.length; i++) {
          const item = items[i];
          const blob = await (await fetch(item.dataUrl)).blob();
          const ext = (blob.type || '').split('/')[1] || 'jpg';
          files.push(new File([blob], 'media_' + (i + 1) + '.' + ext, { type: blob.type || 'image/jpeg' }));
        }
        if (!navigator.canShare || navigator.canShare({ files })) {
          await navigator.share({ files, title: "Shared from Sheesh's Phone" });
          return;
        }
      }
    } catch (_) {}
    setStatus('Sharing is not available in this browser.', 'warning');
  }

  function ensureShareButton() {
    const bar = document.getElementById('gallerySelectionBar');
    if (!bar || document.getElementById('gallerySelectionShare')) return;
    const btn = document.createElement('button');
    btn.id = 'gallerySelectionShare';
    btn.type = 'button';
    btn.textContent = 'Share';
    btn.addEventListener('click', shareSelection);
    bar.appendChild(btn);
  }

  function bind() {
    ensureShareButton();

    const view = document.getElementById('galleryView');
    if (view && !view.dataset.mediaBridgeBound) {
      view.dataset.mediaBridgeBound = '1';
      view.addEventListener('dragover', e => { e.preventDefault(); view.classList.add('is-dropping'); });
      view.addEventListener('dragleave', () => view.classList.remove('is-dropping'));
      view.addEventListener('drop', e => {
        e.preventDefault();
        view.classList.remove('is-dropping');
        if (e.dataTransfer?.files?.length) readDroppedFiles(e.dataTransfer.files);
      });
    }
  }

  window.addEventListener('sheesh-gallery-import', e => {
    const images = e?.detail?.images;
    if (!Array.isArray(images) || !images.length) return;
    const pro = document.getElementById('galleryProView');
    const inPro = pro && !pro.classList.contains('hidden');
    if (!inPro) window.ShytphoneOpenApp?.('gallery');
    addDataUrls(images, 'shared item').then(() => { if (inPro) window.GalleryProApp?.reload(); });
  });

  /* Public alias kept for older callers: it now means "use the real Gallery". */
  window.ShytphoneGalleryPro = {
    render: () => gallery()?.reload(),
    reload: () => gallery()?.reload(),
    addImages: urls => addDataUrls(urls, 'item'),
    readFiles: files => readDroppedFiles(files),
    shareSelection,
    bindEvents: bind
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => { bind(); migrateLegacyStore(); });
  } else {
    bind(); migrateLegacyStore();
  }
})();

// --- Widget Pro loader (PR #58) ---
(function loadWidgetPro() {
  if (window.ShytphoneWidgetPro) return;
  function inject(src, cb) {
    if (document.querySelector('script[src="' + src + '"]')) { cb && cb(); return; }
    const s = document.createElement('script');
    s.src = src;
    s.onload = () => cb && cb();
    document.head.appendChild(s);
  }
  if (!document.querySelector('link[href*="widget-pro.css"]')) {
    const l = document.createElement('link');
    l.rel = 'stylesheet';
    l.href = '/css/widget-pro.css';
    document.head.appendChild(l);
  }
  inject('/js/widget-pro.js', () => inject('/js/widget-pro-bootstrap.js'));
})();
