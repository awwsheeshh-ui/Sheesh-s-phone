/* MX Pro — pure logic (no DOM, no storage) so it can be unit tested in plain Node.
   Library grouping/sorting, time & size formatting, speed and aspect maths, equalizer presets,
   subtitle parsing, the settings schema, and the persisted-state normalizer. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MxProCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const STATE_VERSION = 1;
  const pad = n => (n < 10 ? '0' : '') + n;

  /* ---------- formatting (matches the reference strings) ---------- */
  /* Seek bar elapsed: "00:11"; badge/length: "00:13", "1:02:03". */
  function fmtClock(sec) {
    sec = Math.max(0, Math.floor(Number(sec) || 0));
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    return h ? h + ':' + pad(m) + ':' + pad(s) : pad(m) + ':' + pad(s);
  }
  /* Remaining time on the right of the seek bar: "-00:02". */
  const fmtRemain = (pos, dur) => '-' + fmtClock(Math.max(0, (Number(dur) || 0) - (Number(pos) || 0)));
  function fmtSize(bytes) {
    bytes = Number(bytes) || 0;
    const u = ['B', 'KB', 'MB', 'GB']; let i = 0, v = bytes;
    while (v >= 1000 && i < u.length - 1) { v /= 1000; i++; }
    return (i === 0 ? v : v.toFixed(i === 1 ? 0 : 1)) + ' ' + u[i];
  }
  /* Information page: "3.9 MB (3,877,759 bytes)". */
  const fmtSizeLong = bytes => fmtSize(bytes) + ' (' + String(Math.round(bytes || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ',') + ' bytes)';
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  function fmtDate(ts) {
    const d = new Date(ts); let h = d.getHours(); const ap = h >= 12 ? 'pm' : 'am'; h = h % 12 || 12;
    return d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear() + ' at ' + h + ':' + pad(d.getMinutes()) + ' ' + ap;
  }
  const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
  const fmtSpeed = v => (Math.round(v * 100) / 100).toFixed(2) + 'x';
  const fmtSpeedShort = v => (Math.round(v * 100) / 100).toFixed(Math.abs(v * 10 - Math.round(v * 10)) > 1e-9 ? 2 : 1) + 'x';

  /* ---------- library ---------- */
  const FOLDER_ICONS = [[/camera/i, 'camera'], [/movies?|films?/i, 'movies'], [/whatsapp/i, 'whatsapp'], [/telegram/i, 'plain'], [/screen|record/i, 'plain']];
  const folderIcon = name => { for (const [re, i] of FOLDER_ICONS) if (re.test(name)) return i; return 'plain'; };
  const isNew = (item, days, now) => !!days && (now == null ? Date.now() : now) - (item.mtime || item.added || 0) < days * 86400000;
  function groupFolders(items, o) {
    o = o || {}; const map = new Map();
    items.forEach(it => { if (it.deleted) return; const k = it.folder || 'Imported'; if (!map.has(k)) map.set(k, []); map.get(k).push(it); });
    return Array.from(map, ([name, list]) => ({ name, count: list.length, newCount: list.filter(i => isNew(i, o.newDays, o.now)).length, icon: folderIcon(name), items: list, latest: Math.max(...list.map(i => i.added || 0)) }));
  }
  const SORT_KEYS = ['title', 'date', 'played', 'status', 'length', 'size', 'resolution', 'path', 'framerate', 'type'];
  function sortItems(items, key, dir, hist) {
    hist = hist || {}; const m = dir === 'asc' ? 1 : -1;
    const val = {
      title: i => String(i.name || '').toLowerCase(), date: i => i.mtime || i.added || 0, played: i => (hist[i.id] && hist[i.id].last) || 0,
      status: i => { const h = hist[i.id]; return !h ? 0 : h.done ? 2 : 1; }, length: i => i.duration || 0, size: i => i.size || 0,
      resolution: i => (i.w || 0) * (i.h || 0), path: i => ((i.folder || '') + '/' + (i.name || '')).toLowerCase(), framerate: i => i.fps || 0,
      type: i => (String(i.name || '').split('.').pop() || '').toLowerCase()
    }[SORT_KEYS.indexOf(key) >= 0 ? key : 'title'];
    return items.slice().sort((a, b) => { const x = val(a), y = val(b); const c = typeof x === 'string' ? x.localeCompare(y, undefined, { numeric: true }) : x - y; return (c || String(a.name).localeCompare(String(b.name), undefined, { numeric: true })) * m; });
  }
  const sortFolders = (folders, key, dir) => {
    const m = dir === 'asc' ? 1 : -1;
    return folders.slice().sort((a, b) => ((key === 'date' ? a.latest - b.latest : key === 'size' ? a.items.reduce((s, i) => s + (i.size || 0), 0) - b.items.reduce((s, i) => s + (i.size || 0), 0) : key === 'length' ? a.count - b.count : a.name.localeCompare(b.name, undefined, { numeric: true }))) * m);
  };
  const search = (items, q) => { q = String(q || '').trim().toLowerCase(); return q ? items.filter(i => !i.deleted && (i.name + ' ' + i.folder).toLowerCase().includes(q)) : []; };

  /* ---------- resume / queue ---------- */
  const resumeAt = (h, dur) => (h && h.pos > 3 && (!dur || h.pos < dur - 1) && !h.done) ? h.pos : 0;
  function nextIndex(n, i, o) {
    o = o || {};
    if (n <= 0) return -1;
    if (o.loop === 'one') return i;
    if (o.shuffle && n > 1) { let j = i, tries = 0; while (j === i && tries++ < 12) j = Math.floor((o.rand ? o.rand() : Math.random()) * n) % n; return j === i ? (i + 1) % n : j; }
    if (i + 1 < n) return i + 1;
    return o.loop === 'all' ? 0 : -1;
  }
  const prevIndex = (n, i) => (i > 0 ? i - 1 : 0);

  /* ---------- speed ---------- */
  const SPEED_MIN = 0.25, SPEED_MAX = 4;
  const clampSpeed = v => Math.min(SPEED_MAX, Math.max(SPEED_MIN, Math.round(Number(v) * 100) / 100 || 1));
  const speedFromFrac = f => clampSpeed(Math.round((SPEED_MIN + Math.max(0, Math.min(1, f)) * (SPEED_MAX - SPEED_MIN)) / 0.05) * 0.05);
  const fracFromSpeed = v => (clampSpeed(v) - SPEED_MIN) / (SPEED_MAX - SPEED_MIN);
  const SPEED_TICKS = [0.5, 1, 1.5, 2, 2.5, 3];

  /* ---------- aspect / zoom ---------- */
  const ASPECTS = [{ id: 'fit', label: 'FIT TO SCREEN' }, { id: 'stretch', label: 'STRETCH' }, { id: 'crop', label: 'CROP' }, { id: 'original', label: '100%' }];
  /* Size of the video box inside a cw×ch container. "Fit" in the reference means the picture is shown as large as the screen allows. */
  function videoBox(mode, vw, vh, cw, ch) {
    vw = vw || 16; vh = vh || 9; const ar = vw / vh, car = cw / ch;
    if (mode === 'stretch') return { w: cw, h: ch };
    if (mode === 'original') return { w: Math.min(vw, cw * 4), h: Math.min(vh, ch * 4) };
    if (mode === 'crop') return ar > car ? { w: ch * ar, h: ch } : { w: cw, h: cw / ar };
    if (mode === 'native') return ar > car ? { w: cw, h: cw / ar } : { w: ch * ar, h: ch };
    return ar > car ? { w: cw, h: cw / ar } : { w: ch * ar, h: ch }; /* fit */
  }
  /* The reference's default mode shows a portrait clip small and centred ("Fit" button). */
  const nextAspect = id => ASPECTS[(ASPECTS.findIndex(a => a.id === id) + 1) % ASPECTS.length].id;

  /* ---------- equalizer ---------- */
  const EQ_BANDS = [60, 230, 910, 3600, 14000];
  const EQ_PRESETS = [
    ['Dance', [6, 4, 1, 3, 5]], ['Flat', [0, 0, 0, 0, 0]], ['Folk', [2, 0, 0, 2, -1]], ['Heavy Metal', [4, 1, 9, 3, 0]], ['Hip Hop', [5, 3, 0, 1, 3]],
    ['Jazz', [4, 2, -2, 2, 5]], ['Pop', [-1, 2, 5, 1, -2]], ['Rock', [5, 3, -1, 3, 5]], ['Classical', [5, 3, -2, 4, 4]], ['Bass', [7, 5, 0, 0, 0]], ['Treble', [0, 0, 0, 4, 7]]
  ];
  const REVERBS = ['None', 'Small room', 'Medium room', 'Large room', 'Hall', 'Plate'];
  const presetGains = name => { const p = EQ_PRESETS.find(x => x[0] === name); return p ? p[1].slice() : [0, 0, 0, 0, 0]; };
  const matchPreset = gains => { const p = EQ_PRESETS.find(x => x[1].every((g, i) => g === gains[i])); return p ? p[0] : ''; };
  const STEREO = [{ id: 'stereo', label: 'Stereo' }, { id: 'mono', label: 'Mono' }, { id: 'reverse', label: 'Reverse stereo' }, { id: 'auto', label: 'Auto reverse stereo' }];
  const SLEEP_OPTIONS = [{ id: 0, label: 'Off' }, { id: 5, label: '5 minutes' }, { id: 10, label: '10 minutes' }, { id: 15, label: '15 minutes' }, { id: 30, label: '30 minutes' }, { id: 45, label: '45 minutes' }, { id: 60, label: '1 hour' }, { id: -1, label: 'End of video' }];

  /* ---------- subtitles ---------- */
  const tsToSec = s => { const m = /(?:(\d+):)?(\d+):(\d+)[,.](\d{1,3})/.exec(s.trim()); return m ? (+(m[1] || 0)) * 3600 + (+m[2]) * 60 + (+m[3]) + (+(m[4] + '00').slice(0, 3)) / 1000 : 0; };
  function cleanCueText(t) { return String(t).replace(/\{\\[^}]*\}/g, '').replace(/\\N/g, '\n').replace(/<(?!\/?(i|b|u)\b)[^>]*>/gi, '').trim(); }
  function parseSubtitles(text) {
    text = String(text || '').replace(/^\uFEFF/, '').replace(/\r/g, ''); const cues = [];
    if (/^\[Script Info\]|^\[V4/mi.test(text)) { /* ASS/SSA, plain dialogue lines only */
      let fmt = null; text.split('\n').forEach(l => { if (/^Format:/i.test(l) && !fmt && /Start/i.test(l)) fmt = l.slice(7).split(',').map(s => s.trim().toLowerCase()); if (/^Dialogue:/i.test(l) && fmt) { const parts = l.slice(9).split(','); const si = fmt.indexOf('start'), ei = fmt.indexOf('end'), ti = fmt.indexOf('text'); const t = parts.slice(ti).join(','); cues.push({ s: tsToSec(parts[si].replace('.', ',')), e: tsToSec(parts[ei].replace('.', ',')), t: cleanCueText(t) }); } }); return cues.sort((a, b) => a.s - b.s);
    }
    text.split(/\n{2,}/).forEach(block => {
      const lines = block.split('\n').filter(l => l.length); const i = lines.findIndex(l => l.includes('-->')); if (i < 0) return;
      const [a, b] = lines[i].split('-->'); const body = cleanCueText(lines.slice(i + 1).join('\n')); if (body) cues.push({ s: tsToSec(a), e: tsToSec(b.trim().split(/\s/)[0]), t: body });
    });
    return cues.sort((a, b) => a.s - b.s);
  }
  function cueAt(cues, t) { let lo = 0, hi = cues.length - 1, best = -1; while (lo <= hi) { const mid = (lo + hi) >> 1; if (cues[mid].s <= t) { best = mid; lo = mid + 1; } else hi = mid - 1; } for (let i = best; i >= 0 && i > best - 4; i--) if (t < cues[i].e && t >= cues[i].s) return cues[i]; return null; }

  /* ---------- settings schema ---------- */
  const C = (id, title, sub, def) => ({ id, type: 'check', title, sub, def: !!def });
  const A = (id, title, sub, extra) => Object.assign({ id, type: 'action', title, sub }, extra || {});
  const H = t => ({ type: 'head', title: t });
  const SETTINGS_PAGES = {
    list: { title: 'List', icon: 'list', items: [
      C('selectThumb', 'Select thumbnail', 'Switch to selection mode by touching the thumbnail or icon.', false),
      C('floatButton', 'Floating button', 'Place a floating button on the bottom right corner of the screen to start last played media.', true),
      C('localHistory', 'Show local playback history', 'Display recent local playback history on the home page.', true),
      A('newPeriod', 'Period tagged as "NEW"', '"NEW" tag will be displayed if the file was modified within this period.', { kind: 'select', options: [{ v: 0, l: 'Off' }, { v: 1, l: '1 day' }, { v: 3, l: '3 days' }, { v: 7, l: '7 days' }, { v: 14, l: '14 days' }, { v: 30, l: '30 days' }], def: 7 }),
      H('Scan'),
      A('scanFolders', 'Folders', 'Select folders to be included in the media library.', { kind: 'folders' }),
      A('scanExt', 'File extensions', 'Select file extensions for folder scanning. It is possible to configure decoders per extension types.', { kind: 'text', def: 'mp4, mkv, webm, mov, avi, 3gp, m4v, ogv, mp3, m4a, aac, wav, ogg, flac, opus' }),
      C('nomedia', 'Recognize .nomedia', 'Exclude any media file from a video list if .nomedia file is present within the same folder.', true)
    ] },
    player: { title: 'Player', icon: 'player', items: [
      H('Interface'),
      A('ifStyle', 'Style', '', { kind: 'display', tab: 'style' }), A('ifScreen', 'Screen', 'Screen settings: Orientation, Full Screen, Brightness, etc.', { kind: 'display', tab: 'screen' }),
      A('ifControls', 'Controls', 'Input controls: Touch actions, gestures, lock mode, etc.', { kind: 'display', tab: 'controls' }), A('ifNav', 'Navigation', 'Navigation settings: seeking settings, forward/backward buttons, etc.', { kind: 'display', tab: 'nav' }),
      C('doubleBack', 'Double-tap the back button', 'Press the back button twice to close playback screen.', false),
      C('quickZoom', 'Quick zoom', 'Skip zoom steps between 100% and \'fit to screen\' (150%, 200%, etc.).', true),
      H('Playback'),
      A('resume', 'Resume', 'Select whether to resume from the point where you stopped.', { kind: 'select', options: [{ v: 'ask', l: 'Ask every time' }, { v: 'yes', l: 'Resume' }, { v: 'no', l: 'Start over' }], def: 'ask' }),
      C('resumeFirst', 'Resume only the first file', 'Apply resume setting only on the first file. Next files will start from the beginning.', false),
      A('defaultSpeed', 'Default playback speed', '', { kind: 'select', options: [0.5, 0.75, 1, 1.25, 1.5, 2].map(v => ({ v, l: v.toFixed(2) + 'x' })), def: 1 }),
      C('rememberSel', 'Remember selections', 'Remember selections for each files such as choice of audio track, subtitle track, decoder...', true),
      C('backToList', 'Back to list', 'Return to the list after playback is completed.', false),
      C('previewSeek', 'Preview while seeking', 'Display preview image while changing playback position.', true),
      C('fastSeek', 'Fast seeking', 'Seek to nearest key-frame position instead of exact position. This setting applies to HW+ decoder and SW decoder.', true),
      C('playAlone', 'Play alone', 'Stop other players while playing back videos or audios. It also makes MX Player stop if other players begin to play or you make a phone call.', true),
      C('mediaButtons', 'Media buttons', 'Respond to media control buttons from headset, Bluetooth, etc.', true),
      C('dblPressNext', 'Double/Triple Press \u2192 Next/Prev', 'Treat Double/Triple press events as Next/Prev', true),
      C('nextFF', 'Next/Prev \u2192 FF/Rew', 'Treat Next/Prev media buttons as FF/Rew button.', false),
      C('togglePlay', 'Toggle playback with play button', 'Toggle playback in response to \'play\' media button. This option is useful only for devices having trouble with the play button.', false),
      C('smartPrev', 'Smart Previous Button', 'If you select \'previous\' button, it will resume again from the beginning or open the previous file depending upon the previous file position.', true),
      C('suppressErr', 'Suppress error message', 'Skip to next video without displaying error message if video loading fails.', false),
      C('customPip', 'Use custom Picture-in-Picture popup', 'Use custom Picture-in-Picture resizable popup.', true),
      H('Background Play'),
      A('bgMode', 'Background/PiP mode', 'Allows you to control the player behavior when switching to another app.', { kind: 'select', options: [{ v: 'off', l: 'Off' }, { v: 'bg', l: 'Background play' }, { v: 'pip', l: 'Picture-in-Picture' }], def: 'pip' }),
      { id: 'bgAudio', type: 'check', title: 'Background play (audio)', sub: 'Use Background play for audio playback.', def: true, disabled: true },
      C('albumArt', 'Album art', 'Display cover art on the lock screen.', true), C('smoothSwitch', 'Smooth switch', 'Fade in and out audio when switching to and return back from background play.', false),
      H('Miscellaneous'),
      A('resizeDelay', 'Video resizing delay', 'Set delay time for resizing videos on hardware decoders. Set higher value if screen flickers severely or freezes while resizing.', { kind: 'select', options: [0, 100, 250, 500].map(v => ({ v, l: v + ' ms' })), def: 0 }),
      C('limitResize', 'Limit Video Resizing', 'Do not increase video size if it exceeds its display size. (HW decoder only)', false),
      C('btnBacklight', 'Turn off button backlight', 'Turn off main buttons\' back-light during playback. (If back-light keeps turning on in spite of this option, uncheck this option and reboot device if necessary)', true),
      C('loadingCircle', 'Loading circle animation', '', true), C('softNav', 'Software navigation buttons', 'This device has software navigation buttons. (back, home, menu, etc.) Check this option if buttons are not hidden automatically.', true),
      C('android4', 'Android 4.0 compatible mode', 'Use this mode if you have problem with screen layout.', false)
    ] },
    decoder: { title: 'Decoder', icon: 'decoder', items: [
      H('Hardware decoder'),
      C('hwPlusLocal', 'HW+ decoder (local)', 'Set HW+ decoder as the default hardware decoder for local files.', false),
      C('tryHw', 'Try HW decoder', 'Try HW decoder if HW+ decoder fails.', true), C('tryHwPlus', 'Try HW+ decoder', 'Try HW+ decoder if HW decoder fails.', true),
      A('hwpVideo', 'HW+ video codecs', 'Select video codecs to be used with HW+ decoder.', { kind: 'info' }), A('hwpAudio', 'HW+ audio codecs', 'Select audio codecs to be used with HW+ decoder.', { kind: 'info' }),
      C('hwpAudioSw', 'HW+ audio on SW video', 'Use HW+ audio decoder if SW audio decoder fails in SW decoding mode.', true),
      C('correctAspect', 'Correct aspect ratio', 'Correct aspect ratio of HW decoded videos. Use this option if HW decoder ignores aspect ratio.', true),
      A('calibrate', 'Calibrate playback position', 'Enter seconds to adjust playback position of HW decoder. This is useful when playback position is displayed incorrectly.', { kind: 'number', def: 0 }),
      C('hwAudioSel', 'HW audio track selectable', 'Turn it off only if HW decoder crashes immediately after changing audio track or playing videos using an unsupported audio codec. If this option is turned off, custom audio codecs will not be used automatically with HW decoder.', true),
      H('Software decoder'),
      C('swLocal', 'SW decoder (local)', 'Use SW decoder for local files stored on the device.', false), C('swAudio', 'SW audio', 'Use SW audio decoder instead of HW audio decoder.', false), C('swAudioLocal', 'SW audio (local)', 'Use SW audio decoder for playing for local files stored on the device.', false),
      A('cpuLimit', 'CPU Core Limit', 'Specify the maximum number of CPU cores to be used for SW decoding.', { kind: 'select', options: [{ v: 0, l: 'Auto' }, { v: 1, l: '1' }, { v: 2, l: '2' }, { v: 4, l: '4' }, { v: 8, l: '8' }], def: 0 }),
      A('colorFormat', 'Color format', 'YUV is experimental and does not work on all devices.', { kind: 'select', options: [{ v: 'rgb', l: 'RGB' }, { v: 'yuv', l: 'YUV' }], def: 'rgb' }),
      C('speedTricks', 'Use speedup tricks', '', false),
      H('General'),
      C('deinterlace', 'Deinterlace', 'Deinterlace by default. Currently deinterlacing works only with SW decoder.', false),
      A('customCodec', 'Custom codec', 'Use ARMv8 NEON type custom codec.', { kind: 'info' })
    ] },
    audio: { title: 'Audio', icon: 'audio', items: [
      C('audioPlayer', 'Audio player', 'Use as audio player.', false),
      A('audioOutput', 'Audio output', 'Change the method that MX uses to output audio.', { kind: 'select', options: [{ v: 'auto', l: 'Auto' }, { v: 'opensl', l: 'OpenSL ES' }, { v: 'audiotrack', l: 'AudioTrack' }], def: 'auto' }),
      C('volBoost', 'Volume boost', 'Audio volume can be boosted up to 200% if you use HW+ or SW decoder.', true), C('sysVolume', 'System volume', 'Synchronize sound volume with the system media volume.', true),
      C('sysVolumePanel', 'System volume panel', 'Show system volume panel while changing volume with the headset plugged in.', true), C('pauseHeadset', 'Pause on headset disconnected', 'Pause playback when wired/Bluetooth headset disconnected from the device.', true),
      C('fadeStart', 'Fade on start', '', true), C('fadeSeek', 'Fade on seek', '', true),
      A('prefAudioLang', 'Preferred audio language', 'Language of the audio track you want to use. It may not be used with HW decoder.', { kind: 'text', def: '' }),
      A('audioDelay', 'Audio delay', 'Set audio delay time for audio synchronization. It may not be used with HW decoder.', { kind: 'number', def: 0 }),
      A('btAudioDelay', 'Bluetooth audio delay', 'Set Bluetooth audio delay time for audio synchronization. It may not be used with HW decoder.', { kind: 'number', def: 0 }),
      C('passthrough', 'Prefer audio passthrough mode', 'Whenever possible, prefer audio passthrough mode over internal decoders. It allows you to pass the source\'s audio signal to an external receiver directly. It may not be used with HW decoder.', true),
      C('audioEq', 'Audio equalizer', '', true)
    ] },
    subtitle: { title: 'Subtitle', icon: 'subtitle', items: [
      A('prefSubLang', 'Preferred subtitle language', 'Language of the subtitle track you want to use. It may not be used with HW decoder.', { kind: 'text', def: '' }),
      A('subSync', 'Default sync', 'Set default time adjustment for subtitle track synchronization.', { kind: 'number', def: 0 }), A('subSyncHw', 'Sync for HW decoder', 'Adjust subtitle track synchronization for HW decoder.', { kind: 'number', def: 0 }),
      H('Appearance'),
      A('subText', 'Text', 'Subtitle text settings: font, size, color, border, etc.', { kind: 'subcustom' }), A('subLayout', 'Layout', 'Subtitle layout settings: alignment, padding, background color.', { kind: 'subcustom' }),
      A('fontFolder', 'Font Folder', '/storage/emulated/0', { kind: 'info' }),
      H('Text processing'),
      C('italicEffect', 'Italic effect', 'Sentences that start with "/" (forward slash) will be displayed in italics.', false), C('forceLtr', 'Force LTR direction', 'Force LTR (Left to Right) direction for RTL (Right to Left) subtitles.', true)
    ] },
    general: { title: 'General', icon: 'general', items: [
      A('appLang', 'App Language', 'System default', { kind: 'lang' }),
      C('quitButton', 'Quit Button', 'Display Quit button on the Me page (mobile devices) / menu (TV mode). This will terminate the app completely unlike \'back\' or \'home\' button.', false),
      H('Edit'),
      C('allowEdit', 'Allow editing', 'Enable edit menu which allows you to delete or rename files and folders.', true), C('delSubs', 'Delete subtitle files together', '', true),
      H('User data'),
      A('clearHistory', 'Clear history', 'Clear all user activity records, including playback and search history.', { kind: 'clearHistory' }),
      A('clearThumbs', 'Clear thumbnail cache', 'Clear thumbnails cached on the sdcard. Thumbnails will be generated again when media list is opened.', { kind: 'clearThumbs' }),
      C('cacheThumb', 'Cache thumbnail', '', true),
      A('clearFonts', 'Clear font cache', 'Clear font cache for SubStation Alpha subtitle in case of corruption.', { kind: 'clearFonts' }),
      A('resetSettings', 'Reset settings', 'Reset all settings to their default condition.', { kind: 'reset' }),
      A('exportSettings', 'Export', 'Export settings and activity records to a file.', { kind: 'export' }), A('importSettings', 'Import', 'Import settings and activity records from a file.', { kind: 'import' })
    ] },
    development: { title: 'Development', icon: 'development', items: [
      C('debugInfo', 'Show debug info', 'Show decoder, codec and buffer details in the Information page.', false),
      C('verboseLog', 'Verbose logging', 'Keep a detailed log of player events on this device.', false),
      A('viewLog', 'View log', 'Show the most recent player events.', { kind: 'log' })
    ] }
  };
  const PAGE_ORDER = ['list', 'player', 'decoder', 'audio', 'subtitle', 'general', 'development'];
  const LANGS = ['System default', 'English', 'Hindi', 'Spanish', 'French', 'German', 'Portuguese', 'Arabic', 'Russian', 'Indonesian', 'Turkish', 'Japanese', 'Korean', 'Chinese (Simplified)'];

  /* Display settings (Style / Screen / Controls / Navigation tabs of the player sheet). */
  const GESTURES = [['seek', 'Seek position', true], ['zoomPan', 'Zoom and Pan', false], ['videoZoom', 'Video zoom', true], ['videoPan', 'Video pan', false], ['volume', 'Volume', true], ['brightness', 'Brightness', true],
    ['dtPlay', 'Play/Pause (Double tap)', true], ['dtZoom', 'Video zoom (Double tap)', false], ['dtFF', 'FF/RW (Double tap)', true], ['speedFF', 'Speed FF (Long press)', true], ['pbSpeed', 'Playback Speed', false], ['subScroll', 'Subtitle scroll', true], ['subUpDown', 'Subtitle up/down', true], ['subZoom', 'Subtitle zoom', true]];
  const SHORTCUTS = [['rotation', 'Screen Rotation'], ['pbSpeedBtn', 'Playback Speed'], ['bgPlay', 'Background Play'], ['loop', 'Loop'], ['mute', 'Mute'], ['shuffle', 'Shuffle'], ['equalizer', 'Equalizer'], ['sleep', 'Sleep Timer'], ['abRepeat', 'A - B Repeat'], ['night', 'Night Mode'], ['customise', 'Customise Items'], ['screenshot', 'Screenshot'], ['mirror', 'Mirror Mode'], ['vflip', 'Vertical Flip']];

  const DEFAULT_SUB = { align: 'center', bottom: 23, bg: false, bgColor: '#00000080', fit: true, font: 'Default', size: 21, scale: 100, color: '#ffffff', bold: true, bgColorT: false, shadow: true, fade: true, stroke: true };
  const DEFAULT_DISPLAY = {
    preset: 'Default', progress: 'Material', progressBelow: false, orientation: 'video', fullscreen: 'auto', softButtons: 'auto', brightnessOn: false, brightness: 57, elapsed: false, clock: false, cornerOffset: 0, cornerOn: false,
    rotationBtn: true, titleClock: false, remaining: true, keepOn: false, pauseObstructed: false, showAtStart: false, touchAction: 'toggle', lockMode: 'lock', autoHide: 2,
    gestures: Object.fromEntries(GESTURES.map(g => [g[0], g[2]])), shortcuts: Object.fromEntries(SHORTCUTS.map(s => [s[0], true])), showWhenLocked: false, seekStep: 10, ffStyle: 'seek'
  };
  function defaultSettings() {
    const s = { sub: Object.assign({}, DEFAULT_SUB), display: JSON.parse(JSON.stringify(DEFAULT_DISPLAY)), decoder: 'hw', theme: 'dark', lang: 'System default', viewMode: 'all', layout: 'grid', sort: 'title', dir: 'asc', fields: { thumb: true, length: true, ext: false, played: false, res: false, fps: false, path: false, size: false, date: false }, advanced: {}, folders: ['*'], scanExt: '' };
    PAGE_ORDER.forEach(p => SETTINGS_PAGES[p].items.forEach(i => { if (i.type === 'check') s[i.id] = i.def; else if (i.def !== undefined) s[i.id] = i.def; }));
    return s;
  }
  function mergeDeep(base, extra) {
    if (!extra || typeof extra !== 'object') return base;
    Object.keys(base).forEach(k => {
      if (base[k] && typeof base[k] === 'object' && !Array.isArray(base[k])) base[k] = mergeDeep(base[k], extra[k]);
      else if (extra[k] !== undefined && typeof extra[k] === typeof base[k]) base[k] = extra[k];
    });
    return base;
  }
  function normalizeState(raw) {
    raw = raw && typeof raw === 'object' ? raw : {};
    const out = { v: STATE_VERSION, settings: mergeDeep(defaultSettings(), raw.settings), history: {}, playlists: [], favourites: [], bookmarks: {}, recents: [], privacy: { pin: null, ids: [] }, eq: { on: true, preset: 'Flat', gains: [0, 0, 0, 0, 0], reverb: 'None', bass: 0 }, prefs: {} };
    if (raw.history && typeof raw.history === 'object') Object.keys(raw.history).slice(0, 5000).forEach(id => { const h = raw.history[id]; if (h && typeof h === 'object') out.history[id] = { pos: Math.max(0, Number(h.pos) || 0), last: Number(h.last) || 0, done: !!h.done, dur: Number(h.dur) || 0, subDelay: Number(h.subDelay) || 0, audioTrack: Number(h.audioTrack) || 0, speed: h.speed ? clampSpeed(h.speed) : 0 }; });
    if (Array.isArray(raw.playlists)) out.playlists = raw.playlists.filter(p => p && typeof p.id === 'string' && typeof p.name === 'string').slice(0, 200).map(p => ({ id: p.id, name: p.name.slice(0, 60), ids: Array.isArray(p.ids) ? p.ids.filter(x => typeof x === 'string').slice(0, 2000) : [] }));
    if (Array.isArray(raw.favourites)) out.favourites = raw.favourites.filter(x => typeof x === 'string').slice(0, 5000);
    if (raw.bookmarks && typeof raw.bookmarks === 'object') Object.keys(raw.bookmarks).slice(0, 2000).forEach(id => { if (Array.isArray(raw.bookmarks[id])) out.bookmarks[id] = raw.bookmarks[id].map(Number).filter(n => n >= 0).slice(0, 200); });
    if (Array.isArray(raw.recents)) out.recents = raw.recents.filter(x => typeof x === 'string').slice(0, 60);
    if (raw.privacy && typeof raw.privacy === 'object') { const p = raw.privacy; out.privacy = { pin: p.pin && typeof p.pin.salt === 'string' && typeof p.pin.hash === 'string' ? { salt: p.pin.salt, hash: p.pin.hash, iter: Number(p.pin.iter) || 100000 } : null, ids: Array.isArray(p.ids) ? p.ids.filter(x => typeof x === 'string') : [] }; }
    if (raw.eq && typeof raw.eq === 'object') { const e = raw.eq; out.eq = { on: e.on !== false, preset: typeof e.preset === 'string' ? e.preset : 'Flat', gains: Array.isArray(e.gains) && e.gains.length === 5 ? e.gains.map(g => Math.max(-12, Math.min(12, Number(g) || 0))) : [0, 0, 0, 0, 0], reverb: REVERBS.includes(e.reverb) ? e.reverb : 'None', bass: Math.max(0, Math.min(100, Number(e.bass) || 0)) }; }
    if (raw.prefs && typeof raw.prefs === 'object') out.prefs = raw.prefs;
    return out;
  }

  /* ---------- A-B repeat ---------- */
  function abStep(ab, t) {
    if (!ab || ab.a == null) return { a: t, b: null };
    if (ab.b == null) return t > ab.a + 0.3 ? { a: ab.a, b: t } : { a: t, b: null };
    return null; /* third tap clears */
  }
  const abWrap = (ab, t) => (ab && ab.a != null && ab.b != null && t >= ab.b ? ab.a : null);

  /* ---------- misc ---------- */
  const ext = name => (String(name || '').split('.').pop() || '').toLowerCase();
  const AUDIO_EXT = ['mp3', 'm4a', 'aac', 'wav', 'ogg', 'flac', 'opus', 'wma'];
  const kindOf = (name, type) => (/^audio\//.test(type || '') || AUDIO_EXT.indexOf(ext(name)) >= 0) ? 'audio' : 'video';
  const stripExt = name => String(name || '').replace(/\.[a-z0-9]{2,4}$/i, '');
  const uid = p => (p || 'x') + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  function folderOf(file) {
    const rel = file.webkitRelativePath || ''; if (!rel) return 'Imported';
    const parts = rel.split('/'); return parts.length >= 2 ? parts[parts.length - 2] : 'Imported';
  }

  return {
    STATE_VERSION, fmtClock, fmtRemain, fmtSize, fmtSizeLong, fmtDate, plural, fmtSpeed, fmtSpeedShort,
    folderIcon, isNew, groupFolders, SORT_KEYS, sortItems, sortFolders, search, resumeAt, nextIndex, prevIndex,
    SPEED_MIN, SPEED_MAX, SPEED_TICKS, clampSpeed, speedFromFrac, fracFromSpeed, ASPECTS, videoBox, nextAspect,
    EQ_BANDS, EQ_PRESETS, REVERBS, presetGains, matchPreset, STEREO, SLEEP_OPTIONS, tsToSec, parseSubtitles, cueAt,
    SETTINGS_PAGES, PAGE_ORDER, LANGS, GESTURES, SHORTCUTS, DEFAULT_SUB, DEFAULT_DISPLAY, defaultSettings, mergeDeep, normalizeState,
    abStep, abWrap, ext, kindOf, stripExt, uid, folderOf, AUDIO_EXT
  };
});

