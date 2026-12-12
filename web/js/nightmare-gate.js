/* Nightmare gate — Orbie asks one question, you earn a few minutes.
 *
 * One renderer, three places: the in-phone Nightmare screen (preview and gate),
 * the native gate page that Android shows over the protected app, and the jsdom
 * tests. It only paints what it is handed; answers are judged by the caller
 * (NightmareCore in the web, NightmareBank on Android) so there is no second
 * copy of the marking rules.
 *
 *   NightmareGate.mount(host, options) -> { close(), expression(id) }
 */
(() => {
  'use strict';
  if (window.NightmareGate) return;
  const C = window.NightmareCore;

  let live = null;

  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const node = (tag, cls, text) => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text != null) el.textContent = text;
    return el;
  };

  /* --------------------------------------------------------------- Orbie --- */

  /**
   * Reuses the companion that is actually active on the phone: BLUE/GREY through
   * the live jelly renderer, Rumi through her SVG + expression attribute. No
   * new character, no emoji stand-in.
   */
  function orbieStage(mascot) {
    const stage = node('div', 'nm-orbie');
    const art = node('div', 'nm-orbie-art');
    stage.append(art);
    const id = ['blue', 'grey', 'rumi'].includes(mascot) ? mascot : 'blue';
    if (id === 'grey') art.classList.add('nm-grey-art');
    let controller = null;

    if (id === 'rumi' && window.ShytCompanionArt) {
      art.innerHTML = window.ShytCompanionArt.svg();
    } else if (window.BlueArt) {
      try { controller = window.BlueArt.mount(art, { expression: 'surprised', seed: 4 }); } catch (_) { controller = null; }
      if (!controller) art.innerHTML = window.BlueArt.svg({ expression: 'surprised' });
    } else {
      art.innerHTML = '<div class="nm-orbie-fallback" aria-hidden="true"></div>';
    }

    return {
      el: stage,
      expression(next) {
        const name = String(next || 'idle');
        if (controller && typeof controller.expression === 'function') {
          try { controller.expression(name, 1200); return; } catch (_) {}
        }
        if (id === 'rumi') {
          const svg = art.querySelector('.sc-art');
          if (svg) svg.setAttribute('data-expr', name === 'happy' ? 'happy' : name === 'sad' ? 'sad' : name === 'surprised' ? 'surprised' : 'idle');
        } else if (window.BlueArt) {
          art.innerHTML = window.BlueArt.svg({ expression: name });
        }
      },
      hop() {
        if (controller && typeof controller.preset === 'function') {
          try { controller.preset('hop'); return; } catch (_) {}
        }
        stage.classList.add('nm-hop');
        setTimeout(() => stage.classList.remove('nm-hop'), 420);
      },
      destroy() { if (controller && typeof controller.destroy === 'function') { try { controller.destroy(); } catch (_) {} } }
    };
  }

  /* ---------------------------------------------------------- answer input -- */

  function answerInput(question, onChange) {
    const wrap = node('div', 'nm-answers');
    const q = question || {};
    const options = Array.isArray(q.options) && q.options.length
      ? q.options
      : q.type === 'true_false' ? [{ id: 'true', text: 'True' }, { id: 'false', text: 'False' }] : [];
    const state = { single: '', multi: new Set(), match: {}, numeric: '' };
    const buttons = new Map();

    const emit = () => {
      if (q.type === 'multi_select') onChange([...state.multi]);
      else if (q.type === 'match_pairs') onChange(Object.entries(state.match).map(([l, r]) => l + '=' + r));
      else if (q.type === 'numerical') onChange(state.numeric);
      else onChange(state.single);
    };

    if (q.type === 'numerical') {
      const field = node('input', 'nm-number');
      field.type = 'number';
      field.inputMode = 'decimal';
      field.placeholder = 'Your answer';
      field.setAttribute('aria-label', 'Your answer');
      field.addEventListener('input', () => { state.numeric = field.value; emit(); });
      wrap.append(field);
      return { el: wrap, get value() { return state.numeric; }, disable() { field.disabled = true; }, field };
    }

    if (q.type === 'match_pairs') {
      const rights = Array.isArray(q.matches) ? q.matches : [];
      options.forEach(left => {
        const row = node('div', 'nm-match-row');
        const label = node('span', 'nm-match-left', left.text);
        const select = node('select', 'nm-match-select');
        select.setAttribute('aria-label', 'Match for ' + left.text);
        const empty = node('option', null, 'Choose…');
        empty.value = '';
        select.append(empty);
        rights.forEach(right => {
          const option = node('option', null, right.text);
          option.value = right.id;
          select.append(option);
        });
        select.addEventListener('change', () => {
          if (select.value) state.match[left.id] = select.value; else delete state.match[left.id];
          emit();
        });
        row.append(label, select);
        wrap.append(row);
        buttons.set(left.id, select);
      });
      return { el: wrap, get value() { return Object.entries(state.match).map(([l, r]) => l + '=' + r); }, disable() { buttons.forEach(b => { b.disabled = true; }); } };
    }

    const multi = q.type === 'multi_select';
    options.forEach(option => {
      const button = node('button', 'nm-option');
      button.type = 'button';
      button.dataset.option = option.id;
      button.setAttribute('role', multi ? 'checkbox' : 'radio');
      button.setAttribute('aria-checked', 'false');
      button.append(node('span', 'nm-option-mark'), node('span', 'nm-option-text', option.text));
      button.addEventListener('click', () => {
        if (button.disabled) return;
        if (multi) {
          if (state.multi.has(option.id)) state.multi.delete(option.id); else state.multi.add(option.id);
          const on = state.multi.has(option.id);
          button.classList.toggle('is-picked', on);
          button.setAttribute('aria-checked', String(on));
        } else {
          state.single = option.id;
          buttons.forEach((b, id) => {
            b.classList.toggle('is-picked', id === option.id);
            b.setAttribute('aria-checked', String(id === option.id));
          });
        }
        emit();
      });
      wrap.append(button);
      buttons.set(option.id, button);
    });
    return {
      el: wrap,
      get value() { return multi ? [...state.multi] : state.single; },
      disable() { buttons.forEach(b => { b.disabled = true; b.classList.add('is-locked'); }); }
    };
  }

  /* --------------------------------------------------------------- mount --- */

  function mount(host, options) {
    if (!host) throw new Error('NightmareGate.mount needs a host element');
    if (live) live.close();
    const o = Object.assign({
      appLabel: 'this app',
      mascot: 'blue',
      durations: [5, 10, 15, 30],
      customDuration: true,
      rng: Math.random,
      submit: () => ({ correct: false, expected: '', explanation: '' }),
      grant: () => {},
      deny: null,
      giveUp: () => {}
    }, options || {});
    const rng = typeof o.rng === 'function' ? o.rng : Math.random;
    const q = o.question;

    const root = node('div', 'nm-gate');
    const scrim = node('div', 'nm-scrim');
    const card = node('section', 'nm-card');
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'true');
    card.setAttribute('aria-label', 'NEETMARE question for ' + o.appLabel);

    const orbie = orbieStage(o.mascot);
    const bubble = node('p', 'nm-dialogue');
    bubble.setAttribute('aria-live', 'polite');
    const appTag = node('p', 'nm-app', o.appLabel);
    /* A formatted question (table, statement pair, list) is a block of markup,
       so it lives in a div announced as the card's heading instead of an h1. */
    const shape = q && window.QuestionFormat ? window.QuestionFormat.classify(q.question) : 'plain';
    const heading = shape === 'plain' ? node('h1', 'nm-question') : node('div', 'nm-question');
    if (shape !== 'plain') {
      heading.setAttribute('role', 'heading');
      heading.setAttribute('aria-level', '1');
    }
    if (!q) heading.textContent = 'No question available.';
    else if (shape !== 'plain') heading.innerHTML = window.QuestionFormat.html(q.question);
    else heading.textContent = q.question;
    const hint = node('p', 'nm-hint', q ? (C ? C.TYPE_HINTS[q.type] || '' : '') : '');
    const optionsHost = node('div', 'nm-body');
    const feedback = node('div', 'nm-feedback');
    feedback.setAttribute('aria-live', 'assertive');
    const actions = node('div', 'nm-actions');
    const submitButton = node('button', 'nm-primary', 'Answer');
    submitButton.type = 'button';
    const giveUpButton = node('button', 'nm-link', 'Give up');
    giveUpButton.type = 'button';
    actions.append(submitButton, giveUpButton);

    card.append(orbie.el, bubble, appTag, heading, hint, optionsHost, feedback, actions);
    root.append(scrim, card);
    host.append(root);
    /* Only an actual gate may block the app underneath. */
    host.classList.add('nm-live');

    let answer = q && q.type === 'multi_select' ? [] : '';
    let input = null;
    let busy = false;
    let closed = false;
    let timers = [];

    const later = (ms, fn) => { timers.push(setTimeout(fn, ms)); };
    const say = event => {
      const beat = C ? C.reaction(event, rng) : { line: '', expression: 'idle' };
      if (beat.line) bubble.textContent = beat.line;
      orbie.expression(beat.expression);
      return beat;
    };

    function close() {
      if (closed) return;
      closed = true;
      timers.forEach(clearTimeout);
      timers = [];
      orbie.destroy();
      root.classList.add('nm-leaving');
      setTimeout(() => {
        root.remove();
        if (!host.querySelector('.nm-gate')) host.classList.remove('nm-live');
        if (live === api) live = null;
      }, 240);
    }

    function finish(event, delayMs) {
      say(event);
      later(delayMs || 900, close);
    }

    function showFeedback(ok, result) {
      feedback.className = 'nm-feedback is-' + (ok ? 'correct' : 'wrong');
      feedback.textContent = '';
      feedback.append(node('strong', null, ok ? 'Correct' : 'Not quite'));
      if (!ok) {
        // Show the answer as words, not as an option id.
        feedback.append(node('p', 'nm-expected', 'Answer: ' + (result.expectedText || result.expected || 'see the explanation')));
      }
      if (result.explanation) feedback.append(node('p', 'nm-explanation', result.explanation));
    }

    /* A wrong answer leaves the card open until the reader is done. The same
       Close button is the only way out, besides Android's back gesture, which
       the native gate already treats as giving up. */
    function dismissAfterWrong() {
      if (closed) return;
      busy = true;
      if (typeof o.deny === 'function') {
        try { o.deny(); } catch (_) { close(); return; }
      }
      close();
    }

    function offerCloseButton() {
      if (feedback.querySelector('.nm-feedback-close')) return;
      const row = node('div', 'nm-feedback-close');
      const button = node('button', 'nm-primary', 'Close');
      button.type = 'button';
      button.setAttribute('aria-label', 'Close the question');
      button.addEventListener('click', dismissAfterWrong);
      row.append(button);
      feedback.append(row);
      try { button.focus({ preventScroll: true }); } catch (_) { button.focus(); }
    }

    function showDurations() {
      optionsHost.textContent = '';
      actions.classList.add('nm-hidden');
      const list = node('div', 'nm-durations');
      (Array.isArray(o.durations) ? o.durations : []).forEach(minutes => {
        const chip = node('button', 'nm-chip', minutes + ' min');
        chip.type = 'button';
        chip.dataset.minutes = String(minutes);
        chip.addEventListener('click', () => grant(minutes));
        list.append(chip);
      });
      if (o.customDuration) {
        const custom = node('div', 'nm-custom');
        const field = node('input', 'nm-number');
        field.type = 'number';
        field.min = '1';
        field.max = '240';
        field.placeholder = 'Minutes';
        field.setAttribute('aria-label', 'Minutes of access');
        const go = node('button', 'nm-primary', 'Unlock');
        go.type = 'button';
        go.addEventListener('click', () => {
          const minutes = Math.round(Number(field.value));
          if (Number.isFinite(minutes) && minutes > 0) grant(minutes);
        });
        custom.append(field, go);
        list.append(custom);
      }
      optionsHost.append(node('h2', 'nm-subtitle', 'How long do you need?'), list);
      say('access_duration_selection');
      const first = list.querySelector('.nm-chip');
      if (first) first.focus();
    }

    function grant(minutes) {
      if (busy) return;
      busy = true;
      say('access_granted');
      orbie.hop();
      card.classList.add('nm-granted');
      heading.textContent = 'Unlocked for ' + minutes + ' min';
      hint.textContent = o.appLabel + ' only.';
      feedback.className = 'nm-feedback';
      feedback.textContent = '';
      setTimeout(() => { try { o.grant(minutes); } catch (_) {} finish('gate_exit', 0); }, 620);
    }

    submitButton.addEventListener('click', () => {
      if (busy || !q) return;
      busy = true;
      const empty = answer == null || answer === '' || (Array.isArray(answer) && !answer.length);
      if (empty) {
        busy = false;
        feedback.className = 'nm-feedback is-wrong';
        feedback.textContent = 'Pick an answer first.';
        return;
      }
      if (input) input.disable();
      submitButton.disabled = true;
      giveUpButton.disabled = true;
      submitButton.textContent = 'Checking…';
      const paint = res => {
        const outcome = res || { correct: false };
        const ok = !!outcome.correct;
        showFeedback(ok, outcome);
        if (ok) {
          say('answer_correct');
          orbie.hop();
          later(700, () => { busy = false; showDurations(); });
        } else {
          say('answer_wrong');
          const cooldown = Number(outcome.cooldownMinutes);
          later(400, () => say('cooldown_started'));
          later(700, () => {
            if (cooldown > 0) heading.textContent = 'Try again in ' + cooldown + ' min';
            hint.textContent = o.appLabel + ' stays closed.';
            actions.classList.add('nm-hidden');
            /* Nothing closes on a timer: the explanation is the whole point of
               the gate, so the card waits for the reader. */
            offerCloseButton();
          });
        }
      };
      const failed = () => {
        busy = false;
        feedback.className = 'nm-feedback is-wrong';
        feedback.textContent = 'That did not go through. Nothing was unlocked.';
        submitButton.disabled = false;
        submitButton.textContent = 'Answer';
      };
      /* Native and in-phone marking both answer synchronously; a promise is still
         supported so a slow judge can never paint twice. */
      let result;
      try { result = o.submit(answer); } catch (err) { result = null; }
      if (result && typeof result.then === 'function') result.then(paint).catch(failed);
      else if (result) paint(result);
      else failed();
    });

    giveUpButton.addEventListener('click', () => {
      if (busy) return;
      busy = true;
      say('user_gave_up');
      try { o.giveUp(); } catch (_) {}
      finish('gate_exit', 700);
    });

    if (q) {
      input = answerInput(q, value => { answer = value; });
      optionsHost.append(input.el);
    } else {
      submitButton.disabled = true;
      giveUpButton.textContent = 'Close';
    }

    say('gate_enter');
    later(220, () => say('question_presented'));
    requestAnimationFrame(() => root.classList.add('nm-in'));

    const api = { close, expression: id => orbie.expression(id), el: root };
    live = api;
    return api;
  }

  window.NightmareGate = { mount, orbieStage };
})();
