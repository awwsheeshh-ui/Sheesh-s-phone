(() => {
  'use strict';
  const tg = window.Telegram?.WebApp;
  const $ = id => document.getElementById(id);
  let overlay = null, frame = null, manager = null, pollTimer = null, lastOwnerWorkspace = null, secretUnlockResolve = null;
  const unwrap = (error, response) => {
    if (error) throw error;
    let value = response?.result ?? response;
    for (let i = 0; i < 6 && value && typeof value === 'object'; i++) {
      const next = value.data ?? value.result ?? value.response ?? value.body ?? value.payload;
      if (next === undefined || next === value) break;
      value = next;
    }
    if (value?.error) {
      const failure = new Error(value.error.message || value.error.description || 'Access request failed.');
      failure.code = value.error.parameters?.code || value.error.code || null;
      throw failure;
    }
    return value;
  };
  function call(input) {
    return new Promise((resolve, reject) => {
      if (!tg?.Serverless?.call) return reject(new Error('Open Shytphone inside Telegram.'));
      tg.Serverless.call('access', input, (error, response) => {
        try { resolve(unwrap(error, response)); } catch (e) { reject(e); }
      });
    });
  }
  function showGate(message, denied = false) {
    if (overlay && !frame && overlay.dataset.gateState === (denied ? 'denied' : 'notice')) return;
    if (overlay) overlay.remove();
    overlay = document.createElement('div');
    overlay.id = 'shytphoneAccessGate';
    overlay.dataset.gateState = denied ? 'denied' : 'notice';
    overlay.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#050806;color:#d3e6c6;display:flex;align-items:center;justify-content:center;font:600 15px system-ui;text-align:center;padding:28px';
    overlay.textContent = message;
    document.body.appendChild(overlay);
    frame = null;
    if (denied) {
      const small = document.createElement('p');
      small.textContent = 'This account does not currently have access.';
      small.style.cssText = 'position:absolute;top:calc(50% + 24px);font:400 13px system-ui;opacity:.65';
      overlay.appendChild(small);
    }
  }
  function showLock() {
    if (overlay) overlay.remove();
    overlay = document.createElement('div');
    overlay.id = 'shytphoneAccessGate';
    overlay.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#050806';
    frame = document.createElement('iframe');
    frame.title = 'Omnitrix lock screen';
    frame.src = '/omnitrix-lockscreen.html';
    frame.allow = 'autoplay';
    frame.style.cssText = 'border:0;width:100%;height:100%;display:block;background:#050806';
    overlay.appendChild(frame);
    document.body.appendChild(overlay);
  }
  function closeGate() {
    overlay?.remove(); overlay = null; frame = null;
  }
  window.addEventListener('message', async event => {
    if (event.origin !== location.origin || !frame || event.source !== frame.contentWindow) return;
    const data = event.data || {};
    if (data.type === 'omnitrix:verify') {
      const reply = payload => frame?.contentWindow?.postMessage({ type: 'omnitrix:verify-result', requestId: data.requestId, ...payload }, location.origin);
      try {
        const result = await call({ action: 'verify', pin: String(data.pin || '') });
        const retryAfter = Number(result.retryAfter || 0);
        if (result.ok) reply({ ok: true });
        else reply({ ok: false, retryAfter, code: retryAfter > 0 ? 'PIN_LOCKED' : 'PIN_WRONG' });
      } catch (error) {
        // Surface the endpoint's reason (code stays stable; message is for logs).
        reply({ ok: false, code: error.code || 'PIN_VERIFY_FAILED', message: String(error.message || '') });
      }
    } else if (data.type === 'omnitrix:haptic') {
      // The lock screen runs in an iframe; the app shell plays its vibrations.
      const pat = Array.isArray(data.pattern) ? data.pattern.slice(0, 12).map(n => Math.max(0, Math.min(400, Number(n) || 0))) : [];
      if (pat.length) {
        const H = window.Capacitor?.Plugins?.Haptics;
        try {
          if (H?.vibrate) { let t = 0; pat.forEach((ms, i) => { if (i % 2 === 0 && ms) setTimeout(() => H.vibrate({ duration: ms }), t); t += ms; }); }
          else navigator.vibrate?.(pat);
        } catch (_) {}
      }
    } else if (data.type === 'omnitrix:unlocked') {
      document.body.classList.add('access-ready');
      const resolveSecretUnlock=secretUnlockResolve;secretUnlockResolve=null;
      closeGate();
      if(resolveSecretUnlock)resolveSecretUnlock();
    }
  });
  async function unlockForSecretNotes(){
    const status=await call({action:'status'});
    if(!status?.configured)throw new Error('First set your 4-digit Omnitrix code in Settings → Omnitrix PIN & Lock, then long-press the Notes title again.');
    if(secretUnlockResolve)throw new Error('Omnitrix is already waiting for an unlock.');
    return new Promise((resolve,reject)=>{
      secretUnlockResolve=resolve;
      try{showLock()}catch(error){secretUnlockResolve=null;reject(error)}
    });
  }
  window.ShytphoneOmnitrix=Object.freeze({unlock:unlockForSecretNotes,status:()=>call({action:'status'})});

  function addOwnerWorkspaceCard() {
    const screen = document.querySelector('#settingsView .settings-screen');
    if (!screen || $('ownerWorkspaceCard')) return;
    const card = document.createElement('section');
    card.id = 'ownerWorkspaceCard'; card.className = 'settings-card';
    card.style.cssText = 'display:flex;align-items:center;gap:12px;margin-top:18px;padding:16px;border-radius:16px';
    card.innerHTML = '<span class="settings-icon">⌘</span><div style="flex:1;min-width:0"><strong>Login as aww sheesh</strong><small style="display:block;opacity:.65">Open the owner’s personal Journal, Notes, Goals and more</small></div><button type="button" id="ownerWorkspaceLogin" class="settings-toggle" style="width:auto;padding:0 12px;border-radius:12px">Login</button>';
    screen.appendChild(card);
    $('ownerWorkspaceLogin').addEventListener('click', async () => {
      const pin = prompt('Enter the owner-set Omnitrix code to request owner workspace access:');
      if (pin === null) return;
      if (!/^\\d{4}$/.test(pin)) { alert('Enter exactly four digits.'); return; }
      const button = $('ownerWorkspaceLogin'); button.disabled = true; button.textContent = '…';
      try {
        const result = await call({ action: 'loginAsOwner', pin });
        if (!result?.ok) { alert('Owner workspace login failed. The owner has been notified.'); return; }
        alert('Owner workspace opened. The owner has been notified.');
        location.reload();
      } catch (error) { alert(error.message || 'Could not open owner workspace.'); }
      finally { button.disabled = false; button.textContent = 'Login'; }
    });
  }
  function addOwnerTile() {
    const grid = $('homeGrid');
    if (!grid || $('accessManagerTile')) return;
    const tile = document.createElement('button');
    tile.type = 'button'; tile.id = 'accessManagerTile'; tile.className = 'app-icon';
    tile.innerHTML = '<span class="app-art" style="background:linear-gradient(145deg,#15231a,#477b20);color:#d6ff8b;font-size:27px">⌘</span><b>Access Manager</b>';
    tile.addEventListener('click', openManager);
    grid.appendChild(tile);
  }
  function ensureManager() {
    if (manager) return manager;
    const style = document.createElement('style');
    style.textContent = '#accessManagerView{position:fixed;inset:0;z-index:9000;display:none;overflow:auto;background:var(--phone-bg,#11131b);color:var(--phone-text,#f2f3f7);padding:calc(env(safe-area-inset-top,0px) + 22px) 18px calc(env(safe-area-inset-bottom,0px) + 28px);font:14px system-ui}#accessManagerView *{box-sizing:border-box}#accessManagerView .am-top{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:24px}#accessManagerView h2{font-size:25px;margin:3px 0}#accessManagerView .am-eyebrow{font-size:10px;letter-spacing:2px;opacity:.55;margin:0}#accessManagerView .am-close,#accessManagerView button{border:0;border-radius:12px;padding:11px 14px;font:600 13px system-ui}#accessManagerView .am-close{background:#ffffff12;color:inherit;font-size:22px}#accessManagerView .am-card{background:#ffffff0b;border:1px solid #ffffff16;border-radius:18px;padding:16px;margin:12px 0}#accessManagerView .am-card h3{margin:0 0 7px;font-size:16px}#accessManagerView .am-card p{opacity:.62;line-height:1.5;margin:0 0 12px}#accessManagerView input{width:100%;min-width:0;background:#050806;color:#e7f4dc;border:1px solid #547b2b;border-radius:11px;padding:13px 12px;font:600 16px system-ui;outline:none;margin:6px 0}#accessManagerView .am-row{display:flex;gap:8px;align-items:center}#accessManagerView .am-row input{flex:1}#accessManagerView .am-primary{background:#9bd33c;color:#102000}#accessManagerView .am-primary:disabled{opacity:.55;cursor:wait}#accessManagerView .am-muted{background:#ffffff15;color:inherit}#accessManagerView .am-danger{background:#9b3333;color:#fff}#accessManagerView .am-member{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 0;border-top:1px solid #ffffff14}#accessManagerView .am-member small{display:block;opacity:.58;margin-top:4px}#accessManagerView .am-member button{padding:8px 10px}#accessManagerView .am-status{min-height:20px;color:#a9d96a;margin-top:10px;font-size:12px}#accessManagerView .am-empty{opacity:.55;padding:14px 0}';
    document.head.appendChild(style);
    manager = document.createElement('section');
    manager.id = 'accessManagerView';
    manager.innerHTML = '<header class="am-top"><div><p class="am-eyebrow">OWNER CONTROLS</p><h2>Access Manager</h2></div><button class="am-close" type="button" aria-label="Close">×</button></header><section class="am-card"><h3>Omnitrix code</h3><p>Set or change your four-digit Omnitrix lock code.</p><input id="amPin" inputmode="numeric" maxlength="4" pattern="[0-9]{4}" autocomplete="new-password" placeholder="New 4-digit code"><input id="amPinConfirm" inputmode="numeric" maxlength="4" pattern="[0-9]{4}" autocomplete="new-password" placeholder="Confirm code"><div class="am-row" style="margin-top:8px"><button class="am-primary" id="amSavePin" type="button">Save code</button><button class="am-muted" id="amToggleLock" type="button" style="display:none"></button><button class="am-muted" id="amLockNow" type="button" style="display:none">Lock now</button></div><div class="am-status" id="amPinStatus"></div></section><section class="am-card" id="amAddMemberCard"><h3>Approve a member</h3><p>Enter their Telegram user ID. Approval grants access immediately; otherwise they can unlock once with the Omnitrix code.</p><div class="am-row"><input id="amUserId" inputmode="numeric" placeholder="Telegram user ID"><button class="am-primary" id="amAddMember" type="button">Add</button></div><div class="am-status" id="amMemberStatus"></div></section><section class="am-card" id="amMembersCard"><h3>Members</h3><div id="amMembers"><div class="am-empty">Loading members…</div></div></section><section class="am-card" id="amOwnerSessionsCard"><h3>Owner workspace sessions</h3><p>Accounts currently using your private aww sheesh workspace.</p><div id="amOwnerSessions"><div class="am-empty">Loading sessions…</div></div></section>';
    document.body.appendChild(manager);
    manager.querySelector('.am-close').addEventListener('click', closeManager);
    $('amSavePin').addEventListener('click', savePin);
    $('amAddMember').addEventListener('click', addMember);
    return manager;
  }
  function openManager() {
    const view = ensureManager();
    view.style.display = 'block';
    refreshManager();
  }
  function closeManager() { if (manager) manager.style.display = 'none'; }
  async function refreshManager() {
    try {
      const status = await call({ action: 'status' });
      const standalone = !!status.standalone;
      $('amAddMemberCard').style.display = standalone ? 'none' : '';
      $('amMembersCard').style.display = standalone ? 'none' : '';
      $('amOwnerSessionsCard').style.display = standalone ? 'none' : '';
      const toggleBtn = $('amToggleLock'), lockNowBtn = $('amLockNow');
      if (standalone) {
        $('amPinStatus').textContent = status.configured
          ? (status.lockEnabled ? 'Omnitrix lock screen is ON.' : 'Omnitrix code is saved (lock screen currently OFF).')
          : 'No code set yet. Set a 4-digit PIN to enable the Omnitrix lock screen.';
        if (toggleBtn) {
          toggleBtn.style.display = status.configured ? '' : 'none';
          toggleBtn.textContent = status.lockEnabled ? 'Disable lock' : 'Enable lock';
          toggleBtn.onclick = async () => {
            await call({ action: 'setLockEnabled', enabled: !status.lockEnabled });
            refreshManager();
          };
        }
        if (lockNowBtn) {
          lockNowBtn.style.display = status.configured && status.lockEnabled ? '' : 'none';
          lockNowBtn.onclick = async () => {
            closeManager();
            await call({ action: 'lockNow' });
            await checkAccess(true);
          };
        }
        return;
      }
      if (toggleBtn) toggleBtn.style.display = 'none';
      if (lockNowBtn) lockNowBtn.style.display = 'none';
      const [result, ownerResult] = await Promise.all([call({ action: 'members' }), call({ action: 'ownerSessions' })]);
      $('amPinStatus').textContent = status.configured ? 'Omnitrix code is configured.' : 'No code set yet. Set one before approving members.';
      const host = $('amMembers');
      host.replaceChildren();
      const members = Array.isArray(result.members) ? result.members : [];
      if (!members.length) { const empty = document.createElement('div'); empty.className = 'am-empty'; empty.textContent = 'No member records yet.'; host.appendChild(empty); return; }
      members.sort((a,b) => Number(a.userId)-Number(b.userId));
      const sessionHost = $('amOwnerSessions');
      sessionHost.replaceChildren();
      const sessions = Array.isArray(ownerResult.sessions) ? ownerResult.sessions : [];
      if (!sessions.length) { const empty = document.createElement('div'); empty.className = 'am-empty'; empty.textContent = 'No active owner-workspace sessions.'; sessionHost.appendChild(empty); }
      for (const session of sessions) {
        const row = document.createElement('div'); row.className = 'am-member';
        const info = document.createElement('div'), name = document.createElement('strong'), details = document.createElement('small'), revoke = document.createElement('button');
        const fullName = [session.firstName, session.lastName].filter(Boolean).join(' ').trim();
        name.textContent = fullName || (session.username ? '@' + session.username : 'Telegram account');
        details.textContent = [String(session.userId), session.username ? '@' + session.username : '', session.loggedInAt ? new Date(session.loggedInAt * 1000).toLocaleString() : ''].filter(Boolean).join(' · ');
        info.append(name, details); revoke.className = 'am-danger'; revoke.textContent = 'Revoke workspace';
        revoke.addEventListener('click', async () => { if (!confirm('Revoke this account’s access to your private workspace?')) return; try { await call({ action: 'revokeOwnerWorkspace', userId: session.userId }); refreshManager(); } catch (error) { $('amMemberStatus').textContent = error.message || 'Could not revoke workspace access.'; } });
        row.append(info, revoke); sessionHost.appendChild(row);
      }
      for (const member of members) {
        const row = document.createElement('div'); row.className = 'am-member';
        const info = document.createElement('div'), id = document.createElement('strong'), state = document.createElement('small'), revoke = document.createElement('button');
        const fullName = [member.firstName, member.lastName].filter(Boolean).join(' ').trim();
        const username = member.username ? '@' + member.username : '';
        id.textContent = fullName || username || 'Telegram user';
        const details = document.createElement('small');
        details.textContent = [String(member.userId), username && fullName ? username : ''].filter(Boolean).join(' · ');

        // Two independent facts: has this account dialed in (unlocked), and has
        // the owner approved it (enabled). Unlocked accounts are let in already,
        // so only an account with neither is a pending request.
        const unlocked = !!member.unlocked, approved = !!member.enabled;
        state.textContent = unlocked
          ? (approved ? 'Unlocked · approved' : 'Unlocked · not approved')
          : (approved ? 'Approved · access granted' : (member.requested ? 'Pending · opened the lock screen' : 'Access revoked'));
        info.append(id,details,state);
        const admitted = unlocked || approved;
        revoke.className = admitted ? 'am-danger' : 'am-primary';
        revoke.textContent = admitted ? 'Revoke' : (member.requested ? 'Approve' : 'Re-approve');
        revoke.addEventListener('click', () => admitted ? revokeMember(member.userId) : approveMember(member.userId));
        row.append(info,revoke); host.appendChild(row);
      }
    } catch (error) { $('amMembers').textContent = error.message || 'Could not load members.'; }
  }
  const saveFailureCopy = code => ({
    PIN_SAVE_RANDOM_UNAVAILABLE: 'This runtime cannot generate a secure salt, so the code was not changed. Try again from the Telegram app.',
    PIN_SAVE_HASH_FAILED: 'The server could not hash the code, so it was not changed. Try again in a moment.',
    PIN_SAVE_DATABASE_FAILED: 'The code was hashed but the database rejected it. Nothing changed — retry, or use /setcode in the bot DM.',
    PIN_INVALID: 'Enter exactly four digits.',
  }[code] || '');
  async function savePin() {
    const pin = $('amPin').value, confirmPin = $('amPinConfirm').value, status = $('amPinStatus');
    if (!/^\d{4}$/.test(pin) || pin !== confirmPin) { status.textContent = 'Enter matching four-digit codes.'; return; }
    const button = $('amSavePin');
    button.disabled = true;
    button.textContent = 'Saving…';
    status.textContent = 'Saving your code securely…';
    try {
      const result = await call({ action: 'setPin', pin });
      if (!result?.ok || !result?.configured) throw new Error('The server did not confirm the save. Please try again.');
      $('amPin').value = ''; $('amPinConfirm').value = '';
      status.textContent = 'Omnitrix code saved securely.';
      refreshManager();
    } catch (error) {
      const hint = saveFailureCopy(error.code);
      status.textContent = hint || error.message || 'Could not save code. Please try again.';
    } finally {
      button.disabled = false;
      button.textContent = 'Save code';
    }
  }
  async function addMember() {
    const value = $('amUserId').value.trim(), status = $('amMemberStatus');
    if (!/^[1-9]\d{0,15}$/.test(value)) { status.textContent = 'Enter a valid Telegram user ID.'; return; }
    try { await call({ action: 'addMember', userId: Number(value) }); $('amUserId').value = ''; status.textContent = 'Member approved.'; refreshManager(); }
    catch (error) { status.textContent = error.message || 'Could not approve member.'; }
  }
  async function approveMember(userId) {
    try { await call({ action: 'addMember', userId }); refreshManager(); }
    catch (error) { $('amMemberStatus').textContent = error.message || 'Could not approve member.'; }
  }
  async function revokeMember(userId) {
    try { await call({ action: 'revokeMember', userId }); refreshManager(); }
    catch (error) { $('amMemberStatus').textContent = error.message || 'Could not revoke member.'; }
  }
  async function checkAccess(initial = false) {
    try {
      const status = await call({ action: 'status' });
      // A Secret Notes request deliberately reuses the lock screen even for an
      // account that has already unlocked the main phone. Do not let the
      // background access poll dismiss that one-shot authentication overlay.
      if (secretUnlockResolve) return;
      if (status.isOwner) addOwnerTile();
      if (!status.standalone) addOwnerWorkspaceCard();
      if (lastOwnerWorkspace === null) lastOwnerWorkspace = !!status.ownerWorkspace;
      else if (lastOwnerWorkspace && !status.ownerWorkspace) { lastOwnerWorkspace = false; alert('The owner revoked this workspace session. Returning to your own Shytphone account.'); location.reload(); return; }
      else lastOwnerWorkspace = !!status.ownerWorkspace;
      // Either an owner approval or a remembered successful PIN grants access.
      // These are independent grants, so never require both.
      if (!status.allowed && !status.unlocked && !status.ownerWorkspace) {
        document.body.classList.remove('access-ready');
        if (initial || !frame) showLock();
      } else {
        document.body.classList.add('access-ready');
        closeGate();
      }
    } catch (_) {
      if (initial) showGate('Open Shytphone inside Telegram to continue.');
    }
  }
  async function start() {
    await checkAccess(true);
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = setInterval(() => checkAccess(false), 25000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true }); else start();
  window.ShytphoneAccessManager = {
    open: openManager,
    close: closeManager,
    lockNow: async () => { await call({ action: 'lockNow' }); await checkAccess(true); }
  };
})();