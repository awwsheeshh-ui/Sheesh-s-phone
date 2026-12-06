/* Music Atlas - full bundle pending size-safe upload */
(() => {
  'use strict';
  const root = document.getElementById('musicAtlasView');
  if (!root) return;
  console.info('[Shytphone] Music Atlas player loaded (stub)');
  window.ShytphoneMusicAtlas = {
    open() { root.classList.remove('hidden'); },
    close() { root.classList.add('hidden'); },
    getMediaState() { return { playing: false }; },
    togglePlayback() {},
    next() {},
    previous() {},
    seek() {}
  };
})();
