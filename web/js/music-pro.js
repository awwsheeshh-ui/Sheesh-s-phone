/* Music Pro — engine: library, playback, artwork, history, playlists, migration, media session.
 * This is the ONLY module that owns the music playback session (navigator.mediaSession and audio focus).
 * The original Music (music.js) and Music v2 (music-v2.js) were removed; their data is migrated by
 * migrateLegacy() on first launch without deleting any of the old keys.
 * The view layer lives in music-pro-ui.js and talks to this file through window.__MusicPro.
 */
(() => {
  'use strict';
  const doc = window.document;
  const C = window.MusicProCore;
  const root = doc && doc.getElementById('musicProView');
  if (!C || !root || window.__MusicPro) return;
  const tg = window.Telegram?.WebApp;

  /* ───────────── storage ───────────── */
  /* Per-account isolation: same scope convention as the rest of the phone (launcher.js, goals.js, journal …).
     Keys still contain "shytphone.music", which the Android backup registry matches after stripping the scope. */
  const uid = Number(tg?.initDataUnsafe?.user?.id) || 0;
  const SCOPE = uid > 0 ? 'shytphone:user:' + uid + ':' : 'shytphone:guest:';
  const LS = SCOPE + 'shytphone.music.pro.';
  const ls = {
    get(k, d) { try { const v = localStorage.getItem(LS + k); return v == null ? d : JSON.parse(v); } catch (_) { return d; } },
    set(k, v) { try { localStorage.setItem(LS + k, JSON.stringify(v)); return true; } catch (_) { return false; } }
  };
  /* Legacy Music / Music v2 keys: this account's scoped copy first. Truly unscoped keys (written by the old apps
     before account scoping) are claimed by exactly one account per device so they can never leak to a second one. */
  const CLAIM_KEY = 'shytphone.music.pro.legacyClaim';
  const claimOwner = () => { try { return localStorage.getItem(CLAIM_KEY); } catch (_) { return null; } };
  const mayClaimUnscoped = () => { const o = claimOwner(); return !o || o === SCOPE; };
  const legacyGet = (k, d) => {
    try {
      let v = localStorage.getItem(SCOPE + k);
      if (v == null && mayClaimUnscoped()) v = localStorage.getItem(k);
      return v == null ? d : JSON.parse(v);
    } catch (_) { return d; }
  };
  const listeners = {};
  const on = (e, f) => { (listeners[e] = listeners[e] || []).push(f); };
  const emit = (e, d) => { for (const f of listeners[e] || []) { try { f(d); } catch (err) { console.error('[Music Pro]', err); } } };

  /* ───────────── settings ───────────── */
  const DEFAULTS = { theme: 'dark', accent: '#ff6a3d', viz: 'vinyl', reduce: false, crossfade: 0, gapless: true, onlineArt: true, autoRefresh: true, reactive: true, mediaControls: true, shuffle: false, repeat: 'off', speed: 1, volume: 1, eqOn: false, eq: [0, 0, 0, 0, 0], sort: 'recent' };
  const settings = Object.assign({}, DEFAULTS, ls.get('settings', {}));
  const setSetting = (k, v) => { settings[k] = v; ls.set('settings', settings); emit('settings', k); };

  /* ───────────── state ───────────── */
  let tracks = [], byIdMap = new Map(), libVersion = 0, loadingLib = false, libError = null, libLoaded = false;
  let meta = ls.get('meta', {}) || {};            // id -> { f, fl, alb, yr, gen, ti, ar, art, ts }
  let edits = ls.get('edits', {}) || {};          // id -> { title, artist, album, year } (non-destructive metadata edits)
  let favs = new Set((ls.get('favs', []) || []).map(Number));
  let removed = new Set((ls.get('removed', []) || []).map(Number)); // tracks hidden from the Music Pro library (the audio files are untouched)
  let favArtists = new Set(ls.get('favArtists', []) || []);
  let pinAlbums = new Set(ls.get('pinAlbums', []) || []);
  let history = ls.get('history', []) || [];
  let recentSeed = ls.get('recentSeed', []) || [];
  let legacyPlays = ls.get('legacyPlays', {}) || {};
  let plMeta = ls.get('plMeta', {}) || {};
  let covers = ls.get('covers', {}) || {};        // user-provided square covers (data URLs): pl:<id> · al:<key> · tr:<id>
  let qHistory = ls.get('qHistory', []) || [];
  let playlists = [], plRevision = 0, plBusy = Promise.resolve(true);
  let q = { base: [], order: [], cursor: -1, shuffle: !!settings.shuffle };
  let queueCtx = '', cur = null, token = 0, loadingId = null, lastError = null;
  const verified = {};                            // id -> 'ok' | error text (this session)
  let sleep = { mode: 0, endsAt: 0, timer: null };
  const diag = [];

  const byId = id => byIdMap.get(Number(id));
  const toast = (msg, kind) => emit('toast', { msg, kind: kind || 'info' });
  const logDiag = (code, message, extra) => { diag.push(Object.assign({ time: new Date().toISOString(), code, message }, extra || {})); if (diag.length > 40) diag.shift(); emit('diag'); console.warn('[Music Pro]', code, message); };

  /* ───────────── track views (metadata merge) ───────────── */
  const viewCache = new Map();
  const isFilenameTitle = t => !t.title || t.title === t.fileName || /\.[a-z0-9]{2,4}$/i.test(t.title);
  function V(t) {
    if (!t) return null;
    const hit = viewCache.get(t.id); if (hit && hit.__v === libVersion) return hit;
    const m = meta[t.id] || {}, e = edits[t.id] || {};
    const title = e.title || (isFilenameTitle(t) && m.ti ? m.ti : t.title) || C.titleFromFile(t.fileName);
    const artist = e.artist !== undefined ? e.artist : (t.artist || m.ar || '');
    const album = e.album !== undefined ? e.album : (t.album || m.alb || '');
    const v = Object.assign({}, t, { title, artist, album, year: e.year || m.yr || t.year || '', genre: m.gen || '', format: m.f || '', formatLabel: m.fl || '', folder: C.folderOf(t), __v: libVersion });
    v.albumKey = albumKeyOf(v); viewCache.set(t.id, v); return v;
  }
  const albumKeyOf = v => C.norm(v.albumArtist || v.artist || '') + '|' + (v.album ? C.norm(v.album) : '__singles');
  const bump = () => { libVersion++; derived = null; emit('library'); };

  let derived = null;
  function lib() {
    if (derived && derived.v === libVersion) return derived;
    const views = tracks.map(V), albums = new Map(), artists = new Map(), folders = new Map();
    for (const v of views) {
      let a = albums.get(v.albumKey); if (!a) { a = { key: v.albumKey, name: v.album || 'Singles & uploads', artist: v.artist || 'Unknown artist', year: '', tracks: [], dur: 0, single: !v.album }; albums.set(v.albumKey, a); }
      a.tracks.push(v); a.dur += Number(v.duration) || 0; if (v.year && !a.year) a.year = v.year;
      const an = v.artist || 'Unknown artist', ak = C.norm(an);
      let r = artists.get(ak); if (!r) { r = { key: ak, name: an, tracks: [], albums: new Set() }; artists.set(ak, r); } r.tracks.push(v); r.albums.add(v.albumKey);
      const fo = v.folder || ''; if (fo) { let f = folders.get(fo); if (!f) { f = { name: fo, tracks: [] }; folders.set(fo, f); } f.tracks.push(v); }
    }
    for (const a of albums.values()) a.tracks.sort((x, y) => (meta[x.id]?.tn || 0) - (meta[y.id]?.tn || 0) || x.title.localeCompare(y.title));
    const index = views.map(v => ({ id: v.id, s: C.norm([v.title, v.artist, v.album, v.folder, v.fileName].join(' ')) }));
    derived = { v: libVersion, views, albums, artists, folders, index };
    return derived;
  }

  /* ───────────── server access ───────────── */
  function unwrap(error, response) {
    if (response === undefined) { if (error instanceof Error || error?.message || error?.error || error?.description) throw error; return error; }
    if (error) throw error;
    let value = response?.result ?? response;
    for (let i = 0; i < 7 && value && !Array.isArray(value.items); i++) {
      if (typeof value === 'string') { try { value = JSON.parse(value); continue; } catch (_) { break; } }
      const next = value.data ?? value.result ?? value.response ?? value.body ?? value.payload;
      if (next === undefined || next === value) break; value = next;
    }
    if (value?.error) { const e = new Error(value.error.message || String(value.error)); e.code = value.error.code || 'MUSIC_ENDPOINT_ERROR'; e.stage = value.error.stage || 'endpoint'; throw e; }
    return value;
  }
  function callMusic(input, timeoutMs) {
    if (window.MusicV2Standalone?.call) return window.MusicV2Standalone.call(input);
    return new Promise((resolve, reject) => {
      if (!tg?.Serverless?.call) { const e = new Error('Open Sheesh\'s Phone inside Telegram (or the standalone app) to reach the music library.'); e.code = 'TELEGRAM_WEBAPP_REQUIRED'; reject(e); return; }
      let settled = false;
      const timer = setTimeout(() => { if (settled) return; settled = true; const e = new Error('The music server did not respond in time.'); e.code = 'MUSIC_REQUEST_TIMEOUT'; reject(e); }, timeoutMs || 30000);
      try { tg.Serverless.call('music', input, (error, response) => { if (settled) return; settled = true; clearTimeout(timer); try { resolve(unwrap(error, response)); } catch (err) { reject(err); } }); }
      catch (error) { clearTimeout(timer); reject(error); }
    });
  }
  const blobBytes = (blob, start, end) => {
    const part = end === undefined ? blob : blob.slice(start || 0, end);
    if (part.arrayBuffer) return part.arrayBuffer().then(x => new Uint8Array(x));
    return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(new Uint8Array(r.result)); r.onerror = () => rej(r.error); r.readAsArrayBuffer(part); });
  };
  const b64bytes = raw => { const bin = atob(raw), out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; };
  const MAX_LOCAL_AUDIO_BYTES = 256 * 1024 * 1024;
  const fail = (message, code, stage, extra) => Object.assign(new Error(message), { code, stage }, extra || {});

  async function fetchTrackBlob(t) {
    if (t.fileUrl && typeof fetch === 'function') {
      try { const res = await fetch(t.fileUrl); if (res.ok) { const b = await res.blob(); if (b && b.size > 0) return b; } } catch (_) { /* fall back to chunks */ }
    }
    const standalone = !!window.SheeshPlatform?.isStandalone || !!window.MusicV2Standalone;
    const maxBytes = standalone ? MAX_LOCAL_AUDIO_BYTES : 8 * 1024 * 1024, maxChunks = standalone ? 512 : 16;
    const chunks = []; let pos = 0, total = -1, n = 0;
    while (total < 0 || pos < total) {
      const part = await callMusic({ action: 'chunk', trackId: Number(t.id), offset: pos }, 35000);
      if (!part?.ok || typeof part.chunkBase64 !== 'string') throw fail(part?.error?.message || 'The server returned an invalid audio chunk.', part?.error?.code || 'INVALID_AUDIO_CHUNK', 'audio_chunk');
      if (total < 0) total = Number(part.totalBytes);
      if (!Number.isSafeInteger(total) || total <= 0 || total > maxBytes) throw fail('The audio file size is missing or exceeds the supported playback limit.', 'INVALID_AUDIO_SIZE', 'audio_chunk');
      if (Number(part.offset) !== pos) throw fail('The server returned an audio chunk at the wrong offset.', 'AUDIO_CHUNK_OFFSET_MISMATCH', 'audio_chunk');
      const bytes = b64bytes(part.chunkBase64); if (!bytes.length) throw fail('The server returned an empty audio chunk.', 'EMPTY_AUDIO_CHUNK', 'audio_chunk');
      chunks.push(bytes); pos += bytes.length; if (++n > maxChunks) throw fail('Too many audio chunks were required.', 'AUDIO_CHUNK_LIMIT', 'audio_chunk');
      if (part.nextOffset === null && pos !== total) throw fail('Audio download ended before the complete file arrived.', 'INCOMPLETE_AUDIO_DOWNLOAD', 'audio_chunk');
    }
    return new Blob(chunks, { type: t.mimeType || 'audio/mpeg' });
  }
  /* First bytes of a track without downloading it all (used by the background metadata scan). */
  async function readHead(t, bytes) {
    if (t.fileUrl && typeof fetch === 'function') {
      try {
        const res = await fetch(t.fileUrl, { headers: { Range: 'bytes=0-' + (bytes - 1) } });
        if (res.ok && res.body?.getReader) {
          const rd = res.body.getReader(), parts = []; let got = 0;
          while (got < bytes) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; }
          try { await rd.cancel(); } catch (_) {}
          const out = new Uint8Array(Math.min(got, bytes)); let o = 0; for (const p of parts) { const take = Math.min(p.length, out.length - o); out.set(p.subarray(0, take), o); o += take; if (o >= out.length) break; } return out;
        }
      } catch (_) { /* fall through */ }
    }
    const part = await callMusic({ action: 'chunk', trackId: Number(t.id), offset: 0 }, 20000);
    if (!part?.ok || typeof part.chunkBase64 !== 'string') throw fail('head unavailable', 'HEAD_UNAVAILABLE', 'metadata');
    return b64bytes(part.chunkBase64).subarray(0, bytes);
  }

  /* ───────────── library ───────────── */
  async function loadLibrary(opts) {
    if (loadingLib) return; loadingLib = true; libError = null; emit('lib-state');
    try {
      let incoming = [], offset = 0, pages = 0, perm = false;
      for (;;) {
        const r = await callMusic({ offset, limit: 200 });
        if (!Array.isArray(r?.items)) throw fail(r?.diagnostic?.message || 'The music service did not return a track list.', r?.diagnostic?.code || 'INVALID_MUSIC_LIBRARY_RESPONSE', 'library');
        if (r.permissionRequired) { perm = true; break; }
        incoming = incoming.concat(r.items);
        const next = Number.isSafeInteger(r.nextOffset) && r.nextOffset > offset ? r.nextOffset : null;
        if (pages === 0 && !opts?.quiet) { tracks = incoming.slice(); rebuildIndex(); bump(); }
        if (next === null || ++pages > 600) break; offset = next;
      }
      if (perm) { tracks = []; libError = { code: 'ANDROID_AUDIO_PERMISSION_REQUIRED', message: 'Allow Music and audio access so Music Pro can scan songs on this device.' }; }
      else { tracks = incoming; }
      rebuildIndex();
      const seen = new Set(); tracks = tracks.filter(t => (seen.has(Number(t.id)) ? false : (seen.add(Number(t.id)), true)));
      rebuildIndex(); bump(); libLoaded = true;
      restoreSession(); scheduleEnrich();
    } catch (error) { libError = { code: error.code || 'MUSIC_LIBRARY_LOAD_FAILED', message: error.message || String(error) }; logDiag(libError.code, libError.message, { stage: error.stage || 'library' }); }
    finally { loadingLib = false; emit('lib-state'); }
  }
  function rebuildIndex() { if (removed.size) tracks = tracks.filter(t => !removed.has(Number(t.id))); byIdMap = new Map(tracks.map(t => [Number(t.id), t])); }

  /* ───────────── artwork ───────────── */
  const IDB_NAME = 'music-pro-art';
  let idbp = null;
  const idb = () => idbp || (idbp = new Promise((res, rej) => {
    if (!window.indexedDB) { rej(new Error('no idb')); return; }
    const r = indexedDB.open(IDB_NAME, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('map'); r.result.createObjectStore('blobs'); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  }));
  const idbDo = async (store, mode, fn) => { const db = await idb(); return new Promise((res, rej) => { const tx = db.transaction(store, mode); const out = fn(tx.objectStore(store)); tx.oncomplete = () => res(out && 'result' in out ? out.result : undefined); tx.onerror = () => rej(tx.error); }); };
  let artMap = {}, artReady = null;       // key -> hash (derived artwork: embedded / local-album / provider)
  const artUrls = new Map();              // hash -> objectURL (LRU, revoked when evicted)
  function loadArtMap() {
    if (artReady) return artReady;
    artReady = idbDo('map', 'readonly', s => { const out = {}; const req = s.openCursor(); req.onsuccess = () => { const c = req.result; if (c) { out[c.key] = c.value; c.continue(); } else { out.__done = true; } }; return { get result() { return out; } }; })
      .then(o => { delete o.__done; artMap = o; }).catch(() => { artMap = ls.get('artMapFallback', {}) || {}; });
    return artReady;
  }
  async function storeArt(key, bytesOrBlob, mime) {
    await loadArtMap();
    const buf = bytesOrBlob instanceof Blob ? await blobBytes(bytesOrBlob) : bytesOrBlob;
    const hash = await C.sha1Hex(buf);                               // identical images are stored once
    if (!Object.values(artMap).includes(hash) || !artUrls.has(hash)) {
      try { await idbDo('blobs', 'readwrite', s => { s.put(new Blob([buf], { type: mime || 'image/jpeg' }), hash); }); } catch (_) { return null; }
    }
    artMap[key] = hash; try { await idbDo('map', 'readwrite', s => { s.put(hash, key); }); } catch (_) { ls.set('artMapFallback', artMap); }
    emit('art', key); return hash;
  }
  async function urlForHash(hash) {
    if (artUrls.has(hash)) { const u = artUrls.get(hash); artUrls.delete(hash); artUrls.set(hash, u); return u; }
    let blob; try { blob = await idbDo('blobs', 'readonly', s => s.get(hash)); } catch (_) { return null; }
    if (!blob) return null; const url = URL.createObjectURL(blob); artUrls.set(hash, url);
    while (artUrls.size > 160) { const [oldK, oldU] = artUrls.entries().next().value; artUrls.delete(oldK); URL.revokeObjectURL(oldU); }
    return url;
  }
  /* Priority: 1 user cover · 2 embedded track art · 3 existing local album art · 4 provider art · 5 generated. */
  async function getArt(t) {
    const v = t.albumKey ? t : V(t); if (!v) return { url: '', kind: 'none' };
    await loadArtMap();
    const uc = covers['tr:' + v.id] || covers['al:' + v.albumKey]; if (uc) return { url: uc, kind: 'user' };
    const tryKey = async (k, kind) => { const h = artMap[k]; if (h) { const u = await urlForHash(h); if (u) return { url: u, kind }; } return null; };
    return (await tryKey('tr:' + v.id, 'embedded')) || (await tryKey('ea:' + v.albumKey, 'album')) || (await tryKey('net:' + v.albumKey, 'provider'))
      || { url: C.generatedArt(v.albumKey + v.id, v.title, v.artist), kind: 'generated' };
  }
  const nativeArt = async t => { try { const u = await window.MusicV2Standalone?.albumArt?.(t.id); return u || ''; } catch (_) { return ''; } };

  async function shrinkImage(bytes, mime, max) {
    try {
      const blob = new Blob([bytes], { type: mime }); const bmp = await createImageBitmap(blob);
      const s = Math.min(1, max / Math.max(bmp.width, bmp.height)); if (s >= 1 && bytes.length < 400000) { bmp.close?.(); return { bytes, mime }; }
      const cv = doc.createElement('canvas'); cv.width = Math.round(bmp.width * s); cv.height = Math.round(bmp.height * s); cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height); bmp.close?.();
      const out = await new Promise(r => cv.toBlob(r, 'image/jpeg', 0.86)); if (!out) return { bytes, mime };
      return { bytes: new Uint8Array(await out.arrayBuffer()), mime: 'image/jpeg' };
    } catch (_) { return { bytes, mime }; }
  }

  /* ───────────── metadata scan (format + embedded tags + embedded artwork) ───────────── */
  async function analyzeHead(t, head, readMore) {
    const det = C.detectFormat(head, { name: t.fileName, mime: t.mimeType });
    let bytes = head; const span = C.tagSpan(head);
    if (span > head.length && readMore) { try { bytes = await readMore(span); } catch (_) {} }
    const tags = C.parseTags(bytes, det.format);
    const m = meta[t.id] = { f: det.format, fl: det.label, note: det.note || '', src: det.source, alb: tags.album || '', yr: tags.year || '', gen: tags.genre || '', ti: tags.title || '', ar: tags.artist || '', tn: tags.track || 0, art: tags.picture ? 'emb' : 'none', ts: Date.now() };
    if (tags.picture) {
      const sm = await shrinkImage(tags.picture.data, tags.picture.mime, 800);
      const h = await storeArt('tr:' + t.id, sm.bytes, sm.mime);
      const alb = tags.album || t.album; if (h && alb) { const ak = albumKeyOf({ albumArtist: tags.albumArtist, artist: t.artist || tags.artist, album: alb }); if (!artMap['ea:' + ak]) { artMap['ea:' + ak] = h; try { await idbDo('map', 'readwrite', s => { s.put(h, 'ea:' + ak); }); } catch (_) {} } }
    }
    metaDirty = true; return m;
  }
  let metaDirty = false;
  const flushMeta = () => { if (metaDirty) { metaDirty = false; ls.set('meta', meta); } };
  setInterval(flushMeta, 5000);

  let enrichTimer = 0, enriching = false;
  function scheduleEnrich() { if (!settings.autoRefresh || enrichTimer) return; enrichTimer = setTimeout(() => { enrichTimer = 0; enrich(); }, 1500); }
  async function enrich(force) {
    if (enriching) return; enriching = true;
    try {
      const canScan = !!(window.SheeshPlatform?.isStandalone || window.MusicV2Standalone);
      await loadArtMap();
      let n = 0;
      for (const t of tracks) {
        if (document.hidden) break;
        if (meta[t.id] && !force) continue;
        if (!canScan && !t.fileUrl) continue;
        try { const head = await readHead(t, 256 * 1024); await analyzeHead(t, head, span => readHead(t, span)); }
        catch (e) { meta[t.id] = { f: '', fl: '', alb: '', art: 'err', ts: Date.now() }; metaDirty = true; }
        if (++n % 15 === 0) { bump(); flushMeta(); await new Promise(r => setTimeout(r, 40)); }
      }
      if (n) { bump(); flushMeta(); }
      queueNetArt();
    } finally { enriching = false; }
  }
  const netQueue = []; let netBusy = false;
  function queueNetArt(force) {
    if (!settings.onlineArt || !navigator.onLine) return;
    for (const a of lib().albums.values()) {
      const k = a.key; if (netQueue.some(x => x.key === k)) continue;
      if (covers['al:' + k] || artMap['ea:' + k] || artMap['net:' + k] || a.tracks.some(x => covers['tr:' + x.id] || artMap['tr:' + x.id])) continue;
      const miss = ls.get('netMiss', {}); if (!force && miss[k] && Date.now() - miss[k] < 14 * 864e5) continue;
      if (!C.norm(a.artist) || a.artist === 'Unknown artist') continue;
      netQueue.push({ key: k, artist: a.artist, album: a.single ? '' : a.name, title: a.single ? a.tracks[0].title : '' });
    }
    pumpNet();
  }
  async function pumpNet() {
    if (netBusy) return; netBusy = true;
    try {
      while (netQueue.length && settings.onlineArt && navigator.onLine) {
        const j = netQueue.shift(); const miss = ls.get('netMiss', {});
        try {
          const entity = j.album ? 'album' : 'song';
          const term = encodeURIComponent((j.artist + ' ' + (j.album || j.title)).trim());
          const res = await fetch('https://itunes.apple.com/search?media=music&entity=' + entity + '&limit=10&term=' + term);
          const data = res.ok ? await res.json() : { results: [] };
          const results = (data.results || []).map(r => entity === 'song' ? Object.assign({}, r, { collectionName: r.trackName }) : r);
          const m = C.bestArtworkMatch(results, { artist: j.artist, album: j.album || j.title });
          if (m) { const img = await fetch(m.url); if (img.ok) { const blob = await img.blob(); await storeArt('net:' + j.key, blob, blob.type || 'image/jpeg'); delete miss[j.key]; } else miss[j.key] = Date.now(); }
          else miss[j.key] = Date.now();
        } catch (_) { /* offline or rate limited: try again later, do not mark as a miss */ }
        ls.set('netMiss', miss); await new Promise(r => setTimeout(r, 3500));
      }
    } finally { netBusy = false; emit('art', 'net'); }
  }
  async function refreshArtwork(scope) { // scope: {track}|{album}|{all}
    const list = scope.track ? [scope.track] : scope.album ? scope.album.tracks : tracks.map(V);
    toast('Refreshing artwork…', 'loading');
    for (const v of list) { const t = byId(v.id); if (!t) continue; try { const head = await readHead(t, 256 * 1024); await analyzeHead(t, head, span => readHead(t, span)); } catch (_) {} }
    const miss = ls.get('netMiss', {});
    const albums = scope.track ? [lib().albums.get(V(scope.track).albumKey)] : scope.album ? [scope.album] : [...lib().albums.values()];
    for (const a of albums) if (a) delete miss[a.key]; ls.set('netMiss', miss);
    bump(); flushMeta(); queueNetArt(true); toast('Artwork refreshed — your own covers are never replaced.', 'info');
  }
  function setUserCover(key, dataUrl) { if (dataUrl) covers[key] = dataUrl; else delete covers[key]; if (!ls.set('covers', covers)) { toast('Not enough storage for this cover.', 'error'); return false; } emit('art', key); return true; }
  function missingArtworkAlbums() { return [...lib().albums.values()].filter(a => !covers['al:' + a.key] && !artMap['ea:' + a.key] && !artMap['net:' + a.key] && !a.tracks.some(x => covers['tr:' + x.id] || artMap['tr:' + x.id])); }

  /* ───────────── playback engine ───────────── */
  const mkAudio = () => { const a = doc.createElement('audio'); a.preload = 'auto'; a.setAttribute('playsinline', ''); a.className = 'mp-audio'; root.appendChild(a); return a; };
  const els = [mkAudio(), mkAudio()]; let ai = 0;
  const A = () => els[ai], B = () => els[1 - ai];
  const blobs = new Map(), pending = new Map();
  let xfFor = null, prebuf = null, fading = null, entry = null, lastTick = 0, lastSave = 0, needEntry = false;

  async function urlFor(t) {
    const e = blobs.get(t.id); if (e) { e.ts = Date.now(); return e.url; }
    if (!pending.has(t.id)) {
      pending.set(t.id, (async () => {
        const raw = await fetchTrackBlob(t);
        const head = await blobBytes(raw, 0, 262144);
        const m = await analyzeHead(t, head, span => blobBytes(raw, 0, Math.min(span, raw.size))).catch(() => meta[t.id]);
        const det = C.detectFormat(head, { name: t.fileName, mime: t.mimeType });
        const play = C.playability(det.format, s => els[0].canPlayType(s));
        if (play.status === 'unsupported') throw fail(play.reason, 'FORMAT_UNSUPPORTED', 'format_check', { format: det });
        // Only the in-memory playback MIME hint is corrected; the stored file is never touched or renamed.
        const blob = det.mime && raw.type !== det.mime ? raw.slice(0, raw.size, det.mime) : raw;
        const url = URL.createObjectURL(blob); blobs.set(t.id, { url, ts: Date.now() }); gcBlobs(); bump(); flushMeta();
        return url;
      })().finally(() => pending.delete(t.id)));
    }
    return pending.get(t.id);
  }
  function gcBlobs() {
    const keep = new Set([cur, prebuf?.id, q.order[q.cursor + 1], q.order[q.cursor - 1]].filter(x => x != null).map(Number));
    if (blobs.size <= 5) return;
    for (const [id, e] of [...blobs.entries()].sort((a, b) => a[1].ts - b[1].ts)) { if (blobs.size <= 5) break; if (keep.has(Number(id))) continue; URL.revokeObjectURL(e.url); blobs.delete(id); }
  }
  const effVol = () => Math.max(0, Math.min(1, Number(settings.volume)));
  function applyRate(el) { el.defaultPlaybackRate = settings.speed; el.playbackRate = settings.speed; }

  async function playAt(i, o) {
    const opts = o || {}; const id = q.order[i]; const t = byId(id); if (!t) return;
    q.cursor = i; cur = Number(id); const my = ++token; loadingId = cur; lastError = null; emit('track');
    try {
      ensureSessionOwned();
      let target;
      if (prebuf && prebuf.id === cur && prebuf.el !== A()) { target = prebuf.el; prebuf = null; }
      else {
        target = B(); target.pause(); const url = await urlFor(t); if (my !== token) return;
        target.src = url; target.load();
      }
      if (my !== token) return;
      const old = A(); const crossing = !!opts.fade && !old.paused && !old.ended && !!old.src;
      if (!crossing) old.pause();
      applyRate(target); if (opts.resume) { try { target.currentTime = opts.resume; } catch (_) {} } else { try { target.currentTime = 0; } catch (_) {} }
      target.volume = crossing ? 0 : effVol();
      ai = els.indexOf(target); needEntry = true; entry = null;
      // WebView owns audio focus for its media elements. A second native focus
      // request competes with that same WebView and can pause our own playback.
      if (opts.autoplay === false) { loadingId = null; emit('state'); return; }
      await target.play();
      if (crossing) startFade(old, target, Math.max(1, settings.crossfade)); else { old.removeAttribute('src'); }
      verified[cur] = 'ok'; lastError = null;
      scheduleNextPrep(); saveSession(true);
    } catch (error) {
      if (my !== token) return;
      handlePlayError(t, error, opts);
    } finally { if (my === token) { loadingId = null; emit('state'); } }
  }
  function handlePlayError(t, error, opts) {
    const v = V(t), det = meta[t.id] ? { label: meta[t.id].fl } : null;
    const message = error.code === 'FORMAT_UNSUPPORTED' ? error.message : (error.name === 'NotAllowedError' ? 'Playback was blocked. Tap play to start.' : error.name === 'NotSupportedError' ? C.describePlaybackError(4, det, null) : (error.message || 'The audio could not be played.'));
    verified[t.id] = message; lastError = { id: t.id, message, code: error.code || error.name || 'PLAYBACK_FAILED', stack: String(error.stack || '').split('\n').slice(0, 3).join(' | ') };
    logDiag(lastError.code, message, { trackId: t.id, title: v.title, fileName: t.fileName || '', mimeType: t.mimeType || '', format: meta[t.id]?.f || '', fileSize: t.fileSize || 0 });
    toast(v.title + ': ' + message, 'error'); emit('state');
    if (opts.auto && q.order.length > 1 && (opts.skipped || 0) < q.order.length) { const n = C.advance(q, 1, settings.repeat === 'one' ? 'all' : settings.repeat, true); if (n >= 0 && n !== q.cursor) playAt(n, { auto: true, skipped: (opts.skipped || 0) + 1 }); }
  }
  function startFade(from, to, secs) {
    if (fading) { clearInterval(fading.timer); fading.from.pause(); }
    const t0 = performance.now(), ms = secs * 1000;
    fading = { from, to, timer: setInterval(() => {
      const p = Math.min(1, (performance.now() - t0) / ms), v = effVol();
      from.volume = Math.max(0, v * Math.cos(p * Math.PI / 2)); to.volume = Math.max(0, v * Math.sin(p * Math.PI / 2));
      if (p >= 1) { clearInterval(fading.timer); from.pause(); from.removeAttribute('src'); fading = null; to.volume = v; }
    }, 80) };
  }
  /* Gapless: pre-buffer the next track on the idle element so it can start the instant the current one ends. */
  let prepTimer = 0;
  function scheduleNextPrep() {
    clearTimeout(prepTimer); prebuf = prebuf && prebuf.id === nextId() ? prebuf : null;
    prepTimer = setTimeout(async () => {
      const nid = nextId(); if (nid == null || (prebuf && prebuf.id === nid) || !settings.gapless) return;
      const t = byId(nid); if (!t) return;
      try { const url = await urlFor(t); const el = B(); if (cur == null || nextId() !== nid) return; el.src = url; el.load(); applyRate(el); el.volume = 0; prebuf = { id: nid, el }; } catch (_) { /* the real attempt reports the error */ }
    }, 1500);
  }
  const nextId = () => { const n = C.advance(q, 1, settings.repeat, true); return n < 0 || settings.repeat === 'one' ? null : q.order[n]; };

  function onEnded(el) {
    if (el !== A()) return;
    flushListen(); sleepCheckEnd();
    const n = C.advance(q, 1, settings.repeat, true);
    if (n < 0) { emit('state'); saveSession(true); return; }
    if (settings.repeat === 'one') { el.currentTime = 0; el.play().catch(() => {}); needEntry = true; entry = null; return; }
    playAt(n, { auto: true });
  }
  function onTime(el) {
    if (el !== A()) return;
    const now = performance.now();
    if (entry && !el.paused && lastTick && now - lastTick < 2500) C.addListen(entry, (now - lastTick) / 1000);
    lastTick = now;
    const x = Number(settings.crossfade) || 0, d = el.duration;
    if (x > 0 && !fading && xfFor !== cur && isFinite(d) && d > x * 2 + 2 && d - el.currentTime <= x && settings.repeat !== 'one') {
      xfFor = cur; // one trigger per track: timeupdate keeps firing while the next track is still loading
      const n = C.advance(q, 1, settings.repeat, true); if (n >= 0 && n !== q.cursor) playAt(n, { auto: true, fade: true });
    }
    if (performance.now() - lastSave > 5000) saveSession(false);
    emit('time');
  }
  function onPlaying(el) {
    if (el !== A()) return;
    if (externalSession) { const previous = externalSession; externalSession = null; metaFor = null; previous.onInterrupted?.(); }
    lastTick = performance.now();
    if (needEntry && cur != null) {
      needEntry = false; const t = byId(cur), v = V(t);
      entry = C.startEntry(history, v, Date.now()); history = C.trimHistory(history, 4000); saveHistory();
    }
    emit('state'); updateSession();
  }
  function flushListen() { lastTick = 0; saveHistory(); }
  let histTimer = 0; function saveHistory() { clearTimeout(histTimer); histTimer = setTimeout(() => ls.set('history', history), 600); }
  for (const el of els) {
    el.addEventListener('ended', () => onEnded(el)); el.addEventListener('timeupdate', () => onTime(el)); el.addEventListener('playing', () => onPlaying(el));
    el.addEventListener('pause', () => { if (el === A()) { flushListen(); saveSession(true); emit('state'); updateSession(); } });
    el.addEventListener('play', () => { if (el === A()) emit('state'); });
    el.addEventListener('loadedmetadata', () => { if (el === A()) { emit('time'); updateSession(); } });
    el.addEventListener('seeked', () => { if (el === A()) updateSession(); });
    el.addEventListener('ratechange', () => { if (el === A()) updateSession(); });
    el.addEventListener('waiting', () => { if (el === A()) emit('state'); });
    el.addEventListener('error', () => {
      if (el !== A() || !el.getAttribute('src')) return; const t = byId(cur); if (!t) return;
      const fm = meta[t.id]; const play = fm?.f ? C.playability(fm.f, s => el.canPlayType(s)) : null;
      handlePlayError(t, Object.assign(new Error(C.describePlaybackError(el.error?.code, fm ? { label: fm.fl } : null, play)), { code: 'MEDIA_ERROR_' + (el.error?.code || 0) }), { auto: true });
    });
  }
  const playing = () => { const a = A(); return !!cur && !a.paused && !a.ended && !!a.src; };
  const curEl = () => A();
  const duration = () => { const d = A().duration; return isFinite(d) && d > 0 ? d : Number(byId(cur)?.duration) || 0; };

  function setQueue(ids, startId, ctx, opts) {
    const clean = ids.map(Number).filter(id => byId(id));
    if (!clean.length) return false;
    if (q.order.length && !(opts && opts.noHistory)) { qHistory.unshift({ t: Date.now(), label: queueCtx || 'Queue', ids: q.order.slice(0, 300) }); qHistory = qHistory.slice(0, 12); ls.set('qHistory', qHistory); }
    q = C.makeQueue(clean, startId != null ? startId : clean[0], settings.shuffle); queueCtx = ctx || ''; prebuf = null; emit('queue'); return true;
  }
  function playContext(ids, startId, ctx, shuffleOverride) {
    if (shuffleOverride !== undefined && shuffleOverride !== settings.shuffle) { settings.shuffle = shuffleOverride; setSetting('shuffle', shuffleOverride); }
    if (!setQueue(ids, startId, ctx)) return Promise.resolve();
    return playAt(q.cursor);
  }
  function toggle() {
    const a = A(); ensureSessionOwned();
    if (!cur && q.order.length) return playAt(Math.max(0, q.cursor), { resume: pendingSeek }); // restored session
    if (!cur) { const l = lib().views; if (l.length) return playContext(l.map(v => v.id), l[0].id, 'Library'); return; }
    if (!a.src) return playAt(q.cursor, { resume: pendingSeek });
    if (a.paused) { lastTick = performance.now(); ctxResume(); return a.play().catch(e => handlePlayError(byId(cur), e, {})); }
    a.pause();
  }
  const pause = () => { const a = A(); if (!a.paused) a.pause(); };
  const resume = () => { const a = A(); if (a.paused && a.src) a.play().catch(() => {}); else if (!cur) toggle(); };
  function next(auto) { const n = C.advance(q, 1, settings.repeat === 'one' ? 'all' : settings.repeat, !!auto); if (n >= 0) { playAt(n, { auto: !!auto }); } }
  function previous() { const a = A(); if (a.currentTime > 3 || q.cursor <= 0 && settings.repeat === 'off') { a.currentTime = 0; return; } const n = C.advance(q, -1, settings.repeat === 'one' ? 'all' : settings.repeat, false); if (n >= 0) playAt(n); }
  function seek(sec) { const a = A(); if (Number.isFinite(sec) && a.src) { a.currentTime = Math.max(0, Math.min(duration() || sec, sec)); emit('time'); } }
  function setShuffleMode(on) { setSetting('shuffle', !!on); C.setShuffle(q, !!on); prebuf = null; emit('queue'); scheduleNextPrep(); }
  function cycleRepeat() { setSetting('repeat', settings.repeat === 'off' ? 'all' : settings.repeat === 'all' ? 'one' : 'off'); scheduleNextPrep(); }
  function setSpeed(v) { setSetting('speed', v); els.forEach(applyRate); updateSession(); }
  function setVolume(v) { setSetting('volume', Math.max(0, Math.min(1, v))); if (!fading) els.forEach((e, i) => { if (i === ai) e.volume = effVol(); }); }
  /* queue ops */
  const qOp = fn => { fn(); prebuf = null; emit('queue'); scheduleNextPrep(); saveSession(true); };
  const playNextInsert = id => qOp(() => { if (!q.order.length) setQueue([id], id, 'Queue', { noHistory: true }); else C.queueInsertNext(q, id); });
  const addToQueue = id => qOp(() => { if (!q.order.length) setQueue([id], id, 'Queue', { noHistory: true }); else C.queueAppend(q, id); });
  const queueMoveItem = (f, t) => qOp(() => C.queueMove(q, f, t));
  function queueRemoveItem(i) { const wasCur = i === q.cursor; qOp(() => C.queueRemove(q, i)); if (wasCur) { if (q.cursor >= 0 && q.order.length) playAt(q.cursor); else { A().pause(); A().removeAttribute('src'); cur = null; emit('track'); } } }
  const queueClear = () => qOp(() => C.queueClearUpcoming(q));
  function playQueueIndex(i) { playAt(i); }
  function restoreQueueFromHistory(i) { const h = qHistory[i]; if (h) { setQueue(h.ids, h.ids[0], h.label); playAt(0); } }

  /* sleep timer */
  function setSleep(mins) {
    clearInterval(sleep.timer); sleep = { mode: 0, endsAt: 0, timer: null };
    if (mins === -1) sleep.mode = -1;
    else if (mins > 0) { sleep.mode = mins; sleep.endsAt = Date.now() + mins * 60000; sleep.timer = setInterval(sleepTick, 1000); }
    emit('sleep');
  }
  function sleepTick() {
    const left = sleep.endsAt - Date.now(); if (left <= 0) { A().pause(); els.forEach(e => { e.volume = effVol(); }); setSleep(0); toast('Sleep timer — music stopped'); return; }
    if (left < 12000 && !A().paused) A().volume = Math.max(0, effVol() * left / 12000); emit('sleep');
  }
  function sleepCheckEnd() { if (sleep.mode === -1) { setSleep(0); A().pause(); toast('Sleep timer — stopped after this track'); } }

  /* ───────────── Web Audio graph (EQ + real spectrum), created on demand ───────────── */
  let graph = null;
  const EQ_BANDS = [60, 230, 910, 3600, 14000];
  const audioSupported = !!(window.AudioContext || window.webkitAudioContext);
  function ensureGraph() {
    if (graph || !audioSupported) return graph;
    try {
      const AC = window.AudioContext || window.webkitAudioContext; const ctx = new AC();
      const filters = EQ_BANDS.map((f, i) => { const b = ctx.createBiquadFilter(); b.type = i === 0 ? 'lowshelf' : i === 4 ? 'highshelf' : 'peaking'; b.frequency.value = f; b.Q.value = 1; b.gain.value = settings.eqOn ? (settings.eq[i] || 0) : 0; return b; });
      const an = ctx.createAnalyser(); an.fftSize = 256; an.smoothingTimeConstant = 0.78;
      filters.reduce((p, n) => (p.connect(n), n)); filters[filters.length - 1].connect(an); an.connect(ctx.destination);
      for (const el of els) ctx.createMediaElementSource(el).connect(filters[0]);
      graph = { ctx, filters, an, data: new Uint8Array(an.frequencyBinCount) };
      ctx.addEventListener?.('statechange', () => { if (graph && playing() && ctx.state !== 'running') ctx.resume().catch(() => {}); });
    } catch (e) { graph = null; logDiag('WEBAUDIO_UNAVAILABLE', e.message); }
    return graph;
  }
  const ctxResume = () => { if (graph && graph.ctx.state !== 'running') graph.ctx.resume().catch(() => {}); };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) ctxResume(); else { saveSession(true); flushMeta(); } });
  window.addEventListener('pagehide', () => { saveSession(true); flushMeta(); ls.set('history', history); });
  function setEq(i, gain) { const eq = settings.eq.slice(); eq[i] = gain; setSetting('eq', eq); if (graph && settings.eqOn) graph.filters[i].gain.value = gain; }
  function setEqOn(on) { setSetting('eqOn', !!on); if (on) ensureGraph(); if (graph) graph.filters.forEach((f, i) => { f.gain.value = on ? (settings.eq[i] || 0) : 0; }); }
  /* Real frequency data in N log-spaced bars (0..1) or null when no analyser is attached. */
  function levels(n) {
    if (!graph || graph.ctx.state !== 'running') return null;
    graph.an.getByteFrequencyData(graph.data); const d = graph.data, out = new Float32Array(n), max = d.length - 1;
    for (let i = 0; i < n; i++) { const a = Math.floor(Math.pow(i / n, 1.8) * max * 0.85), b = Math.max(a + 1, Math.floor(Math.pow((i + 1) / n, 1.8) * max * 0.85)); let s = 0; for (let k = a; k < b; k++) s += d[k]; out[i] = Math.min(1, (s / (b - a) / 255) * 1.35); }
    return out;
  }
  const hasAnalyser = () => !!graph && graph.ctx.state === 'running';

  /* ───────────── persistent playback session ───────────── */
  let pendingSeek = 0, restored = false;
  function saveSession(force) {
    if (!force && performance.now() - lastSave < 4000) return; lastSave = performance.now();
    if (!q.order.length) return;
    ls.set('session', { ids: q.order.slice(0, 2000), base: q.base.slice(0, 2000), cursor: q.cursor, pos: cur ? Math.floor(A().currentTime || 0) : 0, ctx: queueCtx });
  }
  function restoreSession() {
    if (restored || !tracks.length) return; restored = true;
    const s = ls.get('session', null); if (!s || !Array.isArray(s.ids)) return;
    const ids = s.ids.filter(id => byId(id)); if (!ids.length) return;
    const curId = s.ids[s.cursor]; q = { base: (s.base || ids).filter(id => byId(id)), order: ids, cursor: Math.max(0, ids.indexOf(curId)), shuffle: !!settings.shuffle }; queueCtx = s.ctx || '';
    cur = null; pendingSeek = Number(s.pos) || 0; emit('queue'); emit('track');
  }

  /* ───────────── media session — single owner ───────────── */
  const SESSION_OWNER = 'music-pro';
  window.__MusicSessionOwner = SESSION_OWNER;
  let sessionBound = false, metaFor = null, artReqId = 0, externalSession = null;
  const sessionAction = (name, fallback) => detail => externalSession ? externalSession.actions?.[name]?.(detail) : fallback(detail);
  function claimExternalSession(owner) {
    if (!owner || !owner.actions) return false;
    pause(); externalSession = owner; artReqId++; bindSession(); return true;
  }
  function releaseExternalSession(owner) {
    if (externalSession !== owner) return; externalSession = null; metaFor = null; updateSession();
  }
  function updateExternalSession(owner, metadata, state) {
    if (externalSession !== owner) return; const ms = navigator.mediaSession; if (!ms) return;
    try { if (metadata && window.MediaMetadata) ms.metadata = new window.MediaMetadata(metadata); else if (!metadata) ms.metadata = null; ms.playbackState = state; } catch (_) {}
  }
  function bindSession() {
    const ms = navigator.mediaSession; if (!ms || sessionBound) return; sessionBound = true;
    const h = {
      play: sessionAction('play', () => resume()), pause: sessionAction('pause', () => pause()), previoustrack: sessionAction('previoustrack', () => previous()), nexttrack: sessionAction('nexttrack', () => next(false)), stop: sessionAction('stop', () => { pause(); }),
      seekbackward: sessionAction('seekbackward', d => seek(A().currentTime - (d?.seekOffset || 10))), seekforward: sessionAction('seekforward', d => seek(A().currentTime + (d?.seekOffset || 10))),
      seekto: sessionAction('seekto', d => { if (Number.isFinite(d?.seekTime)) seek(d.seekTime); })
    };
    for (const k of Object.keys(h)) { try { ms.setActionHandler(k, h[k]); } catch (_) {} }
  }
  function ensureSessionOwned() { bindSession(); }
  async function rasterize(url) {
    if (!url.startsWith('data:image/svg')) return url;
    try {
      const img = new Image(); img.src = url; await img.decode(); const cv = doc.createElement('canvas'); cv.width = cv.height = 512; cv.getContext('2d').drawImage(img, 0, 0, 512, 512);
      const blob = await new Promise(r => cv.toBlob(r, 'image/png')); return blob ? URL.createObjectURL(blob) : url;
    } catch (_) { return url; }
  }
  const sessArt = new Map();
  async function updateSession() {
    const ms = navigator.mediaSession; if (!ms || externalSession) return; bindSession();
    if (!settings.mediaControls) { try { ms.playbackState = 'none'; ms.metadata = null; metaFor = null; } catch (_) {} return; }
    const t = byId(cur); const v = V(t);
    try {
      if (v && window.MediaMetadata) {
        if (metaFor !== v.id + '|' + v.title) {
          metaFor = v.id + '|' + v.title; const rid = ++artReqId;
          ms.metadata = new window.MediaMetadata({ title: v.title, artist: v.artist || 'Unknown artist', album: v.album || queueCtx || 'Music Pro', artwork: [] });
          const art = await getArt(v); let u = sessArt.get(art.url); if (!u) { u = await rasterize(art.url); sessArt.set(art.url, u); if (sessArt.size > 12) { const [k, val] = sessArt.entries().next().value; sessArt.delete(k); if (val.startsWith('blob:')) URL.revokeObjectURL(val); } }
          if (rid === artReqId && !externalSession && cur === v.id) ms.metadata = new window.MediaMetadata({ title: v.title, artist: v.artist || 'Unknown artist', album: v.album || queueCtx || 'Music Pro', artwork: [{ src: u, sizes: '512x512', type: u.startsWith('data:image/svg') ? 'image/svg+xml' : 'image/png' }] });
        }
      } else if (!v) { ms.metadata = null; metaFor = null; }
      ms.playbackState = v ? (A().paused ? 'paused' : 'playing') : 'none';
      const d = duration(); if (v && d && ms.setPositionState) ms.setPositionState({ duration: d, playbackRate: A().playbackRate || 1, position: Math.min(A().currentTime || 0, d) });
    } catch (_) { /* position state can throw on odd durations */ }
  }
  // Native audio-focus loss (calls, other players): pause once, never auto-resume loudly.

  /* ───────────── favourites / history / stats ───────────── */
  function toggleFav(id) { id = Number(id); if (favs.has(id)) favs.delete(id); else favs.add(id); ls.set('favs', [...favs]); emit('favs'); }
  function toggleFavArtist(name) { const k = C.norm(name); if (favArtists.has(k)) favArtists.delete(k); else favArtists.add(k); ls.set('favArtists', [...favArtists]); emit('favs'); }
  function togglePinAlbum(key) { if (pinAlbums.has(key)) pinAlbums.delete(key); else pinAlbums.add(key); ls.set('pinAlbums', [...pinAlbums]); emit('favs'); }
  function clearHistory(scope) {
    if (scope === 'all') { history = []; recentSeed = []; legacyPlays = {}; ls.set('recentSeed', []); ls.set('legacyPlays', {}); } else history = history.filter(e => !C.isReal(e));
    ls.set('history', history); emit('history');
  }
  const stats = () => {
    const tm = id => { const t = byId(id); return t && V(t); };
    return {
      counts: C.playCounts(history, legacyPlays), last: C.lastPlayedMap(history), total: C.totalListening(history),
      artists: C.topArtists(history, { legacy: legacyPlays, trackMeta: tm }), albums: C.topAlbums(history, { legacy: legacyPlays, trackMeta: tm }),
      weeks: C.timeByBucket(history, 'week', Date.now()), months: C.timeByBucket(history, 'month', Date.now()), discovered: C.discoveredTracks(history, 20)
    };
  };
  function resumeCandidates() { // "Continue listening": the restored/last queue position if it is mid-track
    const s = ls.get('session', null); if (!s || !s.pos || s.pos < 10) return null; const id = s.ids?.[s.cursor]; const t = byId(id); return t ? { track: V(t), pos: s.pos } : null;
  }

  /* ───────────── playlists (server snapshot, revision-checked) ───────────── */
  async function loadPlaylists() {
    try { const r = await callMusic({ action: 'playlists' }); playlists = C.normalizePlaylists(r?.playlists); plRevision = Number(r?.revision) || 0; emit('playlists'); }
    catch (e) { logDiag('PLAYLIST_LOAD_FAILED', e.message || String(e)); }
  }
  const serialisePl = p => ({ id: p.id, name: p.name, trackIds: p.trackIds, createdAt: p.createdAt || Date.now(), updatedAt: p.updatedAt || p.createdAt || Date.now(), description: p.description || '', pinned: !!p.pinned, color: p.color == null ? undefined : p.color, hasCover: !!covers['pl:' + p.id] });
  function savePlaylists(next) {
    const run = async () => {
      const list = C.normalizePlaylists(next).slice(0, C.MAX_PLAYLISTS).map(serialisePl);
      try {
        const r = await callMusic({ action: 'savePlaylists', playlists: list, revision: plRevision });
        if (r?.conflict) { await loadPlaylists(); toast('Playlists were updated elsewhere — refreshed. Please retry.', 'warning'); return false; }
        if (!r?.ok) throw new Error('Playlist save was rejected.');
        playlists = list; plRevision = r.revision; emit('playlists'); return true;
      } catch (e) { logDiag('PLAYLIST_SAVE_FAILED', e.message || String(e)); toast('Could not save playlists: ' + (e.message || 'error'), 'error'); return false; }
    };
    plBusy = plBusy.then(run, run); return plBusy;
  }
  const plById = id => playlists.find(p => p.id === id);
  const touch = (p, patch) => Object.assign({}, p, patch, { updatedAt: Date.now() });
  const updatePl = (id, patch) => savePlaylists(playlists.map(p => p.id === id ? touch(p, patch) : p));
  async function createPlaylist(name, ids, description) {
    name = String(name || '').trim().slice(0, 80); if (!name) return null;
    if (playlists.length >= C.MAX_PLAYLISTS) { toast('You can have up to ' + C.MAX_PLAYLISTS + ' playlists.', 'warning'); return null; }
    if (playlists.some(p => C.norm(p.name) === C.norm(name))) { toast('You already have a playlist with that name.', 'warning'); return null; }
    const p = { id: C.newId(), name, trackIds: [...new Set((ids || []).map(Number))].slice(0, C.MAX_TRACKS_PER_PLAYLIST), createdAt: Date.now(), updatedAt: Date.now(), description: String(description || '').slice(0, 300), pinned: false };
    return (await savePlaylists([...playlists, p])) ? p : null;
  }
  async function addToPlaylist(plId, trackIds) {
    const p = plById(plId); if (!p) return false; const have = new Set(p.trackIds.map(Number)); const add = trackIds.map(Number).filter(id => !have.has(id));
    if (!add.length) { toast('Already in ' + p.name, 'info'); return true; }
    if (p.trackIds.length + add.length > C.MAX_TRACKS_PER_PLAYLIST) { toast('Playlists can hold up to ' + C.MAX_TRACKS_PER_PLAYLIST + ' songs.', 'warning'); return false; }
    const ok = await updatePl(plId, { trackIds: [...p.trackIds, ...add] }); if (ok) toast('Added ' + add.length + ' to ' + p.name); return ok;
  }
  const removeFromPlaylist = (plId, id) => { const p = plById(plId); return p && updatePl(plId, { trackIds: p.trackIds.filter(x => Number(x) !== Number(id)) }); };
  const reorderPlaylist = (plId, from, to) => { const p = plById(plId); return p && updatePl(plId, { trackIds: C.reorder(p.trackIds, from, to) }); };
  const renamePlaylist = (plId, name) => { name = String(name || '').trim().slice(0, 80); if (!name) return false; if (playlists.some(p => p.id !== plId && C.norm(p.name) === C.norm(name))) { toast('You already have a playlist with that name.', 'warning'); return false; } return updatePl(plId, { name }); };
  const deletePlaylist = async plId => { const ok = await savePlaylists(playlists.filter(p => p.id !== plId)); if (ok) { delete covers['pl:' + plId]; ls.set('covers', covers); } return ok; };
  const duplicatePl = plId => { const p = plById(plId); if (!p) return false; return savePlaylists([...playlists, C.duplicatePlaylist(p, playlists.map(x => x.name), Date.now())]); };
  const togglePinPl = plId => { const p = plById(plId); return p && updatePl(plId, { pinned: !p.pinned }); };
  const queueToPlaylist = name => createPlaylist(name, q.order, 'Saved from the queue');

  /* ───────────── metadata editor (non-destructive: stored in Music Pro, files untouched) ───────────── */
  function editTrack(id, patch) { edits[id] = Object.assign({}, edits[id] || {}, patch); ls.set('edits', edits); bump(); updateSession(); metaFor = null; }
  function editAlbum(key, patch) { const a = lib().albums.get(key); if (!a) return; for (const v of a.tracks) { const e = Object.assign({}, edits[v.id] || {}); if (patch.album !== undefined) e.album = patch.album; if (patch.artist !== undefined) e.artist = patch.artist; if (patch.year !== undefined) e.year = patch.year; edits[v.id] = e; } ls.set('edits', edits); bump(); }

  /* ───────────── import ───────────── */
  async function importFiles(files) {
    const list = [...(files || [])].filter(f => f && (/^audio\//.test(f.type) || /\.(mp3|m4a|aac|wav|flac|ogg|oga|opus|aif|aiff|wma|amr|mid|midi)$/i.test(f.name)));
    if (!list.length) { toast('No audio files were selected.', 'warning'); return null; }
    const importer = window.SheeshPlatform?.importLocalMusicFiles; if (!importer) { toast('Importing is not available on this device.', 'warning'); return null; }
    toast('Importing ' + list.length + ' file' + (list.length === 1 ? '' : 's') + '…', 'loading');
    try {
      const before = new Set(tracks.map(t => Number(t.id)));
      const res = await importer(list); await loadLibrary({ quiet: true });
      const added = tracks.filter(t => !before.has(Number(t.id)));
      const dups = C.findDuplicates(lib().views).filter(g => g.some(v => added.some(a => a.id === v.id))).length;
      const notes = []; if (res?.imported) notes.push('Imported ' + res.imported); if (res?.skippedDuplicates) notes.push(res.skippedDuplicates + ' identical file(s) skipped'); if (res?.failed) notes.push(res.failed + ' failed (existing library untouched)'); if (dups) notes.push(dups + ' possible duplicate(s) — see Library ▸ Duplicates');
      toast(notes.join(' · ') || 'Nothing new to import', res?.failed ? 'warning' : 'info'); return res;
    } catch (e) { toast('Import failed — your library is unchanged: ' + (e.message || e), 'error'); return null; }
  }
  async function importPlatform(kind) {
    const fn = kind === 'folder' ? window.SheeshPlatform?.importMusicFolder : window.SheeshPlatform?.importMusicFiles;
    if (!fn) { toast('Importing is not available on this device.', 'warning'); return; }
    toast('Importing…', 'loading');
    try { const res = await fn(); await loadLibrary({ quiet: true }); toast(res?.imported ? 'Imported ' + res.imported + ' track(s)' + (res.skippedDuplicates ? ' · ' + res.skippedDuplicates + ' duplicate(s) skipped' : '') : 'No new tracks imported', res?.failed ? 'warning' : 'info'); }
    catch (e) { toast('Import failed — your library is unchanged: ' + (e.message || e), 'error'); }
  }

  /* ───────────── one-time legacy migration (Music + Music v2 → Music Pro) ───────────── */
  function migrate() {
    if (ls.get('migrated.v1', null)) return;
    const legacy = {
      v1Favs: legacyGet('shytphone.music.favs.v1', []), v1Recent: legacyGet('shytphone.music.recent.v1', []), v1Prefs: legacyGet('shytphone.music.prefs.v2', {}),
      v2Liked: legacyGet('shytphone.music.v2.liked', []), v2Recent: legacyGet('shytphone.music.v2.recent', []), v2Plays: legacyGet('shytphone.music.v2.plays', {}),
      v2PlaylistMeta: legacyGet('shytphone.music.v2.playlistMeta', {}), v2Shuffle: legacyGet('shytphone.music.v2.shuffle', undefined), v2Repeat: legacyGet('shytphone.music.v2.repeat', undefined),
      v2Speed: legacyGet('shytphone.music.v2.speed', undefined), v2Volume: legacyGet('shytphone.music.v2.volume', undefined)
    };
    const touched = Object.values(legacy).some(v => v && (Array.isArray(v) ? v.length : typeof v === 'object' ? Object.keys(v).length : true));
    const r = C.migrateLegacy(legacy, { favs: [...favs], recentSeed, legacyPlays, plMeta, settings: ls.get('settingsMigrated', {}) });
    favs = new Set(r.favs); recentSeed = r.recentSeed; legacyPlays = r.legacyPlays; plMeta = r.plMeta;
    ls.set('favs', r.favs); ls.set('recentSeed', recentSeed); ls.set('legacyPlays', legacyPlays); ls.set('plMeta', plMeta);
    const own = ls.get('settings', null);
    if (!own) for (const [k, v] of Object.entries(r.settings)) if (k in DEFAULTS && typeof v === typeof DEFAULTS[k]) settings[k] = v;
    ls.set('settings', settings);
    try { if (touched && !claimOwner()) localStorage.setItem(CLAIM_KEY, SCOPE); } catch (_) {}
    ls.set('migrated.v1', { at: Date.now(), touched, report: r.report }); // original keys are intentionally left in place (rollback + backups)
    if (touched) setTimeout(() => toast('Music Pro imported your favourites, history and settings from Music & Music v2.'), 1200);
  }
  migrate();

  /* ───────────── format report (runtime decoder probe) ───────────── */
  function formatReport() {
    const probe = els[0]; const out = [];
    for (const [id, f] of Object.entries(C.FORMATS)) { if (id === 'unknown') continue; const p = C.playability(id, s => probe.canPlayType(s)); out.push({ id, label: f.label, status: p.status, level: p.level, reason: p.reason }); }
    return out;
  }
  els[0].volume = effVol(); els[1].volume = effVol();
  els.forEach(applyRate);
  window.addEventListener('online', () => queueNetArt());


  /* ───────────── removing & deleting tracks ─────────────
     Two clearly separate operations:
       removeFromLibrary(ids) – hides the tracks inside Music Pro only. The audio files are never touched and can be restored.
       deleteFiles(ids)       – permanently deletes the audio files through Android (MediaStore) or the phone's own storage bridge.
     Both then clean up every place that referenced the tracks (playlists, favourites, history, queue, covers). */
  const deleteMode = () => (window.MusicV2Standalone?.deleteTracks ? 'standalone' : window.SheeshPlatform?.deleteMusicTrack ? 'platform' : '');
  const canDeleteFiles = () => !!deleteMode();
  const cleanIds = ids => [...new Set((ids || []).map(Number).filter(n => Number.isFinite(n) && byIdMap.has(n)))];
  function dropFromQueue(set) {
    if (!q.order.some(id => set.has(Number(id)))) return;
    const curDeleted = cur != null && set.has(Number(cur)), wasPlaying = playing();
    for (let i = q.order.length - 1; i >= 0; i--) { if (set.has(Number(q.order[i])) && !(curDeleted && i === q.cursor)) C.queueRemove(q, i); }
    prebuf = null;
    if (curDeleted) {
      const i = q.order.findIndex((id, k) => k === q.cursor && set.has(Number(id)));
      if (i >= 0) {
        if (wasPlaying) { queueRemoveItem(i); return; }                       // playing: continue with the next track
        C.queueRemove(q, i); A().pause(); A().removeAttribute('src'); cur = null; emit('track'); // paused: just clear the player
      } else { A().pause(); A().removeAttribute('src'); cur = null; emit('track'); }
    }
    emit('queue'); scheduleNextPrep(); saveSession(true);
  }
  async function purgeTracks(ids, forever) {
    const set = new Set(ids.map(Number));
    dropFromQueue(set);
    let favChanged = false; for (const id of set) if (favs.delete(id)) favChanged = true;
    if (favChanged) { ls.set('favs', [...favs]); emit('favs'); }
    history = history.filter(e => !set.has(Number(e.id))); ls.set('history', history);
    recentSeed = recentSeed.filter(id => !set.has(Number(id))); ls.set('recentSeed', recentSeed);
    for (const id of set) { delete legacyPlays[id]; delete covers['tr:' + id]; if (forever) { delete meta[id]; delete edits[id]; } }
    ls.set('legacyPlays', legacyPlays); ls.set('covers', covers); if (forever) { ls.set('meta', meta); ls.set('edits', edits); }
    const touched = playlists.filter(p => p.trackIds.some(id => set.has(Number(id))));
    if (touched.length) await savePlaylists(playlists.map(p => touched.includes(p) ? Object.assign({}, p, { trackIds: p.trackIds.filter(id => !set.has(Number(id))), updatedAt: Date.now() }) : p));
    tracks = tracks.filter(t => !set.has(Number(t.id))); rebuildIndex(); bump(); emit('history'); updateSession();
  }
  /** Hide tracks from Music Pro. Files stay on the device. */
  async function removeFromLibrary(ids) {
    ids = cleanIds(ids); if (!ids.length) return { removed: [] };
    ids.forEach(id => removed.add(id)); ls.set('removed', [...removed]);
    await purgeTracks(ids, false); return { removed: ids };
  }
  const removedCount = () => removed.size;
  async function restoreRemoved() { const n = removed.size; removed = new Set(); ls.set('removed', []); await loadLibrary({ quiet: true }); return n; }
  /** Permanently delete audio files. Reports exactly what succeeded; nothing is claimed that Android did not confirm. */
  async function deleteFiles(ids) {
    ids = cleanIds(ids); const res = { requested: ids.length, deleted: [], failed: [], cancelled: false, unsupported: false, error: '' };
    if (!ids.length) return res;
    const mode = deleteMode(); if (!mode) { res.unsupported = true; res.failed = ids.slice(); return res; }
    try {
      if (mode === 'standalone') {
        const r = await window.MusicV2Standalone.deleteTracks(ids);
        res.deleted = (r?.deleted || []).map(Number).filter(id => ids.includes(id)); res.cancelled = !!r?.cancelled; res.error = r?.error || '';
      } else {
        for (const id of ids) {
          try { const r = await window.SheeshPlatform.deleteMusicTrack(id); const gone = Array.isArray(r?.deleted) ? r.deleted.map(Number).includes(id) : r?.ok !== false; if (gone) res.deleted.push(id); } catch (e) { res.error = e?.message || String(e); }
        }
      }
    } catch (e) { res.error = e?.message || String(e); logDiag('TRACK_DELETE_FAILED', res.error); }
    res.failed = ids.filter(id => !res.deleted.includes(id));
    if (res.deleted.length) await purgeTracks(res.deleted, true);
    return res;
  }

  window.__MusicPro = {
    C, root, ls, settings, setSetting, on, emit, toast, logDiag, diag,
    get tracks() { return tracks; }, get q() { return q; }, get cur() { return cur; }, get loadingId() { return loadingId; }, get lastError() { return lastError; }, get queueCtx() { return queueCtx; },
    get favs() { return favs; }, get favArtists() { return favArtists; }, get pinAlbums() { return pinAlbums; }, get history() { return history; }, get recentSeed() { return recentSeed; }, get legacyPlays() { return legacyPlays; },
    get playlists() { return playlists; }, get covers() { return covers; }, get plMeta() { return plMeta; }, get qHistory() { return qHistory; }, get sleep() { return sleep; }, get libError() { return libError; }, get libLoaded() { return libLoaded; }, get loadingLib() { return loadingLib; },
    get meta() { return meta; }, get edits() { return edits; }, get verified() { return verified; }, get pendingSeek() { return pendingSeek; }, get graph() { return graph; }, get netPending() { return netQueue.length; },
    byId, V, lib, getArt, nativeArt, loadLibrary, loadPlaylists, enrich, refreshArtwork, setUserCover, missingArtworkAlbums, queueNetArt,
    playing, curEl, duration, playAt, playContext, setQueue, toggle, pause, resume, next, previous, seek, setShuffleMode, cycleRepeat, setSpeed, setVolume,
    playNextInsert, addToQueue, queueMoveItem, queueRemoveItem, queueClear, playQueueIndex, restoreQueueFromHistory, setSleep,
    ensureGraph, setEq, setEqOn, levels, hasAnalyser, audioSupported, EQ_BANDS, ctxResume,
    toggleFav, toggleFavArtist, togglePinAlbum, clearHistory, stats, resumeCandidates, resumeNow: () => { const c = resumeCandidates(); if (c) { restored = true; return toggle(); } },
    createPlaylist, addToPlaylist, removeFromPlaylist, reorderPlaylist, renamePlaylist, updatePl, deletePlaylist, duplicatePl, togglePinPl, queueToPlaylist, plById, savePlaylists,
    removeFromLibrary, deleteFiles, restoreRemoved, removedCount, canDeleteFiles,
    editTrack, editAlbum, importFiles, importPlatform, formatReport, updateSession, saveSession, flushMeta, claimExternalSession, releaseExternalSession, updateExternalSession,
    duplicates: () => C.findDuplicates(lib().views), sessionOwner: SESSION_OWNER
  };
})();
