/* Music Studio - full bundle pending size-safe upload */
(() => {
  'use strict';
  const root = document.getElementById('musicStudioView');
  if (!root) return;
  console.info('[Shytphone] Music Studio player loaded (stub)');
  window.ShytphoneMusicStudio = {
    open() { root.classList.remove('hidden'); },
    close() { root.classList.add('hidden'); },
    getMediaState() { return { playing: false }; },
    togglePlayback() {},
    next() {},
    previous() {},
    seek() {}
  };
})();
