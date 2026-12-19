/* Local Android adapter for the existing Music v2 interface. */
(() => {
  'use strict';
  const plugin = () => window.Capacitor?.Plugins?.MusicLibrary;
  const PLAYLISTS_KEY = 'music-v2-android-playlists-v1';
  const REVISION_KEY = 'music-v2-android-playlists-revision-v1';
  const readPlaylists = () => {
    try {
      const value = JSON.parse(localStorage.getItem(PLAYLISTS_KEY) || '[]');
      return Array.isArray(value) ? value.filter(p => p && typeof p.id === 'string' && Array.isArray(p.trackIds)) : [];
    } catch (_) { return []; }
  };
  const readRevision = () => Number(localStorage.getItem(REVISION_KEY)) || 0;
  const api = {
    isStandalone: true,
    async requestAudioAccess() {
      const native = plugin();
      if (!native?.requestAudioPermission) throw new Error('The Android audio permission bridge is not available.');
      return native.requestAudioPermission();
    },
    async albumArt(trackId) {
      const native = plugin();
      if (!native?.albumArt) return '';
      try {
        const result = await native.albumArt({ trackId: Number(trackId) });
        return typeof result?.dataUrl === 'string' ? result.dataUrl : '';
      } catch (_) {
        return '';
      }
    },
    async shareTrack(trackId) {
      const native = plugin();
      if (!native?.shareTrack) throw new Error('Sharing is not available in this build.');
      return native.shareTrack({ trackId: Number(trackId) });
    },
    async deleteTracks(ids) {
      const native = plugin();
      if (!native?.deleteTracks) throw new Error('Deleting audio files is not available in this build.');
      const list = (Array.isArray(ids) ? ids : []).map(Number).filter(n => Number.isFinite(n));
      return native.deleteTracks({ ids: list });
    },
    async call(input = {}) {
      if (input.action === 'playlists') return { playlists: readPlaylists(), revision: readRevision() };
      if (input.action === 'savePlaylists') {
        const next = Array.isArray(input.playlists) ? input.playlists : [];
        localStorage.setItem(PLAYLISTS_KEY, JSON.stringify(next));
        const revision = readRevision() + 1;
        localStorage.setItem(REVISION_KEY, String(revision));
        return { ok: true, revision };
      }
      const native = plugin();
      if (!native) throw Object.assign(new Error('Music v2 could not connect to its Android media library.'), { code: 'MUSIC_NATIVE_BRIDGE_MISSING' });
      if (input.action === 'chunk') return native.readAudioChunk({ trackId: Number(input.trackId), offset: Number(input.offset) || 0, length: 512 * 1024 });
      if (input.action === 'art') return native.albumArt({ trackId: Number(input.trackId) });
      if (input.action) throw new Error('Unsupported local music action: ' + input.action);
      return native.listMusic({ offset: Number(input.offset) || 0, limit: 500 });
    }
  };
  window.MusicV2Standalone = api;
  const help = document.querySelector('#v2_musicEmpty > p');
  if (help) help.textContent = 'Allow access once and Music v2 will scan audio already on this device. MP3, M4A, AAC, WAV, OGG, Opus, FLAC, and other Android-supported audio formats are supported.';
  const status = document.getElementById('v2_musicStatus');
  if (status) status.textContent = 'Your device music library · allow audio access to scan';
})();
