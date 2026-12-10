/* Orbi provider router. Secrets are fetched from the native vault only for the
 * lifetime of a request; persistent browser state contains provider/model IDs. */
(function (root) {
  'use strict';
  const KEY = 'sheeshphone:orbi:provider-selection:v1';
  const CONFIG_KEY = 'sheeshphone:orbi:provider-config:v1';
  const PROVIDERS = {
    openai: { label: 'OpenAI', base: 'https://api.openai.com/v1', format: 'openai' },
    xai: { label: 'xAI Grok', base: 'https://api.x.ai/v1', format: 'openai' },
    deepseek: { label: 'DeepSeek', base: 'https://api.deepseek.com/v1', format: 'openai' },
    compatible: { label: 'OpenAI-compatible', base: '', format: 'openai' },
    anthropic: { label: 'Anthropic Claude', base: 'https://api.anthropic.com/v1', format: 'anthropic' },
    google: { label: 'Google Gemini', base: 'https://generativelanguage.googleapis.com/v1beta', format: 'google' }
  };
  const cleanId = x => String(x || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 24);
  const cleanModel = x => String(x || '').trim().slice(0, 120);
  function create({ win = root, storage = root.localStorage, fetchImpl = (...args) => win.fetch(...args) } = {}) {
    let controller = null;
    let selection = { provider: 'local', model: 'gemma-4-E2B-it' };
    try { selection = { ...selection, ...JSON.parse(storage?.getItem(KEY) || '{}') }; } catch (_) {}
    let configs = {};
    try { configs = JSON.parse(storage?.getItem(CONFIG_KEY) || '{}') || {}; } catch (_) {}
    function save() { try { storage?.setItem(KEY, JSON.stringify(selection)); } catch (_) {} }
    function saveConfigs() { try { storage?.setItem(CONFIG_KEY, JSON.stringify(configs)); } catch (_) {} }
    function selected() { return { ...selection, label: selection.provider === 'local' ? 'On-device · LiteRT-LM' : PROVIDERS[selection.provider]?.label || 'Custom provider' }; }
    function choose(provider, model, baseUrl) {
      provider = cleanId(provider) || 'local';
      if (provider !== 'local' && !PROVIDERS[provider]) throw new Error('Unsupported provider.');
      const def = PROVIDERS[provider], config = configs[provider] || {};
      selection = { provider, model: cleanModel(model) || config.model || (provider === 'local' ? 'gemma-4-E2B-it' : ''), ...(def?.format === 'openai' && provider === 'compatible' ? { baseUrl: normalizeBase(baseUrl || config.baseUrl) } : {}) };
      save(); return selected();
    }
    function configure(provider, model, baseUrl) {
      provider = cleanId(provider); if (!PROVIDERS[provider]) throw new Error('Unsupported provider.');
      const config = { model: cleanModel(model), ...(provider === 'compatible' ? { baseUrl: normalizeBase(baseUrl) } : {}) };
      if (!config.model) throw new Error('Enter a model ID.');
      configs[provider] = config; saveConfigs(); return { provider, ...config };
    }
    function configurations() { return JSON.parse(JSON.stringify(configs)); }
    function normalizeBase(raw) {
      const u = new URL(String(raw || ''));
      if (u.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)) throw new Error('Provider endpoints must use HTTPS.');
      return u.toString().replace(/\/$/, '');
    }
    async function vault() {
      const v = win.SheeshPlatform?.orbiSecrets;
      if (!v?.get) throw new Error('Secure API-key storage is available in the Android app only.');
      return v;
    }
    async function setKey(provider, key) {
      provider = cleanId(provider); if (!PROVIDERS[provider]) throw new Error('Unsupported provider.');
      const clean = String(key || '').trim(); if (!clean || clean.length > 512 || /[\r\n]/.test(clean)) throw new Error('Enter a valid API key.');
      const v = await vault(); const r = await v.set(provider, clean); if (!r?.ok) throw new Error('Could not save this key in Android Keystore.'); return true;
    }
    async function removeKey(provider) { const v = await vault(); return v.remove(cleanId(provider)); }
    async function hasKey(provider) { try { return !!(await (await vault()).has(cleanId(provider))).present; } catch (_) { return false; } }
    function endpoint(p, suffix) {
      const base = p === 'compatible' ? selection.baseUrl : PROVIDERS[p].base;
      if (!base) throw new Error('Set a compatible endpoint first.');
      return normalizeBase(base) + suffix;
    }
    async function request({ messages, onToken = () => {}, signal, model = selection.model, provider = selection.provider } = {}) {
      if (provider === 'local') throw new Error('The local model uses the on-device runtime.');
      if (!PROVIDERS[provider]) throw new Error('Unsupported provider.');
      if (!cleanModel(model)) throw new Error('Choose a model ID first.');
      const key = await (await vault()).get(provider);
      if (!key?.secret) throw new Error(`Add an API key for ${PROVIDERS[provider].label} in AI Settings.`);
      const cleanMessages = (Array.isArray(messages) ? messages : []).slice(-80).map(m => ({ role: ['assistant', 'system'].includes(m.role) ? m.role : 'user', content: String(m.content || '').slice(0, 12000) }));
      if (!cleanMessages.length) throw new Error('There is no conversation context to send.');
      let url, headers = { 'content-type': 'application/json' }, body;
      if (provider === 'google') {
        url = endpoint(provider, `/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`);
        headers['x-goog-api-key'] = key.secret;
        body = { contents: cleanMessages.filter(m => m.role !== 'system').map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })), ...(cleanMessages.find(m => m.role === 'system') ? { systemInstruction: { parts: [{ text: cleanMessages.find(m => m.role === 'system').content }] } } : {}), generationConfig: { maxOutputTokens: 2048 } };
      } else if (provider === 'anthropic') {
        url = endpoint(provider, '/messages'); headers['x-api-key'] = key.secret; headers['anthropic-version'] = '2023-06-01'; headers['anthropic-dangerous-direct-browser-access'] = 'true';
        body = { model, max_tokens: 2048, stream: true, ...(cleanMessages.find(m => m.role === 'system') ? { system: cleanMessages.find(m => m.role === 'system').content } : {}), messages: cleanMessages.filter(m => m.role !== 'system') };
      } else {
        url = endpoint(provider, '/chat/completions'); headers.authorization = `Bearer ${key.secret}`;
        body = { model, stream: true, messages: cleanMessages };
      }
      controller = new AbortController();
      if (signal) signal.addEventListener('abort', () => controller?.abort(), { once: true });
      let response;
      try { response = await fetchImpl(url, { method: 'POST', headers, body: JSON.stringify(body), signal: controller.signal, cache: 'no-store', referrerPolicy: 'no-referrer' }); }
      catch (e) { if (e?.name === 'AbortError') throw e; throw new Error('Could not reach the provider. Check your connection and retry.'); }
      if (!response.ok) {
        const code = response.status;
        if (code === 401 || code === 403) throw new Error('The provider rejected this API key. Check it in AI Settings.');
        if (code === 429) throw new Error('The provider rate limit was reached. Wait a moment and retry.');
        if (code === 404) throw new Error('This model or provider endpoint was not found. Check the model ID.');
        throw new Error(`Provider request failed (${code}). Retry or choose another model.`);
      }
      if (!response.body?.getReader) throw new Error('This provider response does not support streaming in this WebView.');
      const reader = response.body.getReader(), decoder = new TextDecoder(); let buffer = '', full = '';
      try {
        while (true) {
          const { value, done } = await reader.read(); if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split(/\r?\n/); buffer = lines.pop() || '';
          for (const line of lines) {
            if (!line.startsWith('data:')) continue;
            const data = line.slice(5).trim(); if (!data || data === '[DONE]') continue;
            let json; try { json = JSON.parse(data); } catch (_) { continue; }
            let part = '';
            if (provider === 'anthropic') part = json.type === 'content_block_delta' ? String(json.delta?.text || '') : '';
            else if (provider === 'google') part = String(json.candidates?.[0]?.content?.parts?.map(x => x.text || '').join('') || '');
            else part = String(json.choices?.[0]?.delta?.content || '');
            if (part) { full += part; onToken(part, full); }
          }
        }
      } finally { reader.releaseLock(); controller = null; }
      if (!full.trim()) throw new Error('The provider returned an empty answer. Retry or choose another model.');
      return { text: full, provider, model, source: 'cloud' };
    }
    async function discover(provider, model) {
      if (provider === 'local') return { ok: true, models: [], capability: { streaming: true, tools: false, images: false } };
      if (!PROVIDERS[provider]) throw new Error('Unsupported provider.');
      const key = await (await vault()).get(provider); if (!key?.secret) throw new Error('Add an API key before checking the provider.');
      const p = PROVIDERS[provider];
      if (provider === 'google') {
        const r = await fetchImpl(endpoint(provider, '/models'), { headers: { 'x-goog-api-key': key.secret }, cache: 'no-store' });
        if (!r.ok) throw new Error(r.status === 401 || r.status === 403 ? 'The provider rejected this API key.' : `Model discovery failed (${r.status}).`);
        const j = await r.json(); return { ok: true, models: (j.models || []).map(x => String(x.name || '').replace(/^models\//, '')).filter(Boolean), capability: { streaming: true, tools: false, images: false } };
      }
      if (provider === 'anthropic') return { ok: true, models: model ? [model] : [], capability: { streaming: true, tools: false, images: false, discovery: false } };
      const base = provider === 'compatible' ? selection.baseUrl : p.base;
      const r = await fetchImpl(normalizeBase(base) + '/models', { headers: { authorization: `Bearer ${key.secret}` }, cache: 'no-store' });
      if (!r.ok) { if (provider === 'compatible' && model) return { ok: true, models: [model], capability: { streaming: true, tools: false, images: false, discovery: false } }; throw new Error(r.status === 401 || r.status === 403 ? 'The provider rejected this API key.' : `Model discovery failed (${r.status}).`); }
      const j = await r.json(); return { ok: true, models: (j.data || []).map(x => String(x.id || '')).filter(Boolean), capability: { streaming: true, tools: false, images: false } };
    }
    function cancel() { try { controller?.abort(); } catch (_) {} }
    return { PROVIDERS, selected, choose, configure, configurations, setKey, removeKey, hasKey, request, discover, cancel };
  }
  root.OrbiProviderCore = { create, PROVIDERS, KEY, CONFIG_KEY };
})(typeof window !== 'undefined' ? window : globalThis);
