/* Shytphone Music v2 — redesigned player
 * Drop-in replacement for web/js/music.js
 * Pages: Home · Songs · Albums · Playlists (+ album / playlist detail)
 * Features: shuffle, repeat off/all/one, queue (play next / add to queue / reorder),
 * liked songs, recently played, most played, playback speed, sleep timer, volume,
 * multi-select playlist builder with colours, playlist reordering, track prefetch,
 * media-session controls. Server API (tg.Serverless 'music') is unchanged.
 */
(() => {
  'use strict';
  const tg = window.Telegram?.WebApp;
  const doc = window.document;
  const $ = id => doc?.getElementById('v2_' + id);

  const root = $('musicView'), audio = $('musicAudio'), grid = $('musicTracks');
  if (!root || !audio || !grid) return;

  /* ---------- storage ---------- */
  const LS = 'shytphone.music.v2.';
  const store = {
    get(k, d) { try { const v = localStorage.getItem(LS + k); return v == null ? d : JSON.parse(v); } catch (_) { return d; } },
    set(k, v) { try { localStorage.setItem(LS + k, JSON.stringify(v)); } catch (_) {} }
  };

  /* ---------- icons ---------- */
  const I = {
    home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
    music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
    album: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.5"/><path d="M12 3a9 9 0 0 1 9 9"/>',
    playlist: '<path d="M3 6h12M3 12h12M3 18h7"/><path d="M19 7v10"/><circle cx="16.5" cy="17" r="2.5"/><path d="M19 7l3-1"/>',
    play: '<path d="M7 4.6v14.8a1 1 0 0 0 1.5.86l12.3-7.4a1 1 0 0 0 0-1.72L8.5 3.74A1 1 0 0 0 7 4.6z" fill="currentColor" stroke="none"/>',
    pause: '<rect x="6" y="4" width="4.2" height="16" rx="1.3" fill="currentColor" stroke="none"/><rect x="13.8" y="4" width="4.2" height="16" rx="1.3" fill="currentColor" stroke="none"/>',
    next: '<path d="M5 5.2v13.6a.8.8 0 0 0 1.25.66L16 12.66a.8.8 0 0 0 0-1.32L6.25 4.54A.8.8 0 0 0 5 5.2z" fill="currentColor" stroke="none"/><path d="M19 5v14" stroke-width="2.4"/>',
    prev: '<path d="M19 5.2v13.6a.8.8 0 0 1-1.25.66L8 12.66a.8.8 0 0 1 0-1.32l9.75-6.8A.8.8 0 0 1 19 5.2z" fill="currentColor" stroke="none"/><path d="M5 5v14" stroke-width="2.4"/>',
    shuffle: '<path d="M16 3h5v5"/><path d="M4 20 21 3"/><path d="M21 16v5h-5"/><path d="M15 15l6 6"/><path d="M4 4l5 5"/>',
    repeat: '<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>',
    repeatOne: '<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/><path d="M11 10h1v4"/>',
    heart: '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>',
    heartFill: '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" fill="currentColor"/>',
    more: '<circle cx="5" cy="12" r="1.4" fill="currentColor"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/><circle cx="19" cy="12" r="1.4" fill="currentColor"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    sync: '<path d="M21 12a9 9 0 0 1-15.5 6.2L3 16"/><path d="M3 21v-5h5"/><path d="M3 12a9 9 0 0 1 15.5-6.2L21 8"/><path d="M21 3v5h-5"/>',
    share: '<path d="M12 16V4"/><path d="m7 9 5-5 5 5"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/>',
    down: '<path d="m6 9 6 6 6-6"/>',
    up: '<path d="m18 15-6-6-6 6"/>',
    back: '<path d="m15 18-6-6 6-6"/>',
    queue: '<path d="M3 6h13M3 12h13M3 18h8"/><path d="m16 15 5 3-5 3z" fill="currentColor"/>',
    timer: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2"/><path d="M9 2h6"/>',
    volume: '<path d="M11 5 6 9H2v6h4l5 4z" fill="currentColor" fill-opacity=".15"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M19 5a10 10 0 0 1 0 14"/>',
    mute: '<path d="M11 5 6 9H2v6h4l5 4z" fill="currentColor" fill-opacity=".15"/><path d="m22 9-6 6M16 9l6 6"/>',
    trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
    sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    fire: '<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.07-2.14-.22-4.05 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.15.43-2.29 1-3a2.5 2.5 0 0 0 2.5 2.5z"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    playNext: '<path d="M3 6h13M3 12h8M3 18h8"/><path d="M18 11v9M13.5 15.5h9"/>',
    addQueue: '<path d="M3 6h13M3 12h13M3 18h6"/><path d="m14 15 6 3-6 3z" fill="currentColor"/>',
    gauge: '<path d="m12 14 4-4"/><path d="M3.34 19a10 10 0 1 1 17.32 0"/>',
    grip: '<circle cx="9" cy="6" r="1" fill="currentColor"/><circle cx="15" cy="6" r="1" fill="currentColor"/><circle cx="9" cy="12" r="1" fill="currentColor"/><circle cx="15" cy="12" r="1" fill="currentColor"/><circle cx="9" cy="18" r="1" fill="currentColor"/><circle cx="15" cy="18" r="1" fill="currentColor"/>',
    bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
    sparkle: '<path d="M12 3l1.9 5.6L19.5 10l-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.4z"/><path d="M19 17l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z"/>'
  };
  const svg = (n, s = 22) => '<svg class="mx-i" viewBox="0 0 24 24" width="' + s + '" height="' + s + '" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (I[n] || '') + '</svg>';
  const setIcon = (el, n, s) => { if (el) el.innerHTML = svg(n, s); };

  /* ---------- state ---------- */
  let tracks = [], offset = null, busy = false, playlists = [], playlistRevision = 0, playlistBusy = false;
  let page = 'home', detail = null, lastPage = 'home', reorderMode = false;
  let queue = [], baseQueue = [], cursor = -1, currentId = null, queueCtx = '', loadingId = null, playToken = 0;
  let shuffle = !!store.get('shuffle', false), repeat = store.get('repeat', 'off'), speed = Number(store.get('speed', 1)) || 1;
  let volume = Number(store.get('volume', 1)); if (!Number.isFinite(volume)) volume = 1;
  let muted = false;
  let likedIds = (store.get('liked', []) || []).map(Number), recent = (store.get('recent', []) || []).map(Number), plays = store.get('plays', {}) || {};
  let plMeta = store.get('playlistMeta', {}) || {};
  let search = '', sort = store.get('sort', 'recent');
  let sleepMode = 0, sleepEndsAt = 0, sleepTimer = null, sleepTicker = null;
  let picker = null, statusTimer = null;
  const PALETTE = [268, 320, 350, 20, 42, 150, 186, 212];
  if (!['off', 'all', 'one'].includes(repeat)) repeat = 'off';

  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const time = value => { const n = Math.max(0, Math.floor(Number(value) || 0)); return Math.floor(n / 60) + ':' + String(n % 60).padStart(2, '0'); };
  const longTime = sec => { const m = Math.round((Number(sec) || 0) / 60); return m >= 60 ? Math.floor(m / 60) + ' hr ' + (m % 60) + ' min' : m + ' min'; };
  const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
  const byId = id => tracks.find(t => Number(t.id) === Number(id));
  const current = () => byId(currentId);
  const isLiked = id => likedIds.includes(Number(id));
  const hue = s => { let h = 0; for (const c of String(s || '')) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h % 360; };
  const coverStyle = (seed, h) => { const a = h ?? hue(seed); return '--h1:' + a + ';--h2:' + ((a + 52) % 360); };
  const initials = s => String(s || '').trim().split(/\s+/).slice(0, 2).map(w => w[0] || '').join('').toUpperCase() || '♪';
  /* ---------- cover art ---------- */
  /* Real album art from the device, cached per track. Covers paint the artwork
     when it is known and fall back to the initials/glyph while it loads. */
  const artCache = new Map();     // String(trackId) -> data URL ('' = no art)
  const artPending = new Set();
  const artSource = () => (window.MusicV2Standalone?.albumArt ? window.MusicV2Standalone : null);
  const artOf = id => (id == null ? '' : (artCache.get(String(id)) || ''));
  function paintArt(key, url) {
    doc.querySelectorAll('[data-art-for="' + key + '"]').forEach(el => {
      if (el.querySelector('.mx-art')) return;
      el.querySelectorAll(':scope > b, :scope > svg').forEach(node => node.remove());
      const img = doc.createElement('img');
      img.className = 'mx-art'; img.alt = ''; img.decoding = 'async'; img.loading = 'lazy'; img.src = url;
      el.insertBefore(img, el.firstChild);
    });
  }
  function requestArt(id) {
    const source = artSource();
    if (!source || id == null) return;
    const key = String(id);
    if (artCache.has(key) || artPending.has(key)) return;
    artPending.add(key);
    Promise.resolve(source.albumArt(id)).then(url => {
      artPending.delete(key);
      artCache.set(key, url || '');
      if (url) { paintArt(key, url); if (String(currentId) === key) refresh(); }
    }).catch(() => { artPending.delete(key); artCache.set(key, ''); });
  }
  function hydrateArt() {
    if (!artSource()) return;
    const wanted = [...doc.querySelectorAll('[data-art-for]')]
      .filter(el => !el.querySelector('.mx-art'))
      .map(el => el.dataset.artFor)
      .filter(key => key && !artCache.has(key) && !artPending.has(key));
    [...new Set(wanted)].slice(0, 12).forEach(requestArt);
  }
  function cover(seed, opts = {}) {
    const { size = '', icon = 'music', h, label, artId = null } = opts;
    const url = artOf(artId);
    const inner = url
      ? '<img class="mx-art" src="' + url + '" alt="" loading="lazy" decoding="async">'
      : (label ? '<b>' + esc(label) + '</b>' : svg(icon, size === 'xl' ? 64 : size === 'lg' ? 34 : 18));
    const attr = artId == null ? '' : ' data-art-for="' + String(artId) + '"';
    return '<span class="mx-cover ' + size + '"' + attr + ' style="' + coverStyle(seed, h) + '">' + inner + '<i class="mx-eq" aria-hidden="true"><em></em><em></em><em></em></i></span>';
  }

  /* ---------- status + diagnostics ---------- */
  function status(message, kind = 'info') {
    const el = $('musicStatus'); if (!el) return;
    el.textContent = message; el.dataset.kind = kind; el.classList.add('show');
    clearTimeout(statusTimer);
    if (kind === 'info') statusTimer = setTimeout(() => el.classList.remove('show'), 3800);
  }
  /* Codes that describe a healthy (if empty) library rather than a failure.
     They are still reported to the console and to the diagnostics report, but
     they no longer force the diagnostics panel open — a brand-new install used
     to greet people with a raw JSON blob instead of the import screen. */
  const BENIGN_DIAGNOSTICS = new Set(['MUSIC_LIBRARY_EMPTY', 'MUSIC_LOCAL_READY', 'MUSIC_LIBRARY_READY']);
  function diagnostic(code, stage, message, extra = {}) {
    const { silent, ...extraFields } = extra;
    const panel = $('musicDiagnostics'), pre = $('musicDiagnosticText');
    const t = current();
    const report = {
      time: new Date().toISOString(),
      code,
      stage,
      message,
      fileName: t?.fileName || extraFields.fileName || '',
      mimeType: t?.mimeType || extraFields.mimeType || '',
      fileSize: t?.fileSize ?? extraFields.fileSize ?? 0,
      storedLocation: t?.storedLocation || extraFields.storedLocation || '',
      dbStatus: t?.dbStatus || extraFields.dbStatus || (window.SheeshPlatform?.isStandalone ? 'indexed' : 'remote'),
      playbackSourceType: t?._sourceType || extraFields.playbackSourceType || (t?.fileUrl ? 'capacitor_file_blob' : 'chunked_bridge_blob'),
      lastPlaybackError: message,
      nativeBridgeResponse: extraFields.nativeBridgeResponse ?? null,
      ...extraFields
    };
    if (pre) pre.textContent = JSON.stringify(report, null, 2);
    if (panel && silent !== true && !BENIGN_DIAGNOSTICS.has(code)) { panel.hidden = false; panel.open = true; }
    console.error('[Shytphone Music]', report);
  }

  /* ---------- server ---------- */
  function unwrap(error, response) {
    if (response === undefined) { if (error instanceof Error || error?.message || error?.error || error?.description) throw error; return error; }
    if (error) throw error;
    let value = response?.result ?? response;
    for (let i = 0; i < 7 && value && !Array.isArray(value.items); i++) {
      if (typeof value === 'string') { try { value = JSON.parse(value); continue; } catch (_) { break; } }
      const next = value.data ?? value.result ?? value.response ?? value.body ?? value.payload;
      if (next === undefined || next === value) break;
      value = next;
    }
    if (value?.error) { const e = new Error(value.error.message || String(value.error)); e.code = value.error.code || 'MUSIC_ENDPOINT_ERROR'; e.stage = value.error.stage || 'endpoint'; throw e; }
    return value;
  }
  function callMusic(input, timeoutMs = 30000) {
    if (window.MusicV2Standalone?.call) return window.MusicV2Standalone.call(input);
    return new Promise((resolve, reject) => {
      if (!tg?.Serverless?.call) { const e = new Error('Open Shytphone inside Telegram to access the Music server.'); e.code = 'TELEGRAM_WEBAPP_REQUIRED'; e.stage = 'client'; reject(e); return; }
      let settled = false;
      const timer = setTimeout(() => { if (settled) return; settled = true; const e = new Error('Music server request timed out.'); e.code = 'MUSIC_REQUEST_TIMEOUT'; e.stage = input.action || 'library'; reject(e); }, timeoutMs);
      try { tg.Serverless.call('music', input, (error, response) => { if (settled) return; settled = true; clearTimeout(timer); try { resolve(unwrap(error, response)); } catch (err) { reject(err); } }); }
      catch (error) { clearTimeout(timer); reject(error); }
    });
  }
  function base64Bytes(raw) {
    const binary = atob(raw), bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }
  const MAX_LOCAL_AUDIO_BYTES = 256 * 1024 * 1024;
  async function fetchTrackBlob(track) {
    if (track.fileUrl && typeof fetch === 'function') {
      try {
        const res = await fetch(track.fileUrl);
        if (res.ok) {
          const rawBlob = await res.blob();
          if (rawBlob && rawBlob.size > 0) {
            track._sourceType = 'capacitor_file_blob';
            return rawBlob.type ? rawBlob : new Blob([rawBlob], { type: track.mimeType || 'audio/mpeg' });
          }
        }
      } catch (_) {}
    }
    const maxBytes = window.SheeshPlatform?.isStandalone ? MAX_LOCAL_AUDIO_BYTES : 8 * 1024 * 1024;
    const maxChunks = window.SheeshPlatform?.isStandalone ? 512 : 16;
    const chunks = []; let position = 0, total = -1, chunkCount = 0;
    while (total < 0 || position < total) {
      const part = await callMusic({ action: 'chunk', trackId: Number(track.id), offset: position }, 35000);
      if (!part?.ok || typeof part.chunkBase64 !== 'string') throw Object.assign(new Error(part?.error?.message || 'The server returned an invalid audio chunk.'), { code: part?.error?.code || 'INVALID_AUDIO_CHUNK', stage: part?.error?.stage || 'audio_chunk', nativeBridgeResponse: part || null });
      if (total < 0) total = Number(part.totalBytes);
      if (!Number.isSafeInteger(total) || total <= 0 || total > maxBytes) throw Object.assign(new Error('The audio file size is missing or exceeds the supported playback limit.'), { code: 'INVALID_AUDIO_SIZE', stage: 'audio_chunk', nativeBridgeResponse: { totalBytes: part.totalBytes, maxBytes } });
      if (Number(part.offset) !== position) throw Object.assign(new Error('The server returned an audio chunk at the wrong offset.'), { code: 'AUDIO_CHUNK_OFFSET_MISMATCH', stage: 'audio_chunk' });
      const bytes = base64Bytes(part.chunkBase64);
      if (!bytes.length) throw Object.assign(new Error('The server returned an empty audio chunk.'), { code: 'EMPTY_AUDIO_CHUNK', stage: 'audio_chunk' });
      chunks.push(bytes); position += bytes.length; chunkCount++;
      if (chunkCount > maxChunks) throw Object.assign(new Error('Too many audio chunks were required.'), { code: 'AUDIO_CHUNK_LIMIT', stage: 'audio_chunk' });
      if (part.nextOffset === null && position !== total) throw Object.assign(new Error('Audio download ended before the complete file arrived.'), { code: 'INCOMPLETE_AUDIO_DOWNLOAD', stage: 'audio_chunk' });
      if (part.nextOffset !== null && Number(part.nextOffset) !== position) throw Object.assign(new Error('Audio chunk sequence is inconsistent.'), { code: 'AUDIO_CHUNK_SEQUENCE_ERROR', stage: 'audio_chunk' });
    }
    track._sourceType = 'chunked_bridge_blob';
    return new Blob(chunks, { type: track.mimeType || 'audio/mpeg' });
  }
  function getBlobUrl(track) {
    if (track.blobUrl) return Promise.resolve(track.blobUrl);
    if (!track._loading) track._loading = fetchTrackBlob(track).then(blob => { track.blobUrl = URL.createObjectURL(blob); return track.blobUrl; }).finally(() => { track._loading = null; });
    return track._loading;
  }

  /* ---------- derived collections ---------- */
  function albumMap() {
    const map = new Map();
    for (const t of tracks) {
      const artist = String(t.artist || '').trim();
      const key = artist ? artist.toLowerCase() : '__singles';
      if (!map.has(key)) map.set(key, { key, name: artist || 'Singles & uploads', artist: artist || 'Various', tracks: [] });
      map.get(key).tracks.push(t);
    }
    return map;
  }
  function albumList() { return [...albumMap().values()].sort((a, b) => (a.key === '__singles') - (b.key === '__singles') || b.tracks.length - a.tracks.length || a.name.localeCompare(b.name)); }
  function songList() {
    const q = search.trim().toLowerCase();
    let list = tracks.filter(t => !q || [t.title, t.artist, t.fileName].some(v => String(v || '').toLowerCase().includes(q)));
    const cmp = {
      title: (a, b) => String(a.title || '').localeCompare(String(b.title || '')),
      artist: (a, b) => String(a.artist || '~').localeCompare(String(b.artist || '~')) || String(a.title || '').localeCompare(String(b.title || '')),
      duration: (a, b) => (Number(b.duration) || 0) - (Number(a.duration) || 0),
      plays: (a, b) => (plays[b.id] || 0) - (plays[a.id] || 0)
    }[sort];
    if (cmp) list = list.slice().sort(cmp);
    return list;
  }
  const topIds = () => Object.entries(plays).filter(([id, n]) => n > 0 && byId(id)).sort((a, b) => b[1] - a[1]).slice(0, 25).map(([id]) => Number(id));
  const smart = {
    liked: { name: 'Liked songs', icon: 'heartFill', h: 330, ids: () => likedIds.filter(id => byId(id)) },
    recent: { name: 'Recently played', icon: 'clock', h: 200, ids: () => recent.filter(id => byId(id)) },
    top: { name: 'Most played', icon: 'fire', h: 24, ids: topIds }
  };
  function contextIds(ctx) {
    const s = String(ctx || 'songs'), i = s.indexOf(':'), type = i < 0 ? s : s.slice(0, i), key = i < 0 ? '' : s.slice(i + 1);
    if (type === 'songs') return songList().map(t => Number(t.id));
    if (type === 'album') return (albumMap().get(key)?.tracks || []).map(t => Number(t.id));
    if (type === 'playlist') { const p = playlists.find(x => x.id === key); return p ? p.trackIds.map(Number).filter(id => byId(id)) : []; }
    if (smart[type]) return smart[type].ids();
    if (type === 'queue') return queue.slice();
    return tracks.map(t => Number(t.id));
  }
  function contextLabel(ctx) {
    const s = String(ctx || ''), i = s.indexOf(':'), type = i < 0 ? s : s.slice(0, i), key = i < 0 ? '' : s.slice(i + 1);
    if (type === 'album') return albumMap().get(key)?.name || 'Album';
    if (type === 'playlist') return playlists.find(x => x.id === key)?.name || 'Playlist';
    if (smart[type]) return smart[type].name;
    if (type === 'songs') return search ? 'Search results' : 'All songs';
    return 'Your library';
  }

  /* ---------- playback ---------- */
  function shuffled(arr) { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
  function setQueue(ids, startId, ctx) {
    ids = ids.map(Number).filter(id => byId(id));
    if (!ids.length) { status('Nothing to play here yet.', 'warning'); return; }
    if (startId == null) startId = shuffle ? ids[Math.floor(Math.random() * ids.length)] : ids[0];
    startId = Number(startId);
    baseQueue = ids.slice(); queueCtx = ctx || '';
    queue = shuffle ? [startId, ...shuffled(ids.filter(id => id !== startId))] : ids.slice();
    cursor = Math.max(0, queue.indexOf(startId));
    playId(queue[cursor]);
  }
  function playFrom(ctx, id) {
    if (Number(id) === Number(currentId) && audio.src) { togglePlayback(); return; }
    setQueue(contextIds(ctx), id, ctx);
  }
  async function playContext(ctx, forceShuffle) {
    if (ctx.startsWith('playlist:')) { const p = playlists.find(x => x.id === ctx.slice(9)); if (p) await ensureTracks(p.trackIds); }
    const ids = contextIds(ctx);
    if (forceShuffle !== undefined && forceShuffle !== shuffle) { shuffle = forceShuffle; store.set('shuffle', shuffle); }
    setQueue(ids, null, ctx);
    refresh();
  }
  async function playId(id) {
    const track = byId(id); if (!track) return;
    const token = ++playToken;
    currentId = Number(track.id);
    audio.pause();
    recent = [currentId, ...recent.filter(x => x !== currentId)].slice(0, 30); store.set('recent', recent);
    let stage = 'download';
    try {
      if (!track.blobUrl) { loadingId = currentId; refresh(); status('Loading ' + (track.title || 'track') + '…', 'loading'); }
      const url = await getBlobUrl(track);
      if (token !== playToken) return;
      stage = 'playback';
      audio.src = url; audio.defaultPlaybackRate = speed; audio.playbackRate = speed; applyVolume();
      try { audio.currentTime = 0; } catch (_) {}
      loadingId = null; refresh();
      await window.SheeshPlatform?.requestAudioFocus?.();
      await audio.play();
      plays[currentId] = (plays[currentId] || 0) + 1; store.set('plays', plays);
      status('Now playing · ' + (track.title || 'Untitled track'), 'info');
      prefetchNext();
    } catch (error) {
      if (token !== playToken) return;
      if (stage === 'playback') showPlaybackError(error);
      else {
        diagnostic(error.code || 'MUSIC_PLAY_REQUEST_FAILED', error.stage || 'download_or_playback', error.message || String(error), {
          trackId: track.id,
          title: track.title,
          fileName: track.fileName || '',
          mimeType: track.mimeType || '',
          fileSize: track.fileSize || 0,
          storedLocation: track.storedLocation || '',
          dbStatus: track.dbStatus || 'indexed',
          playbackSourceType: track._sourceType || (track.fileUrl ? 'capacitor_file_blob' : 'chunked_bridge_blob'),
          nativeBridgeResponse: error.nativeBridgeResponse ?? null
        });
        status('Could not load "' + (track.title || 'this track') + '". Open Music diagnostics.', 'error');
      }
    } finally { if (token === playToken) { loadingId = null; refresh(); } }
  }
  function prefetchNext() {
    const id = queue[cursor + 1] ?? (repeat === 'all' ? queue[0] : undefined);
    const t = byId(id); if (t && !t.blobUrl) getBlobUrl(t).catch(() => {});
  }
  function togglePlayback() {
    if (currentId == null || !audio.src) { if (currentId != null) { playId(currentId); return; } if (tracks.length) setQueue(contextIds('songs'), null, 'songs'); return; }
    if (audio.paused) audio.play().then(refresh).catch(showPlaybackError); else audio.pause();
    refresh();
  }
  function playNext(auto) {
    if (!queue.length) { if (tracks.length) setQueue(contextIds('songs'), null, 'songs'); return; }
    if (auto === true && repeat === 'one') { audio.currentTime = 0; audio.play().catch(showPlaybackError); return; }
    if (auto === true && sleepMode === -1) { setSleep(0); audio.pause(); refresh(); status('Sleep timer · paused at end of track', 'info'); return; }
    if (cursor + 1 < queue.length) cursor++;
    else if (repeat === 'all' || auto !== true) { cursor = 0; if (shuffle && repeat === 'all') { const cur = queue[queue.length - 1]; queue = shuffled(baseQueue); if (queue[0] === cur && queue.length > 1) queue.push(queue.shift()); } }
    else { audio.pause(); try { audio.currentTime = 0; } catch (_) {} refresh(); status('End of queue', 'info'); return; }
    playId(queue[cursor]);
  }
  function playPrevious() {
    if (audio.currentTime > 3 || !queue.length) { if (audio.src) audio.currentTime = 0; refresh(); return; }
    if (cursor > 0) cursor--; else if (repeat === 'all') cursor = queue.length - 1; else { audio.currentTime = 0; refresh(); return; }
    playId(queue[cursor]);
  }
  function toggleShuffle() {
    shuffle = !shuffle; store.set('shuffle', shuffle);
    if (queue.length && currentId != null) {
      const cur = Number(currentId);
      if (shuffle) { queue = [cur, ...shuffled(baseQueue.filter(id => id !== cur))]; cursor = 0; }
      else { queue = baseQueue.slice(); cursor = Math.max(0, queue.indexOf(cur)); }
    }
    status('Shuffle ' + (shuffle ? 'on' : 'off'), 'info'); refresh();
  }
  function cycleRepeat() {
    repeat = repeat === 'off' ? 'all' : repeat === 'all' ? 'one' : 'off'; store.set('repeat', repeat);
    status({ off: 'Repeat off', all: 'Repeat all · queue loops', one: 'Repeat one · current song loops' }[repeat], 'info'); refresh();
  }
  function queueInsert(id, asNext) {
    id = Number(id); if (!byId(id)) return;
    if (!queue.length) { setQueue([id], id, 'queue'); return; }
    const at = asNext ? cursor + 1 : queue.length;
    queue.splice(at, 0, id);
    const bi = baseQueue.indexOf(Number(currentId));
    if (asNext && bi >= 0) baseQueue.splice(bi + 1, 0, id); else baseQueue.push(id);
    status(asNext ? 'Playing next' : 'Added to queue', 'info'); prefetchNext();
  }
  function setSpeed(v) { speed = v; store.set('speed', v); audio.defaultPlaybackRate = v; audio.playbackRate = v; refresh(); }
  function applyVolume() { audio.volume = Math.max(0, Math.min(1, volume)); audio.muted = muted; }
  function setSleep(mins) {
    clearTimeout(sleepTimer); clearInterval(sleepTicker); sleepTimer = sleepTicker = null; sleepMode = mins; sleepEndsAt = 0;
    if (mins > 0) {
      sleepEndsAt = Date.now() + mins * 60000;
      sleepTimer = setTimeout(() => { audio.pause(); setSleep(0); status('Sleep timer · music paused', 'info'); refresh(); }, mins * 60000);
      sleepTicker = setInterval(renderSleepBadge, 15000);
      status('Sleep timer set for ' + mins + ' min', 'info');
    } else if (mins === -1) status('Music will pause at the end of this track', 'info');
    refresh();
  }
  function sleepLabel() { if (sleepMode === -1) return 'End'; if (sleepMode > 0) return Math.max(1, Math.ceil((sleepEndsAt - Date.now()) / 60000)) + 'm'; return ''; }
  function showPlaybackError(error) {
    const mediaError = audio.error;
    diagnostic('AUDIO_PLAYBACK_FAILED', 'browser_audio_decode', error?.message || mediaError?.message || 'The device could not decode this audio.', { mediaErrorCode: mediaError?.code || 0, mimeType: current()?.mimeType || '' });
    status('Audio could not play on this device. See Music diagnostics.', 'error');
  }

  /* ---------- likes ---------- */
  function toggleLike(id) {
    id = Number(id);
    likedIds = isLiked(id) ? likedIds.filter(x => x !== id) : [id, ...likedIds];
    store.set('liked', likedIds);
    status(isLiked(id) ? 'Added to Liked songs' : 'Removed from Liked songs', 'info');
    renderAll();
  }

  /* ---------- playlists (server) ---------- */
  async function loadPlaylists() {
    try {
      const r = await callMusic({ action: 'playlists' });
      playlists = Array.isArray(r?.playlists) ? r.playlists : [];
      playlistRevision = Number(r?.revision) || 0;
      renderAll();
    } catch (error) { diagnostic('PLAYLIST_LOAD_FAILED', 'playlist_load', error.message || String(error)); }
  }
  async function savePlaylistList(next) {
    if (playlistBusy) { status('Still saving, try again in a moment.', 'warning'); return false; }
    playlistBusy = true;
    try {
      const r = await callMusic({ action: 'savePlaylists', playlists: next, revision: playlistRevision });
      if (r?.conflict) { await loadPlaylists(); status('Playlist data refreshed after a sync conflict.', 'warning'); return false; }
      if (!r?.ok) throw new Error('Playlist save was rejected.');
      playlists = next; playlistRevision = r.revision; renderAll(); return true;
    } catch (error) { diagnostic('PLAYLIST_SAVE_FAILED', 'playlist_save', error.message || String(error)); status('Could not save playlist. See diagnostics.', 'error'); return false; }
    finally { playlistBusy = false; }
  }
  const updatePlaylist = (id, patch) => savePlaylistList(playlists.map(p => p.id === id ? { ...p, ...patch } : p));
  async function togglePlaylistTrack(plId, trackId) {
    const p = playlists.find(x => x.id === plId); if (!p) return;
    const id = Number(trackId), has = p.trackIds.map(Number).includes(id);
    if (!has && p.trackIds.length >= 500) { status('Playlists can hold up to 500 songs.', 'warning'); return; }
    if (await updatePlaylist(plId, { trackIds: has ? p.trackIds.filter(x => Number(x) !== id) : [...p.trackIds, id] })) status((has ? 'Removed from ' : 'Added to ') + p.name, 'info');
  }
  async function deletePlaylist(id) {
    const p = playlists.find(x => x.id === id); if (!p) return;
    if (!window.confirm('Delete playlist "' + p.name + '"? Songs stay in your library.')) return;
    if (await savePlaylistList(playlists.filter(x => x.id !== id))) { delete plMeta[id]; store.set('playlistMeta', plMeta); closeSheet(); goBack(); status('Playlist deleted', 'info'); }
  }
  async function movePlaylistTrack(plId, index, dir) {
    const p = playlists.find(x => x.id === plId); if (!p) return;
    const ids = p.trackIds.slice(), j = index + dir; if (j < 0 || j >= ids.length) return;
    [ids[index], ids[j]] = [ids[j], ids[index]];
    await updatePlaylist(plId, { trackIds: ids });
  }
  async function ensureTracks(ids) {
    let guard = 0;
    while (offset !== null && ids.some(id => !byId(id)) && guard++ < 20) { const before = offset; await load(true); if (offset === before) break; }
  }
  const plHue = p => plMeta[p.id]?.hue ?? hue(p.name);

  /* ---------- library load ---------- */
  async function load(append = false) {
    if (busy) return;
    busy = true; status('Loading your music library…', 'loading'); $('musicSync')?.classList.add('is-loading'); renderAll();
    try {
      const result = await callMusic({ offset: append ? (offset ?? 0) : 0 });
      if (!Array.isArray(result?.items)) throw Object.assign(new Error(result?.diagnostic?.message || 'The Music endpoint did not return a track list.'), { code: result?.diagnostic?.code || 'INVALID_MUSIC_LIBRARY_RESPONSE', stage: result?.diagnostic?.stage || 'library' });
      if (result.permissionRequired) {
        tracks = []; offset = null;
        diagnostic('ANDROID_AUDIO_PERMISSION_REQUIRED', 'media_store_permission', 'Allow Music and audio access so Music v2 can scan songs on this device.', { silent: true });
        status('Allow Music and audio access to scan your device.', 'warning');
        return;
      }
      let incoming = result.items;
      let nextOffset = Number.isSafeInteger(result.nextOffset) ? result.nextOffset : null;
      if (window.MusicV2Standalone) {
        let pages = 0;
        while (nextOffset !== null && pages++ < 100) {
          const pageOffset = nextOffset;
          const nextPage = await callMusic({ offset: pageOffset });
          if (!Array.isArray(nextPage?.items) || nextPage.permissionRequired) break;
          incoming = incoming.concat(nextPage.items);
          nextOffset = Number.isSafeInteger(nextPage.nextOffset) && nextPage.nextOffset > pageOffset ? nextPage.nextOffset : null;
        }
      }
      tracks = append ? [...tracks, ...incoming.filter(x => !tracks.some(t => String(t.id) === String(x.id)))] : incoming;
      offset = nextOffset;
      const storage = result.storage || {};
      if (result.diagnostic?.code === 'MUSIC_DATABASE_READ_FAILED') {
        diagnostic(result.diagnostic.code, result.diagnostic.stage, result.diagnostic.message || 'Music database could not be queried.');
        status('Music database error. See diagnostics.', 'error'); return;
      }
      if (storage.status === 'check_failed') {
        diagnostic('STORAGE_CHANNEL_CHECK_FAILED', 'telegram_storage_access', storage.error || 'Could not verify the Telegram storage channel.');
        status('Music index loaded, but Telegram storage access check failed.', 'warning');
      } else if (!tracks.length) {
        diagnostic('MUSIC_LIBRARY_EMPTY', 'library_query', 'No tracks are indexed in the local library.', { storageStatus: storage.status, storageAdmin: storage.isAdmin });
        status(window.MusicV2Standalone ? 'No audio found yet. Music v2 scans this device automatically after access is allowed.' : window.SheeshPlatform?.isStandalone ? 'No songs yet. Tap + to import audio files from your device.' : 'No tracks found. DM /music to the Shytphone bot, send audio, then /done.', 'warning');
      } else {
        status(plural(tracks.length, 'track') + ' in your library', 'info');
        if (storage.isAdmin === false) diagnostic('STORAGE_BOT_NOT_ADMIN', 'telegram_storage_access', 'The bot is not an administrator in its configured storage channel.', { storageStatus: storage.status });
      }
    } catch (error) {
      diagnostic(error.code || 'MUSIC_LIBRARY_LOAD_FAILED', error.stage || 'library_request', error.message || String(error));
      status('Music server request failed. Open diagnostics for the exact error.', 'error');
    } finally { busy = false; $('musicSync')?.classList.remove('is-loading'); renderAll(); }
  }

  /* ---------- rendering helpers ---------- */
  function rowHtml(t, ctx, extra = '') {
    const id = Number(t.id), on = id === Number(currentId);
    return '<div class="mx-row' + (on ? ' active' : '') + (on && !audio.paused ? ' playing' : '') + (id === loadingId ? ' loading' : '') + '" role="button" tabindex="0" data-act="play" data-id="' + id + '" data-ctx="' + esc(ctx) + '">' +
      cover(t.artist || t.title, { h: hue((t.title || '') + (t.artist || '')), artId: t.id }) +
      '<span class="mx-row-copy"><strong>' + esc(t.title || 'Untitled track') + '</strong><small>' + (isLiked(id) ? '<span class="mx-liked-dot">' + svg('heartFill', 11) + '</span>' : '') + esc(t.artist || t.fileName || 'Unknown artist') + '</small></span>' +
      '<span class="mx-row-time">' + time(t.duration) + '</span>' + extra +
      '<button type="button" class="mx-icon-btn sm" data-act="track-menu" data-id="' + id + '" data-ctx="' + esc(ctx) + '" aria-label="More options for ' + esc(t.title || 'track') + '">' + svg('more', 18) + '</button></div>';
  }
  function shelf(title, inner, seeAllPage) {
    return '<section class="mx-shelf"><div class="mx-shelf-head"><h3>' + esc(title) + '</h3>' + (seeAllPage ? '<button type="button" class="mx-link" data-act="go" data-page="' + seeAllPage + '">See all</button>' : '') + '</div>' + inner + '</section>';
  }
  const albumCard = a => '<button type="button" class="mx-card" data-act="open-album" data-key="' + esc(a.key) + '">' + cover(a.name, { size: 'lg', label: a.key === '__singles' ? '' : initials(a.name), icon: 'album', artId: a.tracks[0]?.id }) + '<strong>' + esc(a.name) + '</strong><small>' + plural(a.tracks.length, 'song') + '</small></button>';
  const playlistCard = p => '<button type="button" class="mx-card" data-act="open-playlist" data-id="' + esc(p.id) + '">' + cover(p.name, { size: 'lg', h: plHue(p), icon: 'playlist' }) + '<strong>' + esc(p.name) + '</strong><small>' + plural(p.trackIds.length, 'song') + '</small></button>';
  const smartCard = k => { const s = smart[k], n = s.ids().length; return '<button type="button" class="mx-card" data-act="open-smart" data-key="' + k + '">' + cover(k, { size: 'lg', h: s.h, icon: s.icon }) + '<strong>' + s.name + '</strong><small>' + plural(n, 'song') + '</small></button>'; };

  /* ---------- pages ---------- */
  function renderHome() {
    const el = $('mxHome'); if (!el) return;
    const h = new Date().getHours();
    const greet = h < 5 ? 'Late night session' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
    const albums = albumList();
    const total = tracks.reduce((s, t) => s + (Number(t.duration) || 0), 0);
    let html = '<div class="mx-hero"><p class="mx-eyebrow">' + greet + '</p><h1>Your music, your vibe.</h1><p class="mx-sub">' + plural(tracks.length, 'song') + ' · ' + plural(albums.length, 'album') + ' · ' + plural(playlists.length, 'playlist') + (total ? ' · ' + longTime(total) : '') + '</p></div>';
    if (tracks.length) {
      html += '<div class="mx-quick">' +
        '<button type="button" class="mx-tile" data-act="open-smart" data-key="liked">' + cover('liked', { h: 330, icon: 'heartFill' }) + '<span>Liked songs</span></button>' +
        '<button type="button" class="mx-tile" data-act="open-smart" data-key="recent">' + cover('recent', { h: 200, icon: 'clock' }) + '<span>Recently played</span></button>' +
        '<button type="button" class="mx-tile" data-act="open-smart" data-key="top">' + cover('top', { h: 24, icon: 'fire' }) + '<span>Most played</span></button>' +
        '<button type="button" class="mx-tile accent" data-act="shuffle-all">' + cover('shuffle', { h: 268, icon: 'shuffle' }) + '<span>Shuffle all</span></button></div>';
      const rec = recent.map(byId).filter(Boolean).slice(0, 10);
      if (rec.length) html += shelf('Jump back in', '<div class="mx-hscroll">' + rec.map(t => '<button type="button" class="mx-card" data-act="play" data-id="' + Number(t.id) + '" data-ctx="recent">' + cover(t.title, { size: 'lg', h: hue((t.title || '') + (t.artist || '')), artId: t.id }) + '<strong>' + esc(t.title || 'Untitled') + '</strong><small>' + esc(t.artist || 'Unknown artist') + '</small></button>').join('') + '</div>');
      html += shelf('Your playlists', '<div class="mx-hscroll"><button type="button" class="mx-card new" data-act="new-playlist"><span class="mx-cover lg mx-new-cover">' + svg('plus', 34) + '</span><strong>New playlist</strong><small>Pick songs fast</small></button>' + playlists.map(playlistCard).join('') + '</div>', 'playlists');
      if (albums.length) html += shelf('Albums', '<div class="mx-hscroll">' + albums.slice(0, 12).map(albumCard).join('') + '</div>', 'albums');
      html += shelf('Fresh in your library', '<div class="mx-list">' + tracks.slice(0, 5).map(t => rowHtml(t, 'all')).join('') + '</div>', 'songs');
    }
    el.innerHTML = html;
  }
  function renderSongs() {
    const list = songList();
    grid.innerHTML = list.map(t => rowHtml(t, 'songs')).join('') || (tracks.length ? '<p class="mx-muted-center">No songs match "' + esc(search) + '"</p>' : '');
    const count = $('musicCount'); if (count) count.textContent = plural(tracks.length, 'track');
    $('musicMore')?.classList.toggle('hidden', offset === null);
    const sortEl = $('mxSort');
    if (sortEl) sortEl.innerHTML = [['recent', 'Recent'], ['title', 'A–Z'], ['artist', 'Artist'], ['duration', 'Longest'], ['plays', 'Most played']].map(([k, l]) => '<button type="button" class="mx-chip' + (sort === k ? ' on' : '') + '" data-act="sort" data-key="' + k + '">' + l + '</button>').join('');
  }
  function renderAlbums() {
    const el = $('mxAlbums'); if (!el) return;
    const albums = albumList();
    el.innerHTML = '<div class="mx-page-intro"><p class="mx-sub">' + plural(albums.length, 'album') + ' · grouped by artist</p></div>' +
      (albums.length ? '<div class="mx-grid">' + albums.map(albumCard).join('') + '</div>' : '<p class="mx-muted-center">Albums appear once songs are in your library.</p>');
  }
  function renderPlaylists() {
    const el = $('mxPlaylists'); if (!el) return;
    el.innerHTML = '<button type="button" class="mx-create" data-act="new-playlist"><span class="mx-create-icon">' + svg('plus', 26) + '</span><span><strong>Create playlist</strong><small>Name it, pick a colour, tick songs — done.</small></span></button>' +
      '<h4 class="mx-section-label">Smart playlists</h4><div class="mx-grid">' + Object.keys(smart).map(smartCard).join('') + '</div>' +
      '<h4 class="mx-section-label">Your playlists · ' + playlists.length + '</h4>' +
      (playlists.length ? '<div class="mx-grid">' + playlists.map(playlistCard).join('') + '</div>' : '<p class="mx-muted-center">No playlists yet. Tap “Create playlist” to start.</p>');
  }
  function renderDetail() {
    const el = $('mxDetail'); if (!el || !detail) return;
    let name = '', meta = '', coverHtml = '', ctx = '', ids = [], actions = '', type = detail.type, pl = null;
    if (type === 'album') {
      const a = albumMap().get(detail.key); if (!a) { goBack(); return; }
      name = a.name; ctx = 'album:' + a.key; ids = a.tracks.map(t => Number(t.id));
      coverHtml = cover(a.name, { size: 'xl', label: a.key === '__singles' ? '' : initials(a.name), icon: 'album', artId: a.tracks[0]?.id });
      meta = 'Album · ' + esc(a.artist);
    } else if (type === 'playlist') {
      pl = playlists.find(p => p.id === detail.key); if (!pl) { goBack(); return; }
      name = pl.name; ctx = 'playlist:' + pl.id; ids = pl.trackIds.map(Number);
      coverHtml = cover(pl.name, { size: 'xl', h: plHue(pl), icon: 'playlist' });
      meta = 'Playlist';
      actions = '<button type="button" class="mx-icon-btn" data-act="edit-playlist" data-id="' + esc(pl.id) + '" aria-label="Add or remove songs">' + svg('plus', 20) + '</button>' +
        '<button type="button" class="mx-icon-btn' + (reorderMode ? ' on' : '') + '" data-act="reorder-toggle" aria-label="Reorder songs">' + svg('grip', 20) + '</button>' +
        '<button type="button" class="mx-icon-btn" data-act="playlist-menu" data-id="' + esc(pl.id) + '" aria-label="Playlist options">' + svg('more', 20) + '</button>';
    } else {
      const s = smart[detail.key]; if (!s) { goBack(); return; }
      name = s.name; ctx = detail.key; ids = s.ids();
      coverHtml = cover(detail.key, { size: 'xl', h: s.h, icon: s.icon });
      meta = 'Smart playlist';
    }
    const list = ids.map(byId).filter(Boolean);
    const total = list.reduce((s, t) => s + (Number(t.duration) || 0), 0);
    const missing = ids.length - list.length;
    const h = type === 'playlist' ? plHue(pl) : type === 'album' ? hue(name) : smart[detail.key].h;
    let rows = '';
    if (type === 'playlist' && reorderMode) {
      rows = list.map((t, i) => '<div class="mx-row reorder" data-id="' + Number(t.id) + '">' + cover(t.title, { h: hue((t.title || '') + (t.artist || '')) }) + '<span class="mx-row-copy"><strong>' + esc(t.title || 'Untitled') + '</strong><small>' + esc(t.artist || 'Unknown artist') + '</small></span>' +
        '<button type="button" class="mx-icon-btn sm" data-act="pl-move" data-dir="-1" data-index="' + pl.trackIds.map(Number).indexOf(Number(t.id)) + '" ' + (i === 0 ? 'disabled' : '') + ' aria-label="Move up">' + svg('up', 18) + '</button>' +
        '<button type="button" class="mx-icon-btn sm" data-act="pl-move" data-dir="1" data-index="' + pl.trackIds.map(Number).indexOf(Number(t.id)) + '" ' + (i === list.length - 1 ? 'disabled' : '') + ' aria-label="Move down">' + svg('down', 18) + '</button>' +
        '<button type="button" class="mx-icon-btn sm danger" data-act="pl-remove" data-id="' + Number(t.id) + '" aria-label="Remove">' + svg('x', 18) + '</button></div>').join('');
    } else rows = list.map(t => rowHtml(t, ctx)).join('');
    el.innerHTML = '<div class="mx-detail-hero" style="' + coverStyle('', h) + '">' + coverHtml +
      '<div class="mx-detail-copy"><p class="mx-eyebrow">' + meta + '</p><h1>' + esc(name) + '</h1><p class="mx-sub">' + plural(list.length, 'song') + (total ? ' · ' + longTime(total) : '') + (missing > 0 && offset !== null ? ' · loading more on play' : '') + '</p></div>' +
      '<div class="mx-detail-actions"><button type="button" class="mx-btn primary" data-act="play-ctx" data-ctx="' + esc(ctx) + '" ' + (list.length || missing ? '' : 'disabled') + '>' + svg('play', 18) + 'Play</button>' +
      '<button type="button" class="mx-btn ghost" data-act="shuffle-ctx" data-ctx="' + esc(ctx) + '" ' + (list.length || missing ? '' : 'disabled') + '>' + svg('shuffle', 18) + 'Shuffle</button><span class="mx-spacer"></span>' + actions + '</div></div>' +
      (reorderMode && type === 'playlist' ? '<p class="mx-hint">Reorder mode · use the arrows, tap ' + svg('grip', 13) + ' again when finished</p>' : '') +
      '<div class="mx-list">' + (rows || '<div class="mx-empty-small">' + svg(type === 'playlist' ? 'playlist' : 'music', 34) + '<strong>Nothing here yet</strong>' + (type === 'playlist' ? '<button type="button" class="mx-btn primary sm" data-act="edit-playlist" data-id="' + esc(pl.id) + '">' + svg('plus', 16) + 'Add songs</button>' : '<small>Like, play or add songs and they will show up here.</small>') + '</div>') + '</div>';
  }
  function renderHeader() {
    const titles = { home: 'Home', songs: 'Songs', albums: 'Albums', playlists: 'Playlists', detail: '' };
    const t = $('mxTitle'); if (t) t.textContent = page === 'detail' ? (detail?.type === 'album' ? 'Album' : 'Playlist') : titles[page];
    $('mxBack')?.classList.toggle('hidden', page !== 'detail');
    root.querySelectorAll('[data-page-tab]').forEach(b => { const on = b.dataset.pageTab === (page === 'detail' ? lastPage : page); b.classList.toggle('on', on); b.setAttribute('aria-current', on ? 'page' : 'false'); });
    root.querySelectorAll('[data-page-view]').forEach(s => s.classList.toggle('hidden', s.dataset.pageView !== page));
    const empty = $('musicEmpty'); if (empty) empty.classList.toggle('hidden', tracks.length > 0 || busy || !['home', 'songs', 'albums'].includes(page));
    const sk = $('mxSkeleton'); if (sk) sk.classList.toggle('hidden', !(busy && !tracks.length));
  }
  function renderAll() {
    renderHeader();
    if (page === 'home') renderHome();
    if (page === 'songs') renderSongs();
    if (page === 'albums') renderAlbums();
    if (page === 'playlists') renderPlaylists();
    if (page === 'detail') renderDetail();
    if (page !== 'songs') renderSongs();
    refresh();
    hydrateArt();
  }
  function setPage(p, keepScroll) {
    if (p !== 'detail') { detail = null; reorderMode = false; lastPage = p; }
    page = p; renderAll();
    if (!keepScroll) { const sc = $('mxScroll'); if (sc) sc.scrollTop = 0; }
  }
  function openDetail(type, key) { if (page !== 'detail') lastPage = page; detail = { type, key }; reorderMode = false; setPage('detail'); }
  function goBack() { detail = null; reorderMode = false; setPage(lastPage || 'home'); }

  /* ---------- live refresh (cheap, no list rebuild) ---------- */
  function markRows() {
    root.querySelectorAll('.mx-row[data-id], .mx-card[data-id]').forEach(r => {
      const on = Number(r.dataset.id) === Number(currentId);
      r.classList.toggle('active', on); r.classList.toggle('playing', on && !audio.paused); r.classList.toggle('loading', Number(r.dataset.id) === loadingId);
    });
  }
  function renderSleepBadge() { const b = $('mxSleepBadge'); if (b) { const l = sleepLabel(); b.textContent = l; b.classList.toggle('hidden', !l); } $('mxTimerBtn')?.classList.toggle('on', !!sleepMode); }
  function refresh() {
    const t = current(), playing = !!t && !audio.paused, h = t ? hue((t.title || '') + (t.artist || '')) : 268;
    root.style.setProperty('--np-h', h);
    // full player
    $('musicNowTitle').textContent = t?.title || 'Choose a song';
    $('musicNowArtist').textContent = t?.artist || (t ? 'Unknown artist' : 'Your music library');
    const art = $('musicArtwork');
    if (art) {
      art.setAttribute('style', coverStyle('', h)); art.classList.toggle('is-playing', playing); art.classList.toggle('is-loading', loadingId != null);
      const face = art.querySelector('.mx-art-face');
      const url = t ? artOf(t.id) : '';
      if (face) {
        const img = face.querySelector('.mx-face-art');
        if (url) {
          if (img) { if (img.getAttribute('src') !== url) img.src = url; }
          else { const big = doc.createElement('img'); big.className = 'mx-face-art'; big.alt = ''; big.src = url; face.appendChild(big); }
          face.classList.add('has-art');
        } else {
          img?.remove();
          face.classList.remove('has-art');
          if (t) requestArt(t.id);
        }
      }
    }
    setIcon($('musicPlay'), playing ? 'pause' : 'play', 30);
    $('musicPlay')?.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    const sh = $('musicShuffle'); if (sh) { sh.classList.toggle('on', shuffle); sh.setAttribute('aria-pressed', String(shuffle)); }
    const rp = $('musicRepeat'); if (rp) { setIcon(rp, repeat === 'one' ? 'repeatOne' : 'repeat', 21); rp.classList.toggle('on', repeat !== 'off'); rp.title = 'Repeat ' + repeat; rp.setAttribute('aria-label', 'Repeat: ' + repeat); }
    const like = $('mxLikeBtn'); if (like) { setIcon(like, t && isLiked(t.id) ? 'heartFill' : 'heart', 22); like.classList.toggle('on', !!t && isLiked(t.id)); }
    const sp = $('mxSpeedBtn'); if (sp) { sp.textContent = (speed % 1 ? speed : speed.toFixed(0)) + '×'; sp.classList.toggle('on', speed !== 1); }
    const from = $('mxPlayingFrom'); if (from) from.textContent = queueCtx ? contextLabel(queueCtx) : 'Your library';
    const vol = $('mxVolume'); if (vol && doc.activeElement !== vol) { const v = Math.round((muted ? 0 : volume) * 100); vol.value = String(v); vol.style.setProperty('--p', v + '%'); }
    setIcon($('mxMuteBtn'), muted || volume === 0 ? 'mute' : 'volume', 18);
    renderSleepBadge();
    // mini player
    const mini = $('mxMini');
    if (mini) {
      mini.classList.toggle('hidden', !t);
      $('mxMiniTitle').textContent = t?.title || '';
      $('mxMiniArtist').textContent = loadingId != null ? 'Loading…' : (t?.artist || 'Unknown artist');
      const mc = $('mxMiniCover');
      if (mc) {
        mc.setAttribute('style', coverStyle('', h)); mc.classList.toggle('playing', playing);
        const url = t ? artOf(t.id) : '';
        if (mc.dataset.art !== (url || '')) {
          mc.dataset.art = url || '';
          mc.style.backgroundImage = url ? 'url("' + url + '")' : '';
          mc.classList.toggle('has-art', !!url);
        }
        if (t && !url) requestArt(t.id);
      }
      setIcon($('mxMiniPlay'), playing ? 'pause' : 'play', 22);
      $('mxMiniPlay')?.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    }
    root.classList.toggle('has-mini', !!t);
    markRows(); updateProgress();
  }
  function updateProgress() {
    const t = current(), dur = Number(audio.duration) || Number(t?.duration) || 0, cur = Number(audio.currentTime) || 0;
    $('musicDuration').textContent = time(dur);
    $('musicCurrentTime').textContent = time(cur);
    const seek = $('musicSeek'); const pct = dur ? cur / dur * 1000 : 0;
    if (seek && !seek.matches(':active')) seek.value = String(Math.round(pct));
    if (seek) seek.style.setProperty('--p', (pct / 10) + '%');
    const mp = $('mxMiniProgress'); if (mp) mp.style.width = (pct / 10) + '%';
    updateMediaSession(cur, dur);
    window.dispatchEvent(new CustomEvent('shytphone:media', { detail: { title: t?.title || '', artist: t?.artist || 'Shytphone Music', playing: !!t && !audio.paused, currentTime: cur, duration: dur } }));
  }

  /* ---------- media session ---------- */
  function mediaControlsEnabled() { try { return localStorage.getItem('shytphone.music.mediaControls.v1') !== 'off'; } catch (_) { return true; } }
  let lastMetaId = null;
  function updateMediaSession(cur, dur) {
    const session = navigator.mediaSession; if (!session) return;
    if (!mediaControlsEnabled()) { try { session.playbackState = 'none'; session.metadata = null; lastMetaId = null; } catch (_) {} return; }
    const track = current();
    try {
      if (track && window.MediaMetadata) { if (lastMetaId !== track.id) { session.metadata = new window.MediaMetadata({ title: track.title || 'Untitled track', artist: track.artist || 'Shytphone Music', album: queueCtx ? contextLabel(queueCtx) : 'Shytphone', artwork: [] }); lastMetaId = track.id; } }
      else { session.metadata = null; lastMetaId = null; }
      session.playbackState = track ? (audio.paused ? 'paused' : 'playing') : 'none';
      if (track && dur && session.setPositionState) session.setPositionState({ duration: dur, playbackRate: audio.playbackRate || 1, position: Math.min(cur, dur) });
    } catch (_) {}
  }
  if (navigator.mediaSession) {
    const actions = {
      play: () => togglePlayback(), pause: () => { audio.pause(); refresh(); },
      previoustrack: playPrevious, nexttrack: () => playNext(false),
      seekbackward: d => { audio.currentTime = Math.max(0, audio.currentTime - (d?.seekOffset || 10)); },
      seekforward: d => { audio.currentTime = Math.min(audio.duration || 0, audio.currentTime + (d?.seekOffset || 10)); },
      seekto: d => { if (Number.isFinite(d?.seekTime)) audio.currentTime = d.seekTime; }
    };
    for (const name of Object.keys(actions)) { try { navigator.mediaSession.setActionHandler(name, actions[name]); } catch (_) {} }
  }

  /* ---------- sheets ---------- */
  function openSheet(html, cls = '') {
    const sheet = $('mxSheet'), body = $('mxSheetBody'); if (!sheet || !body) return;
    body.className = 'mx-sheet-body ' + cls; body.innerHTML = '<span class="mx-grabber"></span>' + html;
    sheet.classList.remove('hidden'); requestAnimationFrame(() => sheet.classList.add('open'));
    if (!sheet.dataset.backdropWired) {
      sheet.dataset.backdropWired = '1';
      // Tapping the dimmed area (anything that is not the panel) closes the sheet.
      sheet.addEventListener('click', event => {
        if (event.target === sheet || event.target.classList?.contains('mx-sheet-backdrop')) closeSheet();
      });
    }
  }
  function closeSheet() {
    const sheet = $('mxSheet'); if (!sheet) return;
    sheet.classList.remove('open'); picker = null;
    setTimeout(() => { if (!sheet.classList.contains('open')) sheet.classList.add('hidden'); }, 220);
  }
  const sheetHead = (title, sub) => '<div class="mx-sheet-head"><div><h3>' + esc(title) + '</h3>' + (sub ? '<small>' + esc(sub) + '</small>' : '') + '</div><button type="button" class="mx-icon-btn" data-act="sheet-close" aria-label="Close">' + svg('x', 20) + '</button></div>';
  const opt = (act, icon, label, attrs = '', cls = '') => '<button type="button" class="mx-opt ' + cls + '" data-act="' + act + '" ' + attrs + '>' + svg(icon, 20) + '<span>' + label + '</span></button>';

  function openTrackMenu(id, ctx) {
    const t = byId(id); if (!t) return;
    const liked = isLiked(id), inPl = String(ctx || '').startsWith('playlist:');
    const a = 'data-id="' + Number(t.id) + '"';
    openSheet('<div class="mx-menu-track">' + cover(t.title, { size: 'md', h: hue((t.title || '') + (t.artist || '')), artId: t.id }) + '<div><strong>' + esc(t.title || 'Untitled') + '</strong><small>' + esc(t.artist || 'Unknown artist') + ' · ' + time(t.duration) + '</small></div></div>' +
      '<div class="mx-opts">' + opt('play-next', 'playNext', 'Play next', a) + opt('add-queue', 'addQueue', 'Add to queue', a) +
      opt('toggle-like', liked ? 'heartFill' : 'heart', liked ? 'Remove from Liked songs' : 'Add to Liked songs', a, liked ? 'pink' : '') +
      opt('add-to-playlist', 'playlist', 'Add to playlist…', a) + (window.MusicV2Standalone ? opt('share-track', 'share', 'Share audio file', a) : '') + opt('goto-album', 'album', 'Go to album', a) +
      (inPl ? opt('pl-remove', 'trash', 'Remove from this playlist', a, 'danger') : '') + '</div>');
  }
  function openAddToPlaylist(id) {
    const t = byId(id); if (!t) return;
    openSheet(sheetHead('Add to playlist', t.title || 'Untitled') +
      '<div class="mx-opts">' + opt('new-playlist-with', 'plus', 'New playlist with this song', 'data-id="' + Number(t.id) + '"', 'accent') +
      playlists.map(p => { const has = p.trackIds.map(Number).includes(Number(t.id)); return '<button type="button" class="mx-opt pl' + (has ? ' on' : '') + '" data-act="pl-toggle" data-pl="' + esc(p.id) + '" data-id="' + Number(t.id) + '">' + cover(p.name, { h: plHue(p), icon: 'playlist' }) + '<span>' + esc(p.name) + '<small>' + plural(p.trackIds.length, 'song') + '</small></span><i class="mx-check">' + svg('check', 16) + '</i></button>'; }).join('') + '</div>');
  }
  function openPlaylistMenu(id) {
    const p = playlists.find(x => x.id === id); if (!p) return;
    const a = 'data-id="' + esc(p.id) + '"';
    openSheet('<div class="mx-menu-track">' + cover(p.name, { size: 'md', h: plHue(p), icon: 'playlist' }) + '<div><strong>' + esc(p.name) + '</strong><small>' + plural(p.trackIds.length, 'song') + '</small></div></div>' +
      '<div class="mx-opts">' + opt('edit-playlist', 'edit', 'Edit name, colour & songs', a) + opt('queue-playlist', 'addQueue', 'Add all to queue', a) + opt('delete-playlist', 'trash', 'Delete playlist', a, 'danger') + '</div>');
  }
  function openPicker(mode, id, preselect) {
    const p = mode === 'edit' ? playlists.find(x => x.id === id) : null;
    picker = { mode, id: p?.id || '', name: p?.name || '', hue: p ? plHue(p) : PALETTE[Math.floor(Math.random() * PALETTE.length)], selected: (p?.trackIds || preselect || []).map(Number), q: '', onlySelected: false };
    openSheet(sheetHead(mode === 'edit' ? 'Edit playlist' : 'New playlist', mode === 'edit' ? '' : 'Name it, pick a colour, tick songs') +
      '<div class="mx-pick-top"><span id="mxPickCover"></span><div class="mx-field"><label for="mxPickName">Name</label><input id="mxPickName" maxlength="80" placeholder="e.g. Late night drive" autocomplete="off"></div></div>' +
      '<div class="mx-swatches" id="mxPickSwatches"></div>' +
      '<div class="mx-pick-bar"><label class="mx-search">' + svg('search', 17) + '<input id="mxPickSearch" placeholder="Search your songs" autocomplete="off"></label><button type="button" class="mx-chip" id="mxPickOnly" data-act="picker-only">Selected</button></div>' +
      '<div class="mx-pick-tools"><span id="mxPickCount"></span><span><button type="button" class="mx-link" data-act="picker-all">Select all</button><button type="button" class="mx-link" data-act="picker-none">Clear</button></span></div>' +
      '<div class="mx-pick-list" id="mxPickList"></div>' +
      '<div class="mx-sheet-foot"><button type="button" class="mx-btn ghost" data-act="sheet-close">Cancel</button><button type="button" class="mx-btn primary grow" data-act="picker-save">' + svg('check', 18) + (mode === 'edit' ? 'Save changes' : 'Create playlist') + '</button></div>', 'tall');
    $('mxPickName').value = picker.name;
    renderPicker();
    if (mode !== 'edit') setTimeout(() => $('mxPickName')?.focus(), 260);
  }
  function pickerVisible() {
    const q = picker.q.trim().toLowerCase();
    return tracks.filter(t => (!picker.onlySelected || picker.selected.includes(Number(t.id))) && (!q || [t.title, t.artist, t.fileName].some(v => String(v || '').toLowerCase().includes(q))));
  }
  function renderPicker(listOnly) {
    if (!picker) return;
    const c = $('mxPickCover'); if (c) c.innerHTML = cover(picker.name || 'new', { size: 'md', h: picker.hue, icon: 'playlist' });
    if (!listOnly) { const sw = $('mxPickSwatches'); if (sw) sw.innerHTML = PALETTE.map(h => '<button type="button" class="mx-swatch' + (h === picker.hue ? ' on' : '') + '" style="' + coverStyle('', h) + '" data-act="picker-hue" data-h="' + h + '" aria-label="Colour ' + h + '"></button>').join(''); }
    $('mxPickOnly')?.classList.toggle('on', picker.onlySelected);
    const list = pickerVisible();
    $('mxPickList').innerHTML = list.map(t => { const on = picker.selected.includes(Number(t.id)); return '<button type="button" class="mx-pick' + (on ? ' on' : '') + '" data-act="picker-toggle" data-id="' + Number(t.id) + '">' + cover(t.title, { h: hue((t.title || '') + (t.artist || '')), artId: t.id }) + '<span class="mx-row-copy"><strong>' + esc(t.title || 'Untitled') + '</strong><small>' + esc(t.artist || 'Unknown artist') + '</small></span><i class="mx-check">' + svg('check', 16) + '</i></button>'; }).join('') || '<p class="mx-muted-center">' + (tracks.length ? 'No songs match.' : 'Your library is empty.') + '</p>';
    updatePickerCount();
  }
  function updatePickerCount() { const el = $('mxPickCount'); if (el && picker) el.textContent = plural(picker.selected.length, 'song') + ' selected'; }
  async function savePicker() {
    if (!picker) return;
    const name = String($('mxPickName')?.value || '').trim();
    if (!name) { status('Give your playlist a name.', 'warning'); $('mxPickName')?.focus(); return; }
    if (playlists.some(p => p.id !== picker.id && p.name.toLowerCase() === name.toLowerCase())) { status('A playlist with that name already exists.', 'warning'); return; }
    if (playlists.length >= 100 && picker.mode !== 'edit') { status('You can have up to 100 playlists.', 'warning'); return; }
    const ids = picker.selected.slice(0, 500);
    let id = picker.id, next;
    if (picker.mode === 'edit') next = playlists.map(p => p.id === id ? { ...p, name, trackIds: ids } : p);
    else { id = 'pl_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7); next = [...playlists, { id, name, trackIds: ids, createdAt: Date.now() }]; }
    const h = picker.hue, mode = picker.mode;
    if (await savePlaylistList(next)) {
      plMeta[id] = { ...(plMeta[id] || {}), hue: h }; store.set('playlistMeta', plMeta);
      closeSheet(); status(mode === 'edit' ? 'Playlist updated' : 'Created “' + name + '” · ' + plural(ids.length, 'song'), 'info');
      if (mode !== 'edit' || page !== 'detail') openDetail('playlist', id); else renderAll();
    }
  }
  function openQueue() {
    const upcoming = queue.slice(cursor + 1), t = current();
    openSheet(sheetHead('Up next', queueCtx ? 'Playing from ' + contextLabel(queueCtx) : '') +
      (t ? '<h4 class="mx-section-label">Now playing</h4><div class="mx-list">' + rowHtml(t, 'queue') + '</div>' : '') +
      '<div class="mx-queue-head"><h4 class="mx-section-label">Next · ' + upcoming.length + '</h4>' + (upcoming.length ? '<button type="button" class="mx-link" data-act="queue-clear">Clear</button>' : '') + '</div>' +
      '<div class="mx-list">' + (upcoming.map((id, i) => { const s = byId(id); if (!s) return ''; const qi = cursor + 1 + i; return '<div class="mx-row" role="button" tabindex="0" data-act="queue-jump" data-index="' + qi + '">' + cover(s.title, { h: hue((s.title || '') + (s.artist || '')), artId: s.id }) + '<span class="mx-row-copy"><strong>' + esc(s.title || 'Untitled') + '</strong><small>' + esc(s.artist || 'Unknown artist') + '</small></span>' +
        '<button type="button" class="mx-icon-btn sm" data-act="queue-move" data-index="' + qi + '" ' + (i === 0 ? 'disabled' : '') + ' aria-label="Move up">' + svg('up', 17) + '</button><button type="button" class="mx-icon-btn sm danger" data-act="queue-remove" data-index="' + qi + '" aria-label="Remove from queue">' + svg('x', 17) + '</button></div>'; }).join('') || '<p class="mx-muted-center">Queue is empty' + (repeat === 'all' ? ' · repeat all will loop back to the start' : '') + '</p>') + '</div>', 'tall');
  }
  function openOptions() {
    openSheet(sheetHead('Playback options') +
      '<h4 class="mx-section-label">' + svg('gauge', 14) + ' Speed</h4><div class="mx-chips">' + [0.5, 0.75, 1, 1.25, 1.5, 2].map(v => '<button type="button" class="mx-chip' + (speed === v ? ' on' : '') + '" data-act="set-speed" data-v="' + v + '">' + v + '×</button>').join('') + '</div>' +
      '<h4 class="mx-section-label">' + svg('timer', 14) + ' Sleep timer' + (sleepMode ? ' · ' + (sleepMode === -1 ? 'end of track' : sleepLabel() + ' left') : '') + '</h4><div class="mx-chips">' + [[0, 'Off'], [5, '5 min'], [15, '15 min'], [30, '30 min'], [60, '1 hour'], [-1, 'End of track']].map(([v, l]) => '<button type="button" class="mx-chip' + (sleepMode === v ? ' on' : '') + '" data-act="set-sleep" data-v="' + v + '">' + l + '</button>').join('') + '</div>' +
      '<h4 class="mx-section-label">' + svg('repeat', 14) + ' Repeat</h4><div class="mx-chips">' + [['off', 'Off'], ['all', 'Repeat all'], ['one', 'Repeat one']].map(([v, l]) => '<button type="button" class="mx-chip' + (repeat === v ? ' on' : '') + '" data-act="set-repeat" data-v="' + v + '">' + l + '</button>').join('') + '</div>' +
      '<h4 class="mx-section-label">' + svg('shuffle', 14) + ' Shuffle</h4><div class="mx-chips"><button type="button" class="mx-chip' + (!shuffle ? ' on' : '') + '" data-act="set-shuffle" data-v="0">Off</button><button type="button" class="mx-chip' + (shuffle ? ' on' : '') + '" data-act="set-shuffle" data-v="1">On</button></div>');
  }
  function openSettings() {
    const on = mediaControlsEnabled();
    openSheet(sheetHead('Music settings') +
      '<label class="mx-setting"><span>' + svg('bell', 20) + '<span><strong>Notification controls</strong><small>Show playback controls in the media notification and lock screen when supported</small></span></span><span class="mx-switch"><input type="checkbox" id="musicMediaControls" ' + (on ? 'checked' : '') + '><i></i></span></label>' +
      '<div class="mx-stats"><div><b>' + tracks.length + '</b><small>Songs</small></div><div><b>' + albumList().length + '</b><small>Albums</small></div><div><b>' + playlists.length + '</b><small>Playlists</small></div><div><b>' + likedIds.filter(id => byId(id)).length + '</b><small>Liked</small></div></div>' +
      '<div class="mx-opts">' +
      (window.SheeshPlatform?.isStandalone ? opt('import-music', 'plus', 'Import audio files from device') + opt('import-music-folder', 'plus', 'Import music folder') : '') +
      opt('sync', 'sync', window.SheeshPlatform?.isStandalone ? 'Refresh local library' : 'Re-sync library from Telegram') +
      opt('open-diagnostics', 'sliders', 'Open Music diagnostics') +
      opt('clear-history', 'clock', 'Clear listening history & play counts', '', 'danger') + '</div>' +
      '<p class="mx-hint">' + (window.SheeshPlatform?.isStandalone ? 'All imported tracks are saved privately inside Sheesh\'s Phone for offline playback.' : 'Add songs: DM your Shytphone bot <b>/music</b>, send audio files, then <b>/done</b>.') + '</p>');
  }

  /* ---------- player overlay ---------- */
  function openPlayer() { if (!current()) return; root.classList.add('mx-player-open'); $('mxPlayer')?.setAttribute('aria-hidden', 'false'); }
  function closePlayer() { root.classList.remove('mx-player-open'); $('mxPlayer')?.setAttribute('aria-hidden', 'true'); }

  function resync() {
    tracks.forEach(t => { if (t.blobUrl) URL.revokeObjectURL(t.blobUrl); });
    tracks = []; offset = null; currentId = null; queue = []; baseQueue = []; cursor = -1; queueCtx = '';
    audio.pause(); audio.removeAttribute('src'); closePlayer(); renderAll(); load(); loadPlaylists();
  }

  /* ---------- events ---------- */
  root.addEventListener('click', async e => {
    const el = e.target.closest('[data-act]'); if (!el || !root.contains(el) || el.disabled) return;
    const act = el.dataset.act, id = el.dataset.id, d = el.dataset;
    if (el.tagName === 'BUTTON' || act !== 'play') e.preventDefault();
    switch (act) {
      case 'go': setPage(d.page); break;
      case 'tab': if (page === d.page && !detail) { const sc = $('mxScroll'); if (sc) sc.scrollTo({ top: 0, behavior: 'smooth' }); } else setPage(d.page); break;
      case 'back': goBack(); break;
      case 'play': playFrom(d.ctx || 'songs', id); break;
      case 'track-menu': e.stopPropagation(); openTrackMenu(id, d.ctx); break;
      case 'open-album': openDetail('album', d.key); break;
      case 'open-playlist': openDetail('playlist', id); break;
      case 'open-smart': openDetail('smart', d.key); break;
      case 'play-ctx': playContext(d.ctx, false); break;
      case 'shuffle-ctx': playContext(d.ctx, true); break;
      case 'shuffle-all': playContext('all', true); break;
      case 'new-playlist': openPicker('create'); break;
      case 'new-playlist-with': openPicker('create', null, [Number(id)]); break;
      case 'edit-playlist': openPicker('edit', id); break;
      case 'playlist-menu': openPlaylistMenu(id); break;
      case 'delete-playlist': deletePlaylist(id); break;
      case 'queue-playlist': { const p = playlists.find(x => x.id === id); if (p) { await ensureTracks(p.trackIds); p.trackIds.forEach(x => queueInsert(x, false)); status('Added ' + plural(p.trackIds.length, 'song') + ' to queue', 'info'); } closeSheet(); break; }
      case 'reorder-toggle': reorderMode = !reorderMode; renderDetail(); break;
      case 'pl-move': if (detail?.type === 'playlist') await movePlaylistTrack(detail.key, Number(d.index), Number(d.dir)); break;
      case 'pl-remove': if (detail?.type === 'playlist') { await togglePlaylistTrack(detail.key, id); closeSheet(); } break;
      case 'sort': sort = d.key; store.set('sort', sort); renderSongs(); markRows(); break;
      case 'search-focus': setPage('songs'); setTimeout(() => $('mxSearch')?.focus(), 50); break;
      case 'more': if (offset !== null) load(true); break;
      case 'sync': closeSheet(); resync(); break;
      case 'request-audio-access': {
        closeSheet();
        try {
          const permission = await window.MusicV2Standalone?.requestAudioAccess?.();
          if (permission?.granted) { status('Scanning music on this device…', 'loading'); await load(false); }
          else status('Music access was not granted. You can allow it in Android Settings.', 'warning');
        } catch (err) { status(err?.message || 'Could not request music access.', 'warning'); }
        break;
      }
      case 'share-track': {
        closeSheet();
        try { await window.MusicV2Standalone?.shareTrack?.(id); status('Choose an app to share this audio file.', 'info'); }
        catch (err) { status(err?.message || 'Could not share this track.', 'warning'); }
        break;
      }
      case 'import-music': {
        closeSheet();
        if (!window.SheeshPlatform?.importMusicFiles) break;
        status('Choose audio files to import…', 'info');
        try {
          const res = await window.SheeshPlatform.importMusicFiles();
          if (res?.cancelled) { status('Import cancelled', 'info'); break; }
          await load(false);
          const notes = [];
          if (res?.imported) notes.push('Imported ' + plural(res.imported, 'song'));
          if (res?.skippedDuplicates) notes.push(res.skippedDuplicates + ' duplicate' + (res.skippedDuplicates === 1 ? '' : 's') + ' skipped');
          if (res?.failed) notes.push(res.failed + ' failed');
          status(notes.length ? notes.join(' · ') : 'No new audio files imported', res?.failed ? 'warning' : 'info');
        } catch (err) { status(err?.message || 'Could not import audio files', 'warning'); }
        break;
      }
      case 'import-music-folder': {
        closeSheet();
        if (!window.SheeshPlatform?.importMusicFolder) break;
        status('Choose a music folder to import…', 'info');
        try {
          const res = await window.SheeshPlatform.importMusicFolder();
          if (res?.cancelled) { status('Import cancelled', 'info'); break; }
          await load(false);
          const notes = [];
          if (res?.imported) notes.push('Imported ' + plural(res.imported, 'song') + ' from folder');
          if (res?.skippedDuplicates) notes.push(res.skippedDuplicates + ' duplicate' + (res.skippedDuplicates === 1 ? '' : 's') + ' skipped');
          if (res?.failed) notes.push(res.failed + ' failed');
          status(notes.length ? notes.join(' · ') : 'No new audio files found in folder', res?.failed ? 'warning' : 'info');
        } catch (err) { status(err?.message || 'Could not import music folder', 'warning'); }
        break;
      }
      case 'settings': openSettings(); break;
      case 'mini-open': openPlayer(); break;
      case 'player-close': closePlayer(); break;
      case 'toggle-play': togglePlayback(); break;
      case 'next': playNext(false); break;
      case 'prev': playPrevious(); break;
      case 'shuffle': toggleShuffle(); break;
      case 'repeat': cycleRepeat(); break;
      case 'like-current': if (current()) toggleLike(currentId); break;
      case 'queue': openQueue(); break;
      case 'options': openOptions(); break;
      case 'speed': { const steps = [1, 1.25, 1.5, 2, 0.75]; setSpeed(steps[(steps.indexOf(speed) + 1) % steps.length]); status('Speed ' + speed + '×', 'info'); break; }
      case 'mute': muted = !muted; if (!muted && volume === 0) volume = 0.6; applyVolume(); refresh(); break;
      case 'current-menu': if (current()) openTrackMenu(currentId, queueCtx); break;
      case 'sheet-close': closeSheet(); break;
      case 'play-next': queueInsert(id, true); closeSheet(); break;
      case 'add-queue': queueInsert(id, false); closeSheet(); break;
      case 'toggle-like': toggleLike(id); closeSheet(); break;
      case 'add-to-playlist': openAddToPlaylist(id); break;
      case 'goto-album': { const t = byId(id); closeSheet(); closePlayer(); if (t) openDetail('album', String(t.artist || '').trim().toLowerCase() || '__singles'); break; }
      case 'pl-toggle': el.classList.toggle('on'); await togglePlaylistTrack(d.pl, id); if ($('mxSheet')?.classList.contains('open')) openAddToPlaylist(id); break;
      case 'picker-toggle': { if (!picker) break; const n = Number(id), i = picker.selected.indexOf(n); if (i >= 0) picker.selected.splice(i, 1); else picker.selected.push(n); el.classList.toggle('on', i < 0); updatePickerCount(); if (picker.onlySelected && i >= 0) renderPicker(true); break; }
      case 'picker-hue': if (picker) { picker.hue = Number(d.h); renderPicker(); } break;
      case 'picker-only': if (picker) { picker.onlySelected = !picker.onlySelected; renderPicker(true); } break;
      case 'picker-all': if (picker) { const vis = pickerVisible().map(t => Number(t.id)); picker.selected = [...picker.selected, ...vis.filter(x => !picker.selected.includes(x))]; renderPicker(true); } break;
      case 'picker-none': if (picker) { picker.selected = []; renderPicker(true); } break;
      case 'picker-save': savePicker(); break;
      case 'queue-jump': cursor = Number(d.index); playId(queue[cursor]); closeSheet(); break;
      case 'queue-remove': e.stopPropagation(); { const qi = Number(d.index); const rid = queue[qi]; queue.splice(qi, 1); const bi = baseQueue.lastIndexOf(rid); if (bi >= 0) baseQueue.splice(bi, 1); openQueue(); } break;
      case 'queue-move': e.stopPropagation(); { const qi = Number(d.index); if (qi > cursor + 1) { [queue[qi - 1], queue[qi]] = [queue[qi], queue[qi - 1]]; openQueue(); } } break;
      case 'queue-clear': queue = queue.slice(0, cursor + 1); baseQueue = queue.slice(); openQueue(); break;
      case 'set-speed': setSpeed(Number(d.v)); openOptions(); break;
      case 'set-sleep': setSleep(Number(d.v)); openOptions(); break;
      case 'set-repeat': repeat = d.v; store.set('repeat', repeat); refresh(); openOptions(); break;
      case 'set-shuffle': if ((d.v === '1') !== shuffle) toggleShuffle(); openOptions(); break;
      case 'clear-history': if (window.confirm('Clear recently played and play counts?')) { recent = []; plays = {}; store.set('recent', recent); store.set('plays', plays); closeSheet(); renderAll(); status('Listening history cleared', 'info'); } break;
      case 'diag-copy': {
        const text = $('musicDiagnosticText')?.textContent || 'No diagnostics available.';
        try { await navigator.clipboard.writeText(text); status('Diagnostic report copied.', 'info'); } catch (_) { status('Could not copy automatically. Select the diagnostic text instead.', 'warning'); }
        break;
      }
      case 'open-diagnostics': {
        closeSheet();
        const t = current() || tracks[0];
        diagnostic('DIAGNOSTICS_SNAPSHOT', 'manual_inspect', 'Current Music library & playback diagnostics', {
          indexedTracks: tracks.length,
          fileName: t?.fileName || '',
          mimeType: t?.mimeType || '',
          fileSize: t?.fileSize || 0,
          storedLocation: t?.storedLocation || '',
          dbStatus: t?.dbStatus || (tracks.length ? 'indexed' : 'empty'),
          playbackSourceType: t?._sourceType || (t?.fileUrl ? 'capacitor_file_blob' : 'chunked_bridge_blob'),
          lastPlaybackError: audio.error ? (audio.error.message || ('MediaError ' + audio.error.code)) : 'none',
          nativeBridgeResponse: t ? { id: t.id, hasFileUrl: !!t.fileUrl } : null
        });
        break;
      }
    }
  });
  root.addEventListener('keydown', e => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('[role="button"][data-act]')) { e.preventDefault(); e.target.click(); }
    if (e.key === 'Escape') { if ($('mxSheet')?.classList.contains('open')) closeSheet(); else if (root.classList.contains('mx-player-open')) closePlayer(); }
    if (e.key === 'Enter' && e.target.id === 'mxPickName') savePicker();
  });
  root.addEventListener('input', e => {
    const t = e.target;
    if (t.id === 'mxSearch') { search = t.value; renderSongs(); markRows(); $('mxSearchClear')?.classList.toggle('hidden', !search); }
    else if (t.id === 'mxPickSearch' && picker) { picker.q = t.value; renderPicker(true); }
    else if (t.id === 'mxPickName' && picker) { picker.name = t.value; const c = $('mxPickCover'); if (c) c.innerHTML = cover(picker.name || 'new', { size: 'md', h: picker.hue, icon: 'playlist' }); }
    else if (t.id === 'musicSeek') { const dur = Number(audio.duration); if (dur) audio.currentTime = dur * Number(t.value) / 1000; t.style.setProperty('--p', (Number(t.value) / 10) + '%'); updateProgress(); }
    else if (t.id === 'mxVolume') { volume = Number(t.value) / 100; muted = false; applyVolume(); store.set('volume', volume); t.style.setProperty('--p', t.value + '%'); setIcon($('mxMuteBtn'), volume === 0 ? 'mute' : 'volume', 18); }
  });
  root.addEventListener('change', e => {
    if (e.target.id === 'musicMediaControls') {
      try { localStorage.setItem('shytphone.music.mediaControls.v1', e.target.checked ? 'on' : 'off'); } catch (_) {}
      lastMetaId = null; updateProgress(); status(e.target.checked ? 'Media controls enabled where supported.' : 'Media controls turned off.', 'info');
    }
  });
  $('mxSearchClear')?.addEventListener('click', () => { const s = $('mxSearch'); if (s) { s.value = ''; search = ''; renderSongs(); markRows(); s.focus(); } $('mxSearchClear')?.classList.add('hidden'); });
  $('mxSheet')?.addEventListener('click', e => { if (e.target.id === 'mxSheet') closeSheet(); });

  // swipe down to close player
  (() => {
    const p = $('mxPlayer'); if (!p) return; let y0 = null, dy = 0;
    p.addEventListener('touchstart', e => { if (e.target.closest('input')) return; y0 = e.touches[0].clientY; dy = 0; }, { passive: true });
    p.addEventListener('touchmove', e => { if (y0 == null) return; dy = Math.max(0, e.touches[0].clientY - y0); p.style.transform = dy ? 'translateY(' + dy + 'px)' : ''; }, { passive: true });
    p.addEventListener('touchend', () => { if (y0 == null) return; p.style.transform = ''; if (dy > 110) closePlayer(); y0 = null; });
  })();

  audio.addEventListener('timeupdate', updateProgress);
  audio.addEventListener('loadedmetadata', refresh);
  audio.addEventListener('play', () => { refresh(); const t = current(); if (t) window.ShytphoneNotifications?.notify({ app: 'Music', title: 'Now playing', body: (t.title || 'Untitled track') + (t.artist ? ' · ' + t.artist : '') }); });
  audio.addEventListener('pause', refresh);
  audio.addEventListener('ended', () => playNext(true));
  audio.addEventListener('error', () => { if (audio.getAttribute('src')) showPlaybackError(new Error('Browser audio error ' + (audio.error?.code || 'unknown'))); });

  /* ---------- public API (used by app.js + notification shade) ---------- */
  window.ShytphoneMusicV2 = {
    open() { if (!tracks.length) load(); else renderAll(); loadPlaylists(); },
    close() { audio.pause(); window.SheeshPlatform?.abandonAudioFocus?.(); closePlayer(); closeSheet(); },
    back() {
      if ($('mxSheet')?.classList.contains('open')) { closeSheet(); return true; }
      if (root.classList.contains('mx-player-open')) { closePlayer(); return true; }
      if (detail) { goBack(); return true; }
      if (page !== 'home') { setPage('home'); return true; }
      return false;
    },
    getMediaState() { const t = current(); return { title: t?.title || '', artist: t?.artist || 'Shytphone Music', playing: !!t && !audio.paused, currentTime: Number(audio.currentTime) || 0, duration: Number(audio.duration) || Number(t?.duration) || 0 }; },
    togglePlayback,
    next: () => playNext(false),
    previous: playPrevious,
    seek(seconds) { if (Number.isFinite(Number(seconds)) && audio.duration) audio.currentTime = Math.max(0, Math.min(audio.duration, Number(seconds))); updateProgress(); },
    toggleShuffle, cycleRepeat,
    getOptions() { return { shuffle, repeat, speed, sleep: sleepMode }; }
  };

  // static icons
  root.querySelectorAll('[data-icon]').forEach(el => { el.innerHTML = svg(el.dataset.icon, Number(el.dataset.size) || 22) + (el.dataset.label ? '<span>' + esc(el.dataset.label) + '</span>' : ''); });
  setIcon($('musicShuffle'), 'shuffle', 21);
  root.addEventListener('dragover', e => { e.preventDefault(); root.style.outline = '2px dashed #7c5cff'; });
  root.addEventListener('dragleave', () => { root.style.outline = ''; });
  root.addEventListener('drop', e => {
    e.preventDefault();
    root.style.outline = '';
    const files = Array.from(e.dataTransfer?.files || []).filter(f => f.type && f.type.startsWith('audio/'));
    if (files.length) importLocalFiles(files);
    else if (e.dataTransfer?.files?.length) status('Only audio files can be added to your library.', 'warning');
  });
  /* Import local audio files (drag & drop or anything that hands us File objects). */
  async function importLocalFiles(files) {
    const list = Array.from(files || []).filter(f => f && f.type && f.type.startsWith('audio/'));
    if (!list.length) return;
    const importer = window.SheeshPlatform?.importLocalMusicFiles;
    if (!importer) { status('Importing audio files is not available on this device.', 'warning'); return; }
    status('Importing ' + plural(list.length, 'file') + '…', 'loading');
    try {
      const res = await importer(list);
      await load(false);
      const notes = [];
      if (res?.imported) notes.push('Imported ' + plural(res.imported, 'song'));
      if (res?.skippedDuplicates) notes.push(res.skippedDuplicates + ' duplicate' + (res.skippedDuplicates === 1 ? '' : 's') + ' skipped');
      if (res?.failed) notes.push(res.failed + ' failed');
      status(notes.length ? notes.join(' · ') : 'No new audio files imported', res?.failed ? 'warning' : 'info');
    } catch (err) { status(err?.message || 'Could not import audio files', 'warning'); }
  }
  window.addEventListener('sheesh-music-import', async e => {
    const tracks = e?.detail?.tracks;
    if (!Array.isArray(tracks) || !tracks.length) return;
    window.ShytphoneOpenApp?.('musicV2');
    const importer = window.SheeshPlatform?.importSharedMusic;
    if (!importer) { status('Received audio, but this build cannot store it yet.', 'warning'); return; }
    status('Adding ' + plural(tracks.length, 'shared track') + '…', 'loading');
    try {
      const res = await importer({ tracks });
      await load(false);
      const notes = [];
      if (res?.imported) notes.push('Added ' + plural(res.imported, 'shared track'));
      if (res?.skippedDuplicates ?? res?.skipped) notes.push((res.skippedDuplicates ?? res.skipped) + ' duplicate' + ((res.skippedDuplicates ?? res.skipped) === 1 ? '' : 's') + ' skipped');
      if (res?.failed) notes.push(res.failed + ' failed');
      status(notes.length ? notes.join(' · ') : 'No shared audio could be added', res?.failed ? 'warning' : 'info');
    } catch (err) { status(err?.message || 'Could not add the shared audio file.', 'warning'); }
  });

  applyVolume();
  renderAll();
  if (window.MusicV2Standalone) document.addEventListener('visibilitychange', () => {
    if (!document.hidden && !root.classList.contains('hidden')) load(false);
  });
})();