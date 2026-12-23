/* Read only in response to an explicit Paste action. Never poll the clipboard. */
(() => {
  'use strict';
  window.SheeshNotesClipboard = {
    async read() {
      const native = window.Capacitor?.Plugins?.SheeshNative;
      let item;
      if (native?.readClipboardForPaste) item = await native.readClipboardForPaste();
      else if (navigator.clipboard?.readText) item = { type: 'text/plain', value: await navigator.clipboard.readText() };
      else throw new Error('Clipboard access is unavailable. Use the keyboard paste option.');
      if (item?.type?.startsWith('image/') && item.value?.startsWith('data:image/')) {
        const blob = await (await fetch(item.value)).blob();
        return { files: [new File([blob], 'pasted-image', { type: blob.type })], items: [], getData: () => '' };
      }
      const text = item?.type === 'text/plain' ? String(item.value || '') : '';
      return { files: [], items: [], getData: type => type === 'text/plain' ? text : '' };
    }
  };
})();
