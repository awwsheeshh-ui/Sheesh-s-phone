/* Shytstore-delivered internal web modules.
 * A module is cached only after app.js verifies the catalog SHA-256 and bundle
 * identity. Before the next page boot, this loader chooses the cached module
 * or parser-loads the bundled fallback. IDs are supplied by the script tag so
 * the same mechanism can be used by future in-phone apps. */
(() => {
  'use strict';
  const script = document.currentScript;
  const id = String(script?.dataset.moduleId || '').trim();
  const bundledVersion = String(script?.dataset.bundledVersion || '0.0.0');
  const fallback = String(script?.dataset.fallback || '');
  const key = 'shytphone:shytstore:module:' + id + ':v1';
  const parseVersion = v => String(v || '0.0.0').split(/[.+-]/).slice(0, 3).map(x => Number.parseInt(x, 10) || 0);
  const newer = (a, b) => { const x = parseVersion(a), y = parseVersion(b); for (let i = 0; i < 3; i++) { if (x[i] !== y[i]) return x[i] > y[i]; } return false; };
  let cached = null;
  try { cached = JSON.parse(localStorage.getItem(key) || 'null'); } catch (_) {}
  const valid = cached && cached.schemaVersion === 1 && cached.appId === id &&
    typeof cached.version === 'string' && typeof cached.assets?.js === 'string' &&
    typeof cached.assets?.css === 'string' && cached.assets.js.length <= 1_000_000 && cached.assets.css.length <= 250_000;
  const useCache = valid && !newer(bundledVersion, cached.version);
  window.ShytstoreModuleRuntime = window.ShytstoreModuleRuntime || {};
  const activeVersions = window.ShytstoreModuleRuntime.activeVersions || (window.ShytstoreModuleRuntime.activeVersions = {});
  activeVersions[id] = useCache ? cached.version : bundledVersion;
  window.ShytstoreModuleRuntime.getVersion = moduleId => activeVersions[moduleId] || '0.0.0';
  if (useCache) {
    const style = document.createElement('style');
    style.dataset.shytstoreModule = id;
    style.textContent = cached.assets.css;
    document.head.appendChild(style);
    const code = document.createElement('script');
    code.dataset.shytstoreModule = id;
    code.textContent = cached.assets.js;
    document.head.appendChild(code);
    window.ShytstoreModuleRuntime.cached = window.ShytstoreModuleRuntime.cached || {};
    window.ShytstoreModuleRuntime.cached[id] = true;
  } else if (fallback) {
    // The loader executes while the HTML parser is active; document.write keeps
    // the legacy local script synchronous so records.js sees the Goal API.
    document.write('<script src="' + fallback.replace(/["<>]/g, '') + '"><' + '/script>');
  }
})();
