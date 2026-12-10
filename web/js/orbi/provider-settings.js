/* Provider and model settings. Credentials are sent directly to the native
 * Keystore vault; only non-secret model IDs/endpoints use localStorage. */
(function (root) {
  'use strict';
  function mount(host, core) {
    if (!host || !core) return;
    const esc = s => String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const providers = core.PROVIDERS, configs = core.configurations();
    host.innerHTML = `<div class="orbi-settings"><h3>AI Providers &amp; Models</h3><p class="orbi-settings-note">API keys are encrypted with Android Keystore and excluded from backups. They are never written to browser storage or diagnostics.</p><div class="orbi-provider-grid">${Object.entries(providers).map(([id, p]) => {
      const cfg = configs[id] || {};
      return `<form class="orbi-provider" data-provider="${id}"><h4>${esc(p.label)}</h4><label>API key<input type="password" autocomplete="new-password" maxlength="512" placeholder="${cfg.configured ? 'Saved securely' : 'Paste API key'}" data-secret></label>${id === 'compatible' ? '<label>HTTPS endpoint<input type="url" data-endpoint placeholder="https://api.example.com/v1"></label>' : ''}<label>Model ID<input type="text" data-model maxlength="120" value="${esc(cfg.model || '')}" placeholder="Enter provider model ID"></label><div class="orbi-provider-actions"><button type="submit">Save settings</button><button type="button" data-discover>Check models</button><button type="button" data-remove>Remove key</button></div><small data-status role="status"></small><div data-model-list></div></form>`;
    }).join('')}</div><div class="orbi-provider"><h4>Local model</h4><p>Runs on this device through LiteRT-LM. Existing conversations and memory stay available when switching models.</p><button type="button" data-local>Use local model</button></div></div>`;
    host.querySelectorAll('[data-provider]').forEach(form => {
      const id = form.dataset.provider, status = form.querySelector('[data-status]');
      if (id === 'compatible') form.querySelector('[data-endpoint]').value = configs[id]?.baseUrl || '';
      core.hasKey(id).then(has => { if (has) form.querySelector('[data-secret]').placeholder = 'Saved securely'; });
      form.onsubmit = async e => {
        e.preventDefault(); const model = form.querySelector('[data-model]').value.trim();
        try {
          core.configure(id, model, id === 'compatible' ? form.querySelector('[data-endpoint]').value.trim() : undefined);
          const secret = form.querySelector('[data-secret]').value;
          if (secret) { await core.setKey(id, secret); form.querySelector('[data-secret]').value = ''; form.querySelector('[data-secret]').placeholder = 'Saved securely'; }
          status.textContent = 'Settings saved. The key is stored securely on this device.'; status.className = 'ok';
        } catch (err) { status.textContent = err.message || 'Could not save settings.'; status.className = 'error'; }
      };
      form.querySelector('[data-remove]').onclick = async () => {
        try { await core.removeKey(id); form.querySelector('[data-secret]').value = ''; form.querySelector('[data-secret]').placeholder = 'Paste API key'; status.textContent = 'Saved key removed.'; status.className = 'ok'; }
        catch (err) { status.textContent = err.message || 'Could not remove the key.'; status.className = 'error'; }
      };
      form.querySelector('[data-discover]').onclick = async () => {
        status.textContent = 'Checking provider…'; status.className = '';
        try {
          const config = core.configurations()[id] || {};
          if (!config.model) core.configure(id, form.querySelector('[data-model]').value, id === 'compatible' ? form.querySelector('[data-endpoint]').value : undefined);
          const result = await core.discover(id, form.querySelector('[data-model]').value.trim());
          const list = form.querySelector('[data-model-list]');
          list.innerHTML = result.models.length ? `<label>Discovered model<select data-model-choice><option value="">Keep entered model</option>${result.models.slice(0, 120).map(m => `<option>${esc(m)}</option>`).join('')}</select></label>` : '<small>Credential accepted. Enter a model ID above; discovery is not available for this provider.</small>';
          list.querySelector('[data-model-choice]')?.addEventListener('change', ev => { if (ev.target.value) form.querySelector('[data-model]').value = ev.target.value; });
          status.textContent = `Provider reachable. Streaming: ${result.capability.streaming ? 'supported' : 'unavailable'}. This chat currently sends text only; app actions still use Orbi's validated action engine.`; status.className = 'ok';
        } catch (err) { status.textContent = err.message || 'Provider check failed.'; status.className = 'error'; }
      };
    });
    host.querySelector('[data-local]').onclick = () => { core.choose('local'); statusText(host, 'Local LiteRT-LM selected for chat.'); };
  }
  function statusText(host, text) { const el = host.querySelector('.orbi-settings-note'); if (el) el.textContent = text; }
  root.OrbiProviderSettings = { mount };
})(typeof window !== 'undefined' ? window : globalThis);
