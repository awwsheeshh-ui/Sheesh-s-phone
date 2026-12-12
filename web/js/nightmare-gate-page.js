/* Nightmare gate page — the bridge between the bundled gate UI and the Android
 * gate activity. It reads one payload, renders the question, sends the answer
 * back, and never decides anything itself. Used only by NightmareGateActivity;
 * the in-phone app mounts the same NightmareGate module directly.
 */
(() => {
  'use strict';
  const host = window.NightmareHost;
  const boot = document.getElementById('nmGateBoot');

  const done = () => { try { host.ready(); } catch (_) {} };

  if (!host) {
    if (boot) boot.textContent = 'NEETMARE needs the Android app.';
    return;
  }

  let payload = null;
  try { payload = JSON.parse(host.payload()); } catch (_) { payload = null; }
  if (!payload) {
    if (boot) boot.textContent = 'NEETMARE could not read this gate.';
    return;
  }

  if (boot) boot.remove();

  const question = payload.question && payload.question.id ? payload.question : null;
  const cooldownLeft = Number(payload.cooldownUntil || 0) - Date.now();

  if (!question) {
    // Either a cooldown is running, or no pack is installed. Both are honest
    // dead ends: nothing is unlocked and the page says why.
    const card = document.createElement('section');
    card.className = 'nm-gate nm-in';
    card.innerHTML =
      '<div class="nm-scrim"></div>' +
      '<div class="nm-card" role="dialog" aria-modal="true">' +
        '<div class="nm-orbie"><div class="nm-orbie-art"></div></div>' +
        '<p class="nm-dialogue">' + (cooldownLeft > 0 ? 'Still on cooldown — no access yet.' : 'I have no questions to ask yet.') + '</p>' +
        '<p class="nm-app">' + escapeHtml(payload.appLabel || 'This app') + '</p>' +
        '<h1 class="nm-question">' + (cooldownLeft > 0
          ? 'Try again in ' + Math.max(1, Math.round(cooldownLeft / 60000)) + ' min'
          : 'NEETMARE needs a question pack') + '</h1>' +
        '<p class="nm-hint">' + (cooldownLeft > 0
          ? 'A wrong answer starts a cooldown. Nothing is unlocked until one is answered right.'
          : 'Install a pack from Shytstore or import one in NEETMARE → Question packs. Until then this app stays closed.') + '</p>' +
        '<div class="nm-actions"><button type="button" class="nm-primary" id="nmGateClose">Close</button></div>' +
      '</div>';
    document.body.append(card);
    const stage = card.querySelector('.nm-orbie-art');
    paintOrbie(stage, payload.mascot);
    card.querySelector('#nmGateClose').addEventListener('click', () => {
      try { if (typeof host.dismiss === 'function') host.dismiss(); else host.giveUp(); } catch (_) {}
    });
    done();
    return;
  }

  window.NightmareGate.mount(document.body, {
    appLabel: payload.appLabel || 'This app',
    mascot: payload.mascot,
    question,
    questionStats: payload.questionStats || {},
    durations: Array.isArray(payload.durations) && payload.durations.length ? payload.durations : [5, 10, 15, 30],
    customDuration: payload.customDuration !== false,
    submit: answer => {
      const result = JSON.parse(host.submit(JSON.stringify(answer)));
      return result;
    },
    grant: minutes => { try { host.grant(minutes); } catch (_) {} },
    deny: () => { try { host.deny(); } catch (_) {} },
    giveUp: () => { try { host.giveUp(); } catch (_) {} }
  });
  done();

  function paintOrbie(stage, mascot) {
    if (!stage) return;
    const id = ['blue', 'grey', 'rumi'].includes(mascot) ? mascot : 'blue';
    if (id === 'grey') stage.classList.add('nm-grey-art');
    if (id === 'rumi' && window.ShytCompanionArt) { stage.innerHTML = window.ShytCompanionArt.svg(); return; }
    if (window.BlueArt) stage.innerHTML = window.BlueArt.svg({ expression: 'surprised' });
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
})();
