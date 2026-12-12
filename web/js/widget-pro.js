/**
 * Widget Pro — focused gallery & customizer for To-Do and Countdown home widgets.
 * All designs free. Applies to the existing home-screen widgets via the same
 * storage keys used by launcher.js.
 */
(() => {
  const TODO_STYLE_KEY = 'shytphone-widget-todo-v2';
  const COUNTDOWN_KEY = 'shytphone-countdown-v1';        // the in-app home widget's single countdown
  const COUNTDOWNS_KEY = 'shytphone-countdowns-v1';      // the list Widget Pro pins from
  const TODO_WIDGETS_KEY = 'shytphone-todo-widgets-v1';  // frozen designs behind pinned widgets

  const TODO_DESIGNS = [
    { id: 'standard', name: 'Classic Card', desc: 'Soft gradient card. Full color, opacity & size control.', preview: 'classic' },
    { id: 'sticky-portrait', name: 'Sticky Note', desc: 'Portrait sticky with ruled lines and slight tilt.', preview: 'sticky' },
    { id: 'sticky-landscape', name: 'Sticky Wide', desc: 'Landscape sticky note for wider home layouts.', preview: 'sticky-wide' },
    { id: 'checklist', name: 'Checklist Paper', desc: 'Lined paper with red margin. Classic to-do feel.', preview: 'checklist' },
    { id: 'compact', name: 'Compact List', desc: 'Smaller height, dense list. Great for busy homes.', preview: 'compact' },
    { id: 'glass', name: 'Frosted Glass', desc: 'Translucent glass look with soft blur feel.', preview: 'glass' },
    { id: 'modern-dark', name: 'Modern Dark', desc: 'Dark card with accent bar and clean typography.', preview: 'dark' },
    { id: 'soft-gradient', name: 'Soft Pastel', desc: 'Gentle multi-stop pastel gradient, rounded.', preview: 'pastel' }
  ];

  const COUNTDOWN_DESIGNS = [
    { id: 'classic', name: 'Classic', desc: 'Clean card with title and big day count.' },
    { id: 'ring', name: 'Ring', desc: 'Circular progress-style ring with days in the center.' },
    { id: 'minimal', name: 'Minimal', desc: 'Ultra-clean, lots of space, quiet typography.' },
    { id: 'bold', name: 'Bold Numbers', desc: 'Huge day count, strong hierarchy.' },
    { id: 'soft', name: 'Soft Card', desc: 'Pastel soft background with rounded corners.' }
  ];

  const DEFAULT_TODO = { bg: '#e889b0', alpha: 1, size: 'medium', radius: 20, layout: 'standard' };
  const DEFAULT_COUNTDOWN = { title: 'My countdown', date: '2027-01-01T00:00', size: 'medium', style: 'classic', color: '#e889b0' };

  function read(key, fallback) {
    try {
      const raw = localStorage.getItem(scopedKey(key));
      return raw ? { ...fallback, ...JSON.parse(raw) } : { ...fallback };
    } catch (_) {
      return { ...fallback };
    }
  }

  function write(key, value) {
    try {
      localStorage.setItem(scopedKey(key), JSON.stringify(value));
      if (window.ShytphonePreferences?.changed) window.ShytphonePreferences.changed(key);
    } catch (_) {}
  }

  function scopedKey(key) {
    const telegramUserId = Number(window.Telegram?.WebApp?.initDataUnsafe?.user?.id) || 0;
    const accountScope = telegramUserId > 0 ? 'shytphone:user:' + telegramUserId + ':' : 'shytphone:guest:';
    return accountScope + key;
  }

  function hexRgba(hex, alpha) {
    const h = (hex || '#e889b0').replace('#', '');
    const full = h.length === 3 ? h.split('').map(c => c + c).join('') : h;
    const n = parseInt(full, 16);
    const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    return `rgba(${r},${g},${b},${alpha ?? 1})`;
  }

  function escapeHtml(value) {
    return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  let todoStyle = read(TODO_STYLE_KEY, DEFAULT_TODO);

  /* Countdowns are a list: each one can go to its own Android widget, so "Ring,
     12 days" and "Minimal, 400 days" can sit side by side. The active one is
     mirrored into the legacy single key the in-app home widget already reads. */
  function newId(prefix) {
    return prefix + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  }
  function normalizeCountdown(item) {
    return { ...DEFAULT_COUNTDOWN, ...(item || {}), id: (item && item.id) || 'countdown-main' };
  }
  function loadCountdowns() {
    try {
      const raw = localStorage.getItem(scopedKey(COUNTDOWNS_KEY));
      const saved = raw ? JSON.parse(raw) : null;
      if (saved && Array.isArray(saved.items) && saved.items.length) {
        const items = saved.items.map(normalizeCountdown);
        const activeId = items.some(i => i.id === saved.activeId) ? saved.activeId : items[0].id;
        return { items, activeId };
      }
    } catch (_) {}
    const legacy = normalizeCountdown({ ...read(COUNTDOWN_KEY, DEFAULT_COUNTDOWN), id: 'countdown-main' });
    return { items: [legacy], activeId: legacy.id };
  }
  let countdowns = loadCountdowns();
  const activeCountdown = () => countdowns.items.find(i => i.id === countdowns.activeId) || countdowns.items[0];
  let countdown = activeCountdown();
  let activeTab = 'todo';

  /* Pinning a To-Do design freezes it. Otherwise every widget reads the same
     snapshot, which is why every widget used to look identical. */
  function loadTodoWidgets() {
    try {
      const raw = localStorage.getItem(scopedKey(TODO_WIDGETS_KEY));
      const saved = raw ? JSON.parse(raw) : null;
      if (saved && Array.isArray(saved.items)) return { items: saved.items };
    } catch (_) {}
    return { items: [] };
  }
  let todoWidgets = loadTodoWidgets();

  /* The native widget can't read WebView storage, so the state is pushed to the
     Android side (SharedPreferences) whenever a design is applied. */
  function todayTasks() {
    let list = [];
    try { list = JSON.parse(localStorage.getItem(scopedKey('shytphone-todos-v1')) || '[]'); } catch (_) {}
    if (!Array.isArray(list)) list = [];
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const keep = t => {
      if (!t || t.completed) return false;
      if (!t.due) return true;
      const due = new Date(String(t.due).length <= 10 ? t.due + 'T00:00' : t.due);
      return Number.isNaN(due.getTime()) ? true : due.getTime() <= today.getTime() + 86400000;
    };
    return list.filter(keep).slice(0, 5).map(t => ({ title: String(t.title || 'Task'), done: !!t.completed }));
  }
  function liveTodoItem() {
    return {
      id: 'todo-live',
      title: 'Today',
      color: todoStyle.bg || '#e889b0',
      alpha: todoStyle.alpha ?? 1,
      radius: todoStyle.radius || 20,
      size: todoStyle.size || 'medium',
      layout: todoStyle.layout || 'standard',
      items: todayTasks()
    };
  }
  /* Both widgets draw the item they were pinned for, so the payload carries a
     list: the native side binds each placed widget to one id. */
  function pushNativeWidgetState() {
    const plugin = window.Capacitor?.Plugins?.SheeshWidgets;
    if (!plugin?.saveState) return Promise.resolve(null);
    const data = { items: [liveTodoItem(), ...todoWidgets.items] };
    const countdownPayload = {
      items: countdowns.items.map(cd => ({
        id: cd.id,
        title: String(cd.title || 'My countdown'),
        date: String(cd.date || ''),
        color: cd.color || '#e889b0',
        style: cd.style || 'classic',
        size: cd.size || 'medium'
      }))
    };
    return Promise.resolve(plugin.saveState({
      data: JSON.stringify(data),
      countdown: JSON.stringify(countdownPayload)
    })).catch(() => null);
  }
  function setFooterStatus(text) {
    const el = document.querySelector('#widgetProView .wp-footer-status') || (() => {
      const host = document.querySelector('#widgetProView .wp-footer');
      if (!host) return null;
      const node = document.createElement('p');
      node.className = 'wp-footer-status';
      node.setAttribute('role', 'status');
      host.appendChild(node);
      return node;
    })();
    if (el) el.textContent = text || '';
  }
  async function pinToAndroidHome(type = 'todo') {
    const plugin = window.Capacitor?.Plugins?.SheeshWidgets;
    if (!plugin?.pin) { setFooterStatus('Open Sheesh’s Phone on Android to pin this widget.'); return; }
    let item = '';
    if (type === 'countdown') {
      item = countdown.id;                       // this countdown, not always the first one
      syncCountdown();
    } else {
      // Freeze the design on screen right now so this widget keeps it.
      const snapshot = { ...liveTodoItem(), id: newId('todo') };
      todoWidgets.items.push(snapshot);
      if (todoWidgets.items.length > 12) todoWidgets.items = todoWidgets.items.slice(-12);
      write(TODO_WIDGETS_KEY, { items: todoWidgets.items });
      item = snapshot.id;
    }
    await pushNativeWidgetState();
    try {
      const res = await plugin.pin({ type, item });
      if (res?.requested) setFooterStatus('Look at your home screen to place the widget.');
      else if (res?.supported === false) setFooterStatus('This launcher can’t pin widgets. Long-press your home screen → Widgets → Sheesh’s Phone.');
      else setFooterStatus('Your launcher didn’t show the pin dialog. Add it from your home screen’s widget list.');
    } catch (_) {
      setFooterStatus('Could not pin the widget. Add it from your home screen’s widget list.');
    }
  }

  function applyTodoToHome() {
    write(TODO_STYLE_KEY, todoStyle);
    window.dispatchEvent(new CustomEvent('shytphone-widget-style-changed', { detail: { type: 'todo', style: todoStyle } }));
  }

  /* Saves the list and mirrors the active countdown into the legacy key. */
  function syncCountdown() {
    countdown = activeCountdown();
    try {
      write(COUNTDOWNS_KEY, { items: countdowns.items, activeId: countdowns.activeId });
      write(COUNTDOWN_KEY, { ...countdown });
    } catch (_) {}
    window.dispatchEvent(new CustomEvent('shytphone-widget-style-changed', { detail: { type: 'countdown', style: countdown } }));
  }

  function applyCountdownToHome() { syncCountdown(); }

  function daysFor(item) {
    const target = new Date(item.date).getTime();
    return Number.isNaN(target) ? 0 : Math.max(0, Math.ceil((target - Date.now()) / 86400000));
  }
  function daysLeft() { return daysFor(countdown); }

  function renderGallery(root) {
    if (!root) return;
    root.innerHTML = `
      <div class="wp-header">
        <button class="back-btn" data-wp-close aria-label="Back">←</button>
        <div>
          <p class="eyebrow">HOME WIDGETS</p>
          <h2>Widget Pro</h2>
        </div>
      </div>
      <div class="wp-tabs">
        <button class="wp-tab active" data-wp-tab="todo">To-Do</button>
        <button class="wp-tab" data-wp-tab="countdown">Countdown</button>
      </div>
      <div class="wp-body">
        <section class="wp-panel active" data-wp-panel="todo">
          <p class="wp-lead">Pick a design, then tune colour, opacity and size. Everything is free.</p>
          <div class="wp-design-grid" id="wpTodoGrid"></div>
          <div class="wp-controls" id="wpTodoControls"></div>
        </section>
        <section class="wp-panel" data-wp-panel="countdown">
          <p class="wp-lead">Each countdown gets its own home-screen widget — pick one, or add another.</p>
          <div class="wp-countdown-list" id="wpCountdownList"></div>
          <div class="wp-design-grid" id="wpCountdownGrid"></div>
          <div class="wp-controls" id="wpCountdownControls"></div>
        </section>
      </div>
      <div class="wp-footer">
        <button class="wp-apply" id="wpApply">Apply to Home Screen</button>
        <button class="wp-pin" id="wpPin" type="button">Add this to-do design to Android home screen</button>
        <p class="wp-footer-status" role="status" aria-live="polite"></p>
      </div>
    `;

    root.querySelectorAll('[data-wp-tab]').forEach(btn => {
      btn.addEventListener('click', () => {
        activeTab = btn.dataset.wpTab === 'countdown' ? 'countdown' : 'todo';
        root.querySelectorAll('.wp-tab').forEach(b => b.classList.toggle('active', b === btn));
        root.querySelectorAll('.wp-panel').forEach(p => p.classList.toggle('active', p.dataset.wpPanel === activeTab));
        // One pin button, and it always pins the tab you are looking at.
        root.querySelector('#wpPin').textContent = activeTab === 'countdown'
          ? 'Add this countdown to Android home screen'
          : 'Add this to-do design to Android home screen';
      });
    });

    root.querySelector('[data-wp-close]')?.addEventListener('click', () => {
      root.classList.add('hidden');
      if (typeof window.SheeshCloseApp === 'function') window.SheeshCloseApp();
      else if (typeof window.closeApp === 'function') window.closeApp();
      else document.querySelectorAll('.app-view').forEach(v => v.classList.add('hidden'));
    });

    activeTab = 'todo';
    countdown = activeCountdown();
    renderTodoDesigns(root);
    renderCountdownDesigns(root);
    renderTodoControls(root);
    renderCountdownList(root);
    renderCountdownControls(root);

    root.querySelector('#wpPin')?.addEventListener('click', () => { pinToAndroidHome(activeTab); });
    root.querySelector('#wpApply')?.addEventListener('click', () => {
      // A widget that was removed from the home grid stays removed unless we
      // explicitly put it back — that is what "applied but I see nothing" was.
      const wasMissing = !document.getElementById('homeTodoWidget');
      try { window.ShytphoneHomeWidgets?.todo?.(); } catch (_) {}
      applyTodoToHome();
      applyCountdownToHome();
      pushNativeWidgetState();
      try {
        const todoEl = document.getElementById('homeTodoWidget');
        if (todoEl) {
          const sizes = { small: 112, medium: 172, large: 238 };
          let h = sizes[todoStyle.size] || sizes.medium;
          if (todoStyle.layout === 'sticky-portrait') h = Math.max(h, 230);
          if (todoStyle.layout === 'sticky-landscape') h = Math.min(h, 145);
          todoEl.dataset.layout = todoStyle.layout || 'standard';
          todoEl.dataset.widgetSize = todoStyle.size || 'medium';
          todoEl.style.background = hexRgba(todoStyle.bg, todoStyle.alpha);
          todoEl.style.height = h + 'px';
          todoEl.style.minHeight = h + 'px';
          todoEl.style.maxHeight = h + 'px';
          todoEl.style.borderRadius = (todoStyle.layout === 'sticky-portrait' || todoStyle.layout === 'sticky-landscape')
            ? '5px' : (todoStyle.radius || 20) + 'px';
          todoEl.classList.toggle('wp-glass', todoStyle.layout === 'glass');
          todoEl.classList.toggle('wp-modern-dark', todoStyle.layout === 'modern-dark');
          todoEl.classList.toggle('wp-soft-gradient', todoStyle.layout === 'soft-gradient');
        }
        const cd = document.getElementById('homeCountdownWidget');
        if (cd) {
          cd.dataset.style = countdown.style || 'classic';
          cd.classList.toggle('countdown-round', countdown.style === 'ring');
          cd.style.setProperty('--wp-countdown-accent', countdown.color || '#e889b0');
          if (typeof window.updateCountdown === 'function') window.updateCountdown(cd);
        }
        if (typeof window.styleTodo === 'function') window.styleTodo();
      } catch (_) {}

      const btn = root.querySelector('#wpApply');
      setFooterStatus(wasMissing ? 'Widget added to your home screen.' : 'Saved to your home screen widget.');
      if (btn) {
        const old = btn.textContent;
        btn.textContent = wasMissing ? 'Added ✓' : 'Applied ✓';
        btn.disabled = true;
        setTimeout(() => { btn.textContent = old; btn.disabled = false; }, 1400);
      }
    });
  }

  function renderTodoDesigns(root) {
    const grid = root.querySelector('#wpTodoGrid');
    if (!grid) return;
    grid.innerHTML = TODO_DESIGNS.map(d => `
      <button type="button" class="wp-card ${todoStyle.layout === d.id ? 'selected' : ''}" data-todo-design="${d.id}">
        <div class="wp-card-preview wp-preview-${d.preview}" style="background:${d.id === 'standard' || d.id === 'soft-gradient' || d.id === 'glass' ? hexRgba(todoStyle.bg, todoStyle.alpha) : ''}">
          <span class="wp-mini-title">Today</span>
          <span class="wp-mini-row"></span>
          <span class="wp-mini-row short"></span>
        </div>
        <strong>${d.name}</strong>
        <small>${d.desc}</small>
      </button>
    `).join('');

    grid.querySelectorAll('[data-todo-design]').forEach(card => {
      card.addEventListener('click', () => {
        todoStyle.layout = card.dataset.todoDesign;
        grid.querySelectorAll('.wp-card').forEach(c => c.classList.toggle('selected', c === card));
        renderTodoControls(root);
      });
    });
  }

  function renderTodoControls(root) {
    const host = root.querySelector('#wpTodoControls');
    if (!host) return;
    host.innerHTML = `
      <div class="wp-control-group">
        <label>Colour <input type="color" id="wpTodoBg" value="${todoStyle.bg || '#e889b0'}"></label>
        <label>Opacity <output id="wpTodoAlphaOut">${Math.round((todoStyle.alpha ?? 1) * 100)}%</output>
          <input type="range" id="wpTodoAlpha" min="25" max="100" value="${Math.round((todoStyle.alpha ?? 1) * 100)}">
        </label>
        <label>Size
          <select id="wpTodoSize">
            <option value="small" ${todoStyle.size === 'small' ? 'selected' : ''}>Small</option>
            <option value="medium" ${todoStyle.size === 'medium' || !todoStyle.size ? 'selected' : ''}>Medium</option>
            <option value="large" ${todoStyle.size === 'large' ? 'selected' : ''}>Large</option>
          </select>
        </label>
        <label>Corner radius <output id="wpTodoRadiusOut">${todoStyle.radius || 20} px</output>
          <input type="range" id="wpTodoRadius" min="8" max="36" value="${todoStyle.radius || 20}">
        </label>
      </div>
    `;

    host.querySelector('#wpTodoBg')?.addEventListener('input', e => {
      todoStyle.bg = e.target.value;
      root.querySelectorAll('.wp-preview-classic, .wp-preview-pastel, .wp-preview-glass').forEach(p => {
        p.style.background = hexRgba(todoStyle.bg, todoStyle.alpha);
      });
    });
    host.querySelector('#wpTodoAlpha')?.addEventListener('input', e => {
      todoStyle.alpha = Number(e.target.value) / 100;
      host.querySelector('#wpTodoAlphaOut').textContent = e.target.value + '%';
      root.querySelectorAll('.wp-preview-classic, .wp-preview-pastel, .wp-preview-glass').forEach(p => {
        p.style.background = hexRgba(todoStyle.bg, todoStyle.alpha);
      });
    });
    host.querySelector('#wpTodoSize')?.addEventListener('change', e => { todoStyle.size = e.target.value; });
    host.querySelector('#wpTodoRadius')?.addEventListener('input', e => {
      todoStyle.radius = Number(e.target.value);
      host.querySelector('#wpTodoRadiusOut').textContent = e.target.value + ' px';
    });
  }

  function renderCountdownDesigns(root) {
    const grid = root.querySelector('#wpCountdownGrid');
    if (!grid) return;
    const days = daysLeft();
    grid.innerHTML = COUNTDOWN_DESIGNS.map(d => `
      <button type="button" class="wp-card ${ (countdown.style || 'classic') === d.id ? 'selected' : ''}" data-cd-design="${d.id}">
        <div class="wp-card-preview wp-cd-preview wp-cd-${d.id}" style="--accent:${countdown.color || '#e889b0'}">
          <span class="wp-cd-days">${days}</span>
          <span class="wp-cd-label">days</span>
        </div>
        <strong>${d.name}</strong>
        <small>${d.desc}</small>
      </button>
    `).join('');

    grid.querySelectorAll('[data-cd-design]').forEach(card => {
      card.addEventListener('click', () => {
        countdown.style = card.dataset.cdDesign;
        grid.querySelectorAll('.wp-card').forEach(c => c.classList.toggle('selected', c === card));
        syncCountdown();
      });
    });
  }

  /* The strip of countdowns. Without it there was only ever one item to pin,
     so every widget showed the same countdown. */
  function renderCountdownList(root) {
    const host = root.querySelector('#wpCountdownList');
    if (!host) return;
    host.innerHTML = countdowns.items.map(cd => `
      <button type="button" class="wp-cd-chip ${cd.id === countdowns.activeId ? 'selected' : ''}" data-cd-id="${escapeHtml(cd.id)}">
        <span>${escapeHtml(cd.title || 'Countdown')}</span><small>${daysFor(cd)} days</small>
      </button>
    `).join('') + '<button type="button" class="wp-cd-chip wp-cd-new" data-cd-new>+ New countdown</button>';

    host.querySelectorAll('[data-cd-id]').forEach(chip => {
      chip.addEventListener('click', () => {
        countdowns.activeId = chip.dataset.cdId;
        countdown = activeCountdown();
        syncCountdown();
        renderCountdownList(root);
        renderCountdownDesigns(root);
        renderCountdownControls(root);
      });
    });
    host.querySelector('[data-cd-new]')?.addEventListener('click', () => {
      const item = normalizeCountdown({
        id: newId('countdown'),
        title: 'Countdown ' + (countdowns.items.length + 1),
        date: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 16),
        style: countdown.style || 'classic',
        color: countdown.color || '#e889b0'
      });
      countdowns.items.push(item);
      countdowns.activeId = item.id;
      countdown = item;
      syncCountdown();
      renderCountdownList(root);
      renderCountdownDesigns(root);
      renderCountdownControls(root);
      setFooterStatus('Added “' + item.title + '”. Tune it, then add it to your home screen.');
    });
  }

  function renderCountdownControls(root) {
    const host = root.querySelector('#wpCountdownControls');
    if (!host) return;
    host.innerHTML = `
      <div class="wp-control-group">
        <label>Title <input type="text" id="wpCdTitle" value="${(countdown.title || 'My countdown').replace(/"/g, '&quot;')}" maxlength="40"></label>
        <label>Target date <input type="datetime-local" id="wpCdDate" value="${(countdown.date || '2027-01-01T00:00').slice(0, 16)}"></label>
        <label>Accent colour <input type="color" id="wpCdColor" value="${countdown.color || '#e889b0'}"></label>
        <label>Size
          <select id="wpCdSize">
            <option value="small" ${countdown.size === 'small' ? 'selected' : ''}>Small</option>
            <option value="medium" ${countdown.size === 'medium' || !countdown.size ? 'selected' : ''}>Medium</option>
            <option value="large" ${countdown.size === 'large' ? 'selected' : ''}>Large</option>
          </select>
        </label>
      </div>
      <button type="button" class="wp-cd-remove" id="wpCdRemove" ${countdowns.items.length < 2 ? 'hidden' : ''}>Remove this countdown</button>
    `;

    host.querySelector('#wpCdTitle')?.addEventListener('input', e => { countdown.title = e.target.value; });
    host.querySelector('#wpCdTitle')?.addEventListener('change', () => {
      syncCountdown();
      renderCountdownList(host.closest('.wp-view') || root);
    });
    host.querySelector('#wpCdDate')?.addEventListener('change', e => {
      countdown.date = e.target.value;
      const d = daysLeft();
      root.querySelectorAll('.wp-cd-days').forEach(el => { el.textContent = d; });
      syncCountdown();
      renderCountdownList(root);
    });
    host.querySelector('#wpCdColor')?.addEventListener('input', e => {
      countdown.color = e.target.value;
      root.querySelectorAll('.wp-cd-preview').forEach(p => { p.style.setProperty('--accent', countdown.color); });
    });
    host.querySelector('#wpCdColor')?.addEventListener('change', () => syncCountdown());
    host.querySelector('#wpCdSize')?.addEventListener('change', e => { countdown.size = e.target.value; syncCountdown(); });
    host.querySelector('#wpCdRemove')?.addEventListener('click', () => {
      if (countdowns.items.length < 2) return;
      const gone = countdown.title || 'Countdown';
      countdowns.items = countdowns.items.filter(cd => cd.id !== countdowns.activeId);
      countdowns.activeId = countdowns.items[0].id;
      countdown = activeCountdown();
      syncCountdown();
      renderCountdownList(root);
      renderCountdownDesigns(root);
      renderCountdownControls(root);
      setFooterStatus('Removed “' + gone + '”. A widget already on your home screen keeps showing it until you remove the widget.');
    });
  }

  function openWidgetPro() {
    let view = document.getElementById('widgetProView');
    if (!view) {
      view = document.createElement('section');
      view.id = 'widgetProView';
      view.className = 'app-view wp-view';
      document.body.appendChild(view);
    }
    view.classList.remove('hidden');
    document.querySelectorAll('.app-view').forEach(v => {
      if (v !== view) v.classList.add('hidden');
    });
    todoStyle = read(TODO_STYLE_KEY, DEFAULT_TODO);
    countdowns = loadCountdowns();
    countdown = activeCountdown();
    todoWidgets = loadTodoWidgets();
    renderGallery(view);
  }

  window.ShytphoneWidgetPro = {
    open: openWidgetPro,
    pin: pinToAndroidHome,
    countdowns: () => countdowns,
    todoWidgets: () => todoWidgets
  };

  document.addEventListener('click', e => {
    const btn = e.target.closest('[data-open="widgetPro"], [data-open="widget-pro"]');
    if (btn) {
      e.preventDefault();
      e.stopPropagation();
      openWidgetPro();
    }
  });
})();
