(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const view = $('videoView');
  const grid = $('videoGrid');
  const player = $('videoElement');
  if (!view || !grid || !player) return;

  let items = [], nextOffset = null, busy = false, active = null;
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const formatSize = value => {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0) return 'Unknown size';
    const units = ['B','KB','MB','GB','TB'];
    const i = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
    return (n / Math.pow(1024, i)).toFixed(i > 1 ? 1 : 0) + ' ' + units[i];
  };
  const formatTime = value => {
    const n = Math.max(0, Math.floor(Number(value) || 0));
    return Math.floor(n / 60) + ':' + String(n % 60).padStart(2, '0');
  };
  function status(message, kind = 'info') {
    const el = $('videoStatus');
    if (el) { el.textContent = message; el.dataset.kind = kind; }
  }
  function unwrap(error, response) {
    if (response === undefined) {
      if (error instanceof Error || error?.message || error?.error) throw error;
      return error;
    }
    if (error) throw error;
    let value = response?.result ?? response;
    for (let i = 0; i < 6 && value && !Array.isArray(value.items); i++) {
      if (typeof value === 'string') { try { value = JSON.parse(value); continue; } catch (_) { break; } }
      const next = value.data ?? value.result ?? value.response ?? value.body ?? value.payload;
      if (next === undefined || next === value) break;
      value = next;
    }
    if (value?.error) throw new Error(value.error.message || String(value.error));
    return value;
  }
  function call(input) {
    return new Promise((resolve, reject) => {
      const tg = window.Telegram?.WebApp;
      if (!tg?.Serverless?.call) { reject(new Error('Open Shytphone inside Telegram to access your Video library.')); return; }
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        reject(new Error('Video library request timed out.'));
      }, 25000);
      try {
        tg.Serverless.call('video', input, (error, response) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          try { resolve(unwrap(error, response)); } catch (err) { reject(err); }
        });
      } catch (err) { clearTimeout(timer); reject(err); }
    });
  }
  function render() {
    grid.replaceChildren();
    for (const item of items) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'video-card';
      const thumb = document.createElement('span');
      thumb.className = 'video-card-thumb';
      if (item.thumbnailUrl) {
        const img = document.createElement('img');
        img.loading = 'lazy';
        img.alt = '';
        img.src = item.thumbnailUrl;
        thumb.appendChild(img);
      } else {
        const glyph = document.createElement('span');
        glyph.className = 'video-card-play';
        glyph.textContent = '▶';
        thumb.appendChild(glyph);
      }
      const play = document.createElement('span');
      play.className = 'video-card-play';
      play.textContent = '▶';
      thumb.appendChild(play);
      if (Number(item.duration) > 0) {
        const duration = document.createElement('span');
        duration.className = 'video-card-duration';
        duration.textContent = formatTime(item.duration);
        thumb.appendChild(duration);
      }
      const copy = document.createElement('span');
      copy.className = 'video-card-copy';
      const title = document.createElement('strong');
      title.textContent = item.title || item.fileName || 'Untitled video';
      const meta = document.createElement('small');
      meta.textContent = formatSize(item.fileSize) + (item.date ? ' · ' + new Date(Number(item.date) * 1000).toLocaleDateString() : '');
      copy.append(title, meta);
      card.append(thumb, copy);
      card.addEventListener('click', () => openPlayer(item));
      grid.appendChild(card);
    }
    $('videoCount').textContent = items.length + ' video' + (items.length === 1 ? '' : 's');
    $('videoEmpty').classList.toggle('hidden', items.length > 0);
    $('videoMore').classList.toggle('hidden', nextOffset === null);
  }
  async function load(append = false) {
    if (busy) return;
    busy = true;
    $('videoSync').classList.add('is-loading');
    status('Syncing your video library…');
    try {
      const result = await call({ action: 'list', offset: append ? (nextOffset ?? 0) : 0 });
      if (!Array.isArray(result?.items)) throw new Error('The Video service returned an invalid library response.');
      const incoming = result.items.filter(item => item && typeof item.streamUrl === 'string' && /^https:\/\//i.test(item.streamUrl));
      items = append ? [...items, ...incoming.filter(x => !items.some(y => String(y.id) === String(x.id)))] : incoming;
      nextOffset = Number.isSafeInteger(result.nextOffset) ? result.nextOffset : null;
      render();
      if (result.configured === false) status('Video storage is not connected yet. The app and player are ready; connect the R2 streaming service to load videos.', 'warning');
      else if (!items.length) status('No videos found in your library yet.', 'info');
      else status(items.length + ' videos in your library · playback streams from the original file.', 'success');
    } catch (error) {
      render();
      status(error.message || 'Could not connect to the Video service. R2 streaming setup is required.', 'warning');
    } finally {
      busy = false;
      $('videoSync').classList.remove('is-loading');
    }
  }
  function openPlayer(item) {
    if (!item?.streamUrl || !/^https:\/\//i.test(item.streamUrl)) {
      status('This video does not have a valid streaming URL.', 'error');
      return;
    }
    active = item;
    $('videoPlayerTitle').textContent = item.title || item.fileName || 'Untitled video';
    $('videoPlayerMeta').textContent = formatSize(item.fileSize) + (item.mimeType ? ' · ' + item.mimeType : '');
    $('videoPlayerQuality').textContent = item.width && item.height ? item.width + '×' + item.height : 'Original source';
    $('videoPlayerError').classList.add('hidden');
    $('videoPlayer').classList.remove('hidden');
    player.pause();
    player.removeAttribute('src');
    player.preload = 'metadata';
    player.src = item.streamUrl;
    player.load();
    // Native playback uses HTTP byte ranges when the origin supports them.
    // Do not fetch() the media or create a Blob: that would defeat progressive playback.
    const session = navigator.mediaSession;
    if (session && window.MediaMetadata) {
      try {
        session.metadata = new MediaMetadata({ title: item.title || item.fileName || 'Video', artist: 'Shytphone Video' });
        session.playbackState = 'none';
      } catch (_) {}
    }
  }
  function closePlayer() {
    player.pause();
    player.removeAttribute('src');
    player.load();
    $('videoPlayer').classList.add('hidden');
    active = null;
  }
  $('videoSync').addEventListener('click', () => load(false));
  $('videoMore').addEventListener('click', () => { if (nextOffset !== null) load(true); });
  $('videoPlayerBack').addEventListener('click', closePlayer);
  $('videoPlayerClose').addEventListener('click', closePlayer);
  $('videoPlayer').addEventListener('click', event => { if (event.target.id === 'videoPlayer') closePlayer(); });
  player.addEventListener('error', () => {
    if (!active) return;
    const code = player.error?.code || 0;
    $('videoPlayerError').textContent = 'Playback failed (browser media error ' + code + '). Check that the stream URL is reachable, supports byte-range requests, and serves a browser-compatible video format.';
    $('videoPlayerError').classList.remove('hidden');
  });
  player.addEventListener('play', () => {
    if (active) window.ShytphoneNotifications?.notify({ app: 'Video', title: 'Now playing', body: active.title || active.fileName || 'Video' });
  });
  window.ShytphoneVideo = {
    open() { if (!items.length) load(false); else render(); },
    close: closePlayer,
    refresh: () => load(false),
    getActive: () => active
  };
  render();
})();
