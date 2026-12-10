/**
 * Widget Pro bootstrap — makes the gallery available without requiring
 * large patches to index.html / app.js / launcher.js.
 * Load this after launcher.js (or let widget-pro.js load it).
 */
(() => {
  // 1. Ensure CSS is present
  if (!document.querySelector('link[href*="widget-pro.css"]')) {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = '/css/widget-pro.css';
    document.head.appendChild(link);
  }

  // 2. Inject home-grid icon next to Widgets if missing
  function injectIcon() {
    if (document.querySelector('[data-open="widgetPro"]')) return;
    const widgetsBtn = document.querySelector('[data-open="widgets"]');
    if (!widgetsBtn || !widgetsBtn.parentElement) return;
    const btn = document.createElement('button');
    btn.className = 'app-icon';
    btn.dataset.open = 'widgetPro';
    btn.innerHTML = '<span class="app-art widgetpro-art">WP</span><b>Widget Pro</b>';
    widgetsBtn.insertAdjacentElement('afterend', btn);
  }

  // 3. Hook openApp so data-open="widgetPro" works even if app.js has no route
  function hookOpenApp() {
    const open = window.ShytphoneOpenApp || window.openApp;
    if (typeof open === 'function' && !open.__wpHooked) {
      const wrapped = function (name) {
        if (name === 'widgetPro' || name === 'widget-pro') {
          window.ShytphoneWidgetPro?.open();
          return;
        }
        return open.apply(this, arguments);
      };
      wrapped.__wpHooked = true;
      window.ShytphoneOpenApp = wrapped;
      if (window.openApp) window.openApp = wrapped;
    }
  }

  // 4. Expand launcher To-Do layouts + class toggles at runtime
  function enhanceLauncher() {
    // Patch styleTodo if present
    if (typeof window.styleTodo === 'function' && !window.styleTodo.__wpEnhanced) {
      const orig = window.styleTodo;
      window.styleTodo = function () {
        orig.apply(this, arguments);
        const todo = document.getElementById('homeTodoWidget');
        if (!todo) return;
        let layout = 'standard';
        try {
          const key = (function () {
            const id = Number(window.Telegram?.WebApp?.initDataUnsafe?.user?.id) || 0;
            const scope = id > 0 ? 'shytphone:user:' + id + ':' : 'shytphone:guest:';
            return scope + 'shytphone-widget-todo-v2';
          })();
          const raw = localStorage.getItem(key);
          if (raw) layout = (JSON.parse(raw).layout || 'standard');
        } catch (_) {}
        todo.classList.toggle('wp-glass', layout === 'glass');
        todo.classList.toggle('wp-modern-dark', layout === 'modern-dark');
        todo.classList.toggle('wp-soft-gradient', layout === 'soft-gradient');
      };
      window.styleTodo.__wpEnhanced = true;
      window.styleTodo();
    }
  }

  function boot() {
    injectIcon();
    hookOpenApp();
    enhanceLauncher();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
  // Re-try after app.js finishes loading
  setTimeout(boot, 400);
  setTimeout(boot, 1200);
})();