/* MX Pro — the player. Gestures, controls, speed, aspect modes, audio engine (EQ / stereo / boost / reverb),
   subtitles, panels (More grid, Equalizer, Audio, Subtitles, Queue, Information, Display), resume, lock, A-B repeat. */
(() => {
  'use strict';
  const M = window.MxProCore;
  if (!M || window.MxProPlayer) return;
  const doc0 = document;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const PI = {
    back: '<path d="M19 12H5M12 19l-7-7 7-7"/>', more: '<circle cx="12" cy="5" r="1.6" fill="currentColor"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><circle cx="12" cy="19" r="1.6" fill="currentColor"/>',
    shot: '<path d="M4 8V6.500A2.500 2.500 0 0 1 6.500 4H8M16 4h1.500A2.500 2.500 0 0 1 20 6.500V8M20 16v1.500a2.500 2.500 0 0 1-2.500 2.500H16M8 20H6.500A2.500 2.500 0 0 1 4 17.500V16"/><circle cx="12" cy="12" r="3.200"/>', head: '<path d="M4 15v-3a8 8 0 0 1 16 0v3"/><rect x="3.500" y="14" width="4" height="6.500" rx="1.500"/><rect x="16.500" y="14" width="4" height="6.500" rx="1.500"/>',
    rot: '<rect x="6.500" y="6.500" width="11" height="11" rx="1.800" transform="rotate(45 12 12)"/><path d="M4.500 10a8 8 0 0 1 4-5M19.500 14a8 8 0 0 1-4 5"/>', eq: '<path d="M5 20V12M5 8V4M12 20v-3M12 13V4M19 20V9M19 5V4"/><circle cx="5" cy="10" r="2" fill="currentColor"/><circle cx="12" cy="15" r="2" fill="currentColor"/><circle cx="19" cy="7" r="2" fill="currentColor"/>', next: '<path d="M8 5l9 7-9 7z" class="mx-fill"/>',
    night: '<path d="M20 14.500A8.500 8.500 0 0 1 9.500 4 8.500 8.500 0 1 0 20 14.500z" class="mx-fill"/><path d="M15 3.500v3M13.500 5h3" stroke-width="1.400"/>', edit: '<path d="m4 20 1-4L16.500 4.500a2.100 2.100 0 0 1 3 3L8 19z"/><path d="m14.500 6.500 3 3"/>', shuffle: '<path d="M4 7h3.500c5 0 4 10 9 10H20M4 17h3.500c1.500 0 2.500-1 3.200-2.500M13.300 9.500C14 8 15 7 16.500 7H20M17.500 4.500 20 7l-2.500 2.500M17.500 14.500 20 17l-2.500 2.500"/>', loop: '<path d="M4 11V9a3 3 0 0 1 3-3h12M16 3l3 3-3 3M20 13v2a3 3 0 0 1-3 3H5M8 21l-3-3 3-3"/>',
    mute: '<path d="M4 10v4h3.500L12 18V6L7.500 10zM16 9.500l5 5M21 9.500l-5 5"/>', sound: '<path d="M4 10v4h3.500L12 18V6L7.500 10zM15.500 9a4 4 0 0 1 0 6M18 6.500a7.500 7.500 0 0 1 0 11"/>', timer: '<circle cx="12" cy="13.500" r="7"/><path d="M12 10v4l2.500 1.500M9.500 3h5M12 3v3.500"/>', ab: '<path d="M4 17.500 8 7l4 10.500M5.200 14h5.600M14 7v10.500h3a2.500 2.500 0 0 0 0-5h-3M14 12.500h3a2.200 2.200 0 0 0 0-4.500h-3"/>', mirror: '<path d="M12 3v18" stroke-dasharray="2 2.500"/><path d="M9 7 3.500 17H9zM15 7l5.500 10H15z"/>', vflip: '<path d="M3 12h18" stroke-dasharray="2 2.500"/><path d="M7 9 17 3.500V9zM7 15l10 5.500V15z"/>',
    prev: '<path d="M7 5v14M18 5v14L9 12z" class="mx-fill" stroke="none"/><rect x="5.500" y="5" width="2" height="14" class="mx-fill"/>', nextb: '<rect x="16.500" y="5" width="2" height="14" class="mx-fill"/><path d="M6 5l9 7-9 7z" class="mx-fill"/>', pause: '<rect x="6" y="5" width="4.200" height="14" rx="1" class="mx-fill"/><rect x="13.800" y="5" width="4.200" height="14" rx="1" class="mx-fill"/>', playb: '<path d="M7 4.500v15l13-7.500z" class="mx-fill"/>',
    lock: '<rect x="5" y="10.500" width="14" height="10" rx="2"/><path d="M8 10.500V8a4 4 0 0 1 8 0"/><circle cx="12" cy="15.500" r="1.200" fill="currentColor"/>', locked: '<path d="M7 10V8a5 5 0 0 1 10 0v2h1.500A1.500 1.500 0 0 1 20 11.500v8a1.500 1.500 0 0 1-1.500 1.500h-13A1.500 1.500 0 0 1 4 19.500v-8A1.500 1.500 0 0 1 5.500 10zM9.200 10h5.600V8a2.800 2.800 0 0 0-5.600 0z" class="mx-fill"/>',
    pip: '<rect x="3" y="5" width="18" height="14" rx="1.800"/><rect x="12" y="11.500" width="7" height="5.500" rx="1" class="mx-fill"/>', ar1: '<rect x="3.500" y="5" width="17" height="14" rx="1.500" fill="none"/><rect x="11" y="5" width="2" height="14" class="mx-fill" stroke="none"/><rect x="5" y="7" width="4.500" height="10" class="mx-fill" stroke="none"/><rect x="14.500" y="7" width="4.500" height="10" class="mx-fill" stroke="none"/>', ar2: '<rect x="3.500" y="5" width="17" height="14" rx="1.500"/><path d="M7 12h10M7 12l2.500-2.500M7 12l2.500 2.500M17 12l-2.500-2.500M17 12l-2.500 2.500"/>',
    audio: '<path d="M9 18V6l10-2v12"/><circle cx="6.500" cy="18" r="2.500"/><circle cx="16.500" cy="16" r="2.500"/>', sub: '<rect x="3.500" y="5.500" width="17" height="13" rx="2.500"/><path d="M6.500 12h2.500M11 12h6.500M6.500 15h5.500M14 15h3.500"/>', queue: '<path d="M4 7h16M4 12h10M4 17h6"/><path d="M15.500 14v6l5-3z" class="mx-fill"/>', aspect: '<rect x="3.500" y="6" width="17" height="12" rx="1.500"/><rect x="12" y="9" width="6" height="6" class="mx-fill"/>', display: '<rect x="4" y="4.500" width="16" height="6" rx="1.500"/><rect x="4" y="13.500" width="16" height="6" rx="1.500"/><path d="M8 7.500h8M8 16.500h8"/>', bookmark: '<path d="M7 4h10v16l-5-3.500L7 20z"/><path d="M9.500 4v9"/>',
    cut: '<rect x="3.500" y="4.500" width="17" height="15" rx="2"/><path d="M10 9v6l5-3z" class="mx-fill"/>', heart: '<path d="M12 20s-7.500-4.500-7.500-10A4.200 4.200 0 0 1 12 7.500 4.200 4.200 0 0 1 19.500 10c0 5.500-7.500 10-7.500 10z"/>', heartF: '<path d="M12 20s-7.500-4.500-7.500-10A4.200 4.200 0 0 1 12 7.500 4.200 4.200 0 0 1 19.500 10c0 5.500-7.500 10-7.500 10z" class="mx-fill"/>', addpl: '<path d="M4 7h11M4 12h11M4 17h6M17 13v7M13.500 16.500h7"/>', info: '<path d="M4 7h2M9 7h11M4 12h2M9 12h11M4 17h2M9 17h11"/>', share: '<circle cx="18" cy="5.500" r="2.500"/><circle cx="6" cy="12" r="2.500"/><circle cx="18" cy="18.500" r="2.500"/><path d="m8.300 10.800 7.400-4.100M8.300 13.200l7.400 4.100"/>', bulb: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.500 10.900c.6.5 1 1.200 1 2v.100h5v-.100c0-.8.400-1.500 1-2A6 6 0 0 0 12 3z"/>', chev: '<circle cx="12" cy="12" r="8.500"/><path d="m10.500 8 4 4-4 4"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2.500M12 18.500V21M3 12h2.500M18.500 12H21M5.600 5.600l1.800 1.800M16.600 16.600l1.800 1.800M5.600 18.400l1.800-1.800M16.600 7.400l1.800-1.800"/>', vol: '<path d="M4 10v4h3.500L12 18V6L7.500 10zM15.500 9a4 4 0 0 1 0 6"/>', reset: '<path d="M4 12a8 8 0 1 0 2.600-5.900L4 8.500"/><path d="M4 4v4.500h4.500"/>', x: '<path d="M18 6 6 18M6 6l12 12"/>', down: '<path d="m6 9 6 6 6-6"/>', ff: '<path d="M4 6v12l8-6zM12 6v12l8-6z" class="mx-fill"/>', settings: '<circle cx="12" cy="12" r="3"/><path d="M12 3v2.500M12 18.500V21M3 12h2.500M18.500 12H21M5.600 5.600l1.800 1.800M16.600 16.600l1.800 1.800M5.600 18.400l1.800-1.800M16.600 7.400l1.800-1.800"/>', dec: '<rect x="6" y="6" width="12" height="12" rx="1.500"/><rect x="9.500" y="9.500" width="5" height="5"/><path d="M9 3v3M15 3v3M9 18v3M15 18v3M3 9h3M3 15h3M18 9h3M18 15h3"/>', minus: '<path d="M5 12h14"/>', plus: '<path d="M12 5v14M5 12h14"/>', mic: '<path d="M4 10v4h3.500L12 18V6L7.500 10z"/>'
  };
  const pic = n => '<svg viewBox="0 0 24 24" aria-hidden="true">' + (PI[n] || '') + '</svg>';

  let C = null, R = null, v = null, list = [], idx = 0, cur = null;
  let ac = null, nodes = null, cues = [], subName = '', subOn = true, subTracks = [];
  const T = { show: true, locked: false, hideT: 0, ab: null, loop: 'off', shuffle: false, mute: false, night: false, mirror: false, vflip: false, speed: 1, aspect: 'original', zoom: 1, panX: 0, panY: 0, bright: 100, vol: 100, stereo: 'stereo', sync: 0, sleep: 0, sleepT: 0, sleepEnd: false, bg: false, expanded: false, panel: '', land: false, saveT: 0, resumeShown: false, rotFallback: false, alive: false, audioOnly: false, subDelay: 0, trackDisabled: false, ended: false, longSpeed: false, preSpeed: 1 };
  const disp = () => C.S.settings.display;
  const dur = () => (v && isFinite(v.duration) ? v.duration : (cur && cur.duration) || 0);

  /* ───────── DOM ───────── */
  function build() {
    R.innerHTML = '<div class="mx-pstage"><video playsinline webkit-playsinline preload="auto"></video><div class="mx-bgart" hidden>' + pic('audio') + '</div><div class="mx-subs"><span></span></div></div><div class="mx-bright"></div><div class="mx-shield"></div>' +
      '<div class="mx-top"><div class="mx-trow1"><button class="mx-ib" data-p="back" aria-label="Back">' + pic('back') + '</button><div class="mx-title"></div><button class="mx-hw" data-p="decoder">HW</button><button class="mx-ib" data-p="more" aria-label="More">' + pic('more') + '</button></div><div class="mx-trow2"></div></div>' +
      '<button class="mx-lockbtn mx-hide" data-p="unlock" aria-label="Unlock">' + pic('locked') + '</button>' +
      '<div class="mx-bot"><div class="mx-seek"><span class="mx-el">00:00</span><div class="mx-track"><i></i><u></u><b></b></div><span class="mx-rm">-00:00</span></div><div class="mx-ctl"><button class="mx-lock" data-p="lock" aria-label="Lock controls">' + pic('lock') + '</button><div class="mx-mid"><button data-p="prev" aria-label="Previous">' + pic('prev') + '</button><button class="mx-pp" data-p="pp" aria-label="Play or pause">' + pic('playb') + '</button><button data-p="next" aria-label="Next">' + pic('nextb') + '</button></div><span style="flex:1"></span><button class="mx-ar" data-p="ar" aria-label="Aspect ratio">' + pic('ar1') + '</button><button class="mx-pip" data-p="pip" aria-label="Picture in picture">' + pic('pip') + '</button></div></div>' +
      '<div class="mx-ind l" hidden></div><div class="mx-ind r" hidden></div><div class="mx-seekind" hidden></div><div class="mx-big" hidden></div><div class="mx-spd" hidden></div><div class="mx-ab" hidden></div><div class="mx-resume" hidden><button data-p="rx" aria-label="Dismiss">' + pic('x') + '</button><span>Continue from where you stopped.</span><button class="mx-so" data-p="startover">START OVER</button></div><div class="mx-pnl" id="mxPnl"></div>';
    v = R.querySelector('video'); bindVideo(); bindGestures(); bindButtons(); toolbar();
  }
  const q = s => R.querySelector(s);
  const ICONS_TOOL = { speed: null, shot: 'shot', head: 'head', rot: 'rot', eq: 'eq' };

  /* top toolbar: compact row + expanded labelled row */
  function toolbar() {
    const row = q('.mx-trow2'); const sc = disp().shortcuts; const on = k => sc[k] !== false;
    row.classList.toggle('mx-tall', T.expanded);
    if (!T.expanded) {
      row.innerHTML = (on('pbSpeedBtn') ? '<button class="mx-ti mx-x1" data-t="speed">' + Math.round(T.speed * 100) / 100 + 'X</button>' : '') + (on('screenshot') ? '<button class="mx-ti" data-t="shot" aria-label="Screenshot">' + pic('shot') + '</button>' : '') + (on('bgPlay') ? '<button class="mx-ti' + (T.bg ? ' mx-act' : '') + '" data-t="head" aria-label="Background play">' + pic('head') + '</button>' : '') + (on('rotation') && disp().rotationBtn ? '<button class="mx-ti" data-t="rot" aria-label="Rotate">' + pic('rot') + '</button>' : '') + (on('equalizer') ? '<button class="mx-ti mx-eq" data-t="eq" aria-label="Equalizer"><span class="mx-ec">' + pic('eq') + '</span></button>' : '') + '<button class="mx-ti" data-t="expand" aria-label="More options">' + pic('next') + '</button>';
    } else {
      const items = [['night', 'Night Mode', 'night', T.night], ['customise', 'Customise Items', 'edit'], ['shuffle', 'Shuffle', 'shuffle', T.shuffle], ['loop', 'Loop', 'loop', T.loop !== 'off'], ['mute', 'Mute', T.mute ? 'mute' : 'sound', T.mute], ['sleep', 'Sleep Timer', 'timer', T.sleep], ['abRepeat', 'A-B Repeat', 'ab', !!T.ab], ['mirror', 'Mirror Mode', 'mirror', T.mirror], ['vflip', 'Vertical Flip', 'vflip', T.vflip]].filter(i => on(i[0]) || i[0] === 'customise');
      row.innerHTML = items.map(i => '<button class="mx-ti' + (i[3] ? ' mx-act' : '') + '" data-t="' + i[0] + '">' + pic(i[2]) + '<label>' + (i[0] === 'loop' && T.loop !== 'off' ? (T.loop === 'one' ? 'Loop: One' : 'Loop: All') : i[1]) + '</label></button>').join('') + '<button class="mx-ti" data-t="collapse" aria-label="Back">' + '<svg viewBox="0 0 24 24" style="transform:rotate(180deg)">' + PI.next + '</svg></button>';
    }
  }

  /* ───────── video wiring ───────── */
  function bindVideo() {
    v.addEventListener('timeupdate', onTime); v.addEventListener('loadedmetadata', onMeta); v.addEventListener('play', () => { claimSession(); syncPP(); }); v.addEventListener('pause', () => { updateSession(); syncPP(); }); v.addEventListener('ended', onEnded); v.addEventListener('error', onError); v.addEventListener('waiting', () => {}); v.addEventListener('seeked', () => renderSub());
    v.addEventListener('resize', layout);
  }
  function onMeta() {
    if (!cur || !T.alive) return; if (!cur.duration || !cur.w) { cur.duration = v.duration || cur.duration; cur.w = v.videoWidth || cur.w; cur.h = v.videoHeight || cur.h; C.dbPut(cur).catch(() => {}); }
    layout(); const h = C.hist(cur.id); const pos = M.resumeAt(h, v.duration); const mode = C.S.settings.resume; const first = !(C.S.settings.resumeFirst && idx > 0 && !T.explicitResume);
    if (pos && T.wantResume && mode !== 'no' && first) { v.currentTime = pos; if (mode === 'ask' || mode === undefined) showResume(); }
    T.wantResume = false; if (h.speed && C.S.settings.rememberSel) setSpeed(h.speed, true); else setSpeed(C.S.settings.defaultSpeed || 1, true);
    q('.mx-title').textContent = M.stripExt(cur.name); updateSeek(); v.play().catch(() => syncPP());
    if (T.fadeStart && C.S.settings.fadeStart) fade();
  }
  function onTime() {
    if (!T.alive || !cur) return; updateSeek(); renderSub(); const t = v.currentTime;
    const w = M.abWrap(T.ab, t); if (w != null) v.currentTime = w;
    const now = Date.now(); if (now - T.saveT > 1500) { T.saveT = now; const h = C.hist(cur.id); h.pos = t; h.last = now; h.dur = dur(); h.done = false; C.save(); }
  }
  function onEnded() {
    if (!cur || !T.alive) return; const h = C.hist(cur.id); h.pos = 0; h.done = true; h.last = Date.now(); C.save();
    if (T.sleepEnd) { T.sleepEnd = false; T.sleep = 0; toast('Sleep timer: playback stopped'); syncPP(); return; }
    const n = M.nextIndex(list.length, idx, { loop: T.loop, shuffle: T.shuffle }); if (n >= 0) return load(n, {}); T.ended = true; syncPP(); if (C.S.settings.backToList) exit(); else showControls(true);
  }
  function onError() { if (!cur || !T.alive) return; toast('Can’t play this file'); if (C.S.settings.suppressErr) { const n = M.nextIndex(list.length, idx, {}); if (n >= 0) load(n, {}); } }
  function syncPP() { const b = q('.mx-pp'); if (b) b.innerHTML = pic(v.paused ? 'playb' : 'pause'); if (T.alive && R.classList.contains('mx-off')) window.dispatchEvent(new Event('mxpro-mini')); }

  function load(i, o) {
    o = o || {}; if (cur && v.currentTime > 0) { const h = C.hist(cur.id); h.pos = v.currentTime; h.last = Date.now(); C.save(); }
    idx = Math.max(0, Math.min(list.length - 1, i)); cur = list[idx]; T.ended = false; T.ab = null; cues = []; subName = ''; subTracks = []; subOn = true; renderSub(); abBadge();
    T.wantResume = !!o.resume; T.explicitResume = !!o.resume; hideResume(); q('.mx-title').textContent = M.stripExt(cur.name);
    q('.mx-bgart').hidden = !(cur.kind === 'audio' || T.audioOnly); v.style.visibility = cur.kind === 'audio' || T.audioOnly ? 'hidden' : 'visible';
    v.src = C.blobUrl(cur); v.load(); C.touch(cur.id); T.fadeStart = true; applyAudio();
  }
  // Music Pro is the single MediaSession owner. It delegates controls while
  // this player is active, then restores its own session when playback ends.
  const session = {
    actions: {
      play: () => v?.play(), pause: () => v?.pause(), stop: () => v?.pause(),
      nexttrack: () => next(), previoustrack: () => prev(),
      seekbackward: d => { if (v) v.currentTime = Math.max(0, v.currentTime - (d?.seekOffset || 10)); },
      seekforward: d => { if (v) v.currentTime = Math.min(dur(), v.currentTime + (d?.seekOffset || 10)); },
      seekto: d => { if (v && Number.isFinite(d?.seekTime)) v.currentTime = Math.max(0, Math.min(dur(), d.seekTime)); }
    },
    onInterrupted: () => { if (v && !v.paused) v.pause(); }
  };
  function claimSession() { window.__MusicPro?.claimExternalSession?.(session); updateSession(); }
  function updateSession() {
    if (!cur || !v) return;
    const metadata = { title: M.stripExt(cur.name), artist: cur.folder, artwork: cur.thumb ? [{ src: cur.thumb, sizes: '320x200', type: 'image/jpeg' }] : [] };
    window.__MusicPro?.updateExternalSession?.(session, C.S.settings.mediaButtons ? metadata : null, C.S.settings.mediaButtons ? (v.paused ? 'paused' : 'playing') : 'none');
  }
  const next = () => { const n = M.nextIndex(list.length, idx, { loop: T.loop === 'one' ? 'all' : T.loop, shuffle: T.shuffle }); if (n >= 0) load(n, {}); else toast('This is the last video'); };
  function prev() { if (C.S.settings.smartPrev && v.currentTime > 3) { v.currentTime = 0; return; } if (idx > 0) load(idx - 1, {}); else v.currentTime = 0; }

  /* layout / aspect */
  function layout() {
    if (!v || !cur || !T.alive || !q('.mx-pstage')) return; const st = q('.mx-pstage'); const cw = st.clientWidth || R.clientWidth, ch = st.clientHeight || R.clientHeight; const vw = v.videoWidth || cur.w || 16, vh = v.videoHeight || cur.h || 9; let w, h;
    const fit = M.videoBox('fit', vw, vh, cw, ch);
    if (T.aspect === 'original') { const d = window.devicePixelRatio || 1; w = vw / d; h = vh / d; const s = Math.min(1, cw / w, ch / h); w *= s; h *= s; if (d === 1 && vw < cw && vh < ch) { w = vw; h = vh; } }
    else if (T.aspect === '16:9' || T.aspect === '4:3') { const r = T.aspect === '16:9' ? 16 / 9 : 4 / 3; const b = M.videoBox('fit', r * 100, 100, cw, ch); w = b.w; h = b.h; }
    else { const b = M.videoBox(T.aspect, vw, vh, cw, ch); w = b.w; h = b.h; }
    if (T.aspect === 'fit') { w = fit.w; h = fit.h; }
    v.style.width = w + 'px'; v.style.height = h + 'px'; v.style.objectFit = T.aspect === 'stretch' ? 'fill' : 'contain';
    v.style.transform = 'translate(calc(-50% + ' + T.panX + 'px), calc(-50% + ' + T.panY + 'px)) scale(' + (T.zoom * (T.mirror ? -1 : 1)) + ', ' + (T.zoom * (T.vflip ? -1 : 1)) + ')';
    const b = q('.mx-ar'); if (b) b.innerHTML = pic(T.aspect === 'original' ? 'ar1' : 'ar2'); renderSubStyle();
  }
  function setAspect(a, silent) { T.aspect = a; T.zoom = 1; T.panX = T.panY = 0; layout(); if (!silent) bigText((M.ASPECTS.find(x => x.id === a) || { label: a }).label); }
  function cycleAspect() { if (C.S.settings.quickZoom) setAspect(T.aspect === 'fit' ? 'original' : 'fit'); else setAspect(M.nextAspect(T.aspect)); }
  let bigT = 0; function bigText(t) { const b = q('.mx-big'); b.textContent = t; b.hidden = false; b.style.opacity = 1; clearTimeout(bigT); bigT = setTimeout(() => { b.style.opacity = 0; setTimeout(() => { b.hidden = true; }, 300); }, 700); }

  /* speed */
  function setSpeed(s, silent) { T.speed = M.clampSpeed(s); v.playbackRate = T.speed; if (cur && !silent) { C.hist(cur.id).speed = T.speed; C.save(); } toolbar(); if (T.panel === 'speed') renderPanel(); }
  function speedOverlay(s, on) {
    const el = q('.mx-spd'); if (!on) { el.hidden = true; return; } el.hidden = false; const f = M.fracFromSpeed(s);
    el.innerHTML = '<div class="mx-sr"><span>0.25x</span><div class="mx-st"><i></i>' + M.SPEED_TICKS.map(t => '<em class="' + (Math.abs(t - s) < 0.01 ? 'mx-on' : '') + '" style="left:' + M.fracFromSpeed(t) * 100 + '%">' + t.toFixed(1) + 'x</em>').join('') + '<b style="left:' + f * 100 + '%"></b></div><span style="' + (s >= 3.95 ? 'color:var(--mx-blue2)' : '') + '">4.0x</span></div><div class="mx-sl2">' + pic('ff').replace('<svg', '<svg width="10" height="10"') + '<span>' + M.fmtSpeedShort(s) + ' Speed Playing</span></div>';
  }

  /* seek bar */
  function updateSeek() {
    if (!v || T.dragging || !T.alive || !q('.mx-track')) return; const d = dur(), t = v.currentTime || 0; const f = d ? Math.min(1, t / d) : 0;
    q('.mx-track u').style.width = f * 100 + '%'; q('.mx-track b').style.left = f * 100 + '%'; q('.mx-el').textContent = M.fmtClock(t); q('.mx-rm').textContent = disp().remaining ? M.fmtRemain(t, d) : M.fmtClock(d);
  }
  function bindTrack() {
    const tr = q('.mx-track'); const at = e => { const r = tr.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); };
    const upd = f => { q('.mx-track u').style.width = f * 100 + '%'; q('.mx-track b').style.left = f * 100 + '%'; q('.mx-el').textContent = M.fmtClock(f * dur()); q('.mx-rm').textContent = disp().remaining ? M.fmtRemain(f * dur(), dur()) : M.fmtClock(dur()); };
    tr.onpointerdown = e => { e.stopPropagation(); tr.setPointerCapture(e.pointerId); T.dragging = true; tr.classList.add('mx-drag'); hold(true); const f = at(e); upd(f); T.dragF = f; tr.onpointermove = ev => { const g = at(ev); upd(g); T.dragF = g; if (C.S.settings.previewSeek && Math.abs(g * dur() - v.currentTime) > 0.4) { try { v.fastSeek && C.S.settings.fastSeek ? v.fastSeek(g * dur()) : (v.currentTime = g * dur()); } catch (_) {} } }; };
    tr.onpointerup = tr.onpointercancel = e => { if (!T.dragging) return; tr.onpointermove = null; T.dragging = false; tr.classList.remove('mx-drag'); v.currentTime = (T.dragF != null ? T.dragF : at(e)) * dur(); hold(false); showControls(true); };
  }
  const hold = on => { clearTimeout(T.hideT); if (!on) scheduleHide(); };

  /* controls visibility */
  function showControls(sched) { if (T.locked) return; T.show = true; ['.mx-top', '.mx-bot'].forEach(s => q(s).classList.remove('mx-hide')); if (sched !== false) scheduleHide(); }
  function hideControls() { if (T.panel || T.dragging) return; T.show = false; ['.mx-top', '.mx-bot'].forEach(s => q(s).classList.add('mx-hide')); T.expanded = false; toolbar(); }
  function scheduleHide() { clearTimeout(T.hideT); if (v && !v.paused || true) T.hideT = setTimeout(() => { if (!v.paused) hideControls(); }, Math.max(1000, (disp().autoHide || 2) * 1000)); }
  function toggleControls() { if (T.locked) { const l = q('.mx-lockbtn'); l.classList.toggle('mx-hide'); clearTimeout(T.lockT); T.lockT = setTimeout(() => l.classList.add('mx-hide'), 2500); return; } T.show ? hideControls() : showControls(); }

  /* ───────── gestures ───────── */
  function bindGestures() {
    const sh = q('.mx-shield'); const ptrs = new Map(); let g = null, tapT = 0, lastTap = 0, lastX = 0;
    const W = () => R.clientWidth, H = () => R.clientHeight;
    sh.addEventListener('pointerdown', e => {
      sh.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (ptrs.size === 2 && !T.locked && disp().gestures.videoZoom) { const [a, b] = [...ptrs.values()]; g = { mode: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y), z0: T.zoom }; clearTimeout(g.lp); return; }
      g = { mode: 'wait', x: e.clientX, y: e.clientY, t: Date.now(), t0: v.currentTime, b0: T.bright, v0: T.vol, moved: false };
      if (!T.locked && disp().gestures.speedFF) g.lp = setTimeout(() => { if (g && g.mode === 'wait' && !g.moved) { g.mode = 'speed'; T.preSpeed = T.speed; T.longSpeed = true; v.playbackRate = 2; g.sp = 2; speedOverlay(2, true); haptic(); } }, 520);
    });
    sh.addEventListener('pointermove', e => {
      if (!ptrs.has(e.pointerId)) return; ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (!g) return;
      if (g.mode === 'pinch' && ptrs.size === 2) { const [a, b] = [...ptrs.values()]; T.zoom = Math.max(0.5, Math.min(5, g.z0 * Math.hypot(a.x - b.x, a.y - b.y) / g.d0)); layout(); bigText(Math.round(T.zoom * 100) + '%'); return; }
      const dx = e.clientX - g.x, dy = e.clientY - g.y;
      if (g.mode === 'speed') { const f = Math.max(0, Math.min(1, 0.45 + dx / (W() * 0.7))); g.sp = M.speedFromFrac(f); v.playbackRate = g.sp; speedOverlay(g.sp, true); return; }
      if (g.mode === 'wait' && Math.hypot(dx, dy) > 12) { g.moved = true; clearTimeout(g.lp); if (T.locked) { g.mode = 'none'; return; } g.mode = Math.abs(dx) > Math.abs(dy) ? 'seek' : (g.x < W() / 2 ? 'bright' : 'vol'); if (g.mode === 'seek' && !disp().gestures.seek) g.mode = 'none'; if (g.mode === 'bright' && !disp().gestures.brightness) g.mode = 'none'; if (g.mode === 'vol' && !disp().gestures.volume) g.mode = 'none'; }
      if (g.mode === 'seek') { const d = dur(); const delta = Math.round(dx / W() * Math.min(d || 90, 120)); const target = Math.max(0, Math.min(d, g.t0 + delta)); g.target = target; const el = q('.mx-seekind'); el.hidden = false; el.innerHTML = (delta >= 0 ? '+' : '-') + M.fmtClock(Math.abs(delta)) + '<small>[' + M.fmtClock(target) + ']</small>'; q('.mx-track u').style.width = (target / d * 100) + '%'; q('.mx-track b').style.left = (target / d * 100) + '%'; }
      if (g.mode === 'bright') { T.bright = Math.max(5, Math.min(100, Math.round(g.b0 - dy / (H() * 0.6) * 100))); applyBright(); indicator('l', 'sun', T.bright); }
      if (g.mode === 'vol') { const max = C.S.settings.volBoost ? 200 : 100; T.vol = Math.max(0, Math.min(max, Math.round(g.v0 - dy / (H() * 0.6) * 100))); applyVol(); indicator('r', 'vol', T.vol); }
    });
    const end = e => {
      ptrs.delete(e.pointerId); if (!g) return; const gg = g;
      if (gg.mode === 'pinch') { if (ptrs.size < 2) g = null; return; }
      if (ptrs.size) return; g = null; clearTimeout(gg.lp);
      if (gg.mode === 'speed') { T.longSpeed = false; v.playbackRate = T.preSpeed; speedOverlay(0, false); return; }
      if (gg.mode === 'seek') { v.currentTime = gg.target; q('.mx-seekind').hidden = true; return; }
      if (gg.mode === 'bright') { setTimeout(() => { q('.mx-ind.l').hidden = true; }, 500); return; } if (gg.mode === 'vol') { setTimeout(() => { q('.mx-ind.r').hidden = true; }, 500); return; }
      if (gg.mode === 'wait' && Date.now() - gg.t < 380) {
        const now = Date.now(); const dbl = now - lastTap < 300 && Math.abs(e.clientX - lastX) < 60; lastTap = now; lastX = e.clientX; clearTimeout(tapT);
        if (dbl && !T.locked) { lastTap = 0; const x = e.clientX / W(); const gs = disp().gestures; if (x < 0.33 && gs.dtFF) seekBy(-disp().seekStep, 'l'); else if (x > 0.67 && gs.dtFF) seekBy(disp().seekStep, 'r'); else if (gs.dtPlay) togglePlay(); return; }
        tapT = setTimeout(() => { const ta = disp().touchAction; if (T.panel) return closePanel(); if (T.locked) return toggleControls(); if (ta === 'playpause') togglePlay(); else if (ta !== 'none') toggleControls(); }, 260);
      }
    };
    sh.addEventListener('pointerup', end); sh.addEventListener('pointercancel', end);
    bindTrack();
  }
  const haptic = () => { try { navigator.vibrate?.(8); } catch (_) {} };
  function seekBy(s, side) { v.currentTime = Math.max(0, Math.min(dur(), v.currentTime + s)); const el = q('.mx-seekind'); el.hidden = false; el.innerHTML = (s > 0 ? '+' : '-') + Math.abs(s) + 's'; el.style.top = '44%'; clearTimeout(el._t); el._t = setTimeout(() => { el.hidden = true; el.style.top = ''; }, 600); }
  function indicator(side, icon, pct) { const el = q('.mx-ind.' + side); el.hidden = false; el.innerHTML = '<span>' + pct + '%</span><div class="mx-vbar"><i style="height:' + Math.min(100, pct / (icon === 'vol' && pct > 100 ? 2 : 1)) + '%"></i></div>' + pic(icon); }
  function applyBright() { q('.mx-bright').style.opacity = String(Math.min(0.9, (100 - T.bright) / 100)); }
  function applyVol() { v.volume = Math.min(1, T.vol / 100); if (nodes) nodes.boost.gain.value = T.vol > 100 ? T.vol / 100 : 1; v.muted = T.mute || T.vol === 0; }
  const togglePlay = () => { if (v.paused) { if (T.ended) { v.currentTime = 0; T.ended = false; } v.play(); } else v.pause(); syncPP(); showControls(); };
  function fade() { if (!nodes) return; const g = nodes.fade.gain, t = ac.currentTime; g.cancelScheduledValues(t); g.setValueAtTime(0.02, t); g.linearRampToValueAtTime(1, t + 0.35); T.fadeStart = false; }

  /* ───────── audio engine ───────── */
  function ensureAudio() {
    if (ac) { if (ac.state === 'suspended') ac.resume().catch(() => {}); return !!nodes; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return false;
    try {
      ac = new AC(); const src = ac.createMediaElementSource(v); const n = { src };
      n.boost = ac.createGain(); n.fade = ac.createGain(); n.split = ac.createChannelSplitter(2); n.merge = ac.createChannelMerger(2); n.m = { ll: ac.createGain(), lr: ac.createGain(), rl: ac.createGain(), rr: ac.createGain() };
      n.bass = ac.createBiquadFilter(); n.bass.type = 'lowshelf'; n.bass.frequency.value = 120; n.eq = M.EQ_BANDS.map(f => { const b = ac.createBiquadFilter(); b.type = 'peaking'; b.frequency.value = f; b.Q.value = 1.0; return b; });
      n.comp = ac.createDynamicsCompressor(); n.delay = ac.createDelay(5); n.dry = ac.createGain(); n.wet = ac.createGain(); n.conv = ac.createConvolver(); n.out = ac.createGain();
      src.connect(n.boost); n.boost.connect(n.fade); n.fade.connect(n.split); n.split.connect(n.m.ll, 0); n.split.connect(n.m.lr, 0); n.split.connect(n.m.rl, 1); n.split.connect(n.m.rr, 1); n.m.ll.connect(n.merge, 0, 0); n.m.lr.connect(n.merge, 0, 1); n.m.rl.connect(n.merge, 0, 0); n.m.rr.connect(n.merge, 0, 1);
      let last = n.merge; last.connect(n.bass); last = n.bass; n.eq.forEach(b => { last.connect(b); last = b; }); last.connect(n.comp); n.comp.connect(n.delay); n.delay.connect(n.dry); n.dry.connect(n.out); n.delay.connect(n.conv); n.conv.connect(n.wet); n.wet.connect(n.out); n.out.connect(ac.destination);
      nodes = n; applyAudio(); return true;
    } catch (_) { ac = null; nodes = null; return false; }
  }
  function impulse(sec) { const len = Math.floor(ac.sampleRate * sec), b = ac.createBuffer(2, len, ac.sampleRate); for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.4); } return b; }
  function applyAudio() {
    if (!nodes) return; const e = C.S.eq, on = e.on && C.S.settings.audioEq; nodes.eq.forEach((b, i) => { b.gain.value = on ? e.gains[i] : 0; }); nodes.bass.gain.value = on ? e.bass / 100 * 14 : 0;
    const set = (a, b, c, d) => { nodes.m.ll.gain.value = a; nodes.m.lr.gain.value = b; nodes.m.rl.gain.value = c; nodes.m.rr.gain.value = d; }; const st = T.stereo === 'auto' ? 'stereo' : T.stereo;
    if (st === 'mono') set(.5, .5, .5, .5); else if (st === 'reverse') set(0, 1, 1, 0); else set(1, 0, 0, 1);
    if (T.night) { nodes.comp.threshold.value = -40; nodes.comp.ratio.value = 12; nodes.comp.knee.value = 20; } else { nodes.comp.threshold.value = 0; nodes.comp.ratio.value = 1; nodes.comp.knee.value = 0; }
    const rv = M.REVERBS.indexOf(e.reverb); if (rv > 0) { nodes.conv.buffer = impulse([0, .5, 1, 2.2, 3.2, 1.2][rv]); nodes.wet.gain.value = .35; nodes.dry.gain.value = .85; } else { nodes.wet.gain.value = 0; nodes.dry.gain.value = 1; }
    nodes.delay.delayTime.value = Math.max(0, T.sync); applyVol();
  }
  const saveEq = () => { C.save(); applyAudio(); };

  /* ───────── subtitles ───────── */
  function renderSubStyle() {
    if (!T.alive) return; const el = q('.mx-subs'); if (!el) return; const s = C.S.settings.sub; const st = q('.mx-pstage'); const fam = { Default: '', Serif: 'Georgia,serif', Monospace: 'ui-monospace,Menlo,monospace', Handwriting: '"Patrick Hand",cursive' }[s.font] || '';
    el.style.bottom = (s.bottom * 2 + (s.fit ? 0 : 0)) + 'px'; el.style.textAlign = s.align; el.style.fontSize = (s.size * s.scale / 100) + 'px'; el.style.fontWeight = s.bold ? '700' : '400'; el.style.fontFamily = fam; el.style.color = s.color;
    el.firstChild.style.background = s.bg || s.bgColorT ? (s.bgColor || '#00000099') : 'transparent'; el.style.textShadow = s.shadow ? '0 0 3px #000,0 0 3px #000,1px 1px 2px #000' : 'none';
    if (s.fit && v && v.style.height) { const h = parseFloat(v.style.height) * T.zoom; el.style.bottom = Math.max(8, (st.clientHeight - h) / 2 + s.bottom) + 'px'; }
  }
  function renderSub() { if (!T.alive) return; const el = q('.mx-subs'); if (!el) return; const c = subOn && cues.length ? M.cueAt(cues, (v.currentTime || 0) - T.subDelay) : null; const sp = el.firstChild; const t = c ? (C.S.settings.italicEffect && c.t.startsWith('/') ? c.t.slice(1) : c.t) : ''; if (sp.dataset.t !== t) { sp.dataset.t = t; sp.innerHTML = esc(t).replace(/&lt;(\/?)(i|b|u)&gt;/g, '<$1$2>'); sp.style.display = t ? 'inline-block' : 'none'; sp.style.fontStyle = C.S.settings.italicEffect && c && c.t.startsWith('/') ? 'italic' : ''; } }
  function loadSubFile(f) { f.text().then(t => { const c = M.parseSubtitles(t); if (!c.length) return toast('No subtitles found in that file'); subTracks.push({ name: f.name, cues: c }); cues = c; subName = f.name; subOn = true; renderSub(); toast('Subtitle loaded'); if (T.panel === 'sub') renderPanel(); }).catch(() => toast('Could not read that file')); }

  /* ───────── panels ───────── */
  const toast = (m, o) => C.toast(m, o);
  function openPanel(name, glass) { T.panel = name; const p = q('#mxPnl'); p.classList.toggle('mx-glass', !!glass); p.classList.toggle('mx-disp', name === 'display'); renderPanel(); requestAnimationFrame(() => p.classList.add('mx-show')); clearTimeout(T.hideT); }
  function closePanel() { T.panel = ''; q('#mxPnl').classList.remove('mx-show'); scheduleHide(); }
  const cbx = (on, label, attr) => '<button class="mx-cb' + (on ? ' mx-on' : '') + '" ' + attr + ' style="padding:12px 2px;width:100%"><i></i>' + label + '</button>';
  const GRID = [['audio', 'Audio Track', 'audio'], ['sub', 'Subtitle', 'sub'], ['queue', 'Playing Queue', 'queue'], ['aspect', 'Aspect Ratio', 'aspect'], ['display', 'Display Settings', 'display'], ['bookmark', 'Bookmark', 'bookmark'], ['cut', 'Cut', 'cut'], ['fav', 'Favourite', 'heart', 1], ['addpl', 'Add To Playlist', 'addpl', 1], ['info', 'Information', 'info'], ['share', 'Share', 'share'], ['tutorial', 'Tutorial', 'bulb'], ['more2', 'More', 'chev']];
  function renderPanel() {
    const p = q('#mxPnl'); const n = T.panel; let h = '';
    if (n === 'more') h = '<div class="mx-grid4">' + GRID.map(g => '<button class="mx-g' + (g[0] === 'fav' && C.favs().includes(cur.id) ? ' mx-on' : '') + '" data-g="' + g[0] + '"><i>' + pic(g[0] === 'fav' && C.favs().includes(cur.id) ? 'heartF' : g[2]) + (g[3] ? '<span class="mx-dot"></span>' : '') + '</i>' + g[1] + '</button>').join('') + '</div>';
    else if (n === 'more2') h = '<div class="mx-pt"><button data-pa="back">' + pic('back') + '</button>More</div>' + [['settings', 'Settings'], ['decoder', 'Select decoder'], ['stereo', 'Stereo mode'], ['sleep', 'Sleep timer'], ['loop', 'Loop mode']].map(x => '<button class="mx-radio" data-m2="' + x[0] + '" style="padding:15px 4px"><span>' + x[1] + '</span></button>').join('');
    else if (n === 'speed') h = '<div class="mx-sp2"><button class="mx-pm" data-sp="-">' + pic('minus') + '</button><div class="mx-sv" data-sp="edit"><span>' + M.fmtSpeed(T.speed) + '</span>' + pic('edit') + '</div><button class="mx-pm" data-sp="+">' + pic('plus') + '</button></div><div class="mx-sp3"><div class="mx-hs" data-hs="speed" style="margin-left:0"><i></i><u style="width:' + M.fracFromSpeed(T.speed) * 100 + '%"></u><b style="left:' + M.fracFromSpeed(T.speed) * 100 + '%"></b></div><button class="mx-ib" data-sp="reset" aria-label="Reset speed" style="width:36px;height:36px">' + pic('reset') + '</button></div><div class="mx-ticks"><span>0.25x</span><span>1.0x</span><span>2.0x</span><span>3.0x</span><span>4.0x</span></div>';
    else if (n === 'eq') { const e = C.S.eq; h = '<div class="mx-eq"><div class="mx-eh"><span>Equalizer</span><button class="mx-sw' + (e.on ? ' mx-on' : '') + '" data-eq="on" aria-label="Equalizer on/off" style="display:flex;align-items:center;gap:8px"></button></div><div class="mx-chips">' + M.EQ_PRESETS.map(p2 => '<button data-eq="preset" data-n="' + p2[0] + '" class="' + (M.matchPreset(e.gains) === p2[0] ? 'mx-on' : '') + '">' + p2[0] + '</button>').join('') + '</div><div class="mx-bands">' + M.EQ_BANDS.map((f, i) => '<div class="mx-band"><span data-gv="' + i + '">' + (e.gains[i] > 0 ? '+' : '') + e.gains[i] + ' dB</span><div class="mx-vs" data-band="' + i + '"><i></i><u></u><b></b></div><span>' + f + ' Hz</span></div>').join('') + '</div><div class="mx-rowl"><span>Reverb</span><select class="mx-sel" data-eq="reverb">' + M.REVERBS.map(r => '<option' + (e.reverb === r ? ' selected' : '') + '>' + r + '</option>').join('') + '</select></div><div class="mx-rowl"><span>Bass Boost</span><div class="mx-hs" data-hs="bass"><i></i><u></u><b></b></div><span data-bv style="min-width:38px;text-align:right">' + e.bass + '%</span></div></div>'; }
    else if (n === 'audio') h = '<div class="mx-pt"><button data-pa="back">' + pic('back') + '</button>Audio Track</div><button class="mx-radio mx-on" data-at="0"><i></i><span>Audio track #1</span></button><button class="mx-radio' + (T.trackDisabled ? ' mx-on' : '') + '" data-at="off"><i></i><span>Disable</span></button><div class="mx-hr"></div>' + cbx(C.S.settings.swAudio, 'Use SW audio decoder', 'data-sw') + '<div class="mx-hr"></div><button class="mx-radio" data-au="open" style="padding:15px 4px"><span>Open</span></button><button class="mx-radio" data-au="stereo" style="padding:15px 4px"><span>Stereo mode</span></button><div class="mx-radio" style="padding:12px 4px;justify-content:space-between"><span>Synchronization</span><span style="display:flex;align-items:center;gap:12px"><button class="mx-pm mx-ib" data-au="s-" style="background:#2a2a2d;width:34px;height:34px">' + pic('minus') + '</button><span style="background:#1c1c1e;padding:8px 22px;border-radius:6px">' + T.sync.toFixed(2) + 's</span><button class="mx-pm mx-ib" data-au="s+" style="background:#2a2a2d;width:34px;height:34px">' + pic('plus') + '</button></span></div>' + cbx(true, 'AV sync', 'data-avs');
    else if (n === 'stereo') h = '<div class="mx-pt"><button data-pa="audio">' + pic('back') + '</button>Stereo mode</div>' + M.STEREO.map(s => '<button class="mx-radio' + (T.stereo === s.id ? ' mx-on' : '') + '" data-st="' + s.id + '" style="padding:15px 4px"><i></i><span>' + s.label + '</span></button>').join('');
    else if (n === 'sub') h = '<div class="mx-pt"><button data-pa="back">' + pic('back') + '</button>Subtitle</div><button class="mx-radio' + (!subOn ? ' mx-on' : '') + '" data-sb="off"><i></i><span>Disable</span></button>' + subTracks.map((t, i) => '<button class="mx-radio' + (subOn && t.name === subName ? ' mx-on' : '') + '" data-sb="t' + i + '"><i></i><span>' + esc(t.name) + '</span></button>').join('') + '<div class="mx-hr"></div><button class="mx-radio" data-sb="open" style="padding:15px 4px"><span>Open</span></button><button class="mx-radio" data-sb="custom" style="padding:15px 4px"><span>Subtitles Customization</span></button><div class="mx-radio" style="padding:12px 4px;justify-content:space-between"><span>Delay</span><span style="display:flex;align-items:center;gap:12px"><button class="mx-ib" data-sb="d-" style="background:#2a2a2d;width:34px;height:34px">' + pic('minus') + '</button><span style="background:#1c1c1e;padding:8px 18px;border-radius:6px">' + T.subDelay.toFixed(1) + 's</span><button class="mx-ib" data-sb="d+" style="background:#2a2a2d;width:34px;height:34px">' + pic('plus') + '</button></span></div>';
    else if (n === 'queue') h = '<div class="mx-pt"><button data-pa="back">' + pic('back') + '</button>Playing Queue</div>' + list.map((i, k) => '<button class="mx-radio' + (k === idx ? ' mx-on' : '') + '" data-q="' + k + '" style="padding:12px 4px"><span style="flex:1;word-break:break-all">' + esc(M.stripExt(i.name)) + '</span><span style="color:#9b9ea3;font-size:13px">' + M.fmtClock(i.duration) + '</span></button>').join('');
    else if (n === 'aspect') h = '<div class="mx-pt"><button data-pa="back">' + pic('back') + '</button>Aspect Ratio</div>' + [['fit', 'Fit to screen'], ['stretch', 'Stretch'], ['crop', 'Crop'], ['original', '100%'], ['16:9', '16:9'], ['4:3', '4:3']].map(a => '<button class="mx-radio' + (T.aspect === a[0] ? ' mx-on' : '') + '" data-as="' + a[0] + '" style="padding:15px 4px"><i></i><span>' + a[1] + '</span></button>').join('');
    else if (n === 'bookmark') { const bm = C.bookmarks(cur.id); h = '<div class="mx-pt"><button data-pa="back">' + pic('back') + '</button>Bookmark</div><button class="mx-btn" data-bm="add" style="margin:0 0 10px">Add bookmark at ' + M.fmtClock(v.currentTime) + '</button>' + (bm.length ? bm.map((t, k) => '<div class="mx-radio" style="padding:8px 4px"><button data-bm="go" data-k="' + k + '" style="flex:1;text-align:left;padding:8px 0">' + M.fmtClock(t) + '</button><button class="mx-ib" data-bm="del" data-k="' + k + '" aria-label="Delete bookmark" style="width:36px;height:36px">' + pic('x') + '</button></div>').join('') : '<p style="color:#9b9ea3;font-size:14px;padding:6px 2px">No bookmarks yet.</p>'); }
    else if (n === 'cut') h = '<div class="mx-pt"><button data-pa="back">' + pic('back') + '</button>Cut</div><p style="color:#c8cad0;font-size:13.5px;line-height:1.5;margin-bottom:12px">Pick a start and an end, then save the part as a new clip in your library. Saving plays the part once in real time.</p><div class="mx-dl"><span>Start</span><span>' + M.fmtClock(T.cutA || 0) + '</span><button class="mx-btn mx-ghost" data-cu="a" style="margin:0 0 0 auto;padding:8px 16px">Set here</button></div><div class="mx-dl"><span>End</span><span>' + M.fmtClock(T.cutB == null ? dur() : T.cutB) + '</span><button class="mx-btn mx-ghost" data-cu="b" style="margin:0 0 0 auto;padding:8px 16px">Set here</button></div><button class="mx-btn" data-cu="save" style="margin:10px 0 0">Save clip</button>';
    else if (n === 'info') { const mb = { mp4: 'MPEG-4', m4v: 'MPEG-4', mov: 'QuickTime', mkv: 'Matroska', webm: 'WebM', avi: 'AVI', '3gp': '3GPP', ogv: 'Ogg', mp3: 'MP3', m4a: 'MPEG-4 Audio', wav: 'WAV', flac: 'FLAC', ogg: 'Ogg', aac: 'AAC', opus: 'Opus' }[M.ext(cur.name)] || M.ext(cur.name).toUpperCase(); h = '<div class="mx-pt"><button data-pa="back">' + pic('back') + '</button>Information</div><dl class="mx-info"><h4>File</h4><dt>File</dt><dd>' + esc(cur.name) + '</dd><dt>Location</dt><dd>/storage/emulated/0/' + esc(cur.folder) + '</dd><dt>Size</dt><dd>' + M.fmtSizeLong(cur.size) + '</dd><dt>Date</dt><dd>' + M.fmtDate(cur.mtime) + '</dd><h4>Media</h4><dt>Description</dt><dd>' + esc(cur.kind === 'audio' ? 'Audio' : 'Video') + '</dd><dt>Format</dt><dd>' + esc(mb) + '</dd>' + (cur.w ? '<dt>Resolution</dt><dd>' + cur.w + ' x ' + cur.h + '</dd>' : '') + '<dt>Duration</dt><dd>' + M.fmtClock(cur.duration) + '</dd>' + (C.S.settings.debugInfo ? '<dt>Decoder</dt><dd>' + esc((C.S.settings.decoder || 'hw').toUpperCase()) + '</dd><dt>MIME type</dt><dd>' + esc(cur.type || 'unknown') + '</dd>' : '') + '</dl>'; }
    else if (n === 'tutorial') h = '<div class="mx-pt"><button data-pa="back">' + pic('back') + '</button>Tutorial</div><dl class="mx-info" style="line-height:1.5"><dt>Seek</dt><dd>Swipe left or right.</dd><dt>Brightness / Volume</dt><dd>Swipe up or down on the left / right half.</dd><dt>Play / Pause</dt><dd>Double-tap the middle. Double-tap the sides to skip ' + disp().seekStep + 's.</dd><dt>Zoom</dt><dd>Pinch with two fingers.</dd><dt>Speed</dt><dd>Hold anywhere, then slide left or right.</dd><dt>Lock</dt><dd>Tap the padlock to ignore touches.</dd></dl>';
    else if (n === 'display') { const TABS = [['style', 'Style'], ['screen', 'Screen'], ['controls', 'Controls'], ['nav', 'Navigation']]; T.dtab = T.dtab || 'style'; h = '<div class="mx-dtabs">' + TABS.map(t => '<button data-dt="' + t[0] + '" class="' + (T.dtab === t[0] ? 'mx-on' : '') + '">' + t[1] + '</button>').join('') + '</div><div id="mxDispBody">' + C.displayHtml(T.dtab) + '</div>'; }
    else if (n === 'sleep') h = '<div class="mx-pt"><button data-pa="back">' + pic('back') + '</button>Sleep Timer</div>' + M.SLEEP_OPTIONS.map(o => '<button class="mx-radio' + ((o.id === T.sleep) ? ' mx-on' : '') + '" data-sl="' + o.id + '" style="padding:14px 4px"><i></i><span>' + o.label + '</span></button>').join('');
    p.innerHTML = h; p.scrollTop = p.scrollTop; bindPanel(p, n);
  }
  function bindPanel(p, n) {
    if (n === 'speed') bindHS(p.querySelector('[data-hs="speed"]'), f => { setSpeed(M.speedFromFrac(f)); });
    if (n === 'eq') { p.querySelectorAll('[data-band]').forEach(b => { const i = +b.dataset.band; const paint = () => { const g = C.S.eq.gains[i]; const f = (12 - g) / 24; b.querySelector('b').style.top = f * 100 + '%'; const u = b.querySelector('u'); u.style.top = Math.min(f, .5) * 100 + '%'; u.style.height = Math.abs(f - .5) * 100 + '%'; p.querySelector('[data-gv="' + i + '"]').textContent = (g > 0 ? '+' : '') + g + ' dB'; }; paint(); const mv = e => { const r = b.getBoundingClientRect(); const f = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)); C.S.eq.gains[i] = Math.round(12 - f * 24); C.S.eq.preset = ''; paint(); applyAudio(); C.save(); p.querySelectorAll('[data-n]').forEach(c => c.classList.toggle('mx-on', M.matchPreset(C.S.eq.gains) === c.dataset.n)); }; b.onpointerdown = e => { b.setPointerCapture(e.pointerId); mv(e); b.onpointermove = mv; }; b.onpointerup = () => { b.onpointermove = null; }; });
      const hs = p.querySelector('[data-hs="bass"]'); bindHS(hs, f => { C.S.eq.bass = Math.round(f * 100); p.querySelector('[data-bv]').textContent = C.S.eq.bass + '%'; saveEq(); }, C.S.eq.bass / 100); }
    if (n === 'display') { const body = p.querySelector('#mxDispBody'); const again = () => { body.innerHTML = C.displayHtml(T.dtab); C.bindDisplay(body, T.dtab, again); }; C.bindDisplay(body, T.dtab, again); }
  }
  function bindHS(h, cb, init) { if (!h) return; const u = h.querySelector('u'), b = h.querySelector('b'); const paint = f => { u.style.width = f * 100 + '%'; b.style.left = f * 100 + '%'; }; if (init != null) paint(init); const mv = e => { const r = h.getBoundingClientRect(); const f = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); paint(f); cb(f); }; h.onpointerdown = e => { h.setPointerCapture(e.pointerId); mv(e); h.onpointermove = mv; }; h.onpointerup = () => { h.onpointermove = null; }; }
  function bindPanelClicks() {
    const p = q('#mxPnl');
    p.addEventListener('click', e => {
      const t = e.target; const gb = k => t.closest('[' + k + ']');
      if (gb('data-pa')) { const k = gb('data-pa').dataset.pa; if (k === 'back') { T.panel = 'more'; renderPanel(); } else { T.panel = k; renderPanel(); } return; }
      if (gb('data-g')) { const k = gb('data-g').dataset.g; return gridAction(k); }
      if (gb('data-m2')) { const k = gb('data-m2').dataset.m2; if (k === 'settings') { closePanel(); window.ShytphoneMxPro.openSettings(); } if (k === 'decoder') decoderDialog(); if (k === 'stereo') { T.panel = 'stereo'; renderPanel(); } if (k === 'sleep') { T.panel = 'sleep'; renderPanel(); } if (k === 'loop') { cycleLoop(); } return; }
      if (gb('data-sp')) { const k = gb('data-sp').dataset.sp; if (k === '-') setSpeed(T.speed - 0.05); if (k === '+') setSpeed(T.speed + 0.05); if (k === 'reset') setSpeed(1); if (k === 'edit') C.inputDialog('Playback speed', T.speed, val => { const n = parseFloat(val); if (!(n >= 0.25 && n <= 4)) { toast('Enter a speed from 0.25 to 4.0'); return false; } setSpeed(n); }, { type: 'number' }); return; }
      if (gb('data-eq')) { const k = gb('data-eq').dataset.eq; if (k === 'on') { C.S.eq.on = !C.S.eq.on; saveEq(); renderPanel(); } if (k === 'preset') { const nm = gb('data-eq').dataset.n; C.S.eq.preset = nm; C.S.eq.gains = M.presetGains(nm); saveEq(); renderPanel(); } return; }
      if (gb('data-at')) { const k = gb('data-at').dataset.at; T.trackDisabled = k === 'off'; v.muted = T.trackDisabled || T.mute; renderPanel(); return; }
      if (gb('data-sw')) { C.S.settings.swAudio = !C.S.settings.swAudio; C.save(); renderPanel(); return; }
      if (gb('data-au')) { const k = gb('data-au').dataset.au; if (k === 'open') C.pick('audio/*,.mka,.mp3,.aac', false, false, f => toast('External audio tracks are not supported in this build')); if (k === 'stereo') { T.panel = 'stereo'; renderPanel(); } if (k === 's-') { T.sync = Math.max(0, Math.round((T.sync - 0.05) * 100) / 100); applyAudio(); renderPanel(); } if (k === 's+') { ensureAudio(); T.sync = Math.min(5, Math.round((T.sync + 0.05) * 100) / 100); applyAudio(); renderPanel(); } return; }
      if (gb('data-st')) { T.stereo = gb('data-st').dataset.st; ensureAudio(); applyAudio(); renderPanel(); return; }
      if (gb('data-sb')) { const k = gb('data-sb').dataset.sb; if (k === 'off') { subOn = false; renderSub(); } else if (k === 'open') C.pick('.srt,.vtt,.ass,.ssa,.sub,text/*', false, false, f => loadSubFile(f[0])); else if (k === 'custom') { C.openSubPage(); closePanel(); return; } else if (k === 'd-' || k === 'd+') { T.subDelay = Math.round((T.subDelay + (k === 'd+' ? 0.5 : -0.5)) * 10) / 10; C.hist(cur.id).subDelay = T.subDelay; C.save(); } else { const tk = subTracks[+k.slice(1)]; if (tk) { cues = tk.cues; subName = tk.name; subOn = true; } } renderSub(); renderPanel(); return; }
      if (gb('data-q')) { load(+gb('data-q').dataset.q, {}); closePanel(); return; }
      if (gb('data-as')) { setAspect(gb('data-as').dataset.as); renderPanel(); return; }
      if (gb('data-bm')) { const k = gb('data-bm').dataset.bm; const bm = C.bookmarks(cur.id); if (k === 'add') { bm.push(Math.floor(v.currentTime)); bm.sort((a, b) => a - b); C.save(); toast('Bookmark added'); } if (k === 'go') { v.currentTime = bm[+gb('data-bm').dataset.k]; closePanel(); return; } if (k === 'del') { bm.splice(+gb('data-bm').dataset.k, 1); C.save(); } renderPanel(); return; }
      if (gb('data-cu')) { const k = gb('data-cu').dataset.cu; if (k === 'a') T.cutA = v.currentTime; if (k === 'b') T.cutB = v.currentTime; if (k === 'save') return saveClip(); renderPanel(); return; }
      if (gb('data-dt')) { T.dtab = gb('data-dt').dataset.dt; renderPanel(); return; }
      if (gb('data-sl')) { setSleep(+gb('data-sl').dataset.sl); renderPanel(); return; }
    });
    p.addEventListener('change', e => { const s = e.target.closest('[data-eq="reverb"]'); if (s) { C.S.eq.reverb = s.value; saveEq(); } });
  }
  function gridAction(k) {
    if (k === 'fav') { C.toggleFav(cur.id); renderPanel(); return toast(C.favs().includes(cur.id) ? 'Added to favourites' : 'Removed from favourites'); }
    if (k === 'addpl') { closePanel(); return C.addToPlaylist([cur]); }
    if (k === 'share') return shareCur();
    if (k === 'more2' || ['audio', 'sub', 'queue', 'aspect', 'display', 'bookmark', 'cut', 'info', 'tutorial'].includes(k)) { T.panel = k === 'more2' ? 'more2' : k; q('#mxPnl').classList.toggle('mx-glass', k !== 'display'); q('#mxPnl').classList.toggle('mx-disp', k === 'display'); renderPanel(); }
  }
  async function shareCur() { try { const f = new File([cur.blob], cur.name, { type: cur.type || 'video/mp4' }); if (navigator.canShare?.({ files: [f] })) { await navigator.share({ files: [f] }); return; } } catch (e) { if (e?.name === 'AbortError') return; } toast('Sharing is not available here'); }
  function decoderDialog() { C.radioDialog('Select decoder', [{ v: 'hw', l: 'HW decoder' }, { v: 'hwp', l: 'HW+ decoder' }, { v: 'sw', l: 'SW decoder' }], C.S.settings.decoder, val => { C.S.settings.decoder = val; C.save(); q('.mx-hw').textContent = { hw: 'HW', hwp: 'HW+', sw: 'SW' }[val]; }); }
  function cycleLoop() { T.loop = T.loop === 'off' ? 'all' : T.loop === 'all' ? 'one' : 'off'; v.loop = T.loop === 'one'; toolbar(); toast('Loop: ' + { off: 'Off', all: 'All', one: 'One' }[T.loop]); }
  function setSleep(m) { clearTimeout(T.sleepT); T.sleep = m; T.sleepEnd = m === -1; if (m > 0) { T.sleepT = setTimeout(() => { v.pause(); T.sleep = 0; toast('Sleep timer: playback paused'); syncPP(); toolbar(); }, m * 60000); } toast(m === 0 ? 'Sleep timer off' : m === -1 ? 'Playback will stop at the end of this video' : 'Playback will pause in ' + m + ' minutes'); toolbar(); }
  async function saveClip() {
    if (typeof MediaRecorder === 'undefined' || !v.captureStream) return toast('Clipping is not supported on this device'); const a = T.cutA || 0, b = T.cutB == null ? dur() : T.cutB; if (b - a < 0.5) return toast('Pick a longer clip'); closePanel(); toast('Recording clip… ' + M.fmtClock(b - a), { ms: 4000 });
    const wasMuted = v.muted; const stream = v.captureStream(); const chunks = []; const mr = new MediaRecorder(stream); mr.ondataavailable = e => e.data.size && chunks.push(e.data);
    const done = new Promise(res => { mr.onstop = res; }); v.currentTime = a; await new Promise(r => setTimeout(r, 200)); mr.start(); v.play(); const iv = setInterval(() => { if (v.currentTime >= b || v.ended) { clearInterval(iv); v.pause(); mr.stop(); } }, 100); await done; v.muted = wasMuted;
    const blob = new Blob(chunks, { type: mr.mimeType || 'video/webm' }); const f = new File([blob], M.stripExt(cur.name) + '_clip.webm', { type: blob.type, lastModified: Date.now() }); const rec = { id: M.uid('m'), name: f.name, folder: cur.folder, size: f.size, mtime: Date.now(), added: Date.now(), type: f.type, blob: f, kind: 'video', duration: b - a, w: cur.w, h: cur.h, thumb: cur.thumb }; await C.addItem(rec); toast('Clip saved to ' + cur.folder);
  }

  /* ───────── buttons ───────── */
  function bindButtons() {
    R.addEventListener('click', e => {
      const t = e.target; const p = t.closest('[data-p]'), tb = t.closest('[data-t]');
      if (p) { const k = p.dataset.p; showControls(); if (k === 'back') return P.back(); if (k === 'pp') return togglePlay(); if (k === 'next') return next(); if (k === 'prev') return prev(); if (k === 'ar') return cycleAspect(); if (k === 'pip') return pip(); if (k === 'more') return openPanel('more', true); if (k === 'decoder') return decoderDialog(); if (k === 'lock') return lock(true); if (k === 'unlock') return lock(false); if (k === 'rx') return hideResume(); if (k === 'startover') { v.currentTime = 0; hideResume(); } return; }
      if (tb) { showControls(); const k = tb.dataset.t; if (k === 'speed') return openPanel('speed'); if (k === 'shot') return screenshot(); if (k === 'head') { T.audioOnly = !T.audioOnly; T.bg = T.audioOnly; q('.mx-bgart').hidden = !(T.audioOnly || cur.kind === 'audio'); v.style.visibility = T.audioOnly || cur.kind === 'audio' ? 'hidden' : 'visible'; toolbar(); return toast(T.bg ? 'Background play on' : 'Background play off'); } if (k === 'rot') return rotate(); if (k === 'eq') { ensureAudio(); return openPanel('eq', true); } if (k === 'expand') { T.expanded = true; toolbar(); return; } if (k === 'collapse') { T.expanded = false; toolbar(); return; }
        if (k === 'night') { ensureAudio(); T.night = !T.night; applyAudio(); toolbar(); return toast('Night mode ' + (T.night ? 'on' : 'off')); } if (k === 'customise') return customise(); if (k === 'shuffle') { T.shuffle = !T.shuffle; toolbar(); return toast('Shuffle ' + (T.shuffle ? 'on' : 'off')); } if (k === 'loop') return cycleLoop(); if (k === 'mute') { T.mute = !T.mute; applyVol(); toolbar(); return; } if (k === 'sleep') return openPanel('sleep'); if (k === 'abRepeat') return abTap(); if (k === 'mirror') { T.mirror = !T.mirror; layout(); toolbar(); return; } if (k === 'vflip') { T.vflip = !T.vflip; layout(); toolbar(); return; } }
    });
    bindPanelClicks();
    R.addEventListener('pointerdown', e => { if (T.panel && !e.target.closest('#mxPnl') && !e.target.closest('.mx-top') ) { if (T.panel === 'display') return; } }, true);
  }
  function customise() { const sc = disp().shortcuts; C.openCard('<h3 style="margin-bottom:6px">Customise Items</h3><div class="mx-cbody">' + M.SHORTCUTS.filter(s => s[0] !== 'customise').map(s => '<button class="mx-cb' + (sc[s[0]] !== false ? ' mx-on' : '') + '" data-sc="' + s[0] + '" style="padding:12px 4px;width:100%"><i></i>' + s[1] + '</button>').join('') + '</div>', { onclick: e => { const b = e.target.closest('[data-sc]'); if (b) { sc[b.dataset.sc] = !(sc[b.dataset.sc] !== false); b.classList.toggle('mx-on', sc[b.dataset.sc]); } }, ok: () => { C.save(); toolbar(); } }); }
  function abTap() { const t = v.currentTime; const n = M.abStep(T.ab, t); T.ab = n; abBadge(); toast(!n ? 'A-B repeat cleared' : n.b == null ? 'A set at ' + M.fmtClock(n.a) : 'Repeating ' + M.fmtClock(n.a) + ' to ' + M.fmtClock(n.b)); toolbar(); }
  function abBadge() { const el = q('.mx-ab'); if (!el) return; if (!T.ab) { el.hidden = true; return; } el.hidden = false; el.textContent = 'A-B ' + M.fmtClock(T.ab.a) + (T.ab.b != null ? ' \u2192 ' + M.fmtClock(T.ab.b) : ' \u2192 ?'); }
  function lock(on) { T.locked = on; if (on) { hideControls(); q('.mx-lockbtn').classList.remove('mx-hide'); clearTimeout(T.lockT); T.lockT = setTimeout(() => q('.mx-lockbtn').classList.add('mx-hide'), 2500); q('.mx-lockbtn').innerHTML = pic('locked'); } else { q('.mx-lockbtn').classList.add('mx-hide'); showControls(); } }
  function pip() { if (!doc0.pictureInPictureEnabled || !v.requestPictureInPicture) return toast('Picture-in-Picture is not available here'); (doc0.pictureInPictureElement ? doc0.exitPictureInPicture() : v.requestPictureInPicture()).catch(() => toast('Picture-in-Picture is not available here')); }
  function screenshot() {
    try { const c = doc0.createElement('canvas'); c.width = v.videoWidth || 640; c.height = v.videoHeight || 360; c.getContext('2d').drawImage(v, 0, 0, c.width, c.height); c.toBlob(b => { if (!b) return toast('Could not take a screenshot'); const a = doc0.createElement('a'); a.href = URL.createObjectURL(b); a.download = M.stripExt(cur.name) + '_' + M.fmtClock(v.currentTime).replace(':', '-') + '.png'; doc0.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); toast('Screenshot download requested', { icon: true, ms: 3000 }); }, 'image/png'); } catch (_) { toast('Could not take a screenshot'); }
  }
  function rotate() {
    T.land = !T.land; const o = screen.orientation; if (o && o.lock) { o.lock(T.land ? 'landscape' : 'portrait').catch(() => fallbackRotate()); setTimeout(layout, 300); } else fallbackRotate();
  }
  function fallbackRotate() { const P0 = R.parentElement; const w = P0.clientWidth, h = P0.clientHeight; if (T.land) { R.style.cssText = 'width:' + h + 'px;height:' + w + 'px;left:' + (w - h) / 2 + 'px;top:' + (h - w) / 2 + 'px;right:auto;bottom:auto;transform:rotate(90deg);inset:auto'; } else R.style.cssText = ''; T.rotFallback = T.land; setTimeout(layout, 50); }
  function showResume() { const r = q('.mx-resume'); r.hidden = false; clearTimeout(T.resT); T.resT = setTimeout(hideResume, 6000); }
  function hideResume() { const r = q('.mx-resume'); if (r) r.hidden = true; }

  /* ───────── lifecycle ───────── */
  function open(ctx, items, index, o) {
    if (T.alive && R && ctx.root === R && v) { /* reopen/replace within an existing session */ }
    C = ctx; R = ctx.root; list = items.slice(); T.alive = true; T.panel = ''; T.locked = false; T.expanded = false; T.zoom = 1; T.panX = T.panY = 0; T.mirror = T.vflip = false; T.aspect = 'original'; T.bg = false; T.audioOnly = false; T.loop = 'off'; T.shuffle = false; T.mute = false; T.night = false; T.sync = 0; T.stereo = 'stereo'; T.bright = 100; T.vol = 100; T.ab = null; T.cutA = 0; T.cutB = null;
    if (ac) { try { ac.close(); } catch (_) {} ac = null; nodes = null; }
    build(); q('.mx-hw').textContent = { hw: 'HW', hwp: 'HW+', sw: 'SW' }[C.S.settings.decoder] || 'HW'; applyBright(); showControls(); renderSubStyle(); window.addEventListener('resize', layout); doc0.addEventListener('visibilitychange', onVis);
    if (C.S.settings.keepOn || disp().keepOn) wake(); ensureAudio(); load(index, { resume: o.resume !== false });
    T.subDelay = 0; syncPP(); q('.mx-pp').innerHTML = pic('pause');
  }
  let wl = null; async function wake() { try { wl = await navigator.wakeLock?.request('screen'); } catch (_) {} }
  function onVis() { if (!doc0.hidden || !T.alive) return; }
  function flush() { if (cur && v) { const h = C.hist(cur.id); if (v.currentTime > 0) { h.pos = v.currentTime; h.last = Date.now(); C.save(); } } }
  function teardown(keep) { if (!keep) window.__MusicPro?.releaseExternalSession?.(session); flush(); clearTimeout(T.hideT); clearTimeout(T.sleepT); window.removeEventListener('resize', layout); try { wl?.release(); } catch (_) {} wl = null; if (!keep) { try { v.pause(); v.removeAttribute('src'); v.load(); } catch (_) {} if (ac) { try { ac.close(); } catch (_) {} ac = null; nodes = null; } T.alive = false; cur = null; R.style.cssText = ''; try { screen.orientation?.unlock?.(); } catch (_) {} } }
  function exit() { const keepBg = T.bg && v && !v.paused; if (T.panel) { closePanel(); } teardown(keepBg); if (!keepBg && R) R.innerHTML = ''; C.exit(); if (keepBg) setTimeout(() => window.dispatchEvent(new Event('mxpro-mini')), 0); }
  let lastBack = 0;
  const P = {
    open, flush, info(item) { const save = cur; cur = item; /* standalone info page */ C.openCard('<h3 style="margin-bottom:6px">Information</h3><div class="mx-cbody"><dl class="mx-info"><dt>File</dt><dd>' + esc(item.name) + '</dd><dt>Imported folder</dt><dd>' + esc(item.folder) + '</dd><dt>Size</dt><dd>' + M.fmtSizeLong(item.size) + '</dd><dt>Date</dt><dd>' + M.fmtDate(item.mtime) + '</dd>' + (item.w ? '<dt>Resolution</dt><dd>' + item.w + ' x ' + item.h + '</dd>' : '') + '<dt>Duration</dt><dd>' + M.fmtClock(item.duration) + '</dd></dl></div>', { cancel: false, okLabel: 'Close' }); cur = save; },
    back() {
      if (!T.alive || !R) return false; if (T.panel) { if (T.panel === 'stereo') { T.panel = 'audio'; renderPanel(); } else if (['audio', 'sub', 'queue', 'aspect', 'bookmark', 'cut', 'info', 'more2', 'tutorial', 'sleep'].includes(T.panel)) { T.panel = 'more'; q('#mxPnl').classList.add('mx-glass'); renderPanel(); } else closePanel(); return true; }
      if (T.locked) { toggleControls(); return true; } if (disp().showAtStart === 'never') return false;
      if (C.S.settings.doubleBack) { const now = Date.now(); if (now - lastBack > 1800) { lastBack = now; toast('Press back again to exit'); return true; } }
      exit(); return true;
    },
    close() { if (T.alive) { teardown(false); if (R) R.innerHTML = ''; } }, applyDisplay() { if (!T.alive || !R) return; toolbar(); renderSubStyle(); updateSeek(); renderSub(); },
    mini() { if (!T.alive || !cur || !T.bg || !R || !R.classList.contains('mx-off')) return ''; return '<div class="mx-mini"><span data-mini="open">' + esc(M.stripExt(cur.name)) + '</span><button class="mx-ib" data-mini="pp" aria-label="Play or pause"><svg viewBox="0 0 24 24">' + (v.paused ? PI.playb : PI.pause) + '</svg></button><button class="mx-ib" data-mini="close" aria-label="Close"><svg viewBox="0 0 24 24" style="fill:none;stroke:#fff;stroke-width:2">' + PI.x + '</svg></button></div>'; },
    miniAction(a) { if (!T.alive) return; if (a === 'pp') { v.paused ? v.play() : v.pause(); window.dispatchEvent(new Event('mxpro-mini')); } if (a === 'close') { teardown(false); R.innerHTML = ''; window.dispatchEvent(new Event('mxpro-mini')); } if (a === 'open') { C.reopen && C.reopen(); const root = R; root.classList.remove('mx-off'); window.ShytphoneMxPro._state().screen = 'player'; ['mxHome', 'mxBrowse'].forEach(id => document.getElementById(id)?.classList.add('mx-off')); showControls(); } },
    _t: () => T, _v: () => v
  };
  window.addEventListener('mxpro-mini', () => { const s = window.ShytphoneMxPro?._state?.(); if (s && (s.screen === 'home' || s.screen === 'browse')) { const el = document.getElementById(s.screen === 'home' ? 'mxHome' : 'mxBrowse'); if (!el) return; el.querySelector('.mx-mini')?.remove(); const h = P.mini(); if (h) el.insertAdjacentHTML('beforeend', h); } });
  window.MxProPlayer = P;
})();

