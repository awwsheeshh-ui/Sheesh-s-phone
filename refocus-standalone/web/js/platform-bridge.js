(() => {
  'use strict';
  window.Telegram = window.Telegram || {};
  window.Telegram.WebApp = window.Telegram.WebApp || { initDataUnsafe: {}, platform: 'android', ready() {}, expand() {} };
  window.SheeshPlatform = { isNativeAndroid: true };
  window.SheeshNavigateBack = () => !!window.ShytphoneRefocus?.back?.();
  document.addEventListener('backbutton', () => window.SheeshNavigateBack());
})();
