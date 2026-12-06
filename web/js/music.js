/* Shytphone Music — redesigned player (v2)
 * Pages: Home · Songs · Albums · Playlists (+ album / playlist / liked detail)
 * Playback: shuffle, repeat off/all/one, speed, sleep timer, queue, play next, likes.
 * Backend: unchanged `music` serverless endpoint (library, chunk, playlists, savePlaylists).
 */
(() => {
  'use strict';
  const tg = window.Telegram?.WebApp;
  const doc = window.document;
  const $ = id => doc.getElementById(id);
  const root = $('musicView');
  const audio = $('musicAudio');
  if (!root || !audio || window.ShytphoneMusic) return;

  /* ───────────────────────── Icons ───────────────────────── */
  const P = {
    chevronLeft: '<path d="m15 18-6-6 6-6"/>',
    chevronRight: '<path d="m9 18 6-6-6-6"/>',
    chevronDown: '<path d="m6 9 6 6 6-6"/>',
    refresh: '<path d="M20 7v5h-5M4 17v-5h5"/><path d="M6.1 9A7 7 0 0 1 18 6l2 6M4 12l2 6a7 7 0 0 0 11.9-3"/>',
    sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    trash: '<path d="M3.5 6h17M9 6V4h6v2M6 6l1 14h10l1-14M10 10.5v6M14 10.5v6"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
    up: '<path d="M12 19V6M6 11l6-6 6 6"/>',
    down: '<path d="M12 5v13M6 13l6 6 6-6"/>',
    shuffle: '<path d="M16 3h5v5"/><path d="M4 20 21 3"/><path d="M21 16v5h-5"/><path d="m15 15 6 6"/><path d="m4 4 5 5"/>',
    repeat: '<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>',
    repeatOne: '<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/><path d="M11 10h1.2v4.5"/>',
    play: '<path d="M8 5.2v13.6a1 1 0 0 0 1.52.85l11-6.8a1 1 0 0 0 0-1.7l-11-6.8A1 1 0 0 0 8 5.2Z"/>',
    pause: '<rect x="6" y="4.5" width="4.2" height="15" rx="1.4"/><rect x="13.8" y="4.5" width="4.2" height="15" rx="1.4"/>',
    next: '<path d="M5.5 5.5v13a.8.8 0 0 0 1.25.66l9.3-6.5a.8.8 0 0 0 0-1.32l-9.3-6.5a.8.8 0 0 0-1.25.66Z"/><rect x="17.4" y="5" width="2.8" height="14" rx="1.3"/>',
    prev: '<g transform="translate(24 0) scale(-1 1)"><path d="M5.5 5.5v13a.8.8 0 0 0 1.25.66l9.3-6.5a.8.8 0 0 0 0-1.32l-9.3-6.5a.8.8 0 0 0-1.25.66Z"/><rect x="17.4" y="5" width="2.8" height="14" rx="1.3"/></g>',
    heart: '<path d="M19 14c1.5-1.46 3-3.2 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.04 3 5.5l7 7Z"/>',
    dots: '<circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/>',
    home: '<path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10v10h4.5v-6h4v6h4.5V10"/>',
    note: '<path d="M9 18V5.5l11-2V16"/><circle cx="6.5" cy="18" r="2.7"/><circle cx="17.5" cy="16" r="2.7"/>',
    disc: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.6"/><path d="M12 3.2a8.8 8.8 0 0 1 8.8 8.8" opacity=".45"/>',
    listMusic: '<path d="M21 15V6"/><circle cx="18.5" cy="15.5" r="2.5"/><path d="M12 12H3M16 6H3M12 18H3"/>',
    plusList: '<path d="M11 12H3M16 6H3M11 18H3M18 9v6M21 12h-6"/>',
    queue: '<path d="M3 6h13M3 12h9M3 18h7"/><path d="m16 13.5 5 3.2-5 3.3z"/>',
    gauge: '<path d="m12 14 4-4"/><path d="M3.3 19a10 10 0 1 1 17.4 0"/>',
    timer: '<circle cx="12" cy="13.5" r="7.5"/><path d="M12 9.5v4l2.5 1.5M9.5 2.5h5"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>'
  };
  const FILLED = new Set(['play', 'pause', 'next', 'prev', 'dots']);
  const ic = (name, cls = '') => {
    const filled = FILLED.has(name);
    return '<svg class="mu-svg ' + cls + '" viewBox="0 0 24 24" aria-hidden="true" ' +
      (filled ? 'fill="currentColor" stroke="none"' : 'fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"') +
      '>' + (P[name] || '') + '</svg>';
  };
  const setIcon = (el, name, cls) => { if (el) el.innerHTML = ic(name, cls); };

  /* ───────────────────────── Helpers ───────────────────────── */
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const time = v => { const n = Math.max(0, Math.floor(Number(v) || 0)); return Math.floor(n / 60) + ':' + String(n % 60).padStart(2, '0'); };
  const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
  const longDur = s => { s = Math.max(0, Math.floor(s || 0)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60); return h ? h + ' hr ' + m + ' min' : Math.max(1, m) + ' min'; };
  const hueOf = seed => { let h = 7; for (const c of String(seed || '')) h = (h * 33 + c.charCodeAt(0)) >>> 0; return h % 360; };
  const art = seed => { const h = hueOf(seed); return 'background:linear-gradient(145deg,hsl(' + h + ' 62% 66%),hsl(' + ((h + 52) % 360) + ' 56% 38%))'; };
  const shuffled = arr => { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const newId = () => 'pl_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
  const LS = 'shytphone.music.';
  const store = {
    get(k, d) { try { const v = localStorage.getItem(LS + k); return v == null ? d : JSON.parse(v); } catch (_) { return d; } },
    set(k, v) { try { localStorage.setItem(LS + k, JSON.stringify(v)); } catch (_) { } }
  };

  /* ───────────────────────── State ───────────────────────── */
  const prefs = store.get('prefs.v2', {});
  const S = {
    tracks: [], byId: new Map(), offset: null, busy: false,
    playlists: [], revision: 0, plChain: Promise.resolve(true),
    page: 'home', detail: null, edit: false, sort: 'recent', query: '',
    queue: [], qIndex: -1, base: [], ctxLabel: 'Library', token: 0, loadingId: 0,
    shuffle: !!prefs.shuffle,
    repeat: ['off', 'all', 'one'].includes(prefs.repeat) ? prefs.repeat : 'off',
    speed: [0.75, 1, 1.25, 1.5, 2].includes(prefs.speed) ? prefs.speed : 1,
    favs: new Set((store.get('favs.v1', []) || []).map(Number)),
    recent: (store.get('recent.v1', []) || []).map(Number),
    sleep: { until: 0, eot: false, timer: 0 },
    cacheOrder: [], seeking: false, hasDiag: false,
    pick: null, menu: null, addTo: null, confirmFn: null, sheetT: 0, toastT: 0
  };
  const savePrefs = () => store.set('prefs.v2', { shuffle: S.shuffle, repeat: S.repeat, speed: S.speed });
  const normId = id => (id == null || id === '') ? id : ((typeof id === 'number' || /^\d+$/.test(String(id))) ? Number(id) : String(id));
  const T = id => S.byId.get(normId(id));
  const curId = () => S.queue[S.qIndex];
  const cur = () => T(curId());
  const playlist = id => S.playlists.find(p => p.id === id);
  const likedIds = () => S.tracks.filter(t => S.favs.has(t.id)).map(t => t.id);

  function albums() {
    const m = new Map();
    for (const t of S.tracks) {
      const name = (t.artist || '').trim() || 'Unknown artist';
      const key = name.toLowerCase();
      if (!m.has(key)) m.set(key, { key, name, ids: [] });
      m.get(key).ids.push(t.id);
    }
    return [...m.values()].sort((a, b) => a.name.localeCompare(b.name));
  }
  const albumByKey = key => albums().find(a => a.key === key);

  function sortedSongs() {
    const q = S.query.trim().toLowerCase();
    let list = S.tracks.filter(t => !q || (t.title + ' ' + t.artist + ' ' + t.fileName).toLowerCase().includes(q));
    const cmp = {
      az: (a, b) => a.title.localeCompare(b.title),
      artist: (a, b) => (a.artist || '~').localeCompare(b.artist || '~') || a.title.localeCompare(b.title),
      long: (a, b) => (b.duration || 0) - (a.duration || 0)
    }[S.sort];
    if (cmp) list = [...list].sort(cmp);
    return list;
  }
  function ctxIds(src) {
    const [kind, ...rest] = String(src).split(':'), key = rest.join(':');
    if (kind === 'songs') return sortedSongs().map(t => t.id);
    if (kind === 'new') return S.tracks.slice(0, 12).map(t => t.id);
    if (kind === 'recent') return S.recent.filter(T);
    if (kind === 'liked') return likedIds();
    if (kind === 'album') return albumByKey(key)?.ids || [];
    if (kind === 'playlist') return (playlist(key)?.trackIds || []).filter(T);
    return S.tracks.map(t => t.id);
  }
  function ctxLabel(src) {
    const [kind, ...rest] = String(src).split(':'), key = rest.join(':');
    if (kind === 'songs') return 'All songs';
    if (kind === 'new') return 'Recently added';
    if (kind === 'recent') return 'Recently played';
    if (kind === 'liked') return 'Liked songs';
    if (kind === 'album') return albumByKey(key)?.name || 'Album';
    if (kind === 'playlist') return playlist(key)?.name || 'Playlist';
    return 'Library';
  }

  /* ───────────────────────── Feedback ───────────────────────── */
  function status(message, kind = 'info') {
    const el = $('musicStatus'); if (!el) return;
    el.textContent = message; el.dataset.kind = kind; el.classList.add('show');
    clearTimeout(S.toastT);
    S.toastT = setTimeout(() => el.classList.remove('show'), kind === 'error' ? 4800 : 2400);
  }
  function diagnostic(code, stage, message, extra = {}) {
    const panel = $('musicDiagnostics'), pre = $('musicDiagnosticText');
    const t = cur();
    const report = {
      time: new Date().toISOString(),
      code,
      stage,
      message,
      fileName: t?.fileName || extra.fileName || '',
      mimeType: t?.mimeType || extra.mimeType || '',
      fileSize: t?.fileSize ?? extra.fileSize ?? 0,
      storedLocation: t?.storedLocation || extra.storedLocation || '',
      dbStatus: t?.dbStatus || extra.dbStatus || (window.SheeshPlatform?.isStandalone ? 'indexed' : 'remote'),
      playbackSourceType: t?._sourceType || extra.playbackSourceType || (t?.fileUrl ? 'capacitor_file_blob' : 'chunked_bridge_blob'),
      lastPlaybackError: message,
      nativeBridgeResponse: extra.nativeBridgeResponse ?? null,
      ...extra
    };
    if (pre) pre.textContent = JSON.stringify(report, null, 2);
    if (panel) panel.hidden = false;
    S.hasDiag = true; root.classList.add('has-diag');
    console.error('[Shytphone Music]', report);
  }

  /* ───────────────────────── Server bridge (unchanged contract) ───────────────────────── */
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
    return new Promise((resolve, reject) => {
      if (!tg?.Serverless?.call) { const e = new Error('Open Shytphone inside Telegram to access the Music server.'); e.code = 'TELEGRAM_WEBAPP_REQUIRED'; e.stage = 'client'; reject(e); return; }
      let settled = false;
      const timer = setTimeout(() => { if (settled) return; settled = true; const e = new Error('Music server request timed out.'); e.code = 'MUSIC_REQUEST_TIMEOUT'; e.stage = input.action || 'library'; reject(e); }, timeoutMs);
      try { tg.Serverless.call('music', input, (error, response) => { if (settled) return; settled = true; clearTimeout(timer); try { resolve(unwrap(error, response)); } catch (err) { reject(err); } }); }
      catch (error) { clearTimeout(timer); reject(error); }
    });
  }
  function base64Bytes(raw) { const bin = atob(raw), bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i); return bytes; }
  const aerr = (message, code, stage = 'audio_chunk', extra = {}) => Object.assign(new Error(message), { code, stage, ...extra });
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
    const chunks = []; let position = 0, total = -1, count = 0;
    while (total < 0 || position < total) {
      const part = await callMusic({ action: 'chunk', trackId: Number(track.id), offset: position }, 35000);
      if (!part?.ok || typeof part.chunkBase64 !== 'string') throw aerr(part?.error?.message || 'The server returned an invalid audio chunk.', part?.error?.code || 'INVALID_AUDIO_CHUNK', part?.error?.stage || 'audio_chunk', { nativeBridgeResponse: part || null });
      if (total < 0) total = Number(part.totalBytes);
      if (!Number.isSafeInteger(total) || total <= 0 || total > maxBytes) throw aerr('The audio file size is missing or exceeds the supported playback limit.', 'INVALID_AUDIO_SIZE', 'audio_chunk', { nativeBridgeResponse: { totalBytes: part.totalBytes, maxBytes } });
      if (Number(part.offset) !== position) throw aerr('The server returned an audio chunk at the wrong offset.', 'AUDIO_CHUNK_OFFSET_MISMATCH');
      const bytes = base64Bytes(part.chunkBase64);
      if (!bytes.length) throw aerr('The server returned an empty audio chunk.', 'EMPTY_AUDIO_CHUNK');
      chunks.push(bytes); position += bytes.length; count++;
      if (count > maxChunks) throw aerr('Too many audio chunks were required.', 'AUDIO_CHUNK_LIMIT');
      if (part.nextOffset === null && position !== total) throw aerr('Audio download ended before the complete file arrived.', 'INCOMPLETE_AUDIO_DOWNLOAD');
      if (part.nextOffset !== null && Number(part.nextOffset) !== position) throw aerr('Audio chunk sequence is inconsistent.', 'AUDIO_CHUNK_SEQUENCE_ERROR');
    }
    track._sourceType = 'chunked_bridge_blob';
    return new Blob(chunks, { type: track.mimeType || 'audio/mpeg' });
  }

  /* ───────────────────────── Covers & rows ───────────────────────── */
  const coverOf = (seed, cls = '', inner) => '<span class="mu-cover ' + cls + '" style="' + art(seed) + '">' + (inner ?? ic('note')) + '</span>';
  function mosaic(ids, seed, cls = '') {
    const ts = ids.map(T).filter(Boolean);
    if (ts.length >= 4) return '<span class="mu-cover mosaic ' + cls + '">' + ts.slice(0, 4).map(t => '<i style="' + art(t.title) + '"></i>').join('') + '</span>';
    return coverOf(seed, cls);
  }
  const likedCover = cls => '<span class="mu-cover liked ' + cls + '">' + ic('heart', 'on') + '</span>';

  function row(t, src, opts = {}) {
    const active = t.id === curId(), loading = S.loadingId === t.id;
    const playing = active && !audio.paused;
    const inner = loading ? '<i class="mu-spin"></i>' : (active && playing ? '<i class="mu-eq"><b></b><b></b><b></b></i>' : ic('note'));
    const tail = opts.edit
      ? '<span class="mu-edit-tools"><button type="button" class="mu-icon-btn sm" data-act="pl-up" data-k="' + opts.k + '" aria-label="Move up"' + (opts.first ? ' disabled' : '') + '>' + ic('up') + '</button><button type="button" class="mu-icon-btn sm" data-act="pl-down" data-k="' + opts.k + '" aria-label="Move down"' + (opts.last ? ' disabled' : '') + '>' + ic('down') + '</button><button type="button" class="mu-icon-btn sm danger" data-act="pl-remove" data-k="' + opts.k + '" aria-label="Remove from playlist">' + ic('trash') + '</button></span>'
      : (S.favs.has(t.id) ? '<span class="mu-liked-mark">' + ic('heart', 'on') + '</span>' : '') +
      '<span class="mu-row-time">' + time(t.duration) + '</span><button type="button" class="mu-icon-btn sm" data-act="track-menu" data-id="' + t.id + '" data-src="' + esc(src) + '" aria-label="More options">' + ic('dots') + '</button>';
    const attrs = opts.edit ? '' : ' data-act="play-ctx" data-id="' + t.id + '" data-src="' + esc(src) + '" role="button" tabindex="0"';
    return '<div class="mu-row' + (active ? ' active' : '') + '"' + attrs + '>' +
      coverOf(t.title, 'sm', inner) +
      '<span class="mu-row-copy"><b>' + esc(t.title) + '</b><small>' + esc(t.artist || 'Unknown artist') + '</small></span>' + tail + '</div>';
  }
  const skeleton = () => '<div class="mu-skel">' + '<div class="mu-skel-row"><i></i><span><b></b><b></b></span></div>'.repeat(6) + '</div>';
  const emptyHtml = () => window.SheeshPlatform?.isStandalone
    ? '<div class="mu-empty"><span class="mu-cover lg" style="' + art('empty-state') + '">' + ic('note') + '</span><strong>Your library is waiting</strong><p>Import local MP3, M4A, WAV, OGG, or FLAC tracks from your device storage for offline playback.</p><div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap"><button type="button" class="mu-btn primary" data-act="import-music">' + ic('plus') + 'Import audio</button><button type="button" class="mu-btn soft" data-act="import-music-folder">Import folder</button></div></div>'
    : '<div class="mu-empty"><span class="mu-cover lg" style="' + art('empty-state') + '">' + ic('note') + '</span><strong>Your library is waiting</strong><p>Add songs in three quick steps</p><ol><li>Open your Shytphone bot in Telegram and send <b>/music</b></li><li>Send audio files (up to 8 MB each)</li><li>Send <b>/done</b>, then refresh here</li></ol><button type="button" class="mu-btn primary" data-act="sync">' + ic('refresh') + 'Refresh library</button></div>';

  /* ───────────────────────── Page renderers ───────────────────────── */
  function renderHome() {
    const el = $('muHome');
    if (!S.tracks.length) { el.innerHTML = S.busy ? skeleton() : emptyHtml(); return; }
    const hr = new Date().getHours();
    const greet = hr < 5 ? 'Late night vibes' : hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening';
    const als = albums(), recent = S.recent.map(T).filter(Boolean);
    const last = recent[0];
    const hero = last
      ? '<div class="mu-hero" style="--h:' + hueOf(last.title) + '" data-act="play-ctx" data-id="' + last.id + '" data-src="recent" role="button" tabindex="0">' + coverOf(last.title, 'md') + '<span class="mu-hero-copy"><small>CONTINUE LISTENING</small><b>' + esc(last.title) + '</b><span>' + esc(last.artist || 'Unknown artist') + '</span></span><span class="mu-hero-play">' + ic('play') + '</span></div>'
      : '<div class="mu-hero" style="--h:262" data-act="shuffle-ctx" data-src="all" role="button" tabindex="0"><span class="mu-cover md" style="' + art('shuffle-all') + '">' + ic('shuffle') + '</span><span class="mu-hero-copy"><small>START LISTENING</small><b>Shuffle your library</b><span>' + plural(S.tracks.length, 'song') + ' ready</span></span><span class="mu-hero-play">' + ic('play') + '</span></div>';
    const tile = (act, icon, label, sub, extra = '') => '<button type="button" class="mu-tile ' + extra + '" data-act="' + act + '"><span class="mu-tile-ic">' + ic(icon, extra === 'pink' ? 'on' : '') + '</span><span><b>' + label + '</b><small>' + sub + '</small></span></button>';
    const sec = (title, page) => '<div class="mu-sec"><h3>' + title + '</h3>' + (page ? '<button type="button" data-act="tab" data-page="' + page + '">See all ' + ic('chevronRight') + '</button>' : '') + '</div>';
    const card = (act, attrs, cover, title, sub) => '<div class="mu-card" data-act="' + act + '" ' + attrs + ' role="button" tabindex="0">' + cover + '<b>' + esc(title) + '</b><small>' + esc(sub) + '</small></div>';

    let html = '<div class="mu-hello"><h1>' + greet + '</h1><p>' + plural(S.tracks.length, 'song') + ' · ' + plural(als.length, 'album') + ' · ' + plural(S.playlists.length, 'playlist') + '</p></div>' + hero +
      '<div class="mu-tiles">' +
      tile('shuffle-ctx" data-src="all', 'shuffle', 'Shuffle all', plural(S.tracks.length, 'song')) +
      tile('open-liked', 'heart', 'Liked songs', plural(likedIds().length, 'song'), 'pink') +
      tile('tab" data-page="albums', 'disc', 'Albums', plural(als.length, 'album')) +
      tile('tab" data-page="playlists', 'listMusic', 'Playlists', plural(S.playlists.length, 'playlist')) + '</div>';
    html += sec('Recently added', 'songs') + '<div class="mu-hscroll">' + S.tracks.slice(0, 10).map(t => card('play-ctx', 'data-id="' + t.id + '" data-src="new"', coverOf(t.title, 'fill'), t.title, t.artist || 'Unknown artist')).join('') + '</div>';
    if (recent.length > 1) html += sec('Recently played') + '<div class="mu-hscroll">' + recent.slice(0, 10).map(t => card('play-ctx', 'data-id="' + t.id + '" data-src="recent"', coverOf(t.title, 'fill'), t.title, t.artist || 'Unknown artist')).join('') + '</div>';
    html += sec('Your playlists', 'playlists') + '<div class="mu-hscroll">' +
      S.playlists.slice(0, 10).map(p => card('open-playlist', 'data-id="' + esc(p.id) + '"', mosaic(p.trackIds, p.name, 'fill'), p.name, plural(p.trackIds.length, 'song'))).join('') +
      '<div class="mu-card" data-act="new-playlist" role="button" tabindex="0"><span class="mu-cover fill add">' + ic('plus') + '</span><b>New playlist</b><small>Pick songs &amp; name it</small></div></div>';
    html += sec('Albums', 'albums') + '<div class="mu-hscroll">' + als.slice(0, 10).map(a => card('open-album', 'data-id="' + esc(a.key) + '"', mosaic(a.ids, a.name, 'fill'), a.name, plural(a.ids.length, 'song'))).join('') + '</div>';
    el.innerHTML = html;
  }

  function renderSongs() {
    const list = sortedSongs();
    $('musicTracks').innerHTML = S.busy && !S.tracks.length ? skeleton()
      : list.map(t => row(t, 'songs')).join('') || (S.tracks.length ? '<p class="mu-none">No songs match “' + esc(S.query) + '”.</p>' : '');
    $('musicCount').textContent = S.query ? plural(list.length, 'result') : plural(S.tracks.length, 'song');
    $('musicEmpty').innerHTML = !S.tracks.length ? emptyHtml() : '';
    $('musicEmpty').classList.toggle('hidden', !!S.tracks.length || S.busy);
    $('muSongBar').classList.toggle('hidden', !S.tracks.length);
    $('muSearch').closest('.mu-search').classList.toggle('hidden', !S.tracks.length);
    $('muSort').classList.toggle('hidden', !S.tracks.length);
    $('musicMore').classList.toggle('hidden', S.offset === null || S.busy);
  }

  function renderAlbums() {
    const als = albums();
    $('muAlbums').innerHTML = '<div class="mu-pagehead"><div><h1>Albums</h1><p class="mu-sub">' + plural(als.length, 'album') + ' · grouped by artist</p></div></div>' +
      (als.length ? '<div class="mu-grid">' + als.map(a => '<div class="mu-tilecard" data-act="open-album" data-id="' + esc(a.key) + '" role="button" tabindex="0">' + mosaic(a.ids, a.name, 'fill') + '<b>' + esc(a.name) + '</b><small>' + plural(a.ids.length, 'song') + '</small></div>').join('') + '</div>'
        : (S.busy ? skeleton() : emptyHtml()));
  }

  function renderPlaylists() {
    $('muPlaylists').innerHTML = '<div class="mu-pagehead"><div><h1>Playlists</h1><p class="mu-sub">' + plural(S.playlists.length, 'playlist') + '</p></div><button type="button" class="mu-btn primary" data-act="new-playlist">' + ic('plus') + 'New</button></div>' +
      '<div class="mu-grid">' +
      '<div class="mu-tilecard" data-act="open-liked" role="button" tabindex="0">' + likedCover('fill') + '<b>Liked songs</b><small>' + plural(likedIds().length, 'song') + '</small></div>' +
      S.playlists.map(p => '<div class="mu-tilecard" data-act="open-playlist" data-id="' + esc(p.id) + '" role="button" tabindex="0">' + mosaic(p.trackIds, p.name, 'fill') + '<b>' + esc(p.name) + '</b><small>' + plural(p.trackIds.length, 'song') + '</small></div>').join('') +
      '<div class="mu-tilecard new" data-act="new-playlist" role="button" tabindex="0"><span class="mu-cover fill add">' + ic('plus') + '</span><b>Create playlist</b><small>Name it &amp; pick songs</small></div></div>';
  }

  function renderPage() {
    if (S.page === 'home') renderHome();
    else if (S.page === 'songs') renderSongs();
    else if (S.page === 'albums') renderAlbums();
    else renderPlaylists();
  }

  function renderDetail() {
    const host = $('muDetail');
    const d = S.detail;
    root.classList.toggle('in-detail', !!d);
    if (!d) { host.classList.remove('open'); return; }
    let name, kind, ids, cover, src, rows = '', isPl = false;
    if (d.type === 'album') {
      const a = albumByKey(d.id); if (!a) { closeDetail(); return; }
      name = a.name; kind = 'ALBUM'; ids = a.ids; src = 'album:' + a.key; cover = mosaic(ids, name, 'xl');
    } else if (d.type === 'liked') {
      name = 'Liked songs'; kind = 'PLAYLIST'; ids = likedIds(); src = 'liked'; cover = likedCover('xl');
    } else {
      const p = playlist(d.id); if (!p) { closeDetail(); return; }
      isPl = true; name = p.name; kind = 'PLAYLIST'; src = 'playlist:' + p.id;
      ids = p.trackIds.filter(T); cover = mosaic(ids, name, 'xl');
    }
    const ts = ids.map(T).filter(Boolean);
    const dur = ts.reduce((n, t) => n + (t.duration || 0), 0);
    if (S.edit && isPl) rows = ts.map((t, k) => row(t, src, { edit: true, k, first: k === 0, last: k === ts.length - 1 })).join('');
    else rows = ts.map(t => row(t, src)).join('');
    if (!ts.length) rows = '<div class="mu-none big">' + ic(d.type === 'liked' ? 'heart' : 'note') + '<b>' + (isPl ? 'This playlist is empty' : d.type === 'liked' ? 'No liked songs yet' : 'No songs') + '</b><span>' + (isPl ? 'Add songs to start listening.' : d.type === 'liked' ? 'Tap the heart on any song to save it here.' : '') + '</span>' + (isPl ? '<button type="button" class="mu-btn primary" data-act="edit-playlist">' + ic('plus') + 'Add songs</button>' : '') + '</div>';
    const prevScroll = host.querySelector('.mu-detail-scroll')?.scrollTop || 0;
    host.innerHTML = '<div class="mu-detail-bar"><button type="button" class="mu-icon-btn" data-act="back" aria-label="Back">' + ic('chevronLeft') + '</button><span class="mu-eyebrow">' + kind + '</span>' +
      (isPl ? '<button type="button" class="mu-icon-btn' + (S.edit ? ' on' : '') + '" data-act="toggle-edit" aria-label="Reorder songs">' + ic(S.edit ? 'check' : 'edit') + '</button>' : '<span class="mu-icon-spacer"></span>') + '</div>' +
      '<div class="mu-detail-scroll"><div class="mu-detail-hero">' + cover + '<h1>' + esc(name) + '</h1><p>' + plural(ts.length, 'song') + (dur ? ' · ' + longDur(dur) : '') + '</p></div>' +
      '<div class="mu-actions"><button type="button" class="mu-btn primary grow" data-act="play-all" data-src="' + esc(src) + '"' + (ts.length ? '' : ' disabled') + '>' + ic('play') + 'Play</button>' +
      '<button type="button" class="mu-btn soft grow" data-act="shuffle-ctx" data-src="' + esc(src) + '"' + (ts.length ? '' : ' disabled') + '>' + ic('shuffle') + 'Shuffle</button>' +
      (isPl ? '<button type="button" class="mu-round" data-act="edit-playlist" aria-label="Edit playlist">' + ic('plus') + '</button><button type="button" class="mu-round danger" data-act="delete-playlist" aria-label="Delete playlist">' + ic('trash') + '</button>'
        : (ts.length ? '<button type="button" class="mu-round" data-act="addto-all" aria-label="Add all to playlist">' + ic('plusList') + '</button>' : '')) + '</div>' +
      (S.edit && isPl ? '<p class="mu-hint tight">Use the arrows to reorder, or the bin to remove songs. Tap ✓ when you’re done.</p>' : '') +
      '<div class="mu-list">' + rows + '</div></div>';
    host.classList.add('open');
    const sc = host.querySelector('.mu-detail-scroll'); if (sc) sc.scrollTop = prevScroll;
  }
  function openDetail(type, id) { S.detail = { type, id }; S.edit = false; renderDetail(); const sc = $('muDetail').querySelector('.mu-detail-scroll'); if (sc) sc.scrollTop = 0; }
  function closeDetail() { S.detail = null; S.edit = false; renderDetail(); renderPage(); }

  function setPage(page) {
    S.page = page; S.detail = null; S.edit = false;
    root.querySelectorAll('.mu-page').forEach(p => p.classList.toggle('active', p.dataset.page === page));
    root.querySelectorAll('.mu-tab').forEach(t => t.classList.toggle('active', t.dataset.page === page));
    $('muTitle').textContent = { home: 'Home', songs: 'Songs', albums: 'Albums', playlists: 'Playlists' }[page];
    renderDetail(); renderPage(); $('muPages').scrollTop = 0;
  }

  /* ───────────────────────── Player UI ───────────────────────── */
  const SPEEDS = [0.75, 1, 1.25, 1.5, 2];
  const sleepLabel = () => S.sleep.eot ? 'End of track' : S.sleep.until ? Math.max(1, Math.ceil((S.sleep.until - Date.now()) / 60000)) + ' min' : 'Sleep';
  function updateChips() {
    $('muSpeedLabel').textContent = S.speed + '×';
    $('muSpeedBtn').classList.toggle('active', S.speed !== 1);
    $('muSleepLabel').textContent = sleepLabel();
    $('muSleepBtn').classList.toggle('active', !!(S.sleep.eot || S.sleep.until));
  }
  function mediaControlsEnabled() { return $('musicMediaControls')?.checked !== false; }
  function updateMediaSession() {
    const session = navigator.mediaSession; if (!session) return;
    if (!mediaControlsEnabled()) { try { session.playbackState = 'none'; session.metadata = null; } catch (_) { } return; }
    const t = cur();
    try {
      if (t && window.MediaMetadata) session.metadata = new window.MediaMetadata({ title: t.title || 'Untitled track', artist: t.artist || 'Shytphone Music', album: S.ctxLabel || 'Shytphone', artwork: [] });
      else session.metadata = null;
      session.playbackState = t ? (audio.paused ? 'paused' : 'playing') : 'none';
    } catch (error) { diagnostic('MEDIA_SESSION_METADATA_FAILED', 'media_session', error.message || String(error)); }
  }
  function updateProgress() {
    const t = cur(), dur = Number(audio.duration) || Number(t?.duration) || 0, pos = Number(audio.currentTime) || 0;
    const pct = dur ? Math.min(100, pos / dur * 100) : 0;
    $('musicCurrentTime').textContent = time(pos);
    $('musicDuration').textContent = time(dur);
    const seek = $('musicSeek');
    if (!S.seeking) seek.value = dur ? Math.round(pos / dur * 1000) : 0;
    seek.style.setProperty('--p', (Number(seek.value) / 10) + '%');
    $('muMiniBar').style.width = pct + '%';
    if (S.sleep.until || S.sleep.eot) $('muSleepLabel').textContent = sleepLabel();
    window.dispatchEvent(new CustomEvent('shytphone:media', { detail: { title: t?.title || '', artist: t?.artist || 'Shytphone Music', playing: !!t && !audio.paused, currentTime: pos, duration: dur } }));
  }
  function updatePlayer() {
    const t = cur(), playing = !!t && !audio.paused, loading = !!S.loadingId;
    root.classList.toggle('has-mini', !!t);
    $('muMini').classList.toggle('show', !!t);
    if (t) {
      $('muMiniArt').outerHTML = coverOf(t.title, 'xs').replace('class="mu-cover xs"', 'class="mu-cover xs" id="muMiniArt"');
      $('muMiniTitle').textContent = t.title; $('muMiniArtist').textContent = t.artist || 'Unknown artist';
      $('musicArtwork').setAttribute('style', art(t.title)); $('musicArtwork').innerHTML = ic('note');
      $('musicNowTitle').textContent = t.title; $('musicNowArtist').textContent = t.artist || 'Unknown artist';
      $('muNow').style.setProperty('--h', hueOf(t.title));
    } else {
      $('musicNowTitle').textContent = 'Choose a song'; $('musicNowArtist').textContent = 'Your music library';
    }
    $('muNowFrom').textContent = S.ctxLabel;
    $('musicArtwork').classList.toggle('is-playing', playing);
    $('muNow').classList.toggle('is-playing', playing);
    const icon = loading ? null : (playing ? 'pause' : 'play');
    for (const id of ['musicPlay', 'muMiniPlay']) {
      const b = $(id); b.classList.toggle('is-loading', loading);
      b.innerHTML = loading ? '<i class="mu-spin"></i>' : ic(icon);
      b.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    }
    const fav = !!t && S.favs.has(t.id);
    $('muNowFav').classList.toggle('on', fav); setIcon($('muNowFav').querySelector('i'), 'heart', fav ? 'on' : '');
    $('musicShuffle').classList.toggle('active', S.shuffle);
    $('musicShuffle').setAttribute('aria-pressed', String(S.shuffle));
    const rep = $('musicRepeat');
    rep.classList.toggle('active', S.repeat !== 'off');
    setIcon(rep.querySelector('i'), S.repeat === 'one' ? 'repeatOne' : 'repeat');
    const rl = { off: 'Repeat off', all: 'Repeat all', one: 'Repeat one song' }[S.repeat];
    rep.title = rl; rep.setAttribute('aria-label', rl);
    updateChips(); updateProgress(); updateMediaSession();
  }
  function refresh() { updatePlayer(); renderPage(); if (S.detail) renderDetail(); }

  /* ───────────────────────── Playback engine ───────────────────────── */
  function cacheTouch(t) {
    S.cacheOrder = S.cacheOrder.filter(id => id !== t.id); S.cacheOrder.push(t.id);
    const keep = new Set([curId(), S.queue[S.qIndex + 1], t.id]);
    while (S.cacheOrder.length > 8) {
      const idx = S.cacheOrder.findIndex(id => !keep.has(id)); if (idx < 0) break;
      const old = T(S.cacheOrder.splice(idx, 1)[0]);
      if (old?.blobUrl) { URL.revokeObjectURL(old.blobUrl); old.blobUrl = ''; }
    }
  }
  function ensureBlob(t) {
    if (t.blobUrl) return Promise.resolve(t.blobUrl);
    if (!t._p) t._p = fetchTrackBlob(t).then(b => { t.blobUrl = URL.createObjectURL(b); cacheTouch(t); return t.blobUrl; }).finally(() => { t._p = null; });
    return t._p;
  }
  function showPlaybackError(error) {
    const me = audio.error;
    diagnostic('AUDIO_PLAYBACK_FAILED', 'browser_audio_decode', error?.message || me?.message || 'The device could not decode this audio.', { mediaErrorCode: me?.code || 0, mimeType: cur()?.mimeType || '' });
    status('This song could not be played on your device.', 'error');
    S.loadingId = 0; refresh();
  }
  function pushRecent(id) { S.recent = [id, ...S.recent.filter(x => x !== id)].slice(0, 30); store.set('recent.v1', S.recent); }

  async function playAt(i) {
    const id = S.queue[i], t = T(id); if (!t) return;
    S.qIndex = i; const token = ++S.token;
    pushRecent(id);
    S.loadingId = t.blobUrl ? 0 : t.id;
    audio.pause(); refresh();
    try {
      const url = await ensureBlob(t);
      if (token !== S.token) return;
      S.loadingId = 0;
      audio.src = url; audio.defaultPlaybackRate = S.speed; audio.playbackRate = S.speed;
      await window.SheeshPlatform?.requestAudioFocus?.();
      await audio.play();
      if (token !== S.token) return;
      window.ShytphoneNotifications?.notify({ app: 'Music', title: 'Now playing', body: t.title + (t.artist ? ' · ' + t.artist : '') });
      const next = T(S.queue[S.qIndex + 1]); if (next && !next.blobUrl) ensureBlob(next).catch(() => { });
    } catch (error) {
      if (token !== S.token) return;
      S.loadingId = 0;
      if (error?.name === 'AbortError') { refresh(); return; }
      if (error?.code || error?.stage) {
        diagnostic(error.code || 'MUSIC_PLAY_REQUEST_FAILED', error.stage || 'download_or_playback', error.message || String(error), { trackId: t.id, title: t.title, mimeType: t.mimeType, fileSize: t.fileSize });
        status('Could not load “' + t.title + '”. Check settings → diagnostics.', 'error'); refresh();
      } else showPlaybackError(error);
      return;
    }
    refresh();
  }

  function startContext(src, startId, shuf) {
    const ids = ctxIds(src).filter(T);
    if (!ids.length) { status('Nothing to play here yet.', 'warning'); return; }
    if (typeof shuf === 'boolean') { S.shuffle = shuf; savePrefs(); }
    S.base = ids; S.ctxLabel = ctxLabel(src);
    let start = startId != null ? normId(startId) : null;
    if (start == null || !ids.includes(start)) start = S.shuffle ? ids[Math.floor(Math.random() * ids.length)] : ids[0];
    if (S.shuffle) { S.queue = [start, ...shuffled(ids.filter(x => x !== start))]; playAt(0); }
    else { S.queue = [...ids]; playAt(S.queue.indexOf(start)); }
  }
  function advance(auto) {
    if (!S.queue.length) return;
    let i = S.qIndex + 1;
    if (i >= S.queue.length) {
      if (auto && S.repeat !== 'all') { audio.currentTime = 0; refresh(); return; }
      i = 0;
    }
    playAt(i);
  }
  function playNext() { advance(false); }
  function playPrevious() {
    if (!S.queue.length) return;
    if (audio.currentTime > 3 || (S.qIndex <= 0 && S.repeat !== 'all')) { audio.currentTime = 0; updateProgress(); return; }
    playAt(S.qIndex <= 0 ? S.queue.length - 1 : S.qIndex - 1);
  }
  function togglePlay() {
    if (!cur()) { if (S.tracks.length) startContext('all'); return; }
    if (audio.paused) {
      if (!audio.getAttribute('src')) { playAt(S.qIndex); return; }
      audio.play().then(refresh).catch(showPlaybackError);
    } else audio.pause();
  }
  function toggleShuffle() {
    S.shuffle = !S.shuffle; savePrefs();
    const id = curId();
    if (id != null) {
      if (S.shuffle) S.queue = [...S.queue.slice(0, S.qIndex + 1), ...shuffled(S.queue.slice(S.qIndex + 1))];
      else { S.queue = S.base.includes(id) ? [...S.base] : [id, ...S.base]; S.qIndex = S.queue.indexOf(id); }
    }
    status('Shuffle ' + (S.shuffle ? 'on' : 'off'), 'info'); updatePlayer();
  }
  function cycleRepeat() {
    S.repeat = { off: 'all', all: 'one', one: 'off' }[S.repeat]; savePrefs();
    status({ off: 'Repeat off', all: 'Repeat all songs', one: 'Repeat this song' }[S.repeat], 'info'); updatePlayer();
  }
  function queueNext(id) {
    const t = T(id); if (!t) return;
    if (!S.queue.length) { S.base = [t.id]; S.queue = [t.id]; S.ctxLabel = 'Queue'; playAt(0); return; }
    S.queue.splice(S.qIndex + 1, 0, t.id); status('Playing next · ' + t.title, 'info');
  }
  function queueLast(id) {
    const t = T(id); if (!t) return;
    if (!S.queue.length) { queueNext(id); return; }
    S.queue.push(t.id); status('Added to queue · ' + t.title, 'info');
  }
  function toggleFav(id) {
    const t = T(id); if (!t) return;
    if (S.favs.has(t.id)) { S.favs.delete(t.id); status('Removed from Liked songs', 'info'); } else { S.favs.add(t.id); status('Added to Liked songs', 'info'); }
    store.set('favs.v1', [...S.favs]); refresh(); if ($('muSheetHost').classList.contains('open') && S.addTo) renderAddTo();
  }
  function setSpeed(v) { S.speed = v; audio.defaultPlaybackRate = v; audio.playbackRate = v; savePrefs(); updateChips(); }
  function setSleep(mode) {
    clearTimeout(S.sleep.timer); S.sleep = { until: 0, eot: false, timer: 0 };
    if (mode === 'eot') S.sleep.eot = true;
    else if (mode > 0) {
      S.sleep.until = Date.now() + mode * 60000;
      S.sleep.timer = setTimeout(() => { audio.pause(); S.sleep = { until: 0, eot: false, timer: 0 }; status('Sleep timer ended · music paused', 'info'); updatePlayer(); }, mode * 60000);
    }
    updateChips();
    status(mode === 'eot' ? 'Will stop after this song' : mode ? 'Sleep timer set for ' + mode + ' min' : 'Sleep timer off', 'info');
  }

  /* ───────────────────────── Library loading ───────────────────────── */
  function ingest(items, replace) {
    const list = items.map(x => {
      const id = normId(x.id);
      const data = {
        id,
        fileId: x.fileId ?? id,
        title: String(x.title || x.fileName || 'Untitled track'),
        artist: String(x.artist || ''),
        duration: Number(x.duration) || 0,
        mimeType: x.mimeType || 'audio/mpeg',
        fileName: x.fileName || '',
        fileSize: x.fileSize || 0,
        date: x.date || 0,
        fileUrl: x.fileUrl || '',
        storedLocation: x.storedLocation || '',
        dbStatus: x.dbStatus || '',
        sourceType: x.sourceType || '',
        source: x.source || '',
        chunkCount: Number(x.chunkCount) || 0
      };
      let t = S.byId.get(id);
      if (t) Object.assign(t, data); else { t = data; S.byId.set(id, t); }
      return t;
    });
    if (replace) S.tracks = list;
    else { const have = new Set(S.tracks.map(t => t.id)); S.tracks = [...S.tracks, ...list.filter(t => !have.has(t.id))]; }
  }
  async function loadLibrary(append = false) {
    if (S.busy) return;
    S.busy = true; root.classList.add('is-syncing');
    let first = !append, pages = 0, off = append ? (S.offset ?? 0) : 0;
    if (!append && !S.tracks.length) renderPage();
    try {
      while (off !== null && pages < 40) {
        const result = await callMusic({ offset: off });
        if (!Array.isArray(result?.items)) throw Object.assign(new Error(result?.diagnostic?.message || 'The Music endpoint did not return a track list.'), { code: result?.diagnostic?.code || 'INVALID_MUSIC_LIBRARY_RESPONSE', stage: result?.diagnostic?.stage || 'library' });
        ingest(result.items, first);
        S.offset = Number.isSafeInteger(result.nextOffset) ? result.nextOffset : null; off = S.offset; pages++;
        if (first) {
          first = false;
          const storage = result.storage || {};
          if (result.diagnostic?.code === 'MUSIC_DATABASE_READ_FAILED') { diagnostic(result.diagnostic.code, result.diagnostic.stage, result.diagnostic.message || 'Music database could not be queried.'); status('Music database error. See settings → diagnostics.', 'error'); }
          else if (storage.status === 'check_failed') { diagnostic('STORAGE_CHANNEL_CHECK_FAILED', 'telegram_storage_access', storage.error || 'Could not verify the Telegram storage channel.'); status('Library loaded, but Telegram storage access check failed.', 'warning'); }
          else if (!S.tracks.length) { diagnostic('MUSIC_LIBRARY_EMPTY', 'library_query', 'No tracks are indexed for this Telegram account.', { storageStatus: storage.status, storageAdmin: storage.isAdmin }); status('No tracks found. DM /music to the Shytphone bot, send audio, then /done.', 'warning'); }
          else if (storage.isAdmin === false) diagnostic('STORAGE_BOT_NOT_ADMIN', 'telegram_storage_access', 'The bot is not an administrator in its configured storage channel.', { storageStatus: storage.status });
        }
        renderPage(); if (S.detail) renderDetail();
      }
    } catch (error) {
      diagnostic(error.code || 'MUSIC_LIBRARY_LOAD_FAILED', error.stage || 'library_request', error.message || String(error));
      status(error.code === 'TELEGRAM_WEBAPP_REQUIRED' ? 'Open Shytphone inside Telegram to load your music.' : 'Music server request failed. See settings → diagnostics.', 'error');
    } finally {
      S.busy = false; root.classList.remove('is-syncing'); refresh(); renderSongs();
      $('muSetStats').textContent = plural(S.tracks.length, 'song') + ' · ' + plural(S.playlists.length, 'playlist');
    }
  }
  async function loadPlaylists() {
    try {
      const r = await callMusic({ action: 'playlists' });
      S.playlists = Array.isArray(r.playlists) ? r.playlists : [];
      S.revision = Number(r.revision) || 0;
      renderPage(); if (S.detail) renderDetail();
    } catch (error) { diagnostic('PLAYLIST_LOAD_FAILED', 'playlist_load', error.message || String(error)); }
  }
  /* Optimistic save, serialised so quick edits never collide. Resolves true on success. */
  function savePlaylistList(next) {
    S.playlists = next; renderPage(); if (S.detail) renderDetail();
    S.plChain = S.plChain.then(async () => {
      try {
        const r = await callMusic({ action: 'savePlaylists', playlists: S.playlists, revision: S.revision });
        if (r.conflict) { await loadPlaylists(); status('Playlists refreshed after a sync conflict.', 'warning'); return false; }
        if (!r.ok) throw new Error('Playlist save was rejected.');
        S.revision = r.revision; return true;
      } catch (error) {
        diagnostic('PLAYLIST_SAVE_FAILED', 'playlist_save', error.message || String(error));
        status('Could not save playlist changes.', 'error'); await loadPlaylists(); return false;
      }
    });
    return S.plChain;
  }
  const changePlaylist = (id, trackIds) => savePlaylistList(S.playlists.map(p => p.id === id ? { ...p, trackIds } : p));

  /* ───────────────────────── Sheets ───────────────────────── */
  function sheet(html, cls = '') {
    const host = $('muSheetHost'), el = host.querySelector('.mu-sheet');
    clearTimeout(S.sheetT);
    if (el && host.classList.contains('open')) { el.className = 'mu-sheet ' + cls; el.innerHTML = html; return; }
    host.innerHTML = '<div class="mu-backdrop" data-act="sheet-close"></div><div class="mu-sheet ' + cls + '" role="dialog" aria-modal="true">' + html + '</div>';
    void host.offsetWidth; host.classList.add('open');
  }
  function closeSheet() {
    const host = $('muSheetHost'); host.classList.remove('open');
    clearTimeout(S.sheetT); S.sheetT = setTimeout(() => { if (!host.classList.contains('open')) host.innerHTML = ''; }, 280);
    S.pick = null; S.menu = null; S.addTo = null; S.confirmFn = null;
  }
  const sheetHead = (title, sub) => '<div class="mu-grab"></div><div class="mu-sheet-head"><div><h3>' + title + '</h3>' + (sub ? '<small>' + sub + '</small>' : '') + '</div><button type="button" class="mu-icon-btn" data-act="sheet-close" aria-label="Close">' + ic('x') + '</button></div>';
  const menuItem = (act, icon, label, extra = '', attrs = '') => '<button type="button" class="mu-menu-item ' + extra + '" data-act="' + act + '" ' + attrs + '>' + ic(icon, extra.includes('on') ? 'on' : '') + '<span>' + label + '</span></button>';

  function openTrackMenu(id, src) {
    const t = T(id); if (!t) return;
    S.menu = { id: t.id, src: src || '' };
    const inPl = String(src).startsWith('playlist:');
    const fav = S.favs.has(t.id);
    sheet('<div class="mu-grab"></div><div class="mu-sheet-track">' + coverOf(t.title, 'sm') + '<span class="mu-row-copy"><b>' + esc(t.title) + '</b><small>' + esc(t.artist || 'Unknown artist') + ' · ' + time(t.duration) + '</small></span></div><div class="mu-menu">' +
      menuItem('m-playnext', 'plusList', 'Play next') + menuItem('m-queue', 'queue', 'Add to queue') + menuItem('m-addto', 'listMusic', 'Add to playlist…') +
      menuItem('m-fav', 'heart', fav ? 'Remove from Liked songs' : 'Add to Liked songs', fav ? 'on' : '') +
      menuItem('m-album', 'disc', 'Go to ' + esc(t.artist || 'Unknown artist')) +
      (inPl ? menuItem('m-remove', 'trash', 'Remove from this playlist', 'danger') : '') + '</div>');
  }
  function renderAddTo() {
    const ids = S.addTo || []; if (!ids.length) return;
    const single = ids.length === 1;
    const rows = S.playlists.map(p => {
      const have = ids.filter(id => p.trackIds.includes(id)).length, full = have === ids.length;
      return '<button type="button" class="mu-pl-row' + (full ? ' on' : '') + '" data-act="addto-pl" data-id="' + esc(p.id) + '">' + mosaic(p.trackIds, p.name, 'sm') + '<span class="mu-row-copy"><b>' + esc(p.name) + '</b><small>' + plural(p.trackIds.length, 'song') + (!single && have && !full ? ' · ' + have + ' already in' : '') + '</small></span><span class="mu-check' + (full ? ' on' : '') + '">' + ic('check') + '</span></button>';
    }).join('');
    sheet(sheetHead('Add to playlist', single ? esc(T(ids[0])?.title || '') : plural(ids.length, 'song')) +
      '<div class="mu-sheet-scroll"><button type="button" class="mu-pl-row new" data-act="addto-new"><span class="mu-cover sm add">' + ic('plus') + '</span><span class="mu-row-copy"><b>New playlist</b><small>Create one with ' + (single ? 'this song' : 'these songs') + '</small></span></button>' +
      (single ? '<button type="button" class="mu-pl-row' + (S.favs.has(ids[0]) ? ' on' : '') + '" data-act="addto-fav">' + likedCover('sm') + '<span class="mu-row-copy"><b>Liked songs</b><small>Your favourites</small></span><span class="mu-check' + (S.favs.has(ids[0]) ? ' on' : '') + '">' + ic('check') + '</span></button>' : '') +
      rows + '</div>');
  }
  function openAddTo(ids) { S.addTo = ids.map(Number).filter(T); if (S.addTo.length) renderAddTo(); }

  /* Playlist creator / editor with song picker */
  function openPlaylistEditor(id, preselect = []) {
    const p = id ? playlist(id) : null;
    S.pick = { id: p?.id || null, ids: [...(p?.trackIds || []), ...preselect.filter(x => !(p?.trackIds || []).includes(x))], q: '' };
    sheet(sheetHead(p ? 'Edit playlist' : 'New playlist', p ? 'Rename it, then add or remove songs' : 'Name it, then pick your songs') +
      '<label class="mu-field"><input id="muPlName" type="text" maxlength="80" placeholder="Playlist name" value="' + esc(p?.name || '') + '" autocomplete="off" aria-label="Playlist name"></label>' +
      '<div class="mu-search sm"><i>' + ic('search') + '</i><input id="muPickSearch" type="search" placeholder="Search your songs" autocomplete="off" aria-label="Search songs"></div>' +
      '<div class="mu-pick-meta"><span id="muPickCount"></span><button type="button" data-act="pick-all">Select all</button></div>' +
      '<div class="mu-pick-list" id="muPickList"></div>' +
      '<div class="mu-sheet-foot"><button type="button" class="mu-btn primary wide" id="muPickSave" data-act="pick-save"></button></div>', 'tall');
    renderPickList(); updatePickMeta();
    if (!p) setTimeout(() => $('muPlName')?.focus(), 320);
  }
  function renderPickList() {
    const P = S.pick, list = $('muPickList'); if (!P || !list) return;
    const q = P.q.trim().toLowerCase();
    const items = S.tracks.filter(t => !q || (t.title + ' ' + t.artist).toLowerCase().includes(q));
    list.innerHTML = items.length ? items.map(t => '<div class="mu-row pick' + (P.ids.includes(t.id) ? ' on' : '') + '" data-act="pick" data-id="' + t.id + '" role="button" tabindex="0">' + coverOf(t.title, 'sm') + '<span class="mu-row-copy"><b>' + esc(t.title) + '</b><small>' + esc(t.artist || 'Unknown artist') + '</small></span><span class="mu-check">' + ic('check') + '</span></div>').join('')
      : '<p class="mu-none">' + (S.tracks.length ? 'No songs match.' : 'Your library is empty — add songs first.') + '</p>';
  }
  function updatePickMeta() {
    const P = S.pick; if (!P) return;
    const n = P.ids.length;
    $('muPickCount').textContent = n ? plural(n, 'song') + ' selected' : 'No songs selected';
    $('muPickSave').textContent = P.id ? 'Save changes' : (n ? 'Create · ' + plural(n, 'song') : 'Create playlist');
  }
  async function pickSave() {
    const P = S.pick; if (!P) return;
    const name = ($('muPlName')?.value || '').trim();
    if (!name) { status('Give your playlist a name.', 'warning'); $('muPlName')?.focus(); return; }
    if (S.playlists.some(p => p.id !== P.id && p.name.toLowerCase() === name.toLowerCase())) { status('You already have a playlist with that name.', 'warning'); return; }
    if (P.ids.length > 500) { status('A playlist can hold up to 500 songs.', 'warning'); return; }
    if (!P.id && S.playlists.length >= 100) { status('You can have up to 100 playlists.', 'warning'); return; }
    const editing = P.id, ids = [...P.ids];
    let targetId = editing;
    closeSheet();
    if (editing) {
      const old = playlist(editing), keep = old.trackIds.filter(x => ids.includes(x)), add = ids.filter(x => !keep.includes(x));
      await savePlaylistList(S.playlists.map(p => p.id === editing ? { ...p, name, trackIds: [...keep, ...add] } : p));
      status('Playlist updated', 'info');
    } else {
      targetId = newId();
      const ok = await savePlaylistList([...S.playlists, { id: targetId, name, trackIds: ids, createdAt: Date.now() }]);
      if (ok) { status('Created “' + name + '”', 'info'); openDetail('playlist', targetId); }
    }
  }
  function confirmSheet(title, message, okLabel, fn) {
    S.confirmFn = fn;
    sheet('<div class="mu-grab"></div><div class="mu-confirm"><h3>' + title + '</h3><p>' + message + '</p><div class="mu-confirm-actions"><button type="button" class="mu-btn soft grow" data-act="sheet-close">Cancel</button><button type="button" class="mu-btn danger grow" data-act="confirm-ok">' + okLabel + '</button></div></div>');
  }
  function openQueueSheet() {
    const t = cur(); if (!t) { status('Play something first.', 'info'); return; }
    const upcoming = S.queue.slice(S.qIndex + 1).map((id, n) => ({ t: T(id), i: S.qIndex + 1 + n })).filter(x => x.t).slice(0, 100);
    sheet(sheetHead('Queue', 'Playing from ' + esc(S.ctxLabel)) + '<div class="mu-sheet-scroll"><p class="mu-label">Now playing</p><div class="mu-row active">' + coverOf(t.title, 'sm', '<i class="mu-eq"><b></b><b></b><b></b></i>') + '<span class="mu-row-copy"><b>' + esc(t.title) + '</b><small>' + esc(t.artist || 'Unknown artist') + '</small></span></div>' +
      '<div class="mu-label-row"><p class="mu-label">Up next · ' + plural(S.queue.length - S.qIndex - 1, 'song') + '</p>' + (upcoming.length ? '<button type="button" data-act="q-clear">Clear</button>' : '') + '</div>' +
      (upcoming.length ? upcoming.map(({ t: u, i }) => '<div class="mu-row" data-act="q-jump" data-i="' + i + '" role="button" tabindex="0">' + coverOf(u.title, 'sm') + '<span class="mu-row-copy"><b>' + esc(u.title) + '</b><small>' + esc(u.artist || 'Unknown artist') + '</small></span><button type="button" class="mu-icon-btn sm" data-act="q-remove" data-i="' + i + '" aria-label="Remove from queue">' + ic('x') + '</button></div>').join('') : '<p class="mu-none">Nothing queued. Use “Play next” on any song.</p>') + '</div>', 'tall');
  }
  function openSpeedSheet() {
    sheet(sheetHead('Playback speed') + '<div class="mu-menu">' + SPEEDS.map(v => '<button type="button" class="mu-menu-item' + (v === S.speed ? ' on' : '') + '" data-act="set-speed" data-v="' + v + '">' + ic('gauge') + '<span>' + (v === 1 ? 'Normal' : v + '×') + '</span>' + (v === S.speed ? ic('check') : '') + '</button>').join('') + '</div>');
  }
  function openSleepSheet() {
    const opts = [[0, 'Off'], [10, '10 minutes'], [15, '15 minutes'], [30, '30 minutes'], [45, '45 minutes'], [60, '1 hour'], ['eot', 'End of this song']];
    const active = S.sleep.eot ? 'eot' : S.sleep.until ? 'timer' : 0;
    sheet(sheetHead('Sleep timer', 'Pause music automatically') + '<div class="mu-menu">' + opts.map(([v, l]) => '<button type="button" class="mu-menu-item' + ((v === 0 && !active) || (v === 'eot' && active === 'eot') ? ' on' : '') + '" data-act="set-sleep" data-v="' + v + '">' + ic('timer') + '<span>' + l + '</span></button>').join('') + '</div>');
  }

  /* ───────────────────────── Overlays ───────────────────────── */
  const setOverlay = (id, open) => { const el = $(id); el.classList.toggle('open', open); el.setAttribute('aria-hidden', String(!open)); };
  function openSettings() { $('muSetStats').textContent = plural(S.tracks.length, 'song') + ' · ' + plural(S.playlists.length, 'playlist'); setOverlay('muSettings', true); }
  function pickIndexList() { const p = playlist(S.detail?.id); return p ? p.trackIds.map((id, i) => T(id) ? i : -1).filter(i => i >= 0) : []; }

  /* ───────────────────────── Actions (event delegation) ───────────────────────── */
  const A = {
    tab: el => setPage(el.dataset.page),
    back: () => closeDetail(),
    sync: () => { setOverlay('muSettings', false); loadLibrary(); loadPlaylists(); },
    more: () => loadLibrary(true),
    'open-settings': openSettings,
    'close-settings': () => setOverlay('muSettings', false),
    'open-now': () => { if (cur()) setOverlay('muNow', true); },
    'close-now': () => setOverlay('muNow', false),
    'now-menu': () => { const t = cur(); if (t) openTrackMenu(t.id, ''); },
    'now-fav': () => { const t = cur(); if (t) toggleFav(t.id); },
    'now-addto': () => { const t = cur(); if (t) openAddTo([t.id]); },
    'toggle-play': (el, e) => { e.stopPropagation(); togglePlay(); },
    prev: (el, e) => { e.stopPropagation(); playPrevious(); },
    next: (el, e) => { e.stopPropagation(); playNext(); },
    shuffle: toggleShuffle,
    repeat: cycleRepeat,
    'speed-sheet': openSpeedSheet,
    'sleep-sheet': openSleepSheet,
    'queue-sheet': openQueueSheet,
    'set-speed': el => { setSpeed(Number(el.dataset.v)); closeSheet(); },
    'set-sleep': el => { setSleep(el.dataset.v === 'eot' ? 'eot' : Number(el.dataset.v)); closeSheet(); },
    'play-ctx': el => {
      const id = normId(el.dataset.id), src = el.dataset.src;
      if (id === curId() && S.ctxLabel === ctxLabel(src) && cur()) { togglePlay(); return; }
      startContext(src, id);
    },
    'play-all': el => startContext(el.dataset.src, null, false),
    'shuffle-ctx': el => startContext(el.dataset.src, null, true),
    'track-menu': el => openTrackMenu(normId(el.dataset.id), el.dataset.src),
    'open-album': el => openDetail('album', el.dataset.id),
    'open-playlist': el => openDetail('playlist', el.dataset.id),
    'open-liked': () => openDetail('liked', 'liked'),
    sort: el => { S.sort = el.dataset.v; root.querySelectorAll('#muSort .mu-chip').forEach(c => c.classList.toggle('active', c === el)); renderSongs(); },
    'clear-search': () => { S.query = ''; $('muSearch').value = ''; $('muSearchClear').hidden = true; renderSongs(); },
    'sheet-close': closeSheet,
    'm-playnext': () => { const id = S.menu?.id; closeSheet(); queueNext(id); },
    'm-queue': () => { const id = S.menu?.id; closeSheet(); queueLast(id); },
    'm-addto': () => { const id = S.menu?.id; if (id != null) openAddTo([id]); },
    'm-fav': () => { const id = S.menu?.id; closeSheet(); toggleFav(id); },
    'm-album': () => { const t = T(S.menu?.id); closeSheet(); if (t) { setOverlay('muNow', false); S.page === 'albums' || setPage('albums'); openDetail('album', (t.artist || '').trim().toLowerCase() || 'unknown artist'); } },
    'm-remove': async () => { const m = S.menu; closeSheet(); const id = String(m?.src).replace('playlist:', ''), p = playlist(id); if (p) { await changePlaylist(id, p.trackIds.filter(x => x !== m.id)); status('Removed from ' + p.name, 'info'); } },
    'addto-new': () => { const ids = S.addTo || []; openPlaylistEditor(null, ids); },
    'addto-fav': () => { if (S.addTo?.length === 1) toggleFav(S.addTo[0]); },
    'addto-pl': async el => {
      const ids = S.addTo || [], p = playlist(el.dataset.id); if (!p || !ids.length) return;
      const has = ids.every(id => p.trackIds.includes(id));
      const next = has ? p.trackIds.filter(x => !ids.includes(x)) : [...p.trackIds, ...ids.filter(x => !p.trackIds.includes(x))];
      if (next.length > 500) { status('A playlist can hold up to 500 songs.', 'warning'); return; }
      const ok = changePlaylist(p.id, next); renderAddTo();
      if (await ok) status((has ? 'Removed from ' : 'Added to ') + p.name, 'info');
    },
    'addto-all': () => { if (S.detail) openAddTo(ctxIds(S.detail.type === 'album' ? 'album:' + S.detail.id : 'liked')); },
    'new-playlist': () => openPlaylistEditor(null),
    'edit-playlist': () => { if (S.detail?.type === 'playlist') openPlaylistEditor(S.detail.id); },
    'toggle-edit': () => { S.edit = !S.edit; renderDetail(); },
    'delete-playlist': () => { const p = playlist(S.detail?.id); if (p) confirmSheet('Delete “' + esc(p.name) + '”?', 'The playlist is removed. Your songs stay in the library.', 'Delete', async () => { closeSheet(); closeDetail(); await savePlaylistList(S.playlists.filter(x => x.id !== p.id)); status('Playlist deleted', 'info'); }); },
    'confirm-ok': () => { const fn = S.confirmFn; if (fn) fn(); },
    'pl-up': el => movePl(Number(el.dataset.k), -1),
    'pl-down': el => movePl(Number(el.dataset.k), 1),
    'pl-remove': el => { const p = playlist(S.detail?.id), vis = pickIndexList(); if (!p) return; const ids = [...p.trackIds]; ids.splice(vis[Number(el.dataset.k)], 1); changePlaylist(p.id, ids); },
    pick: el => { const P = S.pick; if (!P) return; const id = normId(el.dataset.id), i = P.ids.indexOf(id); if (i >= 0) P.ids.splice(i, 1); else P.ids.push(id); el.classList.toggle('on', i < 0); updatePickMeta(); },
    'pick-all': () => {
      const P = S.pick; if (!P) return; const q = P.q.trim().toLowerCase();
      const vis = S.tracks.filter(t => !q || (t.title + ' ' + t.artist).toLowerCase().includes(q)).map(t => t.id);
      if (vis.every(id => P.ids.includes(id))) P.ids = P.ids.filter(id => !vis.includes(id)); else P.ids = [...P.ids, ...vis.filter(id => !P.ids.includes(id))];
      renderPickList(); updatePickMeta();
    },
    'pick-save': pickSave,
    'q-jump': el => { setOverlay('muNow', true); closeSheet(); playAt(Number(el.dataset.i)); },
    'q-remove': (el, e) => { e.stopPropagation(); const i = Number(el.dataset.i); if (i > S.qIndex) S.queue.splice(i, 1); openQueueSheet(); },
    'q-clear': () => { S.queue = S.queue.slice(0, S.qIndex + 1); openQueueSheet(); },
    'clear-cache': () => { let n = 0; for (const t of S.byId.values()) if (t.blobUrl && t.id !== curId()) { URL.revokeObjectURL(t.blobUrl); t.blobUrl = ''; n++; } S.cacheOrder = S.cacheOrder.filter(id => id === curId()); status(n ? 'Cleared ' + plural(n, 'cached song') : 'Nothing to clear', 'info'); },
    'clear-history': () => { S.recent = []; store.set('recent.v1', []); renderPage(); status('Listening history cleared', 'info'); },
    'import-music': async () => {
      if (!window.SheeshPlatform?.importMusicFiles) return;
      status('Choose audio files to import…', 'info');
      try {
        const res = await window.SheeshPlatform.importMusicFiles();
        if (res?.cancelled) { status('Import cancelled', 'info'); return; }
        await load(false);
        status(res?.imported ? 'Imported ' + plural(res.imported, 'song') : 'No audio files imported', 'info');
      } catch (err) { status(err?.message || 'Could not import audio files', 'warning'); }
    },
    'import-music-folder': async () => {
      if (!window.SheeshPlatform?.importMusicFolder) return;
      status('Choose a music folder to import…', 'info');
      try {
        const res = await window.SheeshPlatform.importMusicFolder();
        if (res?.cancelled) { status('Import cancelled', 'info'); return; }
        await load(false);
        status(res?.imported ? 'Imported ' + plural(res.imported, 'song') + ' from folder' : 'No audio files found in folder', 'info');
      } catch (err) { status(err?.message || 'Could not import music folder', 'warning'); }
    }
  };
  function movePl(k, dir) {
    const p = playlist(S.detail?.id); if (!p) return;
    const vis = pickIndexList(), a = vis[k], b = vis[k + dir]; if (a == null || b == null) return;
    const ids = [...p.trackIds]; [ids[a], ids[b]] = [ids[b], ids[a]]; changePlaylist(p.id, ids);
  }

  root.addEventListener('click', e => {
    const el = e.target.closest('[data-act]');
    if (!el || !root.contains(el) || el.disabled) return;
    const fn = A[el.dataset.act]; if (fn) fn(el, e);
  });
  root.addEventListener('keydown', e => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('[role="button"][data-act]')) { e.preventDefault(); e.target.click(); }
    if (e.key === 'Escape') { if ($('muSheetHost').classList.contains('open')) closeSheet(); else if ($('muSettings').classList.contains('open')) setOverlay('muSettings', false); else if ($('muNow').classList.contains('open')) setOverlay('muNow', false); }
  });
  root.addEventListener('input', e => {
    const id = e.target.id;
    if (id === 'muSearch') { S.query = e.target.value; $('muSearchClear').hidden = !S.query; renderSongs(); }
    else if (id === 'muPickSearch' && S.pick) { S.pick.q = e.target.value; renderPickList(); }
  });
  root.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'muPlName') pickSave(); });

  /* Seek bar */
  const seek = $('musicSeek');
  seek.addEventListener('pointerdown', () => { S.seeking = true; });
  seek.addEventListener('input', () => { S.seeking = true; seek.style.setProperty('--p', (Number(seek.value) / 10) + '%'); const d = Number(audio.duration); if (d) $('musicCurrentTime').textContent = time(d * Number(seek.value) / 1000); });
  seek.addEventListener('change', () => { if (audio.duration) audio.currentTime = audio.duration * Number(seek.value) / 1000; S.seeking = false; updateProgress(); });
  window.addEventListener('pointerup', () => { if (S.seeking) { S.seeking = false; updateProgress(); } });

  /* Swipe down on the Now Playing sheet to close */
  let touchY = null;
  $('muNow').addEventListener('touchstart', e => { touchY = e.target.closest('.mu-range,.mu-extras') ? null : e.touches[0].clientY; }, { passive: true });
  $('muNow').addEventListener('touchend', e => { if (touchY != null && e.changedTouches[0].clientY - touchY > 110) setOverlay('muNow', false); touchY = null; }, { passive: true });

  /* Settings */
  const mediaToggle = $('musicMediaControls');
  try { mediaToggle.checked = localStorage.getItem('shytphone.music.mediaControls.v1') !== 'off'; } catch (_) { }
  mediaToggle.addEventListener('change', () => { try { localStorage.setItem('shytphone.music.mediaControls.v1', mediaToggle.checked ? 'on' : 'off'); } catch (_) { } updateMediaSession(); status(mediaToggle.checked ? 'Media controls enabled where supported.' : 'Media controls turned off.', 'info'); });
  $('musicDiagnosticCopy')?.addEventListener('click', async () => {
    const text = $('musicDiagnosticText')?.textContent || 'No diagnostics available.';
    try { await navigator.clipboard.writeText(text); status('Diagnostic report copied.', 'info'); } catch (_) { status('Could not copy automatically. Select the text instead.', 'warning'); }
  });

  /* Audio events */
  audio.addEventListener('timeupdate', updateProgress);
  audio.addEventListener('loadedmetadata', () => { audio.playbackRate = S.speed; updateProgress(); });
  audio.addEventListener('durationchange', updateProgress);
  audio.addEventListener('play', refresh);
  audio.addEventListener('pause', refresh);
  audio.addEventListener('ended', () => {
    if (S.sleep.eot) { setSleep(0); audio.currentTime = 0; status('Sleep timer · music stopped', 'info'); refresh(); return; }
    if (S.repeat === 'one') { audio.currentTime = 0; audio.play().catch(showPlaybackError); return; }
    advance(true);
  });
  audio.addEventListener('error', () => { if (audio.getAttribute('src')) showPlaybackError(new Error('Browser audio error ' + (audio.error?.code || 'unknown'))); });

  if (navigator.mediaSession) {
    const handlers = {
      play: () => { if (cur()) audio.play().then(refresh).catch(showPlaybackError); else togglePlay(); },
      pause: () => audio.pause(), previoustrack: playPrevious, nexttrack: playNext,
      seekto: d => { if (audio.duration && Number.isFinite(d.seekTime)) { audio.currentTime = d.seekTime; updateProgress(); } },
      seekbackward: d => { audio.currentTime = Math.max(0, audio.currentTime - (d.seekOffset || 10)); },
      seekforward: d => { audio.currentTime = Math.min(audio.duration || 0, audio.currentTime + (d.seekOffset || 10)); }
    };
    for (const k of Object.keys(handlers)) { try { navigator.mediaSession.setActionHandler(k, handlers[k]); } catch (_) { } }
  }

  /* Public API (kept compatible with app.js and notification-shade.js) */
  window.ShytphoneMusic = {
    open() { if (!S.tracks.length) loadLibrary(); loadPlaylists(); renderPage(); renderSongs(); },
    close() { audio.pause(); window.SheeshPlatform?.abandonAudioFocus?.(); },
    back() {
      if ($('muSheetHost')?.classList.contains('open')) { closeSheet(); return true; }
      if ($('muSettings')?.classList.contains('open')) { setOverlay('muSettings', false); return true; }
      if ($('muNow')?.classList.contains('open')) { setOverlay('muNow', false); return true; }
      if (S.detail) { closeDetail(); return true; }
      if (S.page !== 'home') { setPage('home'); return true; }
      return false;
    },
    getMediaState() { const t = cur(); return { title: t?.title || '', artist: t?.artist || 'Shytphone Music', playing: !!t && !audio.paused, currentTime: Number(audio.currentTime) || 0, duration: Number(audio.duration) || Number(t?.duration) || 0 }; },
    togglePlayback: togglePlay, next: playNext, previous: playPrevious,
    seek(seconds) { if (Number.isFinite(Number(seconds)) && audio.duration) audio.currentTime = Math.max(0, Math.min(audio.duration, Number(seconds))); updateProgress(); }
  };

  /* Init */
  root.querySelectorAll('[data-icon]').forEach(el => { el.innerHTML = ic(el.dataset.icon); });
  setPage('home');
  updatePlayer();
})();