/* MX Pro — library, home (Local / Video / Search), folders, sheets, local tools and the Settings tree.
   The player lives in mx-pro-player.js. Pure logic is in mx-pro-core.js. Public API: window.ShytphoneMxPro. */
(() => {
  'use strict';
  const M = window.MxProCore;
  const view = document.getElementById('mxProView');
  if (!M || !view || window.ShytphoneMxPro) return;
  const doc0 = document;
  const tg = window.Telegram?.WebApp;

  /* ───────── storage ───────── */
  const uid0 = Number(tg?.initDataUnsafe?.user?.id) || 0;
  const SCOPE = uid0 > 0 ? 'shytphone:user:' + uid0 + ':' : 'shytphone:guest:';
  const KEY = SCOPE + 'shytphone-mxpro.state';
  const DB = 'shytphone-mxpro-' + (uid0 > 0 ? uid0 : 'guest');
  const readJSON = k => { try { return JSON.parse(localStorage.getItem(k)); } catch (_) { return null; } };
  let S = M.normalizeState(readJSON(KEY));
  let saveT = 0;
  function save(now) { clearTimeout(saveT); const go = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (_) { toast('Storage is full'); } }; now ? go() : (saveT = setTimeout(go, 250)); }
  let dbp = null;
  const db = () => dbp || (dbp = new Promise((res, rej) => { const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => r.result.createObjectStore('media', { keyPath: 'id' }); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }));
  const tx = async (mode, fn) => { const d = await db(); return new Promise((res, rej) => { const t = d.transaction('media', mode); const st = t.objectStore('media'); const out = fn(st); t.oncomplete = () => res(out && out.result !== undefined ? out.result : undefined); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); }); };
  const dbAll = () => db().then(d => new Promise((res, rej) => { const r = d.transaction('media').objectStore('media').getAll(); r.onsuccess = () => res(r.result || []); r.onerror = () => rej(r.error); }));
  const dbPut = rec => tx('readwrite', s => s.put(rec));
  const dbDel = id => tx('readwrite', s => s.delete(id));
  let LIB = [];
  const byId = id => LIB.find(i => i.id === id);
  const urlCache = new Map();
  const blobUrl = it => { let u = urlCache.get(it.id); if (!u) { u = URL.createObjectURL(it.blob); urlCache.set(it.id, u); } return u; };
  const privateIds = () => new Set(S.privacy.ids);
  const visible = () => LIB.filter(i => !i.deleted && !privateIds().has(i.id) && !(S.settings.hiddenFolders || []).includes(i.folder));

  /* ───────── helpers / icons ───────── */
  const $ = (s, r) => (r || view).querySelector(s), $$ = (s, r) => Array.from((r || view).querySelectorAll(s));
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const hap = () => { try { navigator.vibrate?.(6); } catch (_) {} };
  const I = {
    back: '<path d="M19 12H5M12 19l-7-7 7-7"/>', search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.6-3.6"/>', layout: '<rect x="3.5" y="4" width="17" height="16" rx="1.5"/><path d="M12 4v16M3.5 11h8.5M12 12.5h8.5"/>', more: '<circle cx="12" cy="5" r="1.5" fill="currentColor"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/><circle cx="12" cy="19" r="1.5" fill="currentColor"/>',
    all: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><path d="m13.5 17 2.2 2.2L20 14.8"/>', fm: '<path d="M4 6.5a1.5 1.5 0 0 1 1.5-1.5h4l2 2h7A1.5 1.5 0 0 1 20 8.5v9A1.5 1.5 0 0 1 18.5 19h-13A1.5 1.5 0 0 1 4 17.5z"/>', playlist: '<path d="M4 7h11M4 11.5h11M4 16h6M16 14v6M13 17h6"/>', music: '<path d="M9 18V6l10-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/>', transfer: '<rect x="8" y="3" width="8" height="18" rx="2"/>',
    cleaner: '<path d="M14 4l6 6-6.5 3.5-3-3zM10.5 10.5 4 17l3 3 6.5-6.5M7.5 14.5l2 2"/>', lock: '<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>', bin: '<path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13"/><path d="m10 12 2 2.5 2-2.5" />', shirt: '<path d="m8 4-5 3.5L5 11l2-1v10h10V10l2 1 2-3.5L16 4c-.5 1.5-2 2.3-4 2.3S8.5 5.5 8 4z"/>',
    folderTab: '<path d="M3 6.5A1.5 1.5 0 0 1 4.5 5h4.4l2 2H19.5A1.5 1.5 0 0 1 21 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z" class="mx-fill"/>', videoTab: '<circle cx="12" cy="12" r="9"/><path d="M10 8.5v7l6-3.5z" class="mx-fill"/>', searchTab: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.4-4.4"/>',
    chev: '<path d="m9 6 6 6-6 6"/>', down: '<path d="m6 9 6 6 6-6"/>', play: '<path d="M8 5.5v13l11-6.5z" class="mx-fill"/>', check: '<path d="m5 12.5 4.5 4.5L19 7"/>', close: '<path d="M18 6 6 18M6 6l12 12"/>',
    title: '<path d="M4 9h6M4 5h6M4 5v0M11.5 14 7 4M3.5 14l4-10M5 12h5M15 6v12M12.5 15.5 15 18l2.5-2.5"/>', date: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3.5V6.5M15 3.5V6.5M8 14h8"/>', played: '<path d="M12 7v5l3 2"/><path d="M4 12a8 8 0 1 0 2.4-5.7L4 8.5"/><path d="M4 4v4.5h4.5"/>', status: '<circle cx="12" cy="12" r="8.5"/><path d="M10.5 8.8v6.4l5-3.2z" class="mx-fill"/>', length: '<rect x="3.5" y="5" width="17" height="12" rx="2"/><path d="M10.5 8.5v5l4-2.5zM8 20h8"/>',
    size: '<path d="M6 3.5h9l3.5 3.5V19a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 19V5A1.5 1.5 0 0 1 6 3.5zM8 15h8M8 18h8"/>', resolution: '<rect x="3.5" y="5.5" width="17" height="13" rx="2"/><path d="M8 9.5v5M8 12h3M11 9.5v5M13.5 9.5v5h1.8a2.5 2.5 0 0 0 0-5z"/>', path: '<path d="M6 3.5h9l3.5 3.5V19a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 19V5A1.5 1.5 0 0 1 6 3.5z"/><circle cx="12" cy="14" r="2"/><path d="M12 10.5c-2 0-3.5 1.6-3.5 3.3 0 2 3.5 5 3.5 5s3.5-3 3.5-5c0-1.700-1.500-3.300-3.500-3.300z" opacity="0"/>', fps: '<path d="M5 8.5h4M5 8.5v6M9 11.5H5M12 8.5h4a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1zM5 19h14M5 17.5v3M9 17.5v3M13 17.5v3M17 17.5v3"/>', type: '<path d="M6 3.5h9l3.5 3.5V19a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 19V5A1.5 1.5 0 0 1 6 3.5z"/><path d="M10 10.5v5l4-2.500z" class="mx-fill"/>',
    allf: '<path d="M3 7a1.500 1.500 0 0 1 1.500-1.500h4l2 2h7A1.500 1.500 0 0 1 19 9v8.500A1.500 1.500 0 0 1 17.500 19h-13A1.500 1.500 0 0 1 3 17.500z"/><text x="13" y="17" font-size="6" fill="currentColor" stroke="none" font-weight="700">ALL</text>', files: '<path d="M6 3.5h9l3.500 3.500V19a1.500 1.500 0 0 1-1.500 1.500H6A1.500 1.500 0 0 1 4.500 19V5A1.500 1.500 0 0 1 6 3.500zM8.500 13h7M8.500 16.500h5"/>', foldersI: '<path d="M3.500 6.500A1.500 1.500 0 0 1 5 5h4.500l2 2H19a1.500 1.500 0 0 1 1.500 1.500v9A1.500 1.500 0 0 1 19 19H5a1.500 1.500 0 0 1-1.500-1.500z"/>', listL: '<rect x="4" y="5" width="16" height="5" rx="1"/><rect x="4" y="14" width="16" height="5" rx="1"/>', gridL: '<rect x="4" y="4" width="7" height="7" rx="1.200"/><rect x="13" y="4" width="7" height="7" rx="1.200"/><rect x="4" y="13" width="7" height="7" rx="1.200"/><rect x="13" y="13" width="7" height="7" rx="1.200"/>',
    asc: '<path d="M12 19V6M6.500 11.500 12 6l5.500 5.500"/>', desc: '<path d="M12 5v13M6.500 12.500 12 18l5.500-5.500"/>',
    sList: '<path d="M4 7h16M4 12h16M4 17h16"/>', sPlayer: '<path d="M12 3 4 7.500v9L12 21l8-4.500v-9z"/><circle cx="12" cy="12" r="2.500"/>', sDecoder: '<rect x="6" y="6" width="12" height="12" rx="1.500"/><rect x="9.500" y="9.500" width="5" height="5"/><path d="M9 3v3M15 3v3M9 18v3M15 18v3M3 9h3M3 15h3M18 9h3M18 15h3"/>', sAudio: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M10.500 16V8.500l4-1V14"/><circle cx="9" cy="16" r="1.500"/><circle cx="13" cy="14" r="1.500"/>', sSub: '<rect x="3.500" y="5.500" width="17" height="13" rx="2"/><path d="M6.500 14h5M13.500 14h4M6.500 10.500h2.500M11 10.500h6.500"/>', sGeneral: '<circle cx="12" cy="12" r="8.500"/><path d="M12 7.500v5.500M12 16v.500"/>', sDev: '<rect x="7" y="3.500" width="10" height="17" rx="2.500"/><path d="M10 9 8.500 12l1.500 3M14 9l1.500 3-1.500 3"/>', sLang: '<rect x="6" y="3" width="12" height="18" rx="2"/><path d="m9 17 2-5 2 5M9.700 15.500h2.600"/>',
    heart: '<path d="M12 20s-7.500-4.500-7.500-10A4.200 4.200 0 0 1 12 7.500 4.200 4.200 0 0 1 19.500 10c0 5.500-7.500 10-7.500 10z"/>', folderPlain: '<path d="M2 6.500A2.500 2.500 0 0 1 4.500 4h5.300a2 2 0 0 1 1.600.8l1.100 1.400h7A2.500 2.500 0 0 1 22 8.700v8.800A2.500 2.500 0 0 1 19.500 20h-15A2.500 2.500 0 0 1 2 17.500z"/>',
    camera: '<rect x="4" y="8" width="16" height="11" rx="2"/><path d="M8.500 8 10 5.500h4L15.500 8"/><circle cx="12" cy="13.500" r="3"/>', movies: '<rect x="4" y="8" width="16" height="11" rx="1.500"/><path d="M4 12h16M7.500 8 9 12M12 8l1.500 4M16.500 8 18 12"/>', whatsapp: '<circle cx="12" cy="12" r="7.500"/><path d="M8.500 17.500 7.500 20l2.800-1M9.500 9.500c0 3 2 5 5 5l1-1.500-1.800-.8-.8.8c-1-.4-1.800-1.200-2.200-2.200l.8-.8-.8-1.800z"/>',
    vol: '<path d="M4 10v4h3.500L12 18V6L7.500 10zM15.500 9a4 4 0 0 1 0 6"/>', sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2.500M12 18.500V21M3 12h2.500M18.500 12H21M5.600 5.600l1.800 1.800M16.600 16.600l1.800 1.800M5.600 18.400l1.800-1.800M16.600 7.400l1.800-1.800"/>'
  };
  const ic = (n, cls) => '<svg viewBox="0 0 24 24"' + (cls ? ' class="' + cls + '"' : '') + ' aria-hidden="true">' + (I[n] || '') + '</svg>';
  const folderSvg = '<svg viewBox="0 0 84 66"><path d="M4 12a6 6 0 0 1 6-6h20a6 6 0 0 1 4.500 2L40 14h34a6 6 0 0 1 6 6v36a6 6 0 0 1-6 6H10a6 6 0 0 1-6-6z"/></svg>';

  /* ───────── skeleton ───────── */
  view.innerHTML =
    '<section class="mx-screen" id="mxHome"></section><section class="mx-screen mx-off" id="mxBrowse"></section><section class="mx-screen mx-off" id="mxSettings"></section><section class="mx-screen mx-off" id="mxPage"></section><section class="mx-screen mx-off mx-player" id="mxPlayer"></section>' +
    '<div class="mx-scrim" id="mxScrim"></div><div class="mx-card" id="mxCard"></div><div class="mx-sheet" id="mxSheet"></div><div class="mx-toast" id="mxToast" role="status"></div>';
  const SCREENS = { home: $('#mxHome'), browse: $('#mxBrowse'), settings: $('#mxSettings'), page: $('#mxPage'), player: $('#mxPlayer') };
  const st = { screen: 'home', tab: 'local', stack: [], browse: null, q: '', selecting: false, picked: new Set(), card: null, sheet: null, pop: null, disc: false };
  const scrim = $('#mxScrim');
  function go(name, under) { st.screen = name; Object.keys(SCREENS).forEach(k => { SCREENS[k].classList.toggle('mx-off', k !== name && k !== under); SCREENS[k].classList.toggle('mx-under', k === under && k !== name); }); }
  view.addEventListener('scroll', () => { if (view.scrollLeft || view.scrollTop) { view.scrollLeft = 0; view.scrollTop = 0; } });

  /* toast / card / sheet / popover / dialogs */
  let toastT = 0;
  function toast(msg, o) { const el = $('#mxToast'); el.innerHTML = (o && o.icon ? '<i><svg viewBox="0 0 24 24"><path d="M8 5.500v13l11-6.500z"/></svg></i>' : '') + '<span>' + esc(msg) + '</span>'; el.classList.add('mx-show'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('mx-show'), (o && o.ms) || 2400); }
  function openCard(html, o) {
    o = o || {}; const c = $('#mxCard'); c.innerHTML = html + (o.noFoot ? '' : '<div class="mx-cfoot">' + (o.cancel === false ? '' : '<button data-cx="cancel">' + (o.cancelLabel || 'Cancel') + '</button>') + '<button class="mx-ok" data-cx="ok">' + (o.okLabel || 'Done') + '</button></div>');
    c.className = 'mx-card mx-show' + (o.cls ? ' ' + o.cls : ''); scrim.style.zIndex = 40; scrim.classList.add('mx-show'); st.card = o;
    c.onclick = e => { const b = e.target.closest('[data-cx]'); if (b) { const k = b.dataset.cx; if (k === 'ok') { if (o.ok && o.ok() === false) return; } else o.cancelFn?.(); closeCard(); return; } o.onclick?.(e); };
  }
  function closeCard() { $('#mxCard').classList.remove('mx-show'); st.card = null; if (!st.sheet) scrim.classList.remove('mx-show'); }
  function openSheet(html, o) { const s = $('#mxSheet'); s.innerHTML = html; s.classList.add('mx-show'); scrim.style.zIndex = 40; scrim.classList.add('mx-show'); st.sheet = o || {}; s.onclick = e => o && o.onclick && o.onclick(e); }
  function closeSheet() { $('#mxSheet').classList.remove('mx-show'); st.sheet = null; if (!st.card) scrim.classList.remove('mx-show'); }
  scrim.addEventListener('click', () => { if (st.card && st.card.modal) return; if (st.card) { st.card.cancelFn?.(); closeCard(); } else if (st.sheet) closeSheet(); });
  function closePop() { st.pop?.el.remove(); st.pop?.off(); st.pop = null; }
  function popover(anchor, items, o) {
    closePop(); o = o || {}; const el = doc0.createElement('div'); el.className = 'mx-pop'; el.innerHTML = items.map((x, i) => '<button data-i="' + i + '" class="' + (x.cls || '') + '">' + esc(x.label) + '</button>').join(''); view.appendChild(el);
    const vr = view.getBoundingClientRect(), ar = anchor.getBoundingClientRect(); const w = el.offsetWidth, h = el.offsetHeight;
    let x = Math.min(vr.width - w - 8, Math.max(8, ar.right - vr.left - w)), y = ar.bottom - vr.top + 4; if (y + h > vr.height - 8) y = Math.max(8, ar.top - vr.top - h - 4); el.style.left = x + 'px'; el.style.top = y + 'px';
    const away = e => { if (!el.contains(e.target)) closePop(); }; setTimeout(() => doc0.addEventListener('pointerdown', away, true), 0);
    el.onclick = e => { const b = e.target.closest('[data-i]'); if (b) { closePop(); items[+b.dataset.i].fn(); } };
    st.pop = { el, off: () => doc0.removeEventListener('pointerdown', away, true) };
  }
  function radioDialog(title, options, cur, cb) {
    openCard('<h3 style="margin-bottom:8px">' + esc(title) + '</h3><div class="mx-cbody">' + options.map((o, i) => '<button class="mx-radio' + (String(o.v) === String(cur) ? ' mx-on' : '') + '" data-ri="' + i + '"><i></i><span>' + esc(o.l) + '</span></button>').join('') + '</div>', { noFoot: true, onclick: e => { const b = e.target.closest('[data-ri]'); if (!b) return; closeCard(); cb(options[+b.dataset.ri].v); } });
  }
  function inputDialog(title, value, cb, o) {
    o = o || {}; openCard('<h3>' + esc(title) + '</h3><input class="mx-input" id="mxIn" type="' + (o.type || 'text') + '" value="' + esc(value) + '" ' + (o.pin ? 'inputmode="numeric" maxlength="8" autocomplete="off"' : '') + '>' + (o.pin2 ? '<input class="mx-input" id="mxIn2" type="password" placeholder="Repeat PIN" inputmode="numeric" maxlength="8">' : ''), { okLabel: o.ok || 'OK', ok: () => { const r = cb($('#mxIn').value, $('#mxIn2')?.value); return r; } });
    setTimeout(() => { const i = $('#mxIn'); i?.focus(); i?.select?.(); }, 260);
  }
  const confirmDialog = (title, text, okLabel, fn) => openCard('<h3>' + esc(title) + '</h3>' + (text ? '<p style="margin-top:10px;color:#c7c9ce;font-size:14px;line-height:1.5">' + esc(text) + '</p>' : ''), { okLabel, ok: () => { fn(); } });

  /* ───────── import ───────── */
  function pick(accept, multiple, dir, cb) {
    const i = doc0.createElement('input'); i.type = 'file'; i.accept = accept; i.multiple = !!multiple; if (dir) { i.setAttribute('webkitdirectory', ''); i.setAttribute('directory', ''); }
    i.style.cssText = 'position:fixed;left:-9999px;opacity:0'; doc0.body.appendChild(i); i.onchange = () => { const f = Array.from(i.files || []); i.remove(); if (f.length) cb(f); }; i.addEventListener('cancel', () => i.remove()); i.click();
  }
  function probe(file) {
    return new Promise(res => {
      const kind = M.kindOf(file.name, file.type); const u = URL.createObjectURL(file); const v = doc0.createElement(kind === 'audio' ? 'audio' : 'video'); v.preload = 'metadata'; v.muted = true; v.playsInline = true; let done = false;
      const fin = o => { if (done) return; done = true; URL.revokeObjectURL(u); v.removeAttribute('src'); v.load?.(); res(o); }; const base = { kind, duration: 0, w: 0, h: 0, thumb: '' };
      const t = setTimeout(() => fin(base), 9000); v.onerror = () => { clearTimeout(t); fin(base); };
      v.onloadedmetadata = () => { base.duration = isFinite(v.duration) ? v.duration : 0; base.w = v.videoWidth || 0; base.h = v.videoHeight || 0; if (kind === 'audio') { clearTimeout(t); fin(base); return; } try { v.currentTime = Math.min(1, (v.duration || 2) * 0.1); } catch (_) { clearTimeout(t); fin(base); } };
      v.onseeked = () => { clearTimeout(t); try { const s = Math.min(1, 360 / Math.max(v.videoWidth, 1)); const c = doc0.createElement('canvas'); c.width = Math.max(2, Math.round(v.videoWidth * s)); c.height = Math.max(2, Math.round(v.videoHeight * s)); c.getContext('2d').drawImage(v, 0, 0, c.width, c.height); base.thumb = c.toDataURL('image/jpeg', 0.7); } catch (_) {} fin(base); };
      v.src = u;
    });
  }
  async function importFiles(files) {
    files = files.filter(f => /^(video|audio)\//.test(f.type) || /\.(mp4|mkv|webm|mov|avi|3gp|m4v|ogv|mp3|m4a|aac|wav|ogg|flac|opus|wma)$/i.test(f.name)); if (!files.length) return toast('No media files found');
    let added = 0, failed = 0, n = 0; for (const f of files) {
      n++; toast('Adding ' + n + ' of ' + files.length + '…', { ms: 60000 }); const folder = M.folderOf(f);
      if (LIB.some(i => !i.deleted && i.name === f.name && i.size === f.size && i.folder === folder)) continue;
      const meta = await probe(f); const rec = { id: M.uid('m'), name: f.name, folder, size: f.size, mtime: f.lastModified || Date.now(), added: Date.now(), type: f.type, blob: f, ...meta };
      try { await dbPut(rec); LIB.push(rec); added++; } catch (_) { failed++; }
    }
    toast(failed ? (added ? 'Added ' + M.plural(added, 'file') + '; ' : '') + failed + ' could not be saved. Check storage and try again.' : added ? 'Added ' + M.plural(added, 'file') : 'Already in your library'); refresh();
  }
  const addMenu = anchor => popover(anchor, [{ label: 'Add videos', fn: () => pick('video/*,audio/*,.mkv,.avi,.flac', true, false, importFiles) }, { label: 'Add a folder', fn: () => pick('', true, true, importFiles) }]);

  /* ───────── home ───────── */
  const home = SCREENS.home;
  function sortedFolders() { const g = M.groupFolders(visible().filter(i => i.kind === 'video'), { newDays: S.settings.newPeriod }); return M.sortFolders(g, S.settings.sort, S.settings.dir); }
  const lastItem = () => { for (const id of S.recents) { const i = byId(id); if (i && !i.deleted) return i; } return null; };
  function folderCell(f) {
    const g = f.icon !== 'plain' ? '<span class="mx-fg">' + ic(f.icon) + '</span>' : '';
    const cur = lastItem() && lastItem().folder === f.name;
    return '<button class="mx-fo" data-folder="' + esc(f.name) + '"><div class="mx-fi">' + folderSvg + g + (f.newCount ? '<span class="mx-badge">' + f.newCount + '</span>' : '') + '</div><div><div class="mx-fn' + (cur ? ' mx-cur' : '') + '">' + esc(f.name) + '</div><div class="mx-fc">' + M.plural(f.count, 'video') + '</div></div></button>';
  }
  const QA = [['all', 'All', 'c-all', 'discover'], ['fm', 'File Manager', 'c-fm', 'fileman'], ['playlist', 'My Playlist', 'c-pl', 'playlists'], ['music', 'Music Player', 'c-mu', 'music'], ['cleaner', 'Cleaner', 'c-cl', 'cleaner'], ['lock', 'Privacy', 'c-pr', 'privacy'], ['bin', 'Recycle Bin', 'c-rb', 'bin'], ['shirt', 'App Theme', 'c-th', 'theme']];
  const qaHtml = () => '<div class="mx-qa">' + QA.map(q => '<button class="mx-q" data-qa="' + q[3] + '"><i class="' + q[2] + '">' + ic(q[0]) + (q[0] === 'fm' ? '<b></b>' : '') + '</i>' + q[1] + '</button>').join('') + '</div>';
  function histHtml() {
    if (!S.settings.localHistory) return ''; const items = S.recents.map(byId).filter(i => i && !i.deleted && !privateIds().has(i.id)); if (!items.length) return '';
    return '<div class="mx-hist"><h3><span>Local History</span>' + ic('chev') + '</h3><div class="mx-hrow">' + items.map(i => { const h = S.history[i.id]; const p = h && i.duration ? Math.min(100, h.pos / i.duration * 100) : 0; return '<button class="mx-hc" data-play="' + i.id + '">' + (i.thumb ? '<img alt="" src="' + i.thumb + '">' : '') + '<em>' + M.fmtClock(i.duration) + '</em>' + (p ? '<u style="width:' + p + '%"></u>' : '') + '</button>'; }).join('') + '</div></div>';
  }
  function emptyHtml() { return '<div class="mx-empty"><b>No videos yet</b>Add videos or a whole folder from this device to start watching.<br>Imported media is stored locally and is not included in backups.<br><button class="mx-btn" data-act="add">Add videos</button><button class="mx-btn mx-ghost" data-act="addfolder">Add a folder</button></div>'; }
  function renderHome() {
    const tab = st.tab; const nav = '<div class="mx-nav">' + [['local', 'Local', 'folderTab'], ['video', 'Video', 'videoTab'], ['search', 'Search', 'searchTab']].map(t => '<button data-tab="' + t[0] + '" class="' + (tab === t[0] ? 'mx-on' : '') + '">' + ic(t[2]) + t[1] + '</button>').join('') + '</div>';
    let body = '', head;
    if (tab === 'search') {
      head = '<div class="mx-bar"><div style="flex:1;display:flex;align-items:center;gap:10px;background:#1c1d20;border-radius:22px;padding:0 14px;height:44px">' + ic('search').replace('<svg', '<svg width="20" height="20" style="width:20px;height:20px;color:#9b9ea3"') + '<input id="mxQ" placeholder="Search videos" autocomplete="off" value="' + esc(st.q) + '" style="flex:1;min-width:0;background:none;border:0;outline:0;color:inherit;font:inherit;font-size:16px;-webkit-user-select:text;user-select:text"></div></div>';
      const res = M.search(visible(), st.q); body = st.q ? (res.length ? vgridHtml(res, 'list') : '<div class="mx-empty">No results for “' + esc(st.q) + '”</div>') : '<div class="mx-empty">Type to search your library.</div>';
    } else if (tab === 'video') {
      head = '<div class="mx-bar"><h1>Videos</h1><button class="mx-ib" data-act="add" aria-label="Add videos">' + ic('more').replace('<svg', '<svg style="transform:rotate(90deg)"') + '</button><button class="mx-ib" data-act="search2" aria-label="Search">' + ic('search') + '</button><button class="mx-ib" data-act="view" aria-label="View">' + ic('layout') + '</button><button class="mx-avatar" data-act="me" aria-label="Profile"></button></div>';
      const list = sortedVideos(visible().filter(i => i.kind === 'video')); body = list.length ? vgridHtml(list, S.settings.layout) : emptyHtml();
    } else {
      head = '<div class="mx-bar"><h1>Folders</h1><button class="mx-ib" data-act="add" aria-label="Add videos">' + ic('more').replace('<svg', '<svg style="transform:rotate(90deg)"') + '</button><button class="mx-ib" data-act="search2" aria-label="Search">' + ic('search') + '</button><button class="mx-ib" data-act="view" aria-label="View">' + ic('layout') + '</button><button class="mx-avatar" data-act="me" aria-label="Profile"></button></div>';
      const vis = visible().filter(i => i.kind === 'video' || S.settings.viewMode === 'all');
      if (S.settings.viewMode === 'files') { body = qaHtml() + histHtml() + (vis.length ? vgridHtml(sortedVideos(vis), S.settings.layout) : emptyHtml()); }
      else { const f = sortedFolders().filter(x => x.items.some(i => i.kind === 'video') || S.settings.viewMode === 'all'); body = qaHtml() + histHtml() + (f.length ? '<div class="mx-folders' + (S.settings.layout === 'list' ? ' mx-list' : '') + '">' + f.map(folderCell).join('') + '</div>' : emptyHtml()); }
    }
    home.innerHTML = head + '<div class="mx-scroll" id="mxHScroll">' + body + '</div>' + (S.settings.floatButton && lastItem() && tab !== 'search' ? '<button class="mx-fab" data-act="resume" aria-label="Play last video">' + ic('play') + '</button>' : '') + miniHtml() + nav;
    if (tab === 'search') { const q = $('#mxQ'); q.oninput = () => { st.q = q.value; const pos = q.selectionStart; renderHome(); const n = $('#mxQ'); n.focus(); n.setSelectionRange(pos, pos); }; }
  }
  function sortedVideos(list) { return M.sortItems(list, S.settings.sort, S.settings.dir, S.history); }
  function vcell(i, layout) {
    const f = S.settings.fields; const h = S.history[i.id]; const isNew = M.isNew(i, S.settings.newPeriod); const cur = lastItem() && lastItem().id === i.id; const p = h && i.duration && !h.done ? Math.min(100, h.pos / i.duration * 100) : 0;
    const meta = [f.res && i.w ? i.w + 'x' + i.h : '', f.size ? M.fmtSize(i.size) : '', f.date ? M.fmtDate(i.mtime).split(' at ')[0] : '', f.played && h ? 'Played ' + M.fmtClock(h.pos) : '', f.fps && i.fps ? i.fps + ' fps' : '', f.path ? i.folder : ''].filter(Boolean);
    const thumb = '<div class="mx-th">' + (isNew ? '<span class="mx-new">NEW</span>' : '') + '<span class="mx-pick' + (st.picked.has(i.id) ? ' mx-on' : '') + '">' + (st.picked.has(i.id) ? ic('check') : '') + '</span>' + (f.thumb && i.thumb ? '<img alt="" loading="lazy" src="' + i.thumb + '">' : (i.kind === 'audio' ? ic('music') : ic('videoTab'))) + (f.length ? '<em>' + M.fmtClock(i.duration) + '</em>' : '') + (p ? '<div class="mx-pbar"><u style="width:' + p + '%"></u></div>' : '') + '</div>';
    const name = esc(f.ext ? i.name : M.stripExt(i.name));
    const info = '<div class="mx-vn"><span class="' + (cur ? 'mx-cur' : '') + '">' + name + '</span><button data-menu="' + i.id + '" aria-label="More">' + ic('more') + '</button></div>' + (meta.length ? '<div class="mx-meta">' + meta.map(esc).join('<span>·</span>') + '</div>' : '');
    return '<div class="mx-vc' + (st.picked.has(i.id) ? ' mx-picked' : '') + '" data-vid="' + i.id + '">' + thumb + (layout === 'list' ? '<div>' + info + '</div>' : info) + '</div>';
  }
  const vgridHtml = (list, layout) => '<div class="' + (layout === 'list' ? 'mx-vlist' : 'mx-vgrid') + (st.selecting ? ' mx-selecting' : '') + '">' + list.map(i => vcell(i, layout)).join('') + '</div>';
  const miniHtml = () => (window.MxProPlayer?.mini ? window.MxProPlayer.mini() : '');
  const refresh = () => { if (st.screen === 'home') renderHome(); else if (st.screen === 'browse') renderBrowse(); };

  /* home interactions */
  home.addEventListener('click', e => {
    const t = e.target;
    const tab = t.closest('[data-tab]'); if (tab) { st.tab = tab.dataset.tab; st.q = ''; renderHome(); if (st.tab === 'search') setTimeout(() => $('#mxQ')?.focus(), 80); return; }
    const a = t.closest('[data-act]'); if (a) { const k = a.dataset.act; if (k === 'add') addMenu(a); if (k === 'addfolder') pick('', true, true, importFiles); if (k === 'view') viewSheet(); if (k === 'search2') { st.tab = 'search'; renderHome(); setTimeout(() => $('#mxQ')?.focus(), 80); } if (k === 'me') meMenu(a); if (k === 'resume') { const i = lastItem(); if (i) playList(visible().filter(x => x.folder === i.folder && x.kind === i.kind), i.id, { resume: true }); } return; }
    const q = t.closest('[data-qa]'); if (q) return quick(q.dataset.qa);
    const f = t.closest('[data-folder]'); if (f) return openFolder(f.dataset.folder);
    const m = t.closest('[data-menu]'); if (m) return itemMenu(m, byId(m.dataset.menu));
    const p = t.closest('[data-play]'); if (p) { const i = byId(p.dataset.play); return playList(visible().filter(x => x.folder === i.folder && x.kind === i.kind), i.id, { resume: true }); }
    const v = t.closest('[data-vid]'); if (v) return vidTap(v.dataset.vid, home.querySelector('.mx-vgrid,.mx-vlist') ? currentList() : []);
    if (t.closest('.mx-hist h3')) { const first = S.recents.map(byId).filter(Boolean); if (first[0]) playList(first, first[0].id, { resume: true }); }
    if (t.closest('[data-mini]')) window.MxProPlayer?.miniAction(t.closest('[data-mini]').dataset.mini);
  });
  function currentList() { if (st.tab === 'search') return M.search(visible(), st.q); if (st.tab === 'video') return sortedVideos(visible().filter(i => i.kind === 'video')); return sortedVideos(visible().filter(i => i.kind === 'video' || S.settings.viewMode === 'all')); }
  function vidTap(id, list) {
    if (st.selecting) { st.picked.has(id) ? st.picked.delete(id) : st.picked.add(id); hap(); refresh(); updateSel(); return; }
    playList(list.length ? list : [byId(id)], id, { resume: true });
  }
  /* long press → selection mode */
  let lp = null;
  function bindLongPress(root) {
    root.addEventListener('pointerdown', e => { const v = e.target.closest('[data-vid]'); if (!v || e.target.closest('[data-menu]')) return; lp = { id: v.dataset.vid, x: e.clientX, y: e.clientY, t: setTimeout(() => { hap(); lp.fired = true; st.selecting = true; st.picked = new Set([lp.id]); refresh(); updateSel(); }, 480) }; });
    root.addEventListener('pointermove', e => { if (lp && !lp.fired && Math.hypot(e.clientX - lp.x, e.clientY - lp.y) > 9) { clearTimeout(lp.t); lp = null; } });
    ['pointerup', 'pointercancel'].forEach(ev => root.addEventListener(ev, () => { if (lp) { clearTimeout(lp.t); if (lp.fired) { const x = lp; setTimeout(() => { if (lp === x) lp = null; }, 0); } else lp = null; } }));
    root.addEventListener('click', e => { if (lp && lp.fired) { e.stopPropagation(); e.preventDefault(); lp = null; } }, true);
  }
  bindLongPress(home); bindLongPress($('#mxBrowse'));
  function updateSel() {
    let bar = $('#mxSelBar'); if (!st.selecting) { bar?.remove(); return; }
    if (!bar) { bar = doc0.createElement('div'); bar.id = 'mxSelBar'; bar.style.cssText = 'position:absolute;left:0;right:0;bottom:0;background:#1d1f23;z-index:30;display:flex;justify-content:space-around;padding:10px 6px calc(env(safe-area-inset-bottom,0px) + 10px);font-size:11.5px;animation:mx-up .2s'; view.appendChild(bar); bar.onclick = selAction; }
    bar.innerHTML = '<button data-s="x" style="width:70px">' + ic('close').replace('<svg', '<svg style="margin:0 auto 4px;width:24px;height:24px"') + st.picked.size + ' selected</button><button data-s="play" style="width:60px">' + ic('play').replace('<svg', '<svg style="margin:0 auto 4px;width:24px;height:24px"') + 'Play</button><button data-s="pl" style="width:70px">' + ic('playlist').replace('<svg', '<svg style="margin:0 auto 4px;width:24px;height:24px"') + 'Playlist</button><button data-s="del" style="width:60px;color:#ff6b7f">' + ic('bin').replace('<svg', '<svg style="margin:0 auto 4px;width:24px;height:24px"') + 'Delete</button>';
  }
  function exitSel() { st.selecting = false; st.picked.clear(); updateSel(); refresh(); }
  function selAction(e) {
    const b = e.target.closest('[data-s]'); if (!b) return; const items = [...st.picked].map(byId).filter(Boolean); const k = b.dataset.s;
    if (k === 'x') return exitSel(); if (!items.length) return toast('Select at least one video');
    if (k === 'play') { exitSel(); return playList(items, items[0].id, {}); }
    if (k === 'pl') return addToPlaylist(items, () => exitSel());
    if (k === 'del') return confirmDialog('Delete ' + M.plural(items.length, 'file') + '?', 'They stay in the Recycle Bin for 30 days.', 'Delete', () => { trash(items); exitSel(); });
  }

  /* item menu / actions */
  function itemMenu(anchor, i) {
    if (!i) return; const edit = S.settings.allowEdit;
    popover(anchor, [{ label: 'Play', fn: () => playList(currentList().length ? currentList() : [i], i.id, { resume: true }) }, { label: S.favourites.includes(i.id) ? 'Remove from favourites' : 'Add to favourites', fn: () => { toggleFav(i.id); refresh(); } }, { label: 'Add to playlist', fn: () => addToPlaylist([i]) }, { label: 'Move to Privacy', fn: () => toPrivate([i]) }, { label: 'Share', fn: () => shareItem(i) }, { label: 'Information', fn: () => window.MxProPlayer?.info(i) }].concat(edit ? [{ label: 'Rename', fn: () => renameItem(i) }, { label: 'Delete', cls: 'mx-red', fn: () => confirmDialog('Delete “' + i.name + '”?', 'It stays in the Recycle Bin for 30 days.', 'Delete', () => trash([i])) }] : []));
  }
  const toggleFav = id => { const k = S.favourites.indexOf(id); k >= 0 ? S.favourites.splice(k, 1) : S.favourites.push(id); save(); };
  function renameItem(i) { inputDialog('Rename', M.stripExt(i.name), v => { v = v.trim().replace(/[\\/]/g, ''); if (!v) return false; const previous = i.name; i.name = v + (previous.match(/\.[a-z0-9]{2,4}$/i) || [''])[0]; dbPut(i).then(() => { refresh(); toast('Renamed'); }).catch(() => { i.name = previous; refresh(); toast('Could not rename file'); }); }); }
  async function trash(items) {
    const now = Date.now(); let moved = 0, failed = 0;
    for (const i of items.filter(Boolean)) {
      const previous = i.deleted; i.deleted = now;
      try { await dbPut(i); moved++; } catch (_) { if (previous === undefined) delete i.deleted; else i.deleted = previous; failed++; }
    }
    refresh(); toast(failed ? failed + ' could not be moved to Recycle Bin' : M.plural(moved, 'file') + ' moved to Recycle Bin');
  }
  async function shareItem(i) { try { const f = new File([i.blob], i.name, { type: i.type || 'video/mp4' }); if (navigator.canShare?.({ files: [f] })) { await navigator.share({ files: [f] }); return; } } catch (e) { if (e?.name === 'AbortError') return; } const a = doc0.createElement('a'); a.href = blobUrl(i); a.download = i.name; doc0.body.appendChild(a); a.click(); a.remove(); toast('Saved a copy'); }
  function addToPlaylist(items, done) {
    const pls = S.playlists; openSheet('<h3>Add to playlist</h3>' + pls.map(p => '<button class="mx-radio" data-pl="' + p.id + '"><i></i><span>' + esc(p.name) + ' · ' + p.ids.length + '</span></button>').join('') + '<button class="mx-radio" data-pl="*" style="color:var(--mx-link)"><i style="border-style:dashed"></i><span>New playlist</span></button>', { onclick: e => { const b = e.target.closest('[data-pl]'); if (!b) return; closeSheet(); const put = pl => { items.forEach(i => { if (!pl.ids.includes(i.id)) pl.ids.push(i.id); }); save(); toast('Added to ' + pl.name); done?.(); }; if (b.dataset.pl === '*') setTimeout(() => inputDialog('New playlist', '', v => { v = v.trim(); if (!v) return false; const pl = { id: M.uid('p'), name: v.slice(0, 60), ids: [] }; S.playlists.push(pl); put(pl); }), 260); else put(pls.find(p => p.id === b.dataset.pl)); } });
  }
  async function hashPin(pin, saltHex, iter) { const enc = new TextEncoder(); const key = await crypto.subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, ['deriveBits']); const salt = new Uint8Array((saltHex.match(/.{2}/g) || []).map(h => parseInt(h, 16))); const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' }, key, 256); return Array.from(new Uint8Array(bits)).map(b => (b < 16 ? '0' : '') + b.toString(16)).join(''); }
  function askPin(title, ok) { if (!S.privacy.pin) return setupPin(ok); inputDialog(title, '', async v => { const p = S.privacy.pin; if ((await hashPin(v, p.salt, p.iter)) === p.hash) { ok(); } else toast('Wrong PIN'); }, { type: 'password', pin: true }); }
  function setupPin(ok) { if (!crypto?.subtle) return toast('Privacy needs a secure context'); inputDialog('Set a PIN (4-8 digits)', '', async (a, b) => { if (!/^\d{4,8}$/.test(a)) { toast('Use 4 to 8 digits'); return false; } if (a !== b) { toast('The PINs do not match'); return false; } const salt = Array.from(crypto.getRandomValues(new Uint8Array(16))).map(x => (x < 16 ? '0' : '') + x.toString(16)).join(''); S.privacy.pin = { salt, iter: 100000, hash: await hashPin(a, salt, 100000) }; save(); ok(); }, { type: 'password', pin: true, pin2: true, ok: 'Save' }); }
  function toPrivate(items) { const go = () => { items.forEach(i => { if (!S.privacy.ids.includes(i.id)) S.privacy.ids.push(i.id); }); save(); refresh(); toast('Moved to Privacy'); }; S.privacy.pin ? go() : setupPin(go); }

  /* ───────── browse screen (folder / playlist / music / bin / privacy / files) ───────── */
  const br = SCREENS.browse;
  function openBrowse(cfg) { st.browse = cfg; st.q = ''; renderBrowse(); go('browse', 'home'); }
  function openFolder(name) { openBrowse({ kind: 'folder', title: name, get items() { return visible().filter(i => i.folder === name && i.kind === 'video'); } }); }
  function renderBrowse() {
    const c = st.browse; if (!c) return; const items = c.items; const layout = c.layout || S.settings.layout;
    const bar = '<div class="mx-bar mx-back"><button class="mx-ib" data-b="back" aria-label="Back">' + ic('back') + '</button><h1>' + esc(c.title) + '</h1>' + (c.kind === 'folder' ? '<button class="mx-ib" data-b="add" aria-label="Add">' + ic('more').replace('<svg', '<svg style="transform:rotate(90deg)"') + '</button><button class="mx-ib" data-b="search" aria-label="Search">' + ic('search') + '</button><button class="mx-ib" data-b="view" aria-label="View">' + ic('layout') + '</button><button class="mx-avatar" data-b="me" aria-label="Profile"></button>' : (c.kind === 'bin' && items.length ? '<button class="mx-ib" data-b="empty" aria-label="Empty">' + ic('bin') + '</button>' : '')) + '</div>';
    let body; if (c.kind === 'bin') body = items.length ? '<div class="mx-vlist">' + items.map(i => '<div class="mx-vc" data-bin="' + i.id + '"><div class="mx-th">' + (i.thumb ? '<img alt="" src="' + i.thumb + '">' : ic('videoTab')) + '<em>' + M.fmtClock(i.duration) + '</em></div><div><div class="mx-vn"><span>' + esc(i.name) + '</span></div><div class="mx-meta">' + M.fmtSize(i.size) + '</div><div style="margin-top:8px;display:flex;gap:10px"><button class="mx-btn mx-ghost" style="margin:0;padding:7px 16px" data-b="restore" data-id="' + i.id + '">Restore</button><button class="mx-btn mx-ghost" style="margin:0;padding:7px 16px;color:#ff6b7f" data-b="purge" data-id="' + i.id + '">Delete</button></div></div></div>').join('') + '</div>' : '<div class="mx-empty"><b>Recycle Bin is empty</b>Deleted videos stay here for 30 days.</div>';
    else { const list = c.kind === 'folder' ? sortedVideos(items) : items; body = list.length ? vgridHtml(list, layout) : '<div class="mx-empty"><b>' + esc(c.empty || 'Nothing here') + '</b>' + esc(c.emptySub || '') + '</div>'; }
    const extra = c.kind === 'playlist' && items.length ? '<div style="padding:10px 16px 0"><button class="mx-btn" data-b="playall" style="margin:0">' + ic('play').replace('<svg', '<svg style="width:18px;height:18px;fill:#fff;stroke:none"') + 'Play all</button></div>' : '';
    br.innerHTML = bar + '<div class="mx-scroll">' + extra + body + '</div>' + miniHtml();
    st.browseList = c.kind === 'bin' ? [] : (c.kind === 'folder' ? sortedVideos(items) : items);
  }
  br.addEventListener('click', e => {
    const t = e.target; const b = t.closest('[data-b]');
    if (b) { const k = b.dataset.b; if (k === 'back') return backBrowse(); if (k === 'add') return addMenu(b); if (k === 'view') return viewSheet(); if (k === 'me') return meMenu(b); if (k === 'search') { st.tab = 'search'; backBrowse(); renderHome(); setTimeout(() => $('#mxQ')?.focus(), 120); return; }
      if (k === 'playall') return playList(st.browse.items, st.browse.items[0].id, {});
      if (k === 'restore') { const i = byId(b.dataset.id); if (!i) return; const previous = i.deleted; delete i.deleted; dbPut(i).then(() => { renderBrowse(); toast('Restored'); }).catch(() => { i.deleted = previous; renderBrowse(); toast('Could not restore file'); }); return; }
      if (k === 'purge') return confirmDialog('Delete forever?', 'This cannot be undone.', 'Delete', () => purge([byId(b.dataset.id)]));
      if (k === 'empty') return confirmDialog('Empty Recycle Bin?', 'All files in it will be deleted forever.', 'Delete', () => purge(st.browse.items)); }
    const m = t.closest('[data-menu]'); if (m) return itemMenu(m, byId(m.dataset.menu));
    const v = t.closest('[data-vid]'); if (v) vidTap(v.dataset.vid, st.browseList);
    if (t.closest('[data-mini]')) window.MxProPlayer?.miniAction(t.closest('[data-mini]').dataset.mini);
  });
  async function purge(items) {
    let removed = 0, failed = 0;
    for (const i of items.filter(Boolean)) {
      try { await dbDel(i.id); } catch (_) { failed++; continue; }
      const u = urlCache.get(i.id); if (u) { URL.revokeObjectURL(u); urlCache.delete(i.id); }
      LIB = LIB.filter(x => x !== i); delete S.history[i.id]; S.recents = S.recents.filter(x => x !== i.id);
      S.favourites = S.favourites.filter(x => x !== i.id); S.playlists.forEach(p => { p.ids = p.ids.filter(x => x !== i.id); }); removed++;
    }
    if (removed) save(); refresh(); renderBrowse();
    toast(failed ? failed + ' could not be deleted; the files remain in the library' : 'Deleted');
  }
  function backBrowse() { if (st.selecting) exitSel(); go('home'); renderHome(); }

  /* ───────── quick access ───────── */
  function quick(k) {
    if (k === 'discover') return discover();
    if (k === 'fileman') return openBrowse({ kind: 'files', title: 'File Manager', get items() { return sortedVideos(visible()); }, empty: 'No files', layout: 'list' });
    if (k === 'playlists') return playlistsScreen();
    if (k === 'music') return openBrowse({ kind: 'music', title: 'Music Player', get items() { return sortedVideos(visible().filter(i => i.kind === 'audio')); }, empty: 'No music yet', emptySub: 'Add audio files with the ⋮ button on the Local tab.', layout: 'list' });
    if (k === 'cleaner') return cleaner();
    if (k === 'privacy') return askPin(S.privacy.pin ? 'Enter your PIN' : 'Set a PIN', () => openBrowse({ kind: 'privacy', title: 'Privacy', get items() { return LIB.filter(i => !i.deleted && privateIds().has(i.id)); }, empty: 'Nothing private yet', emptySub: 'Use “Move to Privacy” in a video’s ⋮ menu.', layout: 'list' }));
    if (k === 'bin') return openBrowse({ kind: 'bin', title: 'Recycle Bin', get items() { return LIB.filter(i => i.deleted); } });
    if (k === 'theme') return themeSheet();
  }
  function discover() {
    const q = (k, name, cls, act) => '<button class="mx-q" data-qa="' + act + '"><i class="' + cls + '">' + ic(k) + '</i>' + name + '</button>';
    openSheet('<div class="mx-disc"><h3 style="text-align:center">Discover More Features</h3><h4>Quick Access</h4><div class="mx-qrow">' + q('playlist', 'My Playlist', 'c-pl', 'playlists') + q('music', 'Music Player', 'c-mu', 'music') + q('lock', 'Privacy', 'c-pr', 'privacy') + q('bin', 'Recycle Bin', 'c-rb', 'bin') + '</div><h4>File Management</h4><div class="mx-qrow">' + q('cleaner', 'Cleaner', 'c-cl', 'cleaner') + q('fm', 'File Manager', 'c-fm', 'fileman') + '</div><h4>More</h4><div class="mx-qrow">' + q('shirt', 'App Theme', 'c-th', 'theme') + '</div></div>', { onclick: e => { const b = e.target.closest('[data-qa]'); if (b) { closeSheet(); setTimeout(() => quick(b.dataset.qa), 200); } } });
  }
  function themeSheet() { radioDialog('App Theme', [{ v: 'dark', l: 'Dark' }, { v: 'light', l: 'Light' }], S.settings.theme, v => { S.settings.theme = v; save(); applyTheme(); }); }
  const applyTheme = () => view.classList.toggle('mx-light', S.settings.theme === 'light');
  const pageScr = SCREENS.page;
  function playlistsScreen() {
    const render = () => { pageScr.innerHTML = '<div class="mx-bar mx-back"><button class="mx-ib" data-p="back">' + ic('back') + '</button><h1>My Playlist</h1><button class="mx-ib" data-p="new" aria-label="New playlist">' + ic('more').replace('<svg', '<svg style="transform:rotate(90deg)"').replace(/<circle[^>]*\/>/g, '').replace('</svg>', '<path d="M12 5v14M5 12h14"/></svg>') + '</button></div><div class="mx-scroll">' + (S.playlists.length ? S.playlists.map(p => '<div class="mx-row" data-pl="' + p.id + '"><div><b>' + esc(p.name) + '</b><small>' + M.plural(p.ids.filter(id => byId(id) && !byId(id).deleted).length, 'item') + '</small></div><button class="mx-ib" data-p="del" data-id="' + p.id + '" aria-label="Delete playlist">' + ic('bin') + '</button></div>').join('') : '<div class="mx-empty"><b>No playlists</b>Create one with the + button, then add videos from a video’s ⋮ menu.</div>') + '</div>'; };
    render(); go('page', 'home'); st.pageBack = () => { go('home'); renderHome(); };
    pageScr.onclick = e => { const p = e.target.closest('[data-p]'); if (p) { const k = p.dataset.p; if (k === 'back') return st.pageBack(); if (k === 'new') return inputDialog('New playlist', '', v => { v = v.trim(); if (!v) return false; S.playlists.push({ id: M.uid('p'), name: v.slice(0, 60), ids: [] }); save(); render(); }); if (k === 'del') return confirmDialog('Delete playlist?', '', 'Delete', () => { S.playlists = S.playlists.filter(x => x.id !== p.dataset.id); save(); render(); }); return; }
      const r = e.target.closest('[data-pl]'); if (r) { const pl = S.playlists.find(x => x.id === r.dataset.pl); openBrowse({ kind: 'playlist', title: pl.name, get items() { return pl.ids.map(byId).filter(i => i && !i.deleted); }, empty: 'Empty playlist', emptySub: 'Add videos from their ⋮ menu.', layout: 'list' }); } };
  }
  function cleaner() {
    const render = () => { const all = LIB, used = all.reduce((s, i) => s + (i.size || 0), 0), bin = all.filter(i => i.deleted).reduce((s, i) => s + (i.size || 0), 0), thumbs = all.filter(i => i.thumb).length; const big = all.filter(i => !i.deleted).sort((a, b) => b.size - a.size).slice(0, 8);
      pageScr.innerHTML = '<div class="mx-bar mx-back"><button class="mx-ib" data-p="back">' + ic('back') + '</button><h1>Cleaner</h1></div><div class="mx-scroll"><div class="mx-row"><div><b>Library size</b><small>' + M.fmtSize(used) + ' in ' + M.plural(all.filter(i => !i.deleted).length, 'file') + '</small></div></div><button class="mx-row" data-p="bin"><div><b>Empty Recycle Bin</b><small>' + M.fmtSize(bin) + ' can be freed</small></div></button><button class="mx-row" data-p="thumbs"><div><b>Clear thumbnail cache</b><small>' + M.plural(thumbs, 'thumbnail') + ' will be generated again</small></div></button><div class="mx-sp"><div class="mx-hd">Largest files</div>' + (big.length ? big.map(i => '<div class="mx-row"><div><b style="word-break:break-all">' + esc(i.name) + '</b><small>' + M.fmtSize(i.size) + ' · ' + esc(i.folder) + '</small></div><button class="mx-ib" data-p="del" data-id="' + i.id + '" aria-label="Delete">' + ic('bin') + '</button></div>').join('') : '<div class="mx-empty">Nothing to clean.</div>') + '</div></div>'; };
    render(); go('page', 'home'); st.pageBack = () => { go('home'); renderHome(); };
    pageScr.onclick = e => { const p = e.target.closest('[data-p]'); if (!p) return; const k = p.dataset.p; if (k === 'back') return st.pageBack(); if (k === 'bin') return confirmDialog('Empty Recycle Bin?', '', 'Delete', async () => { await purge(LIB.filter(i => i.deleted)); render(); }); if (k === 'thumbs') return clearThumbs().then(render); if (k === 'del') return confirmDialog('Delete this file?', 'It will go to the Recycle Bin.', 'Delete', () => { trash([byId(p.dataset.id)]); render(); }); };
  }
  async function clearThumbs() { for (const i of LIB) if (i.thumb) { i.thumb = ''; await dbPut(i); } toast('Thumbnail cache cleared'); refresh(); }
  function meMenu(anchor) { popover(anchor, [{ label: 'Settings', fn: openSettings }, { label: 'App Theme', fn: themeSheet }, { label: 'Add videos', fn: () => pick('video/*,audio/*,.mkv', true, false, importFiles) }]); }

  /* ───────── view sheet (View Mode · Layout · Sort · Fields · Advanced) ───────── */
  function viewSheet() {
    const s = S.settings; const draft = { viewMode: s.viewMode, layout: s.layout, sort: s.sort, dir: s.dir, fields: Object.assign({}, s.fields), open: '' };
    const opt = (cls, key, val, ico, label) => '<button class="mx-opt' + (draft[key] === val ? ' mx-on' : '') + '" data-' + cls + '="' + val + '">' + ic(ico) + label + '</button>';
    const SORTS = [['title', 'Title', 'title'], ['date', 'Date', 'date'], ['played', 'Played time', 'played'], ['status', 'Status', 'status'], ['length', 'Length', 'length'], ['size', 'Size', 'size'], ['resolution', 'Resolution', 'resolution'], ['path', 'Path', 'path'], ['framerate', 'Frame rate', 'fps'], ['type', 'Type', 'type']];
    const FIELDS = [['thumb', 'Thumbnail'], ['length', 'Length'], ['ext', 'File extension'], ['played', 'Played time'], ['res', 'Resolution'], ['fps', 'Frame rate'], ['path', 'Path'], ['size', 'Size'], ['date', 'Date']];
    const html = () => '<div class="mx-sh-t"><span>View Mode</span><span style="margin-right:34%">Layout</span></div><div class="mx-vm">' + opt('vm', 'viewMode', 'all', 'allf', 'All folders') + opt('vm', 'viewMode', 'files', 'files', 'Files') + opt('vm', 'viewMode', 'folders', 'foldersI', 'Folders') + '<span class="mx-sep"></span>' + opt('ly', 'layout', 'list', 'listL', 'List') + opt('ly', 'layout', 'grid', 'gridL', 'Grid') + '</div>' +
      '<div class="mx-sec">Sort</div><div class="mx-sort">' + SORTS.map(x => '<button class="mx-opt' + (draft.sort === x[0] ? ' mx-on' : '') + '" data-so="' + x[0] + '">' + ic(x[2]) + x[1] + '</button>').join('') + '</div>' +
      '<div class="mx-seg"><button data-di="asc" class="' + (draft.dir === 'asc' ? 'mx-on' : '') + '">' + ic('asc') + 'Ascending</button><button data-di="desc" class="' + (draft.dir === 'desc' ? 'mx-on' : '') + '">' + ic('desc') + 'Descending</button></div>' +
      '<button class="mx-fold' + (draft.open === 'fields' ? ' mx-open' : '') + '" data-fo="fields">Fields' + ic('down') + '</button>' + (draft.open === 'fields' ? '<div class="mx-fields">' + FIELDS.map(f => '<button class="mx-cb' + (draft.fields[f[0]] ? ' mx-on' : '') + '" data-fi="' + f[0] + '"><i></i>' + f[1] + '</button>').join('') + '</div>' : '') +
      '<button class="mx-fold' + (draft.open === 'adv' ? ' mx-open' : '') + '" data-fo="adv">Advanced' + ic('down') + '</button>' + (draft.open === 'adv' ? '<div class="mx-fields" style="grid-template-columns:1fr 1fr"><button class="mx-cb' + (s.nomedia ? ' mx-on' : '') + '" data-ad="nomedia"><i></i>Recognize .nomedia</button><button class="mx-cb' + (s.localHistory ? ' mx-on' : '') + '" data-ad="localHistory"><i></i>Local history</button></div>' : '');
    const render = () => { const b = $('#mxCard .mx-cbody'); if (b) { const top = b.scrollTop; b.innerHTML = html(); b.scrollTop = top; } };
    openCard('<div class="mx-cbody">' + html() + '</div>', { ok: () => { Object.assign(s, { viewMode: draft.viewMode, layout: draft.layout, sort: draft.sort, dir: draft.dir, fields: draft.fields }); save(); refresh(); }, onclick: e => {
      const t = e.target; const g = a => t.closest('[' + a + ']');
      if (g('data-vm')) draft.viewMode = g('data-vm').dataset.vm; else if (g('data-ly')) draft.layout = g('data-ly').dataset.ly; else if (g('data-so')) draft.sort = g('data-so').dataset.so; else if (g('data-di')) draft.dir = g('data-di').dataset.di;
      else if (g('data-fo')) { const k = g('data-fo').dataset.fo; draft.open = draft.open === k ? '' : k; } else if (g('data-fi')) { const k = g('data-fi').dataset.fi; draft.fields[k] = !draft.fields[k]; } else if (g('data-ad')) { const k = g('data-ad').dataset.ad; s[k] = !s[k]; save(); } else return;
      render(); } });
  }

  /* ───────── player bridge ───────── */
  function playList(list, id, o) {
    list = list.filter(Boolean); if (!list.length) return; const P = window.MxProPlayer; if (!P) return toast('Player not available');
    closeSheet(); closePop(); const under = st.screen === 'player' ? 'home' : st.screen; st.playUnder = under;
    go('player', under); P.open(ctx(), list, Math.max(0, list.findIndex(i => i.id === id)), o || {});
  }
  const ctx = () => ({ view, root: SCREENS.player, S, save, M, ic, I, toast, openCard, closeCard, openSheet, closeSheet, popover, closePop, radioDialog, inputDialog, confirmDialog, blobUrl, byId, hist: id => S.history[id] || (S.history[id] = { pos: 0, last: 0, done: false, dur: 0, subDelay: 0, audioTrack: 0, speed: 0 }), touch: id => { S.recents = [id].concat(S.recents.filter(x => x !== id)).slice(0, 30); save(); },
    pick, toggleFav, favs: () => S.favourites, addToPlaylist, bookmarks: id => S.bookmarks[id] || (S.bookmarks[id] = []), importMedia: importFiles, dbPut, addItem: async rec => { await dbPut(rec); LIB.push(rec); }, openSettingsTab: openDisplayPage, openSubPage: openSubtitlePage, displayHtml: t => displayHtml(t), bindDisplay: (r, t, f) => bindDisplay(r, t, f), exit: () => { const back = st.playUnder || 'home'; go(back === 'player' ? 'home' : back); if (back === 'home' || st.screen === 'home') renderHome(); else refresh(); }, onTime: () => {} });

  /* ───────── settings ───────── */
  const setEl = SCREENS.settings;
  const SICON = { list: 'sList', player: 'sPlayer', decoder: 'sDecoder', audio: 'sAudio', subtitle: 'sSub', general: 'sGeneral', development: 'sDev' };
  function openSettings() { setEl.innerHTML = '<div class="mx-bar mx-back"><button class="mx-ib" data-s="back" aria-label="Back">' + ic('back') + '</button><h1>Settings</h1></div><div class="mx-sl">' + M.PAGE_ORDER.map(p => '<button data-sp="' + p + '">' + ic(SICON[p]) + M.SETTINGS_PAGES[p].title + '</button>').join('') + '<button data-sp="lang">' + ic('sLang') + 'App Language</button><p class="mx-backup-notice">Imported media stays on this device and is not included in backups. Settings and playback information may be backed up. Keep your original files separately.</p></div>'; go('settings', st.screen === 'player' ? 'player' : st.screen); st.setFrom = st.screen === 'settings' ? 'home' : st.screen; }
  setEl.addEventListener('click', e => { if (e.target.closest('[data-s="back"]')) return back(); const p = e.target.closest('[data-sp]'); if (p) { p.dataset.sp === 'lang' ? langDialog() : openSettingsPage(p.dataset.sp); } });
  const langDialog = () => radioDialog('App Language', M.LANGS.map(l => ({ v: l, l })), S.settings.lang, v => { S.settings.lang = v; save(); toast(v === 'System default' || v === 'English' ? 'Language updated' : 'Only English is bundled for now'); });
  function rowHtml(it) {
    if (it.type === 'head') return '<div class="mx-hd">' + esc(it.title) + '</div>';
    const v = S.settings[it.id];
    if (it.type === 'check') return '<button class="mx-row' + (it.disabled ? ' mx-dis' : '') + '" data-ck="' + it.id + '"><div><b>' + esc(it.title) + '</b>' + (it.sub ? '<small>' + esc(it.sub) + '</small>' : '') + '</div><span class="mx-cb' + (v ? ' mx-on' : '') + '"><i></i></span></button>';
    let val = ''; if (it.kind === 'select') { const o = it.options.find(x => String(x.v) === String(v)); val = o ? o.l : ''; } else if (it.kind === 'number') val = (Number(v) || 0) + ' s'; else if (it.kind === 'text' && it.id === 'scanExt') val = '';
    const sub = it.id === 'appLang' ? S.settings.lang : it.sub;
    return '<button class="mx-row" data-ac="' + it.id + '"><div><b>' + esc(it.title) + '</b>' + (sub ? '<small>' + esc(sub) + '</small>' : '') + (val ? '<span class="mx-val">' + esc(val) + '</span>' : '') + '</div></button>';
  }
  function openSettingsPage(id) {
    const pg = M.SETTINGS_PAGES[id]; st.settingsPage = id;
    pageScr.innerHTML = '<div class="mx-bar mx-back"><button class="mx-ib" data-g="back">' + ic('back') + '</button><h1>' + esc(pg.title) + '</h1></div><div class="mx-scroll"><div class="mx-sp">' + pg.items.map(rowHtml).join('') + '</div></div>'; go('page', 'settings'); st.pageBack = () => go('settings');
    pageScr.onclick = e => {
      if (e.target.closest('[data-g="back"]')) return st.pageBack(); const ck = e.target.closest('[data-ck]'); if (ck) { const id2 = ck.dataset.ck; S.settings[id2] = !S.settings[id2]; save(); ck.querySelector('.mx-cb').classList.toggle('mx-on', S.settings[id2]); return; }
      const ac = e.target.closest('[data-ac]'); if (ac) action(pg.items.find(x => x.id === ac.dataset.ac), () => openSettingsPage(id)); };
  }
  function action(it, redo) {
    const k = it.kind;
    if (k === 'select') return radioDialog(it.title, it.options, S.settings[it.id], v => { S.settings[it.id] = v; save(); redo(); });
    if (k === 'number') return inputDialog(it.title, S.settings[it.id] || 0, v => { S.settings[it.id] = Number(v) || 0; save(); redo(); }, { type: 'number' });
    if (k === 'text') return inputDialog(it.title, S.settings[it.id] || '', v => { S.settings[it.id] = v.trim(); save(); redo(); });
    if (k === 'display') return openDisplayPage(it.tab);
    if (k === 'subcustom') return openSubtitlePage();
    if (k === 'lang') return langDialog();
    if (k === 'folders') { const names = Array.from(new Set(LIB.map(i => i.folder))); if (!names.length) return toast('No folders yet'); const hid = new Set(S.settings.hiddenFolders || []); return openCard('<h3 style="margin-bottom:8px">Folders</h3><div class="mx-cbody">' + names.map(n => '<button class="mx-cb' + (hid.has(n) ? '' : ' mx-on') + '" data-fn="' + esc(n) + '" style="padding:12px 4px;width:100%"><i></i>' + esc(n) + '</button>').join('') + '</div>', { ok: () => { S.settings.hiddenFolders = names.filter(n => hid.has(n)); save(); refresh(); }, onclick: e => { const b = e.target.closest('[data-fn]'); if (b) { const n = b.dataset.fn; hid.has(n) ? hid.delete(n) : hid.add(n); b.classList.toggle('mx-on', !hid.has(n)); } } }); }
    if (k === 'info') return toast('Managed automatically on this device');
    if (k === 'clearHistory') return confirmDialog('Clear history?', 'Playback positions, recents and search history will be removed.', 'Clear', () => { S.history = {}; S.recents = []; save(); toast('History cleared'); });
    if (k === 'clearThumbs') return clearThumbs(); if (k === 'clearFonts') return toast('Font cache cleared');
    if (k === 'reset') return confirmDialog('Reset settings?', 'All settings return to their defaults. Your videos are not touched.', 'Reset', () => { S.settings = M.defaultSettings(); save(); applyTheme(); toast('Settings reset'); redo(); });
    if (k === 'export') { const blob = new Blob([JSON.stringify({ settings: S.settings, history: S.history, playlists: S.playlists, favourites: S.favourites, bookmarks: S.bookmarks, eq: S.eq })], { type: 'application/json' }); const a = doc0.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'mxpro-settings.json'; a.click(); return toast('Settings exported'); }
    if (k === 'import') return pick('application/json,.json', false, false, async f => { try { const raw = JSON.parse(await f[0].text()); S = M.normalizeState(Object.assign({}, S, raw)); save(); applyTheme(); toast('Settings imported'); redo(); } catch (_) { toast('That file is not a valid export'); } });
    if (k === 'log') return openCard('<h3>Log</h3><p style="margin-top:10px;font-size:13.5px;color:#c7c9ce">No events recorded.</p>', { cancel: false });
  }
  /* Display settings (Style / Screen / Controls / Navigation) — shared by the player sheet and Settings ▸ Player */
  function displayHtml(tab) {
    const d = S.settings.display; const cb = (key, label, on, attr) => '<button class="mx-cb' + (on ? ' mx-on' : '') + '" ' + attr + '><i></i>' + esc(label) + '</button>'; const sel = (key, label, opts) => '<div class="mx-dl"><span>' + label + '</span><select class="mx-sel" data-sel="' + key + '" style="flex:1">' + opts.map(o => '<option value="' + o[0] + '"' + (d[key] === o[0] ? ' selected' : '') + '>' + o[1] + '</option>').join('') + '</select></div>';
    if (tab === 'style') return sel('preset', 'Preset', [['Default', 'Default'], ['Minimal', 'Minimal'], ['Classic', 'Classic']]) + '<div class="mx-dl"><span>Frame</span><i class="mx-sw8"></i></div><div class="mx-dl"><span>Controls</span><i class="mx-sw8 w"></i><i class="mx-sw8 b"></i></div><div class="mx-dl"><span>Progress bar</span><i class="mx-sw8 b"></i><select class="mx-sel" data-sel="progress"><option>Material</option><option>Classic</option></select></div>' + cb('', 'Place progress bar below buttons.', d.progressBelow, 'data-dk="progressBelow"');
    if (tab === 'screen') return sel('orientation', 'Orientation', [['video', 'Use video orientation'], ['auto', 'Auto rotate'], ['portrait', 'Portrait'], ['landscape', 'Landscape']]) + sel('fullscreen', 'Full Screen', [['auto', 'Auto Switch'], ['on', 'Always'], ['off', 'Never']]) + sel('softButtons', 'Soft buttons', [['auto', 'Auto hide'], ['show', 'Always show']]) +
      '<div class="mx-dl"><button class="mx-cb' + (d.brightnessOn ? ' mx-on' : '') + '" data-dk="brightnessOn"><i></i>Brightness</button><div class="mx-hs" data-hs="brightness"><i></i><u></u><b></b></div><span style="min-width:40px;text-align:right" data-bv>' + d.brightness + '%</span></div><div class="mx-hr"></div><div class="mx-gest">' + cb('', 'Elapsed time', d.elapsed, 'data-dk="elapsed"') + cb('', 'Battery/clock', d.clock, 'data-dk="clock"') + '</div><div class="mx-dl"><button class="mx-cb' + (d.cornerOn ? ' mx-on' : '') + '" data-dk="cornerOn"><i></i>Corner offset</button><div class="mx-hs" data-hs="cornerOffset"><i></i><u></u><b></b></div><span style="min-width:40px;text-align:right" data-bv>' + d.cornerOffset + '</span></div>' +
      '<div class="mx-gest" style="grid-template-columns:1fr">' + cb('', 'Screen rotation button', d.rotationBtn, 'data-dk="rotationBtn"') + cb('', 'Display battery/clock in title bar', d.titleClock, 'data-dk="titleClock"') + cb('', 'Show Remaining Time', d.remaining, 'data-dk="remaining"') + cb('', 'Keep Screen On', d.keepOn, 'data-dk="keepOn"') + cb('', 'Pause playback if obstructed by another window', d.pauseObstructed, 'data-dk="pauseObstructed"') + cb('', 'Show interface at the startup', d.showAtStart, 'data-dk="showAtStart"') + '</div>';
    if (tab === 'controls') return sel('touchAction', 'Touch action', [['toggle', 'Show/hide interface'], ['playpause', 'Play/Pause'], ['none', 'None']]) + sel('lockMode', 'Lock mode', [['lock', 'Lock'], ['kids', 'Kids lock']]) + '<div class="mx-dl" style="color:#fff">Gestures</div><div class="mx-gest">' + M.GESTURES.map(g => cb('', g[1], d.gestures[g[0]], 'data-dg="' + g[0] + '"')).join('') + '</div><div class="mx-dl" style="color:#fff">Quick Shortcuts</div><div class="mx-gest">' + M.SHORTCUTS.map(g => cb('', g[1], d.shortcuts[g[0]], 'data-ds="' + g[0] + '"')).join('') + '</div><div class="mx-dl"><span style="min-width:0;color:#fff">Interface auto hide</span><div class="mx-hs" data-hs="autoHide"><i></i><u></u><b></b></div><span style="min-width:56px;text-align:right" data-bv>' + d.autoHide.toFixed(1) + ' sec</span></div>' + cb('', 'Show interface when locked screen is touched', d.showWhenLocked, 'data-dk="showWhenLocked"');
    return '<div class="mx-dl"><span style="min-width:130px;color:#fff">Seek step</span><select class="mx-sel" data-sel="seekStep">' + [5, 10, 15, 20, 30].map(v => '<option value="' + v + '"' + (d.seekStep === v ? ' selected' : '') + '>' + v + ' seconds</option>').join('') + '</select></div>' + sel('ffStyle', 'Forward/backward buttons', [['seek', 'Seek in video'], ['skip', 'Skip to next/previous file']]);
  }
  function bindDisplay(root, tab, rerender) {
    const d = S.settings.display;
    root.onclick = e => { const k = e.target.closest('[data-dk]'), g = e.target.closest('[data-dg]'), s = e.target.closest('[data-ds]'); if (k) { d[k.dataset.dk] = !d[k.dataset.dk]; } else if (g) { d.gestures[g.dataset.dg] = !d.gestures[g.dataset.dg]; } else if (s) { d.shortcuts[s.dataset.ds] = !d.shortcuts[s.dataset.ds]; } else return; save(); rerender(); window.MxProPlayer?.applyDisplay?.(); };
    root.onchange = e => { const s = e.target.closest('[data-sel]'); if (!s) return; const v = s.value; d[s.dataset.sel] = s.dataset.sel === 'seekStep' ? Number(v) : v; save(); window.MxProPlayer?.applyDisplay?.(); };
    root.querySelectorAll('[data-hs]').forEach(h => { const key = h.dataset.hs; const lo = key === 'autoHide' ? 0.5 : key === 'cornerOffset' ? 0 : 5, hi = key === 'autoHide' ? 10 : key === 'cornerOffset' ? 50 : 100; const paint = () => { const f = (d[key] - lo) / (hi - lo); h.querySelector('u').style.width = f * 100 + '%'; h.querySelector('b').style.left = f * 100 + '%'; const bv = h.parentElement.querySelector('[data-bv]'); if (bv) bv.textContent = key === 'autoHide' ? d[key].toFixed(1) + ' sec' : key === 'cornerOffset' ? String(Math.round(d[key])) : Math.round(d[key]) + '%'; }; paint(); const mv = ev => { const r = h.getBoundingClientRect(); const f = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)); d[key] = key === 'autoHide' ? Math.round((lo + f * (hi - lo)) * 2) / 2 : Math.round(lo + f * (hi - lo)); paint(); save(); window.MxProPlayer?.applyDisplay?.(); }; h.onpointerdown = ev => { h.setPointerCapture(ev.pointerId); mv(ev); h.onpointermove = mv; }; h.onpointerup = () => { h.onpointermove = null; }; });
  }
  function openDisplayPage(tab) {
    tab = tab || 'style'; const TABS = [['style', 'Style'], ['screen', 'Screen'], ['controls', 'Controls'], ['nav', 'Navigation']];
    const render = () => { pageScr.innerHTML = '<div class="mx-bar mx-back"><button class="mx-ib" data-g="back">' + ic('back') + '</button><h1>Player</h1></div><div class="mx-dtabs" style="position:static;margin:0">' + TABS.map(t => '<button data-t="' + t[0] + '" class="' + (tab === t[0] ? 'mx-on' : '') + '">' + t[1] + '</button>').join('') + '</div><div class="mx-scroll" style="padding:8px 16px 80px" id="mxDisp">' + displayHtml(tab) + '</div>'; bindDisplay($('#mxDisp', pageScr), tab, render); };
    render(); go('page', st.screen === 'page' ? 'settings' : st.screen); st.pageBack = () => { go('settings'); };
    const base = pageScr.onclick; pageScr.addEventListener('click', function h(e) { const t = e.target.closest('[data-t]'); if (t) { tab = t.dataset.t; render(); } if (e.target.closest('[data-g="back"]')) { pageScr.removeEventListener('click', h); st.pageBack(); } });
  }
  function subHtml() {
    const s = S.settings.sub; const sw = c => '<i class="mx-sw8' + (c === '#ffffff' ? ' w' : '') + '" style="' + (c && c !== '#ffffff' ? 'background:' + c : '') + '"></i>';
    const sl = (key, label, lo, hi, unit) => '<div class="mx-dl"><span style="min-width:90px">' + label + '</span><div class="mx-hs" data-sub="' + key + '" data-lo="' + lo + '" data-hi="' + hi + '"><i></i><u></u><b></b></div><span style="min-width:48px;text-align:right" data-sv>' + s[key] + (unit || '') + '</span></div>';
    return '<h4 style="font-size:16px;font-weight:500;margin:14px 0 4px">Layout</h4><div class="mx-dl"><span style="min-width:90px">Alignment</span><select class="mx-sel" data-ss="align" style="flex:0 0 140px">' + ['left', 'center', 'right'].map(a => '<option value="' + a + '"' + (s.align === a ? ' selected' : '') + '>' + a[0].toUpperCase() + a.slice(1) + '</option>').join('') + '</select></div>' + sl('bottom', 'Bottom margins', 0, 100, '') +
      '<div class="mx-dl"><button class="mx-cb' + (s.bg ? ' mx-on' : '') + '" data-sk="bg"><i></i>Background</button>' + sw('') + '</div><button class="mx-cb' + (s.fit ? ' mx-on' : '') + '" data-sk="fit" style="padding:10px 2px"><i></i>Fit subtitles into video size</button><h4 style="font-size:16px;font-weight:500;margin:18px 0 4px">Text</h4>' +
      '<div class="mx-dl"><span style="min-width:90px">Font</span><select class="mx-sel" data-ss="font" style="flex:0 0 140px">' + ['Default', 'Serif', 'Monospace', 'Handwriting'].map(a => '<option' + (s.font === a ? ' selected' : '') + '>' + a + '</option>').join('') + '</select></div>' + sl('size', 'Size', 10, 60, '') + sl('scale', 'Scale', 50, 200, '%') +
      '<div class="mx-dl"><span style="min-width:90px">Color</span><input type="color" data-sc="color" value="' + s.color + '" style="width:40px;height:26px;border:0;background:none"><button class="mx-cb' + (s.bold ? ' mx-on' : '') + '" data-sk="bold" style="margin-left:14px"><i></i>Bold</button></div><div class="mx-dl"><button class="mx-cb' + (s.bgColorT ? ' mx-on' : '') + '" data-sk="bgColorT"><i></i>Background Color</button><input type="color" data-sc="bgColor" value="' + (s.bgColor || '#000000').slice(0, 7) + '" style="width:40px;height:26px;border:0;background:none"></div>' +
      '<h4 style="font-size:15px;color:var(--mx-link);font-weight:500;margin:20px 0 6px">Advanced</h4><div class="mx-gest" style="grid-template-columns:1fr">' + [['stroke', 'Improve stroke rendering'], ['shadow', 'Shadow'], ['fade', 'Fade out']].map(a => '<button class="mx-cb' + (s[a[0]] ? ' mx-on' : '') + '" data-sk="' + a[0] + '"><i></i>' + a[1] + '</button>').join('') + '</div>';
  }
  function bindSub(root, rerender) {
    const s = S.settings.sub;
    root.onclick = e => { const k = e.target.closest('[data-sk]'); if (!k) return; s[k.dataset.sk] = !s[k.dataset.sk]; save(); rerender(); window.MxProPlayer?.applyDisplay?.(); };
    root.onchange = e => { const a = e.target.closest('[data-ss]'), c = e.target.closest('[data-sc]'); if (a) s[a.dataset.ss] = a.value; if (c) s[c.dataset.sc] = c.dataset.sc === 'bgColor' ? c.value + '99' : c.value; save(); window.MxProPlayer?.applyDisplay?.(); };
    root.querySelectorAll('[data-sub]').forEach(h => { const key = h.dataset.sub, lo = +h.dataset.lo, hi = +h.dataset.hi; const paint = () => { const f = (s[key] - lo) / (hi - lo); h.querySelector('u').style.width = f * 100 + '%'; h.querySelector('b').style.left = f * 100 + '%'; h.parentElement.querySelector('[data-sv]').textContent = s[key] + (key === 'scale' ? '%' : ''); }; paint(); const mv = ev => { const r = h.getBoundingClientRect(); s[key] = Math.round(lo + Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)) * (hi - lo)); paint(); save(); window.MxProPlayer?.applyDisplay?.(); }; h.onpointerdown = ev => { h.setPointerCapture(ev.pointerId); mv(ev); h.onpointermove = mv; }; h.onpointerup = () => { h.onpointermove = null; }; });
  }
  function openSubtitlePage() {
    const render = () => { pageScr.innerHTML = '<div class="mx-bar mx-back"><button class="mx-ib" data-g="back">' + ic('back') + '</button><h1>Subtitles Customization</h1></div><div class="mx-scroll" style="padding:0 18px 80px" id="mxSub">' + subHtml() + '</div>'; bindSub($('#mxSub', pageScr), render); };
    render(); go('page', st.screen === 'page' ? 'settings' : st.screen); st.pageBack = () => go('settings');
    pageScr.addEventListener('click', function h(e) { if (e.target.closest('[data-g="back"]')) { pageScr.removeEventListener('click', h); st.pageBack(); } });
  }

  /* ───────── lifecycle ───────── */
  function back() {
    if (view.classList.contains('hidden')) return false;
    if (st.pop) { closePop(); return true; }
    if (st.card) { if (!st.card.modal) { st.card.cancelFn?.(); closeCard(); } return true; }
    if (st.sheet) { closeSheet(); return true; }
    if (st.screen === 'player') { const P = window.MxProPlayer; if (P && P.back()) return true; return true; }
    if (st.screen === 'page') { st.pageBack?.(); if (st.screen === 'page') go('settings'); return true; }
    if (st.screen === 'settings') { go(st.setFrom === 'player' ? 'player' : 'home'); if (st.screen === 'home') renderHome(); return true; }
    if (st.selecting) { exitSel(); return true; }
    if (st.screen === 'browse') { backBrowse(); return true; }
    if (st.tab !== 'local') { st.tab = 'local'; st.q = ''; renderHome(); return true; }
    return false;
  }
  async function open() {
    S = M.normalizeState(readJSON(KEY)); applyTheme(); closePop(); closeCard(); closeSheet(); st.selecting = false; st.picked.clear(); updateSel();
    if (st.screen !== 'player') { go('home'); st.tab = 'local'; }
    try { LIB = await dbAll(); } catch (_) { LIB = []; toast('Could not open the library'); }
    const gone = Date.now() - 30 * 86400000; const old = LIB.filter(i => i.deleted && i.deleted < gone); if (old.length) purge(old);
    if (st.screen === 'home') renderHome();
  }
  function close() { window.MxProPlayer?.close?.(); save(true); closePop(); closeCard(); closeSheet(); }
  window.addEventListener('pagehide', () => { window.MxProPlayer?.flush?.(); save(true); });
  window.ShytphoneMxPro = { open, close, back, _state: () => st, _store: () => S, _lib: () => LIB, importFiles, openSettings, play: (id, list) => playList(list || visible(), id, {}) };
  renderHome();
})();
