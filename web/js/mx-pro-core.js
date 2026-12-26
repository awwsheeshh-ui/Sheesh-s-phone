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
