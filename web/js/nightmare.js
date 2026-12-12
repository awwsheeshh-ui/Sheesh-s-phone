/* Nightmare — settings, question packs and the gate preview.
 *
 * Nightmare is its own access layer: it protects only the apps the user picks,
 * asks a question before each new access period and keeps REGAIN/Rumi untouched.
 * The rules live in nightmare-core.js; the gate is nightmare-gate.js; Android
 * enforcement (accessibility service + native gate) lives in
 * android/.../nightmare/. This file is the screen you configure it from.
 */
(() => {
  'use strict';
  const root = document.getElementById('nightmareView');
  if (!root) return;

  const standaloneAndroid = document.documentElement.dataset.standalone === 'neetmare';
  const C = window.NightmareCore;
  const tg = window.Telegram?.WebApp;
  const userId = Number(tg?.initDataUnsafe?.user?.id) || 0;
  const legacyKey = 'shytphone:' + (userId ? 'user:' + userId + ':' : 'guest:') + 'shytphone-nightmare-v1';
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const native = () => window.Capacitor?.Plugins?.Nightmare || null;

  const blank = () => ({
    settings: C ? C.normalizeSettings({}) : { enabled: false, protectedApps: [], durations: [5, 10, 15, 30], cooldownMinutes: 10 },
    packs: [],
    access: { grants: {}, cooldowns: {} },
    history: [], stats: { correct: 0, incorrect: 0, gaveUp: 0 }, retryQuestions: [], hasPasscode: false
  });

  let data = blank();
  let page = 'home';
  let modal = null;
  let appChoices = [];
  let status = { permission: false, native: false, mascot: standaloneAndroid ? 'grey' : 'blue', deviceAdmin: false };
  let busy = false;
  let query = '';

  const readLocal = () => {
    try {
      const raw = JSON.parse(localStorage.getItem(legacyKey) || '{}');
      return {
        settings: C.normalizeSettings(raw.settings),
        packs: Array.isArray(raw.packs) ? raw.packs : [],
        access: raw.access || { grants: {}, cooldowns: {} },
        history: Array.isArray(raw.history) ? raw.history : [], stats: raw.stats || { correct: 0, incorrect: 0, gaveUp: 0 }, retryQuestions: [], hasPasscode: false
      };
    } catch (_) { return blank(); }
  };
  const writeLocal = () => { try { localStorage.setItem(legacyKey, JSON.stringify(data)); } catch (_) {} };

  async function load() {
    const api = native();
    if (!api?.getStatus) { data = readLocal(); status.native = false; return; }
    try {
      const res = await api.getStatus();
      data = {
        settings: C.normalizeSettings(res?.settings),
        packs: Array.isArray(res?.packs) ? res.packs : [],
        access: res?.access || { grants: {}, cooldowns: {} },
        history: Array.isArray(res?.history) ? res.history : [], stats: res?.stats || { correct: 0, incorrect: 0, gaveUp: 0 }, retryQuestions: Array.isArray(res?.retryQuestions) ? res.retryQuestions : [], hasPasscode: !!res?.hasPasscode
      };
      status = { native: true, permission: !!res?.permission?.accessibility, mascot: standaloneAndroid ? 'grey' : (res?.mascot || 'blue'), deviceAdmin: !!res?.deviceAdmin, available: !!res?.available };
    } catch (_) {
      data = readLocal();
      status = { native: false, permission: false, mascot: standaloneAndroid ? 'grey' : 'blue', deviceAdmin: false };
    }
  }

  async function persist(passcode) {
    const api = native();
    if (api?.saveSettings) {
      try { await api.saveSettings(Object.assign({ settings: data.settings }, passcode ? { passcode } : {})); return true; } catch (_) { return false; }
    }
    writeLocal();
    return true;
  }

  function askPasscode(title, onValid) {
    if (!status.native || !data.hasPasscode) { onValid(''); return; }
    sheet(title || 'Passcode required', '<label class="nm-form">Passcode<input name="passcode" type="password" inputmode="numeric" autocomplete="current-password" maxlength="12"></label>', async el => {
      const value = el.querySelector('[name=passcode]').value.trim();
      try {
        const result = await native().verifyPasscode({ passcode: value });
        if (!result?.valid) { toast('Incorrect passcode.'); return; }
        el.remove(); onValid(value);
      } catch (_) { toast('Could not verify passcode.'); }
    }, 'Continue');
  }

  function head(title, sub, action) {
    return '<header class="nm-top"><button class="nm-back" data-back aria-label="Back">‹</button>' + (title === 'NEETMARE' ? '<img class="nm-brand-mark" src="/assets/neetmare-logo.png" alt="" width="48" height="48">' : '') + '<div><h1>' + esc(title) + '</h1><p class="nm-muted">' + esc(sub || '') + '</p></div>' + (action || '') + '</header>';
  }

  function sheet(title, html, onSave, label) {
    modal?.remove();
    modal = document.createElement('div');
    modal.className = 'nm-overlay';
    modal.innerHTML = '<section class="nm-sheet" role="dialog" aria-modal="true"><h2>' + esc(title) + '</h2>' + html +
      '<div class="nm-sheet-actions"><button type="button" class="nm-link" data-cancel>Cancel</button>' +
      (onSave ? '<button type="button" class="nm-primary" data-save>' + esc(label || 'Save') + '</button>' : '') + '</div></section>';
    root.append(modal);
    modal.addEventListener('click', e => { if (e.target === modal) modal.remove(); });
    modal.querySelector('[data-cancel]').onclick = () => modal.remove();
    if (onSave) modal.querySelector('[data-save]').onclick = () => onSave(modal);
    return modal;
  }

  const totalQuestions = () => (C ? C.activeQuestions(data.packs).length : 0);

  /* ------------------------------------------------------------------ home -- */

  function home() {
    page = 'home';
    const s = data.settings;
    const packs = data.packs.length;
    const protectedCount = s.protectedApps.length;
    const now = Date.now();
    const activeGrants = Object.keys(data.access.grants || {}).filter(k => Number(data.access.grants[k]) > now);

    root.innerHTML = head('NEETMARE', 'One question before a distracting app', '') +
      '<nav class="nm-rows" aria-label="NEETMARE status and settings">' +
        '<section class="nm-row nm-status-row"><span class="nm-row-copy"><strong>NEETMARE master switch · ' + (s.enabled ? 'On' : 'Off') + '</strong><small>' + (s.enabled
          ? (protectedCount ? protectedCount + ' distracting app' + (protectedCount === 1 ? '' : 's') + ' selected' : 'Choose apps that distract you')
          : 'Off — no apps will be gated') + '</small></span>' +
        '<button type="button" class="nm-switch ' + (s.enabled ? 'is-on' : '') + '" role="switch" aria-checked="' + (s.enabled ? 'true' : 'false') + '" data-toggle-enable aria-label="' + (s.enabled ? 'Turn NEETMARE off' : 'Turn NEETMARE on') + '"><span></span></button></section>' +
        '<section class="nm-row nm-status-row"><span class="nm-row-copy"><strong>' + (status.native ? (status.permission ? 'Android app access · Granted' : 'Android app access · Needed') : 'Android app access · Android app required') + '</strong><small>' + (status.native
          ? (status.permission ? 'NEETMARE can detect selected apps.' : (standaloneAndroid ? 'Enable NEETMARE in Accessibility settings.' : 'Enable Sheesh’s Phone — NEETMARE in Accessibility settings.'))
          : 'Accessibility enforcement works in the Android app.') + '</small></span>' +
        (status.native && !status.permission ? '<button type="button" class="nm-action" data-grant-permission>Enable</button>' : '') +
        '</section>' +
        (standaloneAndroid
          ? '<section class="nm-row nm-status-row"><span class="nm-row-copy"><strong>Anti-delete · ' + (status.deviceAdmin ? 'On' : 'Off') + '</strong><small>' + (status.deviceAdmin ? 'Android requires Device admin to be deactivated before uninstalling NEETMARE.' : 'Optional protection against uninstalling this Android app.') + '</small></span><button type="button" class="nm-action" data-antidelete>' + (status.deviceAdmin ? 'Turn off' : 'Enable') + '</button></section>'
          : '') +
        row('Distracting apps', protectedCount ? protectedCount + ' selected' : 'Choose apps', 'apps') +
        row('Question packs', totalQuestions() ? totalQuestions() + ' questions · ' + packs + ' pack' + (packs === 1 ? '' : 's') : 'No questions yet', 'packs') +
        row('Access rules', s.durations.join('/') + ' min · ' + s.cooldownMinutes + ' min cooldown', 'rules') +
        row('Stats & retry', Number(data.stats.correct || 0) + ' correct · ' + Number(data.stats.incorrect || 0) + ' incorrect today', 'stats') +
        row('Passcode', data.hasPasscode ? 'Required for safety changes' : 'Not set · add one to protect settings', 'passcode') +
        row('Access history', data.history.length ? data.history.length + ' entries' : 'Nothing yet', 'history') +
      '</nav>' +
      (activeGrants.length ? '<p class="nm-muted nm-foot">Unlocked right now: ' + activeGrants.map(pkg => esc(labelFor(pkg)) + ' until ' + esc(C.fmtTime(data.access.grants[pkg]))).join(' · ') + '</p>' : '') +
      '<button type="button" class="nm-danger-link" data-disable>Turn NEETMARE off everywhere</button>';

    root.querySelector('[data-back]').onclick = () => { if (window.Shytphone?.showHome) window.Shytphone.showHome(); else root.classList.add('hidden'); };
    root.querySelector('[data-toggle-enable]').onclick = async () => {
      const next = !data.settings.enabled;
      const apply = async passcode => {
        data.settings.enabled = next; render();
        if (!(await persist(passcode))) { data.settings.enabled = !next; render(); toast('NEETMARE could not save that setting.'); return; }
        if (next && status.native && !status.permission) toast('NEETMARE is on, but Android still needs app-access permission.');
      };
      if (!next) askPasscode('Turn NEETMARE off', apply); else apply('');
    };
    root.querySelector('[data-grant-permission]')?.addEventListener('click', async () => {
      try { await native().openAccessibilitySettings(); } catch (_) { toast('Open Settings → Accessibility → NEETMARE.'); }
    });
    root.querySelector('[data-antidelete]')?.addEventListener('click', () => {
      const api = native();
      if (!api) { toast('Anti-delete protection is available in the Android app.'); return; }
      if (!status.deviceAdmin) {
        sheet('Enable anti-delete?', '<p class="nm-muted">Android Device admin prevents NEETMARE from being uninstalled while this protection is active. It grants no other device-control policies. You can deactivate it later in Android Settings.</p>', async el => {
          try {
            await api.requestDeviceAdmin();
            el.remove();
            toast('Confirm Device admin in Android. Protection turns on after you approve it.');
            setTimeout(() => window.NightmareApp?.refresh?.(), 700);
          } catch (_) { toast('Android did not enable Device admin.'); }
        }, 'Continue');
      } else {
        askPasscode('Turn off anti-delete?', passcode => sheet('Turn off anti-delete?', '<p class="nm-muted">Android will allow NEETMARE to be uninstalled again. Your question packs and settings are not removed.</p>', async el => {
          try {
            await api.removeDeviceAdmin({ passcode });
            el.remove();
            await load();
            render();
            toast('Uninstall protection is off.');
          } catch (_) { toast('Could not turn off Device admin.'); }
        }, 'Turn off'));
      }
    });
    root.querySelectorAll('[data-goto]').forEach(btn => { btn.onclick = () => { page = btn.dataset.goto; render(); }; });
    root.querySelector('[data-disable]').onclick = () => {
      sheet('Turn NEETMARE off?', '<p class="nm-muted">Every selected distracting app becomes open again and every current unlock ends immediately. Your packs and settings are kept.</p>', async () => {
        askPasscode('Turn NEETMARE off everywhere', async passcode => {
          data.settings.enabled = false; data.settings.protectedApps = []; data.access = { grants: {}, cooldowns: {} };
          await persist(passcode);
          try { await native()?.revokeAll?.({ passcode }); } catch (_) {}
          modal?.remove(); render(); toast('NEETMARE is off.');
        });
      }, 'Turn off');
    };
  }

  const row = (title, sub, goto) =>
    '<button type="button" class="nm-row" data-goto="' + goto + '"><span class="nm-row-copy"><strong>' + esc(title) + '</strong><small>' + esc(sub) + '</small></span><span class="nm-chev">›</span></button>';

  function labelFor(pkg) {
    const hit = appChoices.find(a => a.packageName === pkg);
    return hit ? hit.label : String(pkg || '').split('.').pop();
  }

  /* ------------------------------------------------------- protected apps --- */

  async function appsPage() {
    page = 'apps';
    if (!appChoices.length) {
      const api = native();
      if (api?.listInstalledApps) {
        try { appChoices = (await api.listInstalledApps())?.apps || []; } catch (_) { appChoices = []; }
      }
    }
    const s = data.settings;
    const protectedSet = new Set(s.protectedApps);
    const rows = appChoices
      .filter(a => !query || (a.label || '').toLowerCase().includes(query) || (a.packageName || '').toLowerCase().includes(query))
      .sort((a, b) => Number(protectedSet.has(b.packageName)) - Number(protectedSet.has(a.packageName)) || String(a.label).localeCompare(String(b.label)));

    root.innerHTML = head('Distracting apps', s.protectedApps.length + ' selected · selected apps get questions', '') +
      '<p class="nm-note">Turn on only the apps that distract you. Selected apps get NEETMARE questions; switched-off apps are left untouched.</p>' +
      (status.native ? '' : '<p class="nm-note">The installed app list is available on Android. In preview mode the list can only be reviewed.</p>') +
      '<label class="nm-search"><input type="search" placeholder="Search apps" value="' + esc(query) + '" data-search aria-label="Search apps"></label>' +
      (rows.length ? '<div class="nm-list">' + rows.map(a =>
        '<div class="nm-app-row"><span class="nm-app-copy"><strong>' + esc(a.label || a.packageName) + '</strong><small>' + esc(a.packageName) + '</small><small class="nm-app-state">' + (protectedSet.has(a.packageName) ? 'Questions on · selected' : 'Questions off · untouched') + '</small></span>' +
        '<button type="button" class="nm-switch ' + (protectedSet.has(a.packageName) ? 'is-on' : '') + '" role="switch" aria-checked="' + (protectedSet.has(a.packageName) ? 'true' : 'false') + '" aria-label="' + (protectedSet.has(a.packageName) ? 'Stop treating ' : 'Mark ') + esc(a.label || a.packageName) + ' as distracting" data-app="' + esc(a.packageName) + '"><span></span></button></div>').join('') + '</div>'
        : '<p class="nm-empty">No apps to show yet.</p>') +
      '<p class="nm-muted nm-foot">Rumi, REGAIN, Notes, Journal, Syllabus Tracker and other study tools stay open unless you add them yourself.</p>';

    root.querySelector('[data-back]').onclick = () => { page = 'home'; render(); };
    const search = root.querySelector('[data-search]');
    if (search) search.oninput = () => { query = search.value; const at = search.selectionStart; render().then(() => { const again = root.querySelector('[data-search]'); if (again) { again.focus(); again.setSelectionRange(at, at); } }); };
    root.querySelectorAll('[data-app]').forEach(btn => {
      btn.onclick = async () => {
        const pkg = btn.dataset.app;
        const set = new Set(data.settings.protectedApps);
        const apply = async passcode => {
          if (set.has(pkg)) set.delete(pkg); else set.add(pkg);
          data.settings.protectedApps = [...set];
          const selected = set.has(pkg);
          btn.classList.toggle('is-on', selected);
          btn.setAttribute('aria-checked', String(selected));
          btn.setAttribute('aria-label', (selected ? 'Stop treating ' : 'Mark ') + (appChoices.find(a => a.packageName === pkg)?.label || pkg) + ' as distracting');
          const state = btn.closest('.nm-app-row')?.querySelector('.nm-app-state');
          if (state) state.textContent = selected ? 'Questions on · selected' : 'Questions off · untouched';
          if (!(await persist(passcode))) toast('Could not save the distracting-app selection. Try again.');
        };
        if (set.has(pkg)) askPasscode('Remove distracting app', apply); else apply('');
      };
    });
  }

  /* ----------------------------------------------------------------- rules -- */

  function rulesPage() {
    page = 'rules';
    const s = data.settings;
    root.innerHTML = head('Access rules', 'How long and how often', '') +
      '<section class="nm-card nm-stack"><strong>Access lengths</strong><p class="nm-muted">Offered after a correct answer. One app, one length.</p>' +
        '<div class="nm-chips">' + s.durations.map(m => '<span class="nm-chip is-static">' + m + ' min</span>').join('') + '</div>' +
        '<form class="nm-inline" data-durations><input type="text" name="durations" value="' + esc(s.durations.join(', ')) + '" aria-label="Access lengths in minutes" placeholder="5, 10, 15, 30"><button type="submit" class="nm-action">Save</button></form>' +
      '</section>' +
      '<section class="nm-card nm-stack"><strong>Wrong-answer cooldown</strong><p class="nm-muted">After a wrong answer that app stays closed for this long.</p>' +
        '<form class="nm-inline" data-cooldown><input type="number" min="1" max="180" name="cooldown" value="' + esc(s.cooldownMinutes) + '" aria-label="Cooldown minutes"><button type="submit" class="nm-action">Save</button></form>' +
      '</section>' +
      (standaloneAndroid
        ? '<section class="nm-card nm-stack"><strong>GREY</strong><p class="nm-muted">GREY is the fixed question companion in this standalone Android app. Companion switching is only part of Sheesh’s Lyf system app.</p></section>'
        : '<section class="nm-card nm-stack"><strong>Orbie</strong><p class="nm-muted">Rumi’s character appears with the question, reacts to your answer and leaves again. Her normal visibility is never changed.</p></section>') +
      '<button type="button" class="nm-action nm-wide" data-preview>Preview the gate</button>';

    root.querySelector('[data-back]').onclick = () => { page = 'home'; render(); };
    root.querySelector('[data-durations]').onsubmit = async e => {
      e.preventDefault();
      const list = e.target.querySelector('[name=durations]').value.split(/[,\s]+/).map(Number).filter(n => n > 0 && n <= 240);
      if (!list.length) { toast('Give at least one length in minutes.'); return; }
      data.settings.durations = C.normalizeSettings({ durations: list }).durations;
      await persist(); render(); toast('Access lengths saved.');
    };
    root.querySelector('[data-cooldown]').onsubmit = async e => {
      e.preventDefault();
      const minutes = Number(e.target.querySelector('[name=cooldown]').value);
      if (!(minutes >= 1 && minutes <= 180)) { toast('Cooldown must be 1-180 minutes.'); return; }
      data.settings.cooldownMinutes = Math.round(minutes);
      await persist(); render(); toast('Cooldown saved.');
    };
    root.querySelector('[data-preview]').onclick = () => previewGate();
  }

  /* ----------------------------------------------------------------- packs -- */

  function packsPage() {
    page = 'packs';
    root.innerHTML = head('Question packs', 'Data only — no APK update needed', '') +
      (data.packs.length ? '<div class="nm-list">' + data.packs.map(p =>
        '<div class="nm-pack"><div class="nm-pack-head"><strong>' + esc(p.pack_name || p.pack_id) + '</strong><span class="nm-badge">v' + esc(p.version) + '</span></div>' +
        '<small class="nm-muted">' + (p.questions || []).length + ' questions · ' + (p.source === 'shytstore' ? 'Shytstore' : 'Imported by you') + '</small>' +
        '<div class="nm-pack-actions"><button type="button" class="nm-switch ' + (p.enabled !== false ? 'is-on' : '') + '" role="switch" aria-checked="' + (p.enabled !== false ? 'true' : 'false') + '" data-pack-toggle="' + esc(p.pack_id) + '"><span></span></button>' +
        '<button type="button" class="nm-link" data-pack-remove="' + esc(p.pack_id) + '">Remove</button></div></div>').join('') + '</div>'
        : '<section class="nm-card nm-empty-pack"><strong>No questions yet</strong><p class="nm-muted">NEETMARE never invents questions. Import a pack or install one from Shytstore; until then the gate stays closed.</p></section>') +
      '<div class="nm-actions-row"><button type="button" class="nm-primary" data-import>Import pack</button>' +
        '<button type="button" class="nm-action" data-check ' + (status.native ? '' : 'disabled') + '>Check Shytstore</button></div>' +
      '<p class="nm-muted nm-foot">Packs are JSON. A rejected pack changes nothing; a new version of a downloaded pack replaces only the old copy. Your own imported packs are never overwritten.</p>' +
      '<button type="button" class="nm-link" data-authoring>How packs are written</button>';

    root.querySelector('[data-back]').onclick = () => { page = 'home'; render(); };
    root.querySelectorAll('[data-pack-toggle]').forEach(btn => {
      btn.onclick = async () => {
        const id = btn.dataset.packToggle;
        const next = !(data.packs.find(p => p.pack_id === id)?.enabled !== false);
        data.packs = C.setPackEnabled(data.packs, id, next);
        btn.classList.toggle('is-on', next);
        btn.setAttribute('aria-checked', String(next));
        const api = native();
        if (api?.setPackEnabled) { try { await api.setPackEnabled({ packId: id, enabled: next }); } catch (_) {} }
        else writeLocal();
      };
    });
    root.querySelectorAll('[data-pack-remove]').forEach(btn => {
      btn.onclick = () => {
        const id = btn.dataset.packRemove;
        const pack = data.packs.find(p => p.pack_id === id);
        sheet('Remove ' + (pack?.pack_name || 'pack') + '?', '<p class="nm-muted">The questions leave this phone. Your access history stays.</p>', async () => {
          data.packs = C.removePack(data.packs, id);
          const api = native();
          if (api?.removePack) { try { await api.removePack({ packId: id }); } catch (_) {} } else writeLocal();
          modal.remove(); render();
        }, 'Remove');
      };
    });
    root.querySelector('[data-import]').onclick = importSheet;
    root.querySelector('[data-check]').onclick = checkUpdates;
    root.querySelector('[data-authoring]').onclick = () => {
      sheet('Writing a question pack', '<p class="nm-muted">A pack is one JSON object: <code>schema_version</code>, <code>pack_id</code>, <code>pack_name</code>, <code>version</code>, <code>minimum_engine_version</code> and a <code>questions</code> array. Every question needs an id, a type, text, an explanation and valid <code>correct_answers</code>.</p><p class="nm-muted">Supported types: ' + esc(C.TYPES.join(', ')) + '. Packs carry data only — never code.</p><p class="nm-muted">Full guide: docs/NIGHTMARE_QUESTION_AUTHORING.md</p>');
    };
  }

  function importSheet() {
    const m = sheet('Import a question pack',
      '<form class="nm-form"><label>Paste the pack JSON<textarea name="json" rows="8" placeholder=\'{ "schema_version": 1, … }\'></textarea></label>' +
      '<button type="button" class="nm-action" data-file>Choose a file</button><div class="nm-validation" data-result></div></form>',
      async el => {
        const text = el.querySelector('[name=json]').value.trim();
        const result = el.querySelector('[data-result]');
        if (!text) {
          result.className = 'nm-validation is-bad';
          result.innerHTML = '<strong>No pack selected</strong><p>Choose a JSON file or paste the pack JSON first.</p>';
          return;
        }
        await installPack(text, result);
      }, 'Import');
    const form = m.querySelector('.nm-form');
    const fileButton = m.querySelector('[data-file]');
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json,text/plain';
    input.className = 'nm-file-input';
    input.setAttribute('aria-label', 'Choose a JSON question pack');
    form.append(input);
    fileButton.onclick = () => input.click();
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const area = modal?.querySelector('[name=json]');
        const result = modal?.querySelector('[data-result]');
        if (area) area.value = String(reader.result || '');
        if (result) {
          result.className = 'nm-validation is-ok';
          result.textContent = 'Loaded ' + file.name + '. Tap Import to validate and install it.';
        }
      };
      reader.onerror = () => {
        const result = modal?.querySelector('[data-result]');
        if (result) {
          result.className = 'nm-validation is-bad';
          result.textContent = 'Could not read that file. Try another JSON file or paste its contents.';
        }
      };
      reader.readAsText(file);
    };
  }

  async function installPack(text, resultBox) {
    const show = (ok, html) => {
      if (!resultBox) return;
      resultBox.className = 'nm-validation ' + (ok ? 'is-ok' : 'is-bad');
      resultBox.innerHTML = html;
    };
    const api = native();
    if (api?.importPack) {
      try {
        const res = await api.importPack({ json: text });
        if (res?.ok) {
          await load();
          modal?.remove();
          render();
          toast('Installed ' + (res.pack?.pack_name || 'pack') + ' (v' + res.pack?.version + ').');
        } else {
          show(false, '<strong>Not installed</strong><ul>' + (res?.errors || ['Invalid pack.']).slice(0, 6).map(e => '<li>' + esc(e) + '</li>').join('') + '</ul>');
        }
        return res;
      } catch (err) {
        show(false, '<strong>Not installed</strong><p>' + esc(err?.message || 'The pack could not be read.') + '</p>');
        return null;
      }
    }
    let parsed;
    try { parsed = JSON.parse(text); } catch (_) { show(false, '<strong>Not installed</strong><p>That is not valid JSON.</p>'); return null; }
    const checked = C.validatePack(parsed);
    if (!checked.ok) {
      show(false, '<strong>Not installed</strong><ul>' + checked.errors.slice(0, 6).map(e => '<li>' + esc(e) + '</li>').join('') + '</ul>');
      return null;
    }
    const merged = C.mergePack(data.packs, checked.pack, { source: 'manual', now: new Date().toISOString() });
    if (!merged.ok) { show(false, '<strong>Not installed</strong><p>That pack is already installed at the same or a newer version.</p>'); return null; }
    data.packs = merged.library;
    writeLocal();
    await load();
    modal?.remove();
    render();
    toast('Installed ' + checked.pack.pack_name + ' (v' + checked.pack.version + ').');
    return { ok: true, pack: checked.pack };
  }

  async function checkUpdates() {
    const api = native();
    if (!api?.checkPackUpdates) { toast('Shytstore updates need the Android app.'); return; }
    if (busy) return;
    busy = true;
    toast('Checking Shytstore…');
    try {
      const res = await api.checkPackUpdates();
      await load();
      render();
      const result = res?.result || res;
      const installed = (result?.installed || []).length;
      const skipped = (result?.skipped || []).length;
      const failed = result?.errors || [];
      if (failed.length) toast('Check finished with a problem: ' + failed[0]);
      else if (installed) toast('Installed ' + installed + ' pack update' + (installed === 1 ? '' : 's') + '.');
      else if (skipped) toast('Already up to date.');
      else toast('No packs published yet.');
    } catch (err) {
      toast(err?.message || 'Could not reach Shytstore.');
    } finally { busy = false; }
  }

  /* --------------------------------------------------------------- history -- */

  function historyPage() {
    page = 'history';
    const rows = (data.history || []).slice().reverse();
    root.innerHTML = head('Access history', rows.length ? rows.length + ' entries · kept on this phone' : 'Nothing yet', '') +
      (rows.length ? '<div class="nm-list">' + rows.slice(0, 80).map(h =>
        '<div class="nm-history-row"><span class="nm-dot ' + (h.result === 'granted' ? 'is-ok' : h.result === 'wrong' ? 'is-bad' : '') + '"></span>' +
        '<span class="nm-history-copy"><strong>' + esc(h.label || h.pkg) + '</strong><small>' + esc((h.result || '').replace(/-/g, ' ')) +
        (h.minutes ? ' · ' + h.minutes + ' min' : '') + '</small></span>' +
        '<time>' + esc(C.fmtTime(h.at)) + '</time></div>').join('') + '</div>'
        : '<p class="nm-empty">Every gate, unlock and cooldown shows up here.</p>');

    root.querySelector('[data-back]').onclick = () => { page = 'home'; render(); };
  }

  function statsPage() {
    page = 'stats';
    const st = data.stats || {}, retry = data.retryQuestions || [];
    root.innerHTML = head('Stats & retry', 'Your NEETMARE practice today', '') +
      '<section class="nm-card nm-stack"><strong>Today</strong><div class="nm-chips"><span class="nm-chip is-static">Solved ' + (Number(st.correct || 0) + Number(st.incorrect || 0) + Number(st.gaveUp || 0)) + '</span><span class="nm-chip is-static">Correct ' + Number(st.correct || 0) + '</span><span class="nm-chip is-static">Incorrect ' + Number(st.incorrect || 0) + '</span><span class="nm-chip is-static">Gave up ' + Number(st.gaveUp || 0) + '</span></div></section><h2 class="nm-subtitle">Try again</h2>' +
      (retry.length ? '<div class="nm-list">' + retry.map(q => '<div class="nm-pack"><strong>' + esc(q.question) + '</strong><small class="nm-muted">Correct: ' + Number(q.stats?.correct || 0) + ' · Incorrect: ' + Number(q.stats?.incorrect || 0) + ' · Last: ' + esc(q.stats?.lastOutcome || '') + '</small><button type="button" class="nm-action" data-retry="' + esc(q.id) + '">Attempt now</button></div>').join('') + '</div>' : '<p class="nm-empty">No incorrect or gave-up questions to retry yet.</p>');
    root.querySelector('[data-back]').onclick = () => { page = 'home'; render(); };
    root.querySelectorAll('[data-retry]').forEach(btn => btn.onclick = () => retryQuestion(retry.find(q => q.id === btn.dataset.retry)));
  }

  function retryQuestion(question) {
    if (!question) return;
    const host = document.createElement('div'); host.id = 'nightmareGateHost'; document.body.append(host);
    window.NightmareGate.mount(host, { appLabel: 'NEETMARE retry', mascot: status.mascot, question, questionStats: question.stats || {}, durations: [1], customDuration: false,
      submit: answer => { const result = C.evaluate(question, answer); native()?.recordQuestionAttempt?.({ questionId: question.id, outcome: result.correct ? 'correct' : 'incorrect' }); return result; },
      grant: () => {}, giveUp: () => { native()?.recordQuestionAttempt?.({ questionId: question.id, outcome: 'gave-up' }); } });
  }

  function passcodePage() {
    page = 'passcode';
    root.innerHTML = head('Passcode', data.hasPasscode ? 'Safety controls are protected' : 'Protect safety controls', '') + '<section class="nm-card nm-stack"><strong>' + (data.hasPasscode ? 'Passcode is enabled' : 'No passcode set') + '</strong><p class="nm-muted">Without it, distracting apps cannot be removed and NEETMARE cannot be turned off from this screen.</p><button type="button" class="nm-action" data-passcode>' + (data.hasPasscode ? 'Change passcode' : 'Set passcode') + '</button>' + (data.hasPasscode ? '<button type="button" class="nm-link" data-clear-passcode>Remove passcode</button>' : '') + '</section>';
    root.querySelector('[data-back]').onclick = () => { page = 'home'; render(); };
    root.querySelector('[data-passcode]').onclick = () => { const html = (data.hasPasscode ? '<label class="nm-form">Current passcode<input name="current" type="password" inputmode="numeric" maxlength="12"></label>' : '') + '<label class="nm-form">New passcode<input name="next" type="password" inputmode="numeric" maxlength="12"></label><p class="nm-muted">Use 4–12 digits. It is stored only as a salted hash.</p>'; sheet('Set passcode', html, async el => { try { await native().setPasscode({ passcode: el.querySelector('[name=next]').value.trim(), ...(data.hasPasscode ? { currentPasscode: el.querySelector('[name=current]').value.trim() } : {}) }); await load(); modal.remove(); render(); toast('Passcode saved.'); } catch (e) { toast(e?.message || 'Could not save passcode.'); } }, 'Save'); };
    root.querySelector('[data-clear-passcode]')?.addEventListener('click', () => askPasscode('Remove passcode', async passcode => { try { await native().clearPasscode({ passcode }); await load(); render(); toast('Passcode removed.'); } catch (_) { toast('Could not remove passcode.'); } }));
  }

  /* --------------------------------------------------------------- preview -- */

  function previewGate() {
    const pack = data.packs.find(p => p.enabled !== false && (p.questions || []).length);
    const question = pack ? C.selectQuestion(C.activeQuestions([pack]), { recent: [] }) : null;
    if (!question) {
      sheet('Nothing to preview', '<p class="nm-muted">There are no questions installed, so NEETMARE would keep the app closed and explain that a pack is needed. Import a pack first, then preview again.</p>');
      return;
    }
    const host = document.createElement('div');
    host.id = 'nightmareGateHost';
    document.body.append(host);
    window.NightmareGate.mount(host, {
      appLabel: 'Instagram',
      mascot: status.mascot,
      question,
      durations: data.settings.durations,
      customDuration: data.settings.customDuration,
      submit: answer => {
        const result = C.evaluate(question, answer);
        return Object.assign(result, { cooldownMinutes: data.settings.cooldownMinutes });
      },
      grant: () => {},
      giveUp: () => {}
    });
  }

  /* ------------------------------------------------------------------ misc -- */

  function toast(message) {
    let el = document.getElementById('nightmareToast');
    if (!el) { el = document.createElement('div'); el.id = 'nightmareToast'; el.className = 'nm-toast'; document.body.append(el); }
    el.textContent = message;
    el.classList.add('is-on');
    clearTimeout(el._timer);
    el._timer = setTimeout(() => el.classList.remove('is-on'), 2600);
  }

  function render() {
    if (page === 'apps') return appsPage();
    if (page === 'rules') return rulesPage();
    if (page === 'packs') return packsPage();
    if (page === 'history') return historyPage();
    if (page === 'stats') return statsPage();
    if (page === 'passcode') return passcodePage();
    return home();
  }

  async function open() {
    root.classList.remove('hidden');
    page = 'home';
    render();
    await load();
    render();
    if (standaloneAndroid && status.native && !status.permission && !window.__neetmarePermissionPrompted) {
      window.__neetmarePermissionPrompted = true;
      sheet('Enable NEETMARE app access?', '<p class="nm-muted">NEETMARE needs Android Accessibility access to notice when a selected distracting app opens and place the question gate in front of it. It does not read app content.</p>', async el => { try { await native().openAccessibilitySettings(); el.remove(); } catch (_) { toast('Open Settings → Accessibility → NEETMARE.'); } }, 'Open Settings');
    }
  }

  window.NightmareApp = {
    open,
    close() { root.classList.add('hidden'); },
    refresh: async () => { await load(); render(); },
    previewGate,
    get state() { return data; }
  };
  if (standaloneAndroid) {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') window.NightmareApp.refresh();
    });
  }
  render();
})();
