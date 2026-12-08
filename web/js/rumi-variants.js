(function () {
  function createVariantApp(opts) {
    const {
      storageKey,
      messagesId,
      formId,
      inputId,
      clearId,
      greeting,
      accentBg
    } = opts;

    let messages = [];
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) messages = parsed;
      }
    } catch (_) {}

    function save() {
      try {
        localStorage.setItem(storageKey, JSON.stringify(messages.slice(-100)));
      } catch (_) {}
    }

    function render() {
      const box = document.getElementById(messagesId);
      if (!box) return;
      box.innerHTML = '';
      if (!messages.length) {
        const empty = document.createElement('div');
        empty.style.cssText = 'opacity:0.7;font-size:14px;padding:12px 0;';
        empty.textContent = greeting;
        box.appendChild(empty);
        return;
      }
      for (const m of messages) {
        const row = document.createElement('div');
        const isUser = m.role === 'user';
        row.style.cssText = isUser
          ? `align-self:flex-end;max-width:82%;padding:10px 14px;border-radius:16px 16px 4px 16px;background:${accentBg};color:#fff;font-size:14px;white-space:pre-wrap;`
          : 'align-self:flex-start;max-width:82%;padding:10px 14px;border-radius:16px 16px 16px 4px;background:rgba(255,255,255,0.08);font-size:14px;white-space:pre-wrap;';
        row.textContent = m.text;
        box.appendChild(row);
      }
      box.scrollTop = box.scrollHeight;
    }

    function send(text) {
      const clean = String(text || '').trim();
      if (!clean) return;
      messages.push({ role: 'user', text: clean, ts: Date.now() });
      messages.push({
        role: 'assistant',
        text: `${opts.name}: "${clean}" (independent ${opts.name} workspace — separate from Rumi AI and ${opts.otherName}).`,
        ts: Date.now()
      });
      save();
      render();
    }

    function init() {
      const form = document.getElementById(formId);
      const input = document.getElementById(inputId);
      const clearBtn = document.getElementById(clearId);
      if (form && !form.dataset.bound) {
        form.dataset.bound = '1';
        form.addEventListener('submit', e => {
          e.preventDefault();
          if (!input) return;
          const val = input.value;
          input.value = '';
          send(val);
        });
      }
      if (clearBtn && !clearBtn.dataset.bound) {
        clearBtn.dataset.bound = '1';
        clearBtn.addEventListener('click', () => {
          messages = [];
          save();
          render();
        });
      }
      render();
    }

    return {
      open() { init(); },
      send,
      clear() { messages = []; save(); render(); },
      getMessages() { return messages.slice(); }
    };
  }

  window.ClaudeRumiApp = createVariantApp({
    name: 'Claude Rumi',
    otherName: 'Gemini Rumi',
    storageKey: 'shytphone-claude-rumi-v1',
    messagesId: 'claudeRumiMessages',
    formId: 'claudeRumiForm',
    inputId: 'claudeRumiInput',
    clearId: 'claudeRumiClear',
    greeting: 'Claude Rumi is ready. This workspace is independent of Rumi AI and Gemini Rumi.',
    accentBg: '#9a4d24'
  });

  window.GeminiRumiApp = createVariantApp({
    name: 'Gemini Rumi',
    otherName: 'Claude Rumi',
    storageKey: 'shytphone-gemini-rumi-v1',
    messagesId: 'geminiRumiMessages',
    formId: 'geminiRumiForm',
    inputId: 'geminiRumiInput',
    clearId: 'geminiRumiClear',
    greeting: 'Gemini Rumi is ready. This workspace is independent of Rumi AI and Claude Rumi.',
    accentBg: '#1a4f96'
  });
})();
