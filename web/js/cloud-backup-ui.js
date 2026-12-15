(() => {
  const $ = (id) => document.getElementById(id);
  const api = () => window.SheeshPlatform?.backup;
  const message = (text, error = false) => {
    const el = $('backupCloudMessage');
    if (el) { el.textContent = text; el.style.color = error ? '#d66b6b' : ''; }
  };
  const setStatus = (connected, email = '') => {
    const pill = $('backupCloudPill');
    const status = $('backupCloudStatus');
    if (pill) pill.textContent = connected ? 'Connected' : 'Not connected';
    if (status) status.textContent = connected ? 'Signed in as ' + email : 'Optional · Sign in only when you use cloud backup';
    if ($('backupCloudCreateBtn')) $('backupCloudCreateBtn').disabled = !connected;
    if ($('backupCloudRefreshBtn')) $('backupCloudRefreshBtn').disabled = !connected;
    if ($('backupCloudSignOutBtn')) $('backupCloudSignOutBtn').disabled = !connected;
  };
  const portablePassword = () => {
    const input = $('backupPasswordInput');
    const value = input?.value || '';
    if (value) return value;
    const entered = window.prompt('Enter your separate portable backup encryption password. It is never saved by the app.');
    return entered || '';
  };
  const renderBackups = (items) => {
    const root = $('backupCloudRestoreList');
    if (!root) return;
    if (!items.length) { root.innerHTML = '<small>No cloud backups yet.</small>'; return; }
    root.replaceChildren();
    items.forEach((item) => {
      const row = document.createElement('div');
      row.className = 'backup-cloud-item';
      const info = document.createElement('div');
      const title = document.createElement('strong');
      title.textContent = item.description || item.fileName || item.backupId;
      const meta = document.createElement('small');
      meta.textContent = new Date(item.createdAt).toLocaleString() + ' · ' + (item.sizeBytes / 1048576).toFixed(2) + ' MB · ' + item.recordCount + ' records';
      info.append(title, meta);
      const restore = document.createElement('button');
      restore.type = 'button'; restore.textContent = 'Restore';
      restore.addEventListener('click', async () => {
        const password = portablePassword();
        if (!password) return;
        if (!window.confirm('Restore this cloud snapshot? A safety snapshot of the current device will be created first.')) return;
        restore.disabled = true;
        try {
          const result = await api().restoreBackup({ backupId: item.backupId, provider: 'supabase', password, confirmFullOverwrite: true, restoreMediaFiles: true });
          if (!result?.ok) throw new Error(result?.error || 'Restore failed');
          message('Cloud restore completed. Reloading app data…');
          window.location.reload();
        } catch (e) { message(e.message || 'Restore failed', true); restore.disabled = false; }
      });
      row.append(info, restore);
      root.append(row);
    });
  };
  const refresh = async () => {
    try {
      const state = await api()?.getCloudStatus();
      setStatus(!!state?.connected, state?.email || '');
      if (state?.connected) {
        const result = await api().listBackups('supabase');
        if (!result?.ok) throw new Error('Could not list cloud backups.');
        renderBackups(result.backups || []);
      }
    } catch (e) { message(e.message || 'Could not refresh cloud status.', true); }
  };
  const auth = async (mode) => {
    const email = $('backupCloudEmail')?.value?.trim() || '';
    const password = $('backupCloudAccountPassword')?.value || '';
    if (!email || !password) { message('Enter your email and Supabase account password.', true); return; }
    try {
      message(mode === 'signup' ? 'Creating your account…' : 'Signing in…');
      const result = mode === 'signup' ? await api().signUpCloud(email, password) : await api().signInCloud(email, password);
      if (!result?.ok) throw new Error('Authentication did not complete.');
      $('backupCloudAccountPassword').value = '';
      setStatus(true, result.email || email);
      message(mode === 'signup' ? 'Account created and signed in.' : 'Signed in. Your cloud backups are ready.');
      await refresh();
    } catch (e) { message(e.message || 'Cloud authentication failed.', true); }
  };
  document.addEventListener('DOMContentLoaded', () => {
    $('backupCloudSignInBtn')?.addEventListener('click', () => auth('signin'));
    $('backupCloudSignUpBtn')?.addEventListener('click', () => auth('signup'));
    $('backupCloudSignOutBtn')?.addEventListener('click', async () => {
      try { await api().signOutCloud(); setStatus(false); renderBackups([]); message('Signed out.'); }
      catch (e) { message(e.message || 'Sign out failed.', true); }
    });
    $('backupCloudCreateBtn')?.addEventListener('click', async () => {
      const password = portablePassword();
      if (!password) return;
      const button = $('backupCloudCreateBtn');
      button.disabled = true;
      try {
        message('Creating a complete encrypted cloud snapshot…');
        const result = await api().createBackup({ description: 'Full cloud workspace backup', backupType: 'full', forceFull: true, includeMediaFiles: true, password, useDeviceEncryption: false, uploadToCloud: true });
        if (!result?.ok) throw new Error(result?.error || 'Cloud backup failed.');
        message(result.skippedUnchanged ? 'No changes to upload.' : 'Encrypted cloud backup uploaded successfully.');
        await refresh();
      } catch (e) { message(e.message || 'Cloud backup failed.', true); }
      finally { button.disabled = false; }
    });
    $('backupCloudRefreshBtn')?.addEventListener('click', refresh);
    refresh();
  });
})();
