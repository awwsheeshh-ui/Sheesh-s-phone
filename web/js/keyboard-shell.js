/* The app shell owns the viewport height.
 *
 * Android WebViews resize the window when the soft keyboard opens. Capacitor's
 * "resize: body" mode also writes the height onto the body; when the keyboard
 * closes through a JS focus change (tapping a canvas object, closing a sheet)
 * that write can be missed and the whole UI stays stuck at the shrunken height
 * — the blank band under Journal 2 and the dead space under the launcher.
 *
 * This module keeps the real height in `--shyt-vh`, clears any height the
 * keyboard layer left behind once nothing editable is focused, and asks the
 * WebView for a fresh layout so apps get their full screen back.
 */
(function () {
  'use strict';
  if (window.ShytphoneShell) return;

  var root = document.documentElement;
  var EDITABLE_TYPES = ['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color', 'file', 'image'];
  var lastHeight = 0;

  function activeIsEditable() {
    var el = document.activeElement;
    if (!el || el === document.body || el === root) return false;
    var tag = (el.tagName || '').toUpperCase();
    if (tag === 'TEXTAREA') return true;
    if (tag === 'INPUT') return EDITABLE_TYPES.indexOf((el.type || 'text').toLowerCase()) === -1;
    return !!el.isContentEditable;
  }

  function viewportHeight() {
    var vv = window.visualViewport;
    return Math.round(vv && vv.height ? vv.height : window.innerHeight || 0);
  }

  function prepareTextEntry(el) {
    if (!el || !el.setAttribute) return;
    var tag=(el.tagName||'').toUpperCase(),type=(el.type||'text').toLowerCase();
    var editable=tag==='TEXTAREA'||(tag==='INPUT'&&['text','search','url','tel','email'].indexOf(type)!==-1)||el.isContentEditable;
    if(!editable)return;
    el.setAttribute('spellcheck','true');
    el.setAttribute('autocorrect','on');
    el.setAttribute('autocomplete','on');
    if(!el.hasAttribute('autocapitalize'))el.setAttribute('autocapitalize',type==='search'?'none':'sentences');
  }

  function paint() {
    prepareTextEntry(document.activeElement);
    var h = viewportHeight();
    var typing = activeIsEditable();
    if (h > 0) {
      if (!typing) lastHeight = Math.max(lastHeight, h);
      root.style.setProperty('--shyt-vh', h + 'px');
    }
    root.style.setProperty('--shyt-keyboard', typing ? '1' : '0');
    // The launcher reads this to avoid persisting a keyboard-height layout.
    root.dataset.shytKeyboard = typing ? '1' : '0';
  }

  /* Drop the inline heights a keyboard resize can leave on the shell. */
  function clearShellHeight() {
    [document.body, document.documentElement].forEach(function (el) {
      if (!el || !el.style) return;
      el.style.removeProperty('height');
      el.style.removeProperty('min-height');
      el.style.removeProperty('margin-bottom');
      el.style.removeProperty('padding-bottom');
    });
    document.body.style.removeProperty('--keyboard-height');
    document.body.style.removeProperty('--kb-height');
  }

  var selfDispatch = false;   // true while we dispatch our own resize event
  var lastApplied = 0;

  function refresh(force) {
    var height = viewportHeight();
    var stuck = lastHeight > 0 && height > 0 && lastHeight - height > 80;
    if (force || stuck || !activeIsEditable()) clearShellHeight();
    paint();
    lastApplied = height;
    // One reflow pass is what makes the WebView measure again after the
    // keyboard layer has finished moving its window. The flag keeps that pass
    // from being read back as a fresh resize and scheduling itself forever.
    requestAnimationFrame(function () {
      paint();
      if (selfDispatch) return;
      selfDispatch = true;
      try { window.dispatchEvent(new Event('resize')); } catch (_) {}
      finally { selfDispatch = false; }
    });
    return height;
  }

  function schedule(delay) {
    clearTimeout(schedule.timer);
    schedule.timer = setTimeout(function () { refresh(false); }, delay == null ? 120 : delay);
  }

  /* A resize we caused ourselves, or one that did not change the height, needs
     no recovery pass — otherwise the shell recalcs the layout while idle. */
  function onResize() {
    if (selfDispatch) return;
    paint();
    var height = viewportHeight();
    if (activeIsEditable() || typeof lastApplied !== 'number') return;
    if (Math.abs(height - lastApplied) < 2 && lastHeight - height <= 80) return;
    schedule(80);
  }

  window.addEventListener('resize', onResize, { passive: true });
  window.addEventListener('orientationchange', function () { lastHeight = 0; schedule(220); }, { passive: true });
  document.addEventListener('focusin', function () { paint(); }, true);
  document.addEventListener('focusout', function () { schedule(180); }, true);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) schedule(90); }, true);

  function bindNativeKeyboard() {
    var kb = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Keyboard;
    if (!kb || typeof kb.addListener !== 'function') return false;
    try {
      kb.addListener('keyboardWillShow', function () { paint(); });
      kb.addListener('keyboardDidShow', function () { paint(); });
      kb.addListener('keyboardWillHide', function () { schedule(90); });
      kb.addListener('keyboardDidHide', function () { refresh(true); });
      return true;
    } catch (_) {
      return false;
    }
  }

  bindNativeKeyboard();
  if (window.Capacitor && typeof window.Capacitor.addListener === 'function') {
    try {
      document.addEventListener('deviceready', bindNativeKeyboard, false);
    } catch (_) {}
  }

  window.ShytphoneShell = {
    refresh: refresh,
    height: viewportHeight,
    keyboardOpen: activeIsEditable,
    release: function () { clearShellHeight(); return refresh(true); }
  };

  paint();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { schedule(60); }, { once: true });
  } else {
    schedule(60);
  }
})();
