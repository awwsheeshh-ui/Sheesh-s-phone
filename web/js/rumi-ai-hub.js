/* Rumi AI: one app for everything the on-device model backs.
 *
 * Until now the chatbox (Chat / Memory / Nudges) and the model diagnostics
 * (download, verify, conversation, acceptance gate, report) were two separate
 * views reached from different corners of the phone, and an operator moving
 * between them left both subscribed to native events at once - which is how one
 * tool call acquired two executors and the conversation desynced. One app with
 * pages makes that movement explicit: leaving the Model page closes its event
 * subscription, entering it re-opens it, and the chat pages never hold one.
 *
 * The hub owns no feature of its own. It hosts the two existing screens by
 * their historic ids and decides which one is live.
 */
(function () {
  const CHAT_PAGES = { chat: 'chat', memory: 'memory', nudges: 'nudges', providers: 'providers' };
  let page = 'chat';
  let wired = false;

  const el = id => document.getElementById(id);

  function setNav() {
    document.querySelectorAll('[data-hub-page]').forEach(b => {
      const on = b.dataset.hubPage === page;
      b.classList.toggle('on', on);
      if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
  }

  async function show(next) {
    page = CHAT_PAGES[next] ? next : 'model';
    setNav();
    const chatWrap = el('hubChatWrap');
    const aiWrap = el('hubAiWrap');
    const providersWrap = el('hubProvidersWrap');
    if (page === 'model') {
      if (chatWrap) chatWrap.classList.add('hidden');
      if (providersWrap) providersWrap.classList.add('hidden');
      if (aiWrap) aiWrap.classList.remove('hidden');
      // The diagnostics screen subscribes to native events while open. It is
      // opened exactly when its page is live and closed when it is not, so a
      // tool call can never have two executors.
      try { window.RumiAi?.open?.(); } catch (_) {}
    } else if (page === 'providers') {
      try { window.RumiAi?.close?.(); } catch (_) {}
      if (chatWrap) chatWrap.classList.add('hidden');
      if (aiWrap) aiWrap.classList.add('hidden');
      if (providersWrap) providersWrap.classList.remove('hidden');
      try { window.OrbiProviderSettings?.mount?.(el('orbiProvidersView'), window.OrbiProviderCore?.create?.()); } catch (_) {}
    } else {
      try { window.RumiAi?.close?.(); } catch (_) {}
      if (aiWrap) aiWrap.classList.add('hidden');
      if (providersWrap) providersWrap.classList.add('hidden');
      if (chatWrap) chatWrap.classList.remove('hidden');
      try { await window.RumiChatUI?.open?.({ tab: page }); } catch (_) {}
      try { window.RumiChatUI?.setTab?.(page); } catch (_) {}
    }
  }

  function wire() {
    if (wired) return;
    wired = true;
    document.addEventListener('click', e => {
      const pageBtn = e.target.closest?.('[data-hub-page]');
      if (pageBtn && el('rumiHubView')?.contains(pageBtn)) { show(pageBtn.dataset.hubPage); return; }
      if (e.target.closest?.('[data-hub-back]') && el('rumiHubView')?.contains(e.target)) {
        try { window.RumiAi?.close?.(); } catch (_) {}
      window.ShytphoneOpenApp?.('rumiHome');
      }
    });
  }

  async function open(opts) {
    wire();
    await show(opts?.page || page);
  }

  window.RumiAiHub = { open, show, page: () => page };
})();
