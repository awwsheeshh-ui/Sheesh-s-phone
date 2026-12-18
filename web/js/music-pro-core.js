/* Music Pro — core logic (pure functions, no DOM).
 * Loaded before music-pro.js in the phone and in the standalone Android build,
 * and executed directly by tests/music-pro-core.test.js.
 *
 * Contents: audio format detection (from real bytes), embedded tag + artwork
 * extraction (ID3v2, MP4/M4A, FLAC, Ogg Vorbis/Opus), legacy data migration,
 * listening history + statistics, queue model (shuffle/repeat safe), playlist
 * helpers, duplicate detection, artwork matching and generated fallback art.
 */
(function (root) {
  'use strict';

  /* ───────────── formatting helpers ───────────── */
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtTime = v => { const n = Math.max(0, Math.floor(Number(v) || 0)); const h = Math.floor(n / 3600); const m = Math.floor(n % 3600 / 60); const s = n % 60; return h ? h + ':' + String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0') : m + ':' + String(s).padStart(2, '0'); };
  const fmtLong = sec => { const m = Math.round((Number(sec) || 0) / 60); return m >= 60 ? Math.floor(m / 60) + ' hr ' + (m % 60) + ' min' : Math.max(m, 0) + ' min'; };
  const norm = s => String(s == null ? '' : s).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  const hashStr = seed => { let h = 7; for (const c of String(seed || '')) h = (h * 33 + c.charCodeAt(0)) >>> 0; return h; };
  const titleFromFile = name => String(name || '').replace(/^.*[\\/]/, '').replace(/\.[A-Za-z0-9]{1,5}$/, '').replace(/[_]+/g, ' ').replace(/^\s*\d{1,3}\s*[-._)]\s*/, '').trim() || 'Untitled track';
  const folderOf = t => {
    const p = String(t && (t.relativePath || t.folder || t.storedLocation || '') || '');
    if (!p || /^indexeddb:/.test(p)) return String(t && t.folder || '');
    const cleaned = p.replace(/\\/g, '/').replace(/^[a-z]+:\/\/[^/]*\//i, '').replace(/\/+$/, '');
    const i = cleaned.lastIndexOf('/');
    if (/\.[A-Za-z0-9]{2,5}$/.test(cleaned)) return i > 0 ? cleaned.slice(0, i) : '';
    return cleaned;
  };

  /* ───────────── audio format detection ───────────── */
  const ascii = (b, o, n) => { let s = ''; for (let i = o; i < o + n && i < b.length; i++) s += String.fromCharCode(b[i]); return s; };
  const u32 = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
  const u32le = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
  const synchsafe = (b, o) => ((b[o] & 127) << 21) | ((b[o + 1] & 127) << 14) | ((b[o + 2] & 127) << 7) | (b[o + 3] & 127);

  /* Each format lists the MIME/codec strings handed to HTMLMediaElement.canPlayType().
     Support is therefore verified against the real decoder of the device, never assumed. */
  const FORMATS = {
    mp3: { label: 'MP3', ext: ['mp3', 'mpga'], mime: 'audio/mpeg', probes: ['audio/mpeg', 'audio/mp3'] },
    aac: { label: 'AAC', ext: ['aac', 'adts'], mime: 'audio/aac', probes: ['audio/aac', 'audio/aacp'] },
    m4a: { label: 'M4A (AAC)', ext: ['m4a', 'mp4', 'm4b'], mime: 'audio/mp4', probes: ['audio/mp4; codecs="mp4a.40.2"', 'audio/x-m4a'] },
    alac: { label: 'ALAC', ext: ['alac'], mime: 'audio/mp4', probes: ['audio/mp4; codecs="alac"'] },
    wav: { label: 'WAV', ext: ['wav', 'wave'], mime: 'audio/wav', probes: ['audio/wav', 'audio/x-wav', 'audio/wave'] },
    flac: { label: 'FLAC', ext: ['flac'], mime: 'audio/flac', probes: ['audio/flac', 'audio/x-flac'] },
    ogg: { label: 'Ogg Vorbis', ext: ['ogg', 'oga'], mime: 'audio/ogg', probes: ['audio/ogg; codecs="vorbis"'] },
    opus: { label: 'Opus', ext: ['opus'], mime: 'audio/ogg', probes: ['audio/ogg; codecs="opus"', 'audio/webm; codecs="opus"'] },
    aiff: { label: 'AIFF', ext: ['aif', 'aiff', 'aifc'], mime: 'audio/aiff', probes: ['audio/aiff', 'audio/x-aiff'] },
    wma: { label: 'WMA', ext: ['wma', 'asf'], mime: 'audio/x-ms-wma', probes: ['audio/x-ms-wma'] },
    amr: { label: 'AMR', ext: ['amr', 'awb', '3ga'], mime: 'audio/amr', probes: ['audio/amr', 'audio/3gpp'] },
    midi: { label: 'MIDI', ext: ['mid', 'midi', 'kar'], mime: 'audio/midi', probes: ['audio/midi', 'audio/x-midi'] },
    unknown: { label: 'Unknown', ext: [], mime: '', probes: [] }
  };
  const EXT_TO_FORMAT = {};
  for (const [id, f] of Object.entries(FORMATS)) for (const e of f.ext) if (!EXT_TO_FORMAT[e]) EXT_TO_FORMAT[e] = id;
  const MIME_TO_FORMAT = {
    'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/aac': 'aac', 'audio/aacp': 'aac', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/m4a': 'm4a',
    'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/wave': 'wav', 'audio/flac': 'flac', 'audio/x-flac': 'flac', 'audio/ogg': 'ogg', 'application/ogg': 'ogg',
    'audio/opus': 'opus', 'audio/aiff': 'aiff', 'audio/x-aiff': 'aiff', 'audio/x-ms-wma': 'wma', 'audio/amr': 'amr', 'audio/3gpp': 'amr', 'audio/midi': 'midi', 'audio/x-midi': 'midi'
  };

  function hintFormat(hint) {
    const h = hint || {};
    const mime = String(h.mime || '').toLowerCase().split(';')[0].trim();
    if (MIME_TO_FORMAT[mime]) return MIME_TO_FORMAT[mime];
    const m = /\.([A-Za-z0-9]{1,5})$/.exec(String(h.name || ''));
    return m ? (EXT_TO_FORMAT[m[1].toLowerCase()] || 'unknown') : 'unknown';
  }

  /* Detect from magic bytes; falls back to MIME/extension hints only when the bytes are inconclusive. */
  function detectFormat(bytes, hint) {
    const b = bytes || new Uint8Array(0);
    const out = (format, extra) => Object.assign({ format, label: FORMATS[format].label, mime: FORMATS[format].mime, source: 'bytes', hinted: hintFormat(hint) }, extra || {});
    if (b.length >= 4) {
      const head4 = ascii(b, 0, 4);
      if (head4 === 'fLaC') return out('flac');
      if (head4 === 'OggS') {
        const page = ascii(b, 0, Math.min(b.length, 400));
        if (page.includes('OpusHead')) return out('opus');
        if (page.includes('\x01vorbis')) return out('ogg');
        if (page.includes('\x7fFLAC')) return out('flac', { note: 'FLAC-in-Ogg' });
        return out('ogg', { note: 'Ogg stream with unrecognised codec' });
      }
      if (head4 === 'RIFF' && ascii(b, 8, 4) === 'WAVE') {
        let tag = 0;
        for (let o = 12; o + 8 < Math.min(b.length, 4096);) { const id = ascii(b, o, 4); const sz = u32le(b, o + 4); if (id === 'fmt ') { tag = b[o + 8] | (b[o + 9] << 8); break; } o += 8 + sz + (sz & 1); }
        const extra = { wavFormatTag: tag };
        if (tag && ![1, 3, 0xFFFE].includes(tag)) extra.note = tag === 0x55 ? 'WAV container holding MP3 data' : 'WAV container with compressed codec 0x' + tag.toString(16);
        return out('wav', extra);
      }
      if (head4 === 'FORM') { const k = ascii(b, 8, 4); if (k === 'AIFF' || k === 'AIFC') return out('aiff', { note: k === 'AIFC' ? 'AIFF-C (possibly compressed)' : '' }); }
      if (head4 === 'MThd') return out('midi');
      if (b.length >= 16 && b[0] === 0x30 && b[1] === 0x26 && b[2] === 0xB2 && b[3] === 0x75 && b[4] === 0x8E && b[5] === 0x66 && b[6] === 0xCF && b[7] === 0x11) return out('wma');
      if (ascii(b, 0, 5) === '#!AMR') return out('amr', { note: ascii(b, 0, 9) === '#!AMR-WB\n' ? 'AMR wideband' : 'AMR narrowband' });
      if (b.length >= 12 && ascii(b, 4, 4) === 'ftyp') {
        const brand = ascii(b, 8, 4);
        const scan = ascii(b, 0, Math.min(b.length, 1 << 20));
        if (scan.includes('alac')) return out('alac', { brand });
        return out('m4a', { brand });
      }
    }
    // MP3 with optional ID3v2 tag: skip the tag, then expect an MPEG frame sync
    let o = 0;
    if (b.length >= 10 && ascii(b, 0, 3) === 'ID3') o = 10 + synchsafe(b, 6);
    if (o < b.length - 1 && b[o] === 0xFF && (b[o + 1] & 0xE0) === 0xE0) {
      const layer = (b[o + 1] >> 1) & 3; // 1=Layer III, 2=Layer II, 3=Layer I, 0=ADTS/reserved
      if (layer !== 0) return out('mp3', { layer: 4 - layer });
    }
    if (b.length >= 2 && b[0] === 0xFF && (b[1] & 0xF6) === 0xF0) return out('aac', { note: 'ADTS stream' });
    if (o >= b.length && ascii(b, 0, 3) === 'ID3') return out('mp3', { note: 'ID3 tag longer than inspected data', source: 'bytes+hint' });
    const hinted = hintFormat(hint);
    if (hinted !== 'unknown') return out(hinted, { source: 'hint', note: 'Header bytes were not recognised; relying on MIME/extension' });
    return out('unknown', { source: 'none', note: 'Header bytes were not recognised' });
  }

  /* canPlay: function(mimeString) -> '', 'maybe', 'probably' (HTMLMediaElement.canPlayType). */
  function playability(format, canPlay) {
    const f = FORMATS[format] || FORMATS.unknown;
    if (format === 'unknown') return { status: 'unknown', level: '', reason: 'The file format could not be identified from its content.' };
    let best = '';
    if (typeof canPlay === 'function') for (const p of f.probes) { const r = canPlay(p); if (r === 'probably') { best = r; break; } if (r === 'maybe') best = 'maybe'; }
    if (best === 'probably') return { status: 'supported', level: best, reason: f.label + ' is decodable on this device.' };
    if (best === 'maybe') return { status: 'maybe', level: best, reason: f.label + ' may play; the device decoder will confirm when playback starts.' };
    const why = {
      wma: 'Windows Media Audio is not decodable by Android WebView and no licensed decoder is bundled.',
      midi: 'MIDI needs a synthesizer engine; none is available in this player, so the file is kept but not played.',
      amr: 'AMR is not exposed by this WebView decoder. The original file is kept untouched.',
      aiff: 'AIFF is not exposed by this WebView decoder. The original file is kept untouched.',
      alac: 'Apple Lossless is not exposed by this WebView decoder. The original file is kept untouched.'
    }[format] || (f.label + ' is not decodable by this device.');
    return { status: 'unsupported', level: '', reason: why };
  }

  /* Map HTMLMediaElement MediaError codes to messages that name the real cause. */
  function describePlaybackError(code, fmt, play) {
    const label = (fmt && fmt.label) || 'This file';
    if (play && play.status === 'unsupported') return play.reason;
    switch (Number(code)) {
      case 1: return 'Playback was cancelled.';
      case 2: return 'A network or storage error interrupted loading ' + label + '.';
      case 3: return label + ' could not be decoded — the file may be corrupt or truncated.';
      case 4: return label + ' is not supported by the device decoder (or the source could not be opened).';
      default: return 'The audio could not be played.';
    }
  }

  /* ───────────── embedded tag + artwork extraction ───────────── */
  const dec = (bytes, enc) => {
    try {
      if (enc === 1 || enc === 2) { let o = 0, le = true; if (bytes[0] === 0xFE && bytes[1] === 0xFF) { le = false; o = 2; } else if (bytes[0] === 0xFF && bytes[1] === 0xFE) o = 2; else if (enc === 2) le = false; return new TextDecoder(le ? 'utf-16le' : 'utf-16be').decode(bytes.subarray(o)); }
      return new TextDecoder(enc === 3 ? 'utf-8' : 'iso-8859-1').decode(bytes);
    } catch (_) { return ''; }
  };
  const clean = s => String(s || '').replace(/\0+$/g, '').replace(/\0/g, ' / ').trim();
  const sniffImage = (d, fallback) => (d[0] === 0x89 && d[1] === 0x50 ? 'image/png' : d[0] === 0xFF && d[1] === 0xD8 ? 'image/jpeg' : d[0] === 0x47 && d[1] === 0x49 ? 'image/gif' : d[0] === 0x52 && d[1] === 0x49 ? 'image/webp' : fallback || 'image/jpeg');

  function termIndex(b, start, enc) { // find null terminator for the given text encoding
    if (enc === 1 || enc === 2) { for (let i = start; i + 1 < b.length; i += 2) if (b[i] === 0 && b[i + 1] === 0) return i; return b.length; }
    for (let i = start; i < b.length; i++) if (b[i] === 0) return i;
    return b.length;
  }

  function parseID3(b) {
    const tags = {};
    if (b.length < 10 || ascii(b, 0, 3) !== 'ID3') return tags;
    const ver = b[3], flags = b[5], size = synchsafe(b, 6);
    let end = Math.min(b.length, 10 + size), o = 10;
    let body = b;
    if (flags & 0x80 && ver < 4) { // whole-tag unsynchronisation: undo 0xFF00 -> 0xFF
      const arr = []; for (let i = 10; i < end; i++) { arr.push(b[i]); if (b[i] === 0xFF && b[i + 1] === 0) i++; }
      body = new Uint8Array(arr); o = 0; end = body.length;
    }
    if (flags & 0x40 && ver >= 3) { const ext = ver === 4 ? synchsafe(body, o) : u32(body, o) + 4; o += ext; }
    const idLen = ver === 2 ? 3 : 4, hdr = ver === 2 ? 6 : 10;
    while (o + hdr <= end) {
      const id = ascii(body, o, idLen);
      if (!/^[A-Z0-9]+$/.test(id)) break;
      const fsz = ver === 2 ? (body[o + 3] << 16) | (body[o + 4] << 8) | body[o + 5] : ver === 4 ? synchsafe(body, o + 4) : u32(body, o + 4);
      if (fsz <= 0 || o + hdr + fsz > body.length) break;
      const data = body.subarray(o + hdr, o + hdr + fsz);
      const text = () => clean(dec(data.subarray(1), data[0]));
      if (id === 'TIT2' || id === 'TT2') tags.title = text();
      else if (id === 'TPE1' || id === 'TP1') tags.artist = text();
      else if (id === 'TPE2' || id === 'TP2') tags.albumArtist = text();
      else if (id === 'TALB' || id === 'TAL') tags.album = text();
      else if ((id === 'TDRC' || id === 'TYER' || id === 'TYE' || id === 'TDOR') && !tags.year) tags.year = (/\d{4}/.exec(text()) || [''])[0];
      else if (id === 'TCON' || id === 'TCO') tags.genre = text().replace(/^\(\d+\)/, '');
      else if (id === 'TRCK' || id === 'TRK') tags.track = parseInt(text(), 10) || 0;
      else if ((id === 'APIC' || id === 'PIC') && data.length > 8) {
        const enc = data[0]; let p = 1, mime;
        if (id === 'APIC') { const e = termIndex(data, 1, 0); mime = ascii(data, 1, e - 1); p = e + 1; } else { mime = 'image/' + ascii(data, 1, 3).toLowerCase().replace('jpg', 'jpeg'); p = 4; }
        const type = data[p]; p += 1;
        p = termIndex(data, p, enc) + (enc === 1 || enc === 2 ? 2 : 1);
        const img = data.subarray(p);
        if (img.length > 32 && (!tags.picture || type === 3 || (tags.picture.type !== 3 && type === 0))) tags.picture = { mime: sniffImage(img, mime), data: img, type };
      }
      o += hdr + fsz;
    }
    return tags;
  }

  function parseVorbisComments(d, p, tags) {
    const vl = u32le(d, p); p += 4 + vl; const n = u32le(d, p); p += 4;
    for (let i = 0; i < n && p + 4 <= d.length; i++) {
      const l = u32le(d, p); p += 4; const s = dec(d.subarray(p, p + l), 3); p += l;
      const eq = s.indexOf('='); if (eq < 0) continue;
      const k = s.slice(0, eq).toUpperCase(), v = s.slice(eq + 1).trim();
      if (k === 'TITLE') tags.title = v; else if (k === 'ARTIST') tags.artist = v; else if (k === 'ALBUM') tags.album = v; else if (k === 'ALBUMARTIST') tags.albumArtist = v;
      else if (k === 'DATE' || k === 'YEAR') tags.year = (/\d{4}/.exec(v) || [''])[0]; else if (k === 'GENRE') tags.genre = v; else if (k === 'TRACKNUMBER') tags.track = parseInt(v, 10) || 0;
    }
  }
  function parseFLAC(b) {
    const tags = {};
    if (ascii(b, 0, 4) !== 'fLaC') return tags;
    let o = 4;
    while (o + 4 <= b.length) {
      const last = b[o] & 0x80, type = b[o] & 0x7F, len = (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3];
      if (o + 4 + len > b.length) break;
      const d = b.subarray(o + 4, o + 4 + len);
      if (type === 4) parseVorbisComments(d, 0, tags);
      else if (type === 6 && d.length > 32) {
        let p = 0; const ptype = u32(d, p); p += 4; const ml = u32(d, p); p += 4; const mime = ascii(d, p, ml); p += ml; const dl = u32(d, p); p += 4 + dl; p += 16; const il = u32(d, p); p += 4;
        const img = d.subarray(p, p + il);
        if (img.length && (!tags.picture || ptype === 3)) tags.picture = { mime: sniffImage(img, mime), data: img, type: ptype };
      } else if (type === 0 && d.length >= 18) { const sr = (d[10] << 12) | (d[11] << 4) | (d[12] >> 4); const total = (d[13] & 15) * 4294967296 + u32(d, 14); if (sr) tags.duration = total / sr; tags.sampleRate = sr; }
      o += 4 + len; if (last) break;
    }
    return tags;
  }
  function parseOgg(b) {
    const tags = {}; const s = ascii(b, 0, Math.min(b.length, 1 << 16));
    let i = s.indexOf('\x03vorbis'); if (i >= 0) { parseVorbisComments(b, i + 7, tags); return tags; }
    i = s.indexOf('OpusTags'); if (i >= 0) parseVorbisComments(b, i + 8, tags);
    return tags;
  }
  function parseMP4(b) {
    const tags = {};
    const walk = (start, end, depth) => {
      let o = start;
      while (o + 8 <= end) {
        let size = u32(b, o); const type = ascii(b, o + 4, 4); let hdr = 8;
        if (size === 1) { size = u32(b, o + 12); hdr = 16; } else if (size === 0) size = end - o;
        if (size < hdr) break;
        const bodyStart = o + hdr, bodyEnd = Math.min(end, o + size);
        if (type === 'moov' || type === 'udta' || type === 'ilst') walk(bodyStart, bodyEnd, depth + 1);
        else if (type === 'meta') walk(bodyStart + 4, bodyEnd, depth + 1);
        else if (depth >= 3 && bodyEnd - bodyStart > 16) { // an ilst item containing a 'data' atom
          const dsz = u32(b, bodyStart), dtype = ascii(b, bodyStart + 4, 4);
          if (dtype === 'data') {
            const flag = u32(b, bodyStart + 8) & 0xFFFFFF, payload = b.subarray(bodyStart + 16, Math.min(bodyEnd, bodyStart + dsz));
            const txt = () => dec(payload, 3).trim();
            if (type === '\xA9nam') tags.title = txt(); else if (type === '\xA9ART') tags.artist = txt(); else if (type === '\xA9alb') tags.album = txt(); else if (type === 'aART') tags.albumArtist = txt();
            else if (type === '\xA9day') tags.year = (/\d{4}/.exec(txt()) || [''])[0]; else if (type === '\xA9gen') tags.genre = txt();
            else if (type === 'trkn' && payload.length >= 4) tags.track = (payload[2] << 8) | payload[3];
            else if (type === 'covr' && payload.length > 32 && !tags.picture) tags.picture = { mime: flag === 14 ? 'image/png' : sniffImage(payload, 'image/jpeg'), data: payload, type: 3 };
          }
        }
        o += size;
      }
    };
    walk(0, b.length, 0);
    return tags;
  }

  /* How many leading bytes must be read to see the complete tag block (capped). */
  function tagSpan(b, cap) {
    const lim = cap || 12 * 1024 * 1024;
    if (b.length >= 10 && ascii(b, 0, 3) === 'ID3') return Math.min(lim, 10 + synchsafe(b, 6) + 16);
    if (ascii(b, 0, 4) === 'fLaC') { let o = 4; while (o + 4 <= b.length) { const last = b[o] & 0x80, len = (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]; o += 4 + len; if (last) return Math.min(lim, o + 16); } return Math.min(lim, o + 16); }
    if (b.length >= 12 && ascii(b, 4, 4) === 'ftyp') { let o = 0; while (o + 8 <= b.length) { const sz = u32(b, o); if (sz < 8) break; if (ascii(b, o + 4, 4) === 'moov') return Math.min(lim, o + sz + 16); o += sz; if (o > lim) break; } }
    return b.length;
  }

  function parseTags(bytes, format) {
    const b = bytes || new Uint8Array(0);
    try {
      if (format === 'flac' && ascii(b, 0, 4) === 'fLaC') return parseFLAC(b);
      if (format === 'ogg' || format === 'opus') return parseOgg(b);
      if (format === 'm4a' || format === 'alac') return parseMP4(b);
      if (ascii(b, 0, 3) === 'ID3') return parseID3(b);
      if (ascii(b, 0, 4) === 'fLaC') return parseFLAC(b);
    } catch (_) { /* malformed tags are never fatal */ }
    return {};
  }

  /* ───────────── legacy migration (Music + Music v2 → Music Pro) ─────────────
     `legacy` carries already-parsed values from both old apps. The old keys are
     never modified or deleted; the function is pure and idempotent (set unions). */
  function migrateLegacy(legacy, current) {
    const L = legacy || {};
    const cur = current || {};
    const ids = a => (Array.isArray(a) ? a : []).map(Number).filter(n => Number.isSafeInteger(n) && n > 0);
    const union = (...lists) => { const seen = new Set(), out = []; for (const l of lists) for (const id of ids(l)) if (!seen.has(id)) { seen.add(id); out.push(id); } return out; };
    const report = { favourites: 0, recent: 0, plays: 0, playlistColours: 0, settings: 0 };
    const favs = union(cur.favs, L.v2Liked, L.v1Favs);
    report.favourites = favs.length - ids(cur.favs).length;
    const recent = union(cur.recentSeed, L.v2Recent, L.v1Recent).slice(0, 60);
    report.recent = recent.length - ids(cur.recentSeed).length;
    const legacyPlays = Object.assign({}, cur.legacyPlays || {});
    for (const [k, v] of Object.entries(L.v2Plays || {})) { const id = Number(k), n = Number(v); if (Number.isSafeInteger(id) && id > 0 && n > 0) legacyPlays[id] = Math.max(legacyPlays[id] || 0, Math.floor(n)); }
    report.plays = Object.keys(legacyPlays).length - Object.keys(cur.legacyPlays || {}).length;
    const plMeta = Object.assign({}, cur.plMeta || {});
    for (const [id, m] of Object.entries(L.v2PlaylistMeta || {})) if (m && Number.isFinite(Number(m.hue)) && !plMeta[id]) { plMeta[id] = { hue: Number(m.hue) }; report.playlistColours++; }
    const settings = Object.assign({}, cur.settings || {});
    const pick = (k, ...vals) => { if (settings[k] === undefined) { const v = vals.find(x => x !== undefined && x !== null); if (v !== undefined) { settings[k] = v; report.settings++; } } };
    const p1 = L.v1Prefs || {};
    pick('shuffle', L.v2Shuffle, p1.shuffle);
    pick('repeat', L.v2Repeat, p1.repeat);
    pick('speed', L.v2Speed, p1.speed);
    pick('volume', L.v2Volume);
    return { favs, recentSeed: recent, legacyPlays, plMeta, settings, report };
  }

  /* ───────────── listening history + statistics ─────────────
     Entry: { id, t (ms of start), sec (seconds really listened), a (artist), al (album), seed? }
     One entry is created per track start; progress only updates `sec` of that same entry. */
  const COUNT_AFTER_SEC = 10;
  function startEntry(history, track, now) {
    const e = { id: Number(track.id), t: now, sec: 0, a: String(track.artist || ''), al: String(track.album || '') };
    history.push(e); return e;
  }
  function addListen(entry, seconds) { if (entry && seconds > 0 && seconds < 3600) entry.sec = Math.round((entry.sec + seconds) * 10) / 10; return entry; }
  const isReal = e => !!e && !e.seed && e.t > 0;
  const counted = e => isReal(e) && e.sec >= COUNT_AFTER_SEC;
  function trimHistory(history, max) { return history.length > max ? history.slice(history.length - max) : history; }

  function playCounts(history, legacyPlays) {
    const m = new Map();
    for (const [k, v] of Object.entries(legacyPlays || {})) m.set(Number(k), Number(v) || 0);
    for (const e of history) if (counted(e)) m.set(e.id, (m.get(e.id) || 0) + 1);
    return m;
  }
  function lastPlayedMap(history) { const m = new Map(); for (const e of history) if (isReal(e)) m.set(e.id, Math.max(m.get(e.id) || 0, e.t)); return m; }
  function recentTrackIds(history, seed, limit) {
    const seen = new Set(), out = [];
    for (let i = history.length - 1; i >= 0 && out.length < limit; i--) { const e = history[i]; if (!seen.has(e.id)) { seen.add(e.id); out.push(e.id); } }
    for (const id of seed || []) if (out.length < limit && !seen.has(id)) { seen.add(id); out.push(id); }
    return out;
  }
  function topBy(history, keyFn, opts) {
    const o = opts || {}; const m = new Map();
    const add = (k, plays, sec) => { if (!k) return; const r = m.get(k) || { key: k, plays: 0, sec: 0 }; r.plays += plays; r.sec += sec; m.set(k, r); };
    for (const e of history) if (counted(e)) add(keyFn(e), 1, e.sec);
    if (o.legacy && o.trackMeta) for (const [id, n] of Object.entries(o.legacy)) { const t = o.trackMeta(Number(id)); if (t) add(keyFn({ id: Number(id), a: t.artist, al: t.album }), Number(n) || 0, 0); }
    return [...m.values()].sort((x, y) => y.plays - x.plays || y.sec - x.sec);
  }
  const topArtists = (h, o) => topBy(h, e => (e.a || '').trim(), o);
  const topAlbums = (h, o) => topBy(h, e => (e.al ? (e.a ? e.a + ' — ' : '') + e.al : ''), o);
  function timeByBucket(history, unit, now, count) {
    const out = []; const n = count || (unit === 'week' ? 8 : 6);
    const startOf = d => { const x = new Date(d); x.setHours(0, 0, 0, 0); if (unit === 'week') { const day = (x.getDay() + 6) % 7; x.setDate(x.getDate() - day); } else x.setDate(1); return x; };
    const cur = startOf(now);
    for (let i = n - 1; i >= 0; i--) {
      const s = new Date(cur); if (unit === 'week') s.setDate(s.getDate() - 7 * i); else s.setMonth(s.getMonth() - i);
      const e = new Date(s); if (unit === 'week') e.setDate(e.getDate() + 7); else e.setMonth(e.getMonth() + 1);
      out.push({ start: s.getTime(), end: e.getTime(), sec: 0, plays: 0 });
    }
    for (const e of history) { if (!isReal(e)) continue; const b = out.find(x => e.t >= x.start && e.t < x.end); if (b) { b.sec += e.sec; if (e.sec >= COUNT_AFTER_SEC) b.plays++; } }
    return out;
  }
  function discoveredTracks(history, limit) { // tracks ordered by when they were first really played
    const first = new Map(); for (const e of history) if (isReal(e) && !first.has(e.id)) first.set(e.id, e.t);
    return [...first.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit).map(x => x[0]);
  }
  function totalListening(history) { let s = 0; for (const e of history) if (isReal(e)) s += e.sec; return s; }
  /* Suggestions strictly derived from real playback: least-played tracks by your most-played artists. */
  function suggest(tracks, history, legacy, limit, excludeIds) {
    const arts = topArtists(history, { legacy, trackMeta: id => tracks.find(t => Number(t.id) === id) }).slice(0, 5).map(a => norm(a.key));
    if (!arts.length) return [];
    const counts = playCounts(history, legacy); const skip = new Set(excludeIds || []);
    return tracks.filter(t => !skip.has(Number(t.id)) && arts.includes(norm(t.artist))).sort((a, b) => (counts.get(Number(a.id)) || 0) - (counts.get(Number(b.id)) || 0) || arts.indexOf(norm(a.artist)) - arts.indexOf(norm(b.artist))).slice(0, limit);
  }

  /* ───────────── queue model ─────────────
     q = { base: [ids in the order the user built], order: [ids in play order], cursor, shuffle }.
     Shuffle keeps the current track in place and never loses or duplicates queue items. */
  const shuffleArr = (arr, rnd) => { const a = arr.slice(); const r = rnd || Math.random; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  function makeQueue(ids, startId, shuffle, rnd) {
    const base = ids.map(Number); let order = base.slice(); let cursor = Math.max(0, order.indexOf(Number(startId)));
    if (shuffle) { const cur = order[cursor]; const rest = shuffleArr(order.filter((_, i) => i !== cursor), rnd); order = [cur, ...rest]; cursor = 0; }
    return { base, order, cursor, shuffle: !!shuffle };
  }
  function setShuffle(q, on, rnd) {
    if (!!on === q.shuffle) return q;
    const cur = q.order[q.cursor];
    if (on) { const rest = shuffleArr(q.order.filter((_, i) => i !== q.cursor), rnd); q.order = cur === undefined ? rest : [cur, ...rest]; q.cursor = cur === undefined ? -1 : 0; }
    else {
      const inOrder = new Set(q.order); q.base = q.base.filter(id => inOrder.has(id));
      const extras = q.order.filter(id => !q.base.includes(id)); q.base = q.base.concat(extras);
      q.order = q.base.slice(); q.cursor = cur === undefined ? -1 : q.order.indexOf(cur);
    }
    q.shuffle = !!on; return q;
  }
  /* Next index for dir=+1/-1. `auto` = natural end of track (repeat-one replays, repeat-off stops at the end). */
  function advance(q, dir, repeat, auto) {
    const n = q.order.length; if (!n) return -1;
    if (auto && repeat === 'one') return q.cursor;
    let i = q.cursor + dir;
    if (i >= n) { if (repeat === 'all' || !auto) i = 0; else return -1; }
    if (i < 0) i = (repeat === 'all' || !auto) ? n - 1 : 0;
    return i;
  }
  function queueInsertNext(q, id) { id = Number(id); q.order.splice(q.cursor + 1, 0, id); const bi = q.base.indexOf(q.order[q.cursor]); q.base.splice(bi < 0 ? q.base.length : bi + 1, 0, id); return q; }
  function queueAppend(q, id) { id = Number(id); q.order.push(id); q.base.push(id); return q; }
  function queueRemove(q, index) {
    if (index < 0 || index >= q.order.length) return q;
    const id = q.order[index]; q.order.splice(index, 1);
    const bi = q.base.indexOf(id); if (bi >= 0) q.base.splice(bi, 1);
    if (index < q.cursor) q.cursor--;
    else if (index === q.cursor) q.cursor = q.order.length ? Math.min(q.cursor, q.order.length - 1) : -1;
    return q;
  }
  function queueMove(q, from, to) {
    if (from === to || from < 0 || to < 0 || from >= q.order.length || to >= q.order.length) return q;
    const curId = q.order[q.cursor]; const [x] = q.order.splice(from, 1); q.order.splice(to, 0, x);
    q.cursor = q.order.indexOf(curId);
    if (!q.shuffle) q.base = q.order.slice();
    return q;
  }
  function queueClearUpcoming(q) { const keep = q.order.slice(0, q.cursor + 1); const set = new Set(keep); q.order = keep; q.base = q.base.filter(id => set.has(id)); return q; }

  /* ───────────── playlists ───────────── */
  const MAX_PLAYLISTS = 100, MAX_TRACKS_PER_PLAYLIST = 500;
  const newId = () => 'pl_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
  function playlistDuration(p, trackById) { let s = 0; for (const id of p.trackIds || []) { const t = trackById(id); if (t) s += Number(t.duration) || 0; } return s; }
  function sortPlaylists(list, mode, trackById) {
    const get = trackById || (() => null);
    const cmp = {
      recent: (x, y) => (y.updatedAt || y.createdAt || 0) - (x.updatedAt || x.createdAt || 0),
      name: (x, y) => x.name.localeCompare(y.name),
      tracks: (x, y) => y.trackIds.length - x.trackIds.length,
      duration: (x, y) => playlistDuration(y, get) - playlistDuration(x, get),
      created: (x, y) => (y.createdAt || 0) - (x.createdAt || 0)
    }[mode] || (() => 0);
    return list.slice().sort((x, y) => (y.pinned ? 1 : 0) - (x.pinned ? 1 : 0) || cmp(x, y));
  }
  function duplicatePlaylist(p, existingNames, now) {
    const base = p.name.replace(/ \(copy( \d+)?\)$/, ''); let name = base + ' (copy)', n = 2; const names = new Set(existingNames.map(norm));
    while (names.has(norm(name))) name = base + ' (copy ' + n++ + ')';
    return { id: newId(), name: name.slice(0, 80), trackIds: p.trackIds.slice(), createdAt: now, updatedAt: now, description: p.description || '', color: p.color };
  }
  function reorder(arr, from, to) { const a = arr.slice(); if (from < 0 || from >= a.length || to < 0 || to >= a.length) return a; const [x] = a.splice(from, 1); a.splice(to, 0, x); return a; }
  /* Drop invalid rows and merge records sharing an id (no duplicate playlist records). */
  function normalizePlaylists(list) {
    const seen = new Map();
    for (const p of Array.isArray(list) ? list : []) {
      if (!p || typeof p.id !== 'string' || typeof p.name !== 'string' || !Array.isArray(p.trackIds)) continue;
      const ids = [...new Set(p.trackIds.map(Number).filter(n => Number.isSafeInteger(n) && n > 0))];
      const prev = seen.get(p.id);
      if (prev) { prev.trackIds = [...new Set([...prev.trackIds, ...ids])]; continue; }
      seen.set(p.id, Object.assign({}, p, { trackIds: ids }));
    }
    return [...seen.values()];
  }

  /* ───────────── duplicate-track detection ───────────── */
  function findDuplicates(tracks) {
    const groups = new Map();
    for (const t of tracks) {
      if (!norm(t.title)) continue;
      const key = norm(t.title).replace(/\s*[(\[].*?[)\]]\s*/g, ' ').trim() + '|' + norm(t.artist);
      const g = groups.get(key) || []; g.push(t); groups.set(key, g);
    }
    const out = [];
    for (const g of groups.values()) {
      if (g.length < 2) continue;
      const clusters = [];
      for (const t of g) { const c = clusters.find(c => Math.abs((Number(c[0].duration) || 0) - (Number(t.duration) || 0)) <= 3 || (c[0].fileSize && c[0].fileSize === t.fileSize)); if (c) c.push(t); else clusters.push([t]); }
      for (const c of clusters) if (c.length > 1) out.push(c);
    }
    return out;
  }

  /* ───────────── artwork ───────────── */
  /* Strict matcher: accept a provider result only when artist AND album/track names agree. */
  function bestArtworkMatch(results, want) {
    const wa = norm(want.artist), wal = norm(want.album || want.title);
    if (!wa || !wal) return null;
    const sim = (x, y) => { if (!x || !y) return 0; if (x === y) return 1; if (x.includes(y) || y.includes(x)) return Math.min(x.length, y.length) / Math.max(x.length, y.length) + 0.15; return 0; };
    let best = null, bestScore = 0;
    for (const r of results || []) {
      const ra = norm(r.artistName), rn = norm(r.collectionName || r.trackName);
      const rn2 = norm(String(r.collectionName || '').replace(/\s*[-–]\s*(single|ep)$/i, '')) || rn;
      const sa = sim(ra, wa), sn = Math.max(sim(rn, wal), sim(rn2, wal));
      if (sa < 0.8 || sn < 0.8) continue;
      const score = sa + sn; if (score > bestScore && r.artworkUrl100) { best = r; bestScore = score; }
    }
    return best ? { url: String(best.artworkUrl100).replace(/\/\d+x\d+(bb)?\./, '/600x600bb.'), artist: best.artistName, album: best.collectionName, year: (String(best.releaseDate || '').match(/^\d{4}/) || [''])[0] } : null;
  }
  const artKeyForAlbum = (artist, album) => 'al:' + norm(artist) + '|' + norm(album);
  async function sha1Hex(bytes) {
    try { const d = await root.crypto.subtle.digest('SHA-1', bytes); return [...new Uint8Array(d)].map(x => x.toString(16).padStart(2, '0')).join(''); }
    catch (_) { let h = 5381; const step = Math.max(1, bytes.length >> 10); for (let i = 0; i < bytes.length; i += step) h = ((h * 33) ^ bytes[i]) >>> 0; return 'h' + h.toString(16) + '_' + bytes.length; }
  }

  /* Square crop: source rectangle for zoom (>=1) and pan (-1..1) over the largest centred square. */
  function cropRect(imgW, imgH, zoom, panX, panY) {
    const side = Math.min(imgW, imgH) / Math.max(1, zoom);
    const maxX = (imgW - side) / 2, maxY = (imgH - side) / 2;
    return { sx: imgW / 2 - side / 2 + Math.max(-1, Math.min(1, panX)) * maxX, sy: imgH / 2 - side / 2 + Math.max(-1, Math.min(1, panY)) * maxY, side };
  }

  /* Generated fallback cover (deterministic SVG data URL built from metadata). */
  function generatedArt(seedText, title, artist) {
    const h = hashStr(seedText || title || ''), h1 = h % 360, h2 = (h1 + 40 + (h >> 8) % 60) % 360, shape = (h >> 4) % 4;
    const initials = (String(title || artist || '♪').trim().match(/[\p{L}\p{N}]/gu) || ['♪']).slice(0, 2).join('').toUpperCase();
    const deco = [
      '<circle cx="300" cy="90" r="190" fill="hsl(' + h2 + ' 70% 70% / .35)"/><circle cx="60" cy="330" r="150" fill="hsl(' + h1 + ' 60% 20% / .35)"/>',
      '<path d="M0 260 Q100 180 200 260 T400 240 V400 H0Z" fill="hsl(' + h2 + ' 70% 65% / .4)"/><path d="M0 310 Q100 240 200 310 T400 290 V400 H0Z" fill="hsl(' + h1 + ' 55% 18% / .45)"/>',
      '<g fill="none" stroke="hsl(' + h2 + ' 80% 80% / .35)" stroke-width="3"><circle cx="200" cy="200" r="60"/><circle cx="200" cy="200" r="100"/><circle cx="200" cy="200" r="140"/><circle cx="200" cy="200" r="180"/></g>',
      '<rect x="-40" y="120" width="480" height="70" transform="rotate(-18 200 200)" fill="hsl(' + h2 + ' 75% 70% / .32)"/><rect x="-40" y="230" width="480" height="40" transform="rotate(-18 200 200)" fill="hsl(' + h1 + ' 60% 15% / .4)"/>'
    ][shape];
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(' + h1 + ' 62% 52%)"/><stop offset="1" stop-color="hsl(' + h2 + ' 58% 24%)"/></linearGradient></defs><rect width="400" height="400" fill="url(#g)"/>' + deco + '<text x="200" y="236" text-anchor="middle" font-family="Georgia,serif" font-size="150" font-weight="700" fill="#fff" fill-opacity=".92">' + esc(initials) + '</text></svg>';
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }

  const api = {
    esc, fmtTime, fmtLong, norm, hashStr, titleFromFile, folderOf,
    FORMATS, detectFormat, hintFormat, playability, describePlaybackError,
    parseTags, parseID3, parseFLAC, parseMP4, parseOgg, tagSpan, sniffImage,
    migrateLegacy, COUNT_AFTER_SEC,
    startEntry, addListen, trimHistory, playCounts, lastPlayedMap, recentTrackIds, topArtists, topAlbums, timeByBucket, discoveredTracks, totalListening, suggest, isReal, counted,
    shuffleArr, makeQueue, setShuffle, advance, queueInsertNext, queueAppend, queueRemove, queueMove, queueClearUpcoming,
    MAX_PLAYLISTS, MAX_TRACKS_PER_PLAYLIST, newId, playlistDuration, sortPlaylists, duplicatePlaylist, reorder, normalizePlaylists,
    findDuplicates, bestArtworkMatch, artKeyForAlbum, sha1Hex, cropRect, generatedArt
  };
  root.MusicProCore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
