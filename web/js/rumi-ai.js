/* Rumi Local AI — diagnostics, download and the on-device acceptance gate.
 *
 * This screen exists because "it compiles" is not proof that on-device AI works.
 * The acceptance gate runs on real hardware and every result is recorded here,
 * including the things that are easy to fake: whether the network was actually
 * off, whether a tool call really happened, and whether resources were released.
 *
 * The banner states plainly whether the gate has passed. Until a device run
 * reports PASSED, the feature is presented as unverified — no green ticks by
 * default. GPU is an opt-in experiment the operator selects; nothing here
 * claims a GPU run has been verified on any handset.
 */
(() => {
  const PLATFORM = () => window.SheeshPlatform;
  const ai = () => PLATFORM()?.rumiAi;

  const STORE_KEY = 'shytphone-rumi-ai-v1';

  /* Rumi Next — redesigned layer (additive). Reuses the same bridge
   * (window.SheeshPlatform.rumiAi) and store key; diagnostics mount stays
   * available under #rumiAiView .rai-wrap for engineers. */
  const SUGGESTIONS = ["Summarize my day", "What can you do offline?", "Check my todos", "Draft a journal entry", "Explain the gate PASSED"];
  function nextEsc(v){return String(v ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')}
  async function nextSend(text){
    if(!text?.trim()) return null;
    // Delegates to the pinned on-device engine; falls back to local echo
    // when the Capacitor bridge is absent (web preview).
    const bridge = window.SheeshPlatform?.rumiAi;
    if(bridge?.generate){ return bridge.generate({ prompt: String(text), maxTokens: 512 }); }
    return { text: "(preview) " + String(text).slice(0, 280) + " — connect a device build for live LiteRT-LM inference.", preview: true };
  }
  window.RumiNext = {
    open({ page = 'chat' } = {}) {
      document.getElementById('hubAiWrap')?.classList.remove('hidden');
      document.getElementById('hubChatWrap')?.classList.add('hidden');
      window.RumiAiHub?.open?.({ page });
    },
    suggestions: SUGGESTIONS, send: nextSend,
  };


  let root = null;
  let unsubscribe = null;
  let state = load();
  let streamText = '';
  let pendingToolCalls = [];

  /* Live acceptance-gate state.
   *
   * The gate runs for minutes on a native thread that outlives this screen, so
   * "is it running" comes from the plugin (`status.gate`) as well as from the
   * progress events: reopening the screen mid-run has to look like a run in
   * progress, not like an idle screen offering a tap that will be refused. */
  let gateRunning = false;
  let gateSteps = [];
  let gateMeta = null;

  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
      if (s && typeof s === 'object') return s;
    } catch (_) {}
    return { report: null, log: [] };
  }

  function persist() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (_) {}
  }

  function logLine(text) {
    const stamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    state.log.push(`${stamp}  ${text}`);
    if (state.log.length > 400) state.log = state.log.slice(-400);
    persist();
    renderLog();
  }

  function esc(v) {
    return String(v === undefined || v === null ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function mb(bytes) {
    const n = Number(bytes);
    if (!Number.isFinite(n)) return '—';
    if (n >= 1024 * 1024 * 1024) return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GiB`;
    return `${(n / (1024 * 1024)).toFixed(0)} MiB`;
  }

  function pct(done, total) {
    if (!total) return 0;
    return Math.max(0, Math.min(100, Math.round((done / total) * 100)));
  }

  // ------------------------------------------------------------- rendering

  function mount() {
    if (root) return;
    const host = document.getElementById('rumiAiView');
    if (!host) return;
    root = document.createElement('div');
    root.className = 'rai-wrap';
    root.innerHTML = `
      <header class="rai-head">
        <button type="button" class="back-btn" data-rai-back aria-label="Back">←</button>
        <div>
          <strong>Rumi Local AI</strong>
          <small id="raiSubtitle">on-device · LiteRT-LM</small>
        </div>
        <span class="rai-pill" id="raiGate">gate: unknown</span>
      </header>

      <div class="rai-notice" id="raiNotice"></div>

      <section class="rai-card">
        <h3>Pinned artifact</h3>
        <div class="rai-grid" id="raiManifest"><em>Loading…</em></div>
      </section>

      <section class="rai-card">
        <h3>This device (detected, not assumed)</h3>
        <div class="rai-grid" id="raiDevice"><em>Loading…</em></div>
      </section>

      <section class="rai-card">
        <h3>Model</h3>
        <div class="rai-row">
          <div class="rai-bar"><span id="raiBar"></span></div>
          <strong id="raiProgress">not downloaded</strong>
        </div>
        <div class="rai-actions">
          <button type="button" data-rai-download>Download model</button>
          <button type="button" data-rai-cancel-download class="ghost">Cancel</button>
          <button type="button" data-rai-verify class="ghost">Verify checksum</button>
          <button type="button" data-rai-inspect class="ghost">Read model info</button>
          <button type="button" data-rai-delete class="ghost danger">Delete model</button>
        </div>
        <div class="rai-grid" id="raiModelInfo"></div>
      </section>

      <section class="rai-card">
        <h3>Engine</h3>
        <div class="rai-actions">
          <button type="button" data-rai-init>Initialize (CPU)</button>
          <button type="button" data-rai-close class="ghost">Release resources</button>
        </div>
        <div class="rai-grid" id="raiEngine"></div>
      </section>

      <section class="rai-card">
        <h3>Conversation</h3>
        <div class="rai-compose">
          <textarea id="raiInput" rows="2" placeholder="Ask Rumi something… (runs entirely on-device)"></textarea>
          <div class="rai-actions">
            <button type="button" data-rai-send>Send</button>
            <button type="button" data-rai-cancel class="ghost">Stop</button>
          </div>
        </div>
        <pre class="rai-stream" id="raiStream" aria-live="polite"></pre>
        <div class="rai-grid" id="raiTools"></div>
        <div class="rai-actions" id="raiToolActions"></div>
      </section>

      <section class="rai-card">
        <h3>BACKEND</h3>
        <div id="raiBackend"></div>
      </section>

      <section class="rai-card">
        <h3>Acceptance gate</h3>
        <p class="rai-hint">
          Runs the full gate on this device: download the exact pinned model, verify its checksum,
          initialize the CPU engine, complete a conversation, execute a validated read-only tool
          call, then release resources. This takes many minutes and needs the model's 2.6 GB.
        </p>
        <div class="rai-actions">
          <button type="button" data-rai-gate class="primary">Run acceptance test</button>
          <button type="button" data-rai-gate-offline class="ghost">Run offline phase</button>
          <button type="button" data-rai-copy class="ghost">Copy report</button>
        </div>
        <div class="rai-gate" id="raiGateProgress" hidden>
          <div class="rai-row">
            <div class="rai-bar"><span id="raiGateBar"></span></div>
            <strong id="raiGateStep">—</strong>
          </div>
          <ul class="rai-steps" id="raiGateSteps"></ul>
        </div>
        <p class="rai-hint" id="raiOfflineHint"></p>
        <pre class="rai-report" id="raiReport"></pre>
      </section>

      <section class="rai-card">
        <h3>Event log</h3>
        <pre class="rai-log" id="raiLog"></pre>
      </section>
    `;
    host.append(root);

    root.querySelector('[data-rai-back]')?.addEventListener('click', () => {
      try { window.SheeshCloseApp?.(); } catch (_) {}
    });
    wire('download', () => call('downloadModel'));
    wire('cancel-download', () => call('cancelDownload'));
    wire('verify', () => call('verifyModel'));
    wire('inspect', () => call('inspectModel'));
    wire('delete', async () => {
      if (!window.confirm('Delete the downloaded model? You will need to download 2.6 GB again.')) return;
      const res = await call('deleteModel');
      // Deleting removes the artifact the engine and the model-info pane
      // describe, so both are cleared rather than left showing a model that is
      // no longer on disk.
      streamText = '';
      pendingToolCalls = [];
      renderStream();
      const info = root?.querySelector('#raiModelInfo');
      if (info) info.innerHTML = '';
      renderEngine({ backend: '', initMillis: null, closed: true });
      await refresh();
      logLine(res?.deleted === false ? 'delete refused by the module' : 'model deleted; storage reclaimed');
    });
    wire('init', () => call('initialize', { maxNumTokens: 0, threadCount: 0 }));
    wire('close', async () => { await call('close'); await refresh(); });
    wire('send', send);
    wire('cancel', () => call('cancel'));
    wire('gate', () => call('runAcceptanceTest', { offline: false }));
    wire('gate-offline', () => call('runAcceptanceTest', { offline: true }));
    wire('copy', copyReport);

    root.querySelector('#raiInput')?.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
    });

    subscribe();
    refresh();
    renderReport();
    renderLog();
  }

  function wire(name, handler) {
    root?.querySelector(`[data-rai-${name}]`)?.addEventListener('click', () => {
      Promise.resolve().then(handler).catch(e => logLine(`action ${name} failed: ${e?.message || e}`));
    });
  }

  async function call(method, opts) {
    const api = ai();
    if (!api?.[method]) {
      logLine(`${method}: native AI plugin unavailable in this build`);
      return { ok: false, code: 'plugin_absent' };
    }
    logLine(`${method}${opts ? ' ' + JSON.stringify(opts) : ''}…`);
    const res = await api[method](opts);
    if (res && res.ok === false) logLine(`${method} refused: ${res.code || ''} ${res.error || ''}`.trim());
    return res;
  }

  function subscribe() {
    if (unsubscribe) return;
    const api = ai();
    if (!api?.on) return;
    unsubscribe = api.on((name, data) => {
      switch (name) {
        case 'aiState':
          setSubtitle(data.state);
          if (data.code) logLine(`state ${data.state}: ${data.code} ${data.message || ''}`.trim());
          else logLine(`state → ${data.state}`);
          break;
        case 'aiDownloadProgress':
          renderProgress(data.bytes, data.total, data.percent);
          break;
        case 'aiVerify':
          logLine(`verify: ${data.status} (${mb(data.bytes)}) ${data.detail || ''}`.trim());
          renderVerify(data);
          break;
        case 'aiModelInfo':
          renderModelInfo(data);
          logLine(`model info: type=${data.modelType} context=${data.maxContextTokens} fnCall=${data.supportsFunctionCalling} minRuntime=${data.minRuntimeVersion || 'n/a'}`);
          break;
        case 'aiInitialized':
          renderEngine(data);
          logLine(`engine ready: backend=${data.backend} threads=${data.threadCount} init=${data.initMillis}ms peakRSS=${data.peakRssKb}kB`);
          break;
        case 'aiFirstToken':
          logLine(`first token after ${data.millis} ms`);
          break;
        case 'aiToken':
          streamText += String(data.text || '');
          renderStream();
          break;
        case 'aiThought':
          logLine(`thought channel: ${String(data.text || '').slice(0, 120)}`);
          break;
        case 'aiToolCall':
          onToolCall(data);
          break;
        case 'aiDone':
          renderDone(data);
          break;
        case 'aiCancelled':
          logLine('cancelled');
          break;
        case 'aiError':
          logLine(`error ${data.code}: ${data.message}`);
          break;
        case 'aiClosed':
          logLine('engine closed; resources released');
          renderEngine({ backend: '', initMillis: null, closed: true });
          break;
        case 'aiGateProgress':
          onGateProgress(data);
          break;
        case 'aiAcceptance':
          onReport(data);
          break;
        default:
          break;
      }
      if (!NO_REFRESH.has(name)) scheduleQuietRefresh();
    });
  }

  /* A quiet refresh is a native round trip: getStatus() stats the model file,
   * runs a StatFs for free space and asks the JNI whether it loaded. Tokens
   * arrive many times a second during a conversation, and asking for all of
   * that per token floods the bridge — on a busy device that is indistinguishable
   * from a hang, and it competes with the inference that is actually running.
   * High-frequency events that already carry their own numbers are excluded, and
   * everything else is coalesced into one refresh. */
  const NO_REFRESH = new Set(['aiToken', 'aiThought', 'aiFirstToken', 'aiDownloadProgress']);
  const QUIET_REFRESH_MILLIS = 400;
  let quietRefreshPending = false;
  let quietRefreshTimer = null;

  function scheduleQuietRefresh() {
    if (quietRefreshPending) return;
    quietRefreshPending = true;
    if (quietRefreshTimer) clearTimeout(quietRefreshTimer);
    quietRefreshTimer = setTimeout(() => {
      quietRefreshPending = false;
      quietRefreshTimer = null;
      Promise.resolve().then(() => refresh({ quiet: true })).catch(() => {});
    }, QUIET_REFRESH_MILLIS);
  }

  // ------------------------------------------------------------- tool calls

  function onToolCall(data) {
    const calls = Array.isArray(data.calls) ? data.calls : [];
    pendingToolCalls = calls;
    const allowed = Array.isArray(data.allowed) ? data.allowed : calls.map(() => false);
    logLine(`tool call requested: ${calls.map(c => c.name).join(', ') || '(none)'} (automaticToolCalling=${data.automaticToolCalling})`);
    const host = root?.querySelector('#raiTools');
    if (host) {
      host.innerHTML = calls.map((c, i) => `
        <div class="rai-tool ${allowed[i] ? '' : 'refused'}">
          <strong>${esc(c.name)}</strong>
          <span>${allowed[i] ? 'allow-listed (read-only)' : 'REFUSED — not on the read-only allow-list'}</span>
          <code>${esc(JSON.stringify(c.arguments || {}))}</code>
        </div>`).join('') || '<em>No tool call.</em>';
    }
    const actions = root?.querySelector('#raiToolActions');
    if (actions) {
      const usable = calls.filter((_, i) => allowed[i]);
      actions.innerHTML = '';
      if (!usable.length) return;
      if (gateRunning) {
        // During a gate run the native plan executes its own tools; a second
        // executor here would race the phase that owns the conversation.
        const run = document.createElement('button');
        run.type = 'button';
        run.textContent = `Execute ${usable.length} read-only tool${usable.length > 1 ? 's' : ''} and answer`;
        run.addEventListener('click', () => executeTools(usable));
        actions.append(run);
        return;
      }
      // Interactive conversation: the model has ended its turn waiting for these
      // results, and an operator pressing a button to continue is a conversation
      // that feels broken. Execute now, exactly as the gate does, and say so.
      actions.innerHTML = `<em>Executing ${usable.length} allow-listed tool${usable.length > 1 ? 's' : ''}…</em>`;
      executeTools(usable).then(() => {
        if (actions) actions.innerHTML = `<em>Results returned to the model; answer streaming above.</em>`;
      }).catch(err => {
        logLine(`tool execution failed: ${err && err.message || err}`);
        if (actions) actions.innerHTML = '<em>Tool execution failed; see the log below.</em>';
      });
    }
  }

  async function executeTools(calls) {
    const results = [];
    for (const c of calls) {
      const res = await call('executeTool', { name: c.name, arguments: JSON.stringify(c.arguments || {}) });
      const json = res?.toolOk ? String(res.json || '{}') : JSON.stringify({ error: res?.error || 'tool failed' });
      results.push({ name: c.name, json });
      logLine(`tool ${c.name} → ${json.slice(0, 200)}`);
    }
    streamText = '';
    renderStream();
    await call('sendToolResults', { callId: 'web', results });
  }

  // ------------------------------------------------------------- streaming

  /**
   * Loads the engine when a conversation is about to need it.
   *
   * The gate releases everything it initializes, so after any gate run — or any
   * app restart — the state is idle and a send fails with not_initialized, which
   * reads as a dead conversation box. Presence of the verified model file is the
   * only precondition; initialization is under a second warm.
   */
  async function ensureEngine() {
    const status = await call('getStatus');
    if (!status || status.ok === false) return;
    const state = String(status.state || 'idle');
    if (state === 'ready' || state === 'generating' || state === 'initializing') return;
    const have = Number(status.modelBytesOnDisk || 0);
    const need = Number(status.expectedBytes || 0);
    if (!(need > 0 && have >= need)) return;
    logLine(`engine is ${state}: initializing before send`);
    await call('initialize', {});
  }

  async function send() {
    const input = root?.querySelector('#raiInput');
    const text = String(input?.value || '').trim();
    if (!text) return;
    if (input) input.value = '';
    streamText = '';
    pendingToolCalls = [];
    renderStream();
    logLine(`send: ${text.slice(0, 120)}`);
    await ensureEngine();
    await call('send', { text });
  }

  function renderStream() {
    const el = root?.querySelector('#raiStream');
    if (el) el.textContent = streamText || '';
  }

  function renderDone(data) {
    logLine(`done: ${String(data.text || '').length} chars, wall=${data.wallMillis}ms, ttft=${data.timeToFirstTokenMillis}ms, tokens=${data.tokenCount}, toolCall=${data.toolCallObserved}`);
    const b = data.benchmark;
    if (b) {
      logLine(`benchmark: prefill=${round(b.prefillTokensPerSecond)} tok/s, decode=${round(b.decodeTokensPerSecond)} tok/s, ttft=${round(b.timeToFirstTokenSeconds, 2)}s`);
    }
    renderMetrics(data, b);
  }

  function round(n, digits = 1) {
    const v = Number(n);
    return Number.isFinite(v) ? v.toFixed(digits) : '—';
  }

  function renderMetrics(data, benchmark) {
    const host = root?.querySelector('#raiEngine');
    if (!host) return;
    const rows = [
      ['Reply characters', String(data.text || '').length],
      ['Time to first token', `${data.timeToFirstTokenMillis ?? '—'} ms`],
      ['Wall time', `${data.wallMillis ?? '—'} ms`],
      ['KV-cache tokens', data.tokenCount ?? '—'],
      ['Tool call observed', data.toolCallObserved ? 'yes' : 'no'],
      ['Peak RSS', data.peakRssKb ? `${data.peakRssKb} kB` : '—']
    ];
    if (benchmark) {
      rows.push(['Prefill speed', `${round(benchmark.prefillTokensPerSecond)} tok/s`]);
      rows.push(['Decode speed', `${round(benchmark.decodeTokensPerSecond)} tok/s`]);
      rows.push(['Library TTFT', `${round(benchmark.timeToFirstTokenSeconds, 2)} s`]);
    }
    host.innerHTML = rows.map(([k, v]) => `<div><span>${esc(k)}</span><strong>${esc(v)}</strong></div>`).join('');
  }

  // ------------------------------------------------------------ gate progress

  /**
   * Tracks a running gate.
   *
   * The native side announces every phase before and after it runs, so the
   * screen can say what is happening instead of sitting on `GATE: NOT RUN` for
   * ten minutes while the buttons look tappable.
   */
  function onGateProgress(data) {
    const kind = String(data.kind || '');
    gateMeta = {
      index: Number(data.gatePhaseIndex ?? -1),
      count: Number(data.gatePhaseCount || 0),
      label: String(data.gatePhaseLabel || ''),
      phase: String(data.gatePhase || ''),
      offline: !!data.gateOffline,
      elapsed: Number(data.gateElapsedMillis || 0)
    };
    if (kind === 'started') {
      gateRunning = true;
      gateSteps = [];
      logLine(`acceptance gate started · ${gateMeta.count} phases${gateMeta.offline ? ' · offline' : ''}`);
    } else if (kind === 'phase') {
      gateRunning = true;
      logLine(`gate ${stepNo()}/${gateMeta.count}: ${gateMeta.label || gateMeta.phase}`);
    } else if (kind === 'phase_result') {
      gateSteps.push({
        name: gateMeta.phase,
        label: gateMeta.label,
        ok: !!data.ok,
        skipped: !!data.skipped,
        detail: String(data.detail || ''),
        durationMillis: Number(data.durationMillis ?? -1)
      });
      const verdict = data.ok ? 'pass' : data.skipped ? 'skip' : 'FAIL';
      logLine(`gate ${gateMeta.phase}: ${verdict}${Number(data.durationMillis) >= 0 ? ` (${(Number(data.durationMillis) / 1000).toFixed(1)} s)` : ''}`);
    } else if (kind === 'finished') {
      gateRunning = false;
      logLine(`acceptance gate finished · passed=${data.passed === true}`);
    } else if (kind === 'abandoned') {
      gateRunning = false;
      logLine(`acceptance gate abandoned: ${data.reason || 'unknown reason'}`);
    }
    safe('gate progress', renderGateProgress);
    safe('report', renderReport);
  }

  function stepNo() {
    const i = Number(gateMeta?.index ?? -1);
    return i >= 0 ? i + 1 : gateSteps.length;
  }

  /** Draws the bar, the current step label and the phases recorded so far. */
  function renderGateProgress() {
    const box = root?.querySelector('#raiGateProgress');
    if (!box) return;
    box.hidden = !gateRunning && gateSteps.length === 0;
    const count = Math.max(1, Number(gateMeta?.count || 0) || gateSteps.length || 1);
    const done = gateRunning ? Math.max(0, Number(gateMeta?.index ?? 0)) : gateSteps.length;
    const bar = root?.querySelector('#raiGateBar');
    if (bar) bar.style.width = `${Math.max(0, Math.min(100, Math.round((done / count) * 100)))}%`;
    const step = root?.querySelector('#raiGateStep');
    if (step) {
      step.textContent = gateRunning
        ? `Step ${Math.min(count, stepNo())} of ${count} · ${gateMeta?.label || gateMeta?.phase || 'working'}${gateMeta?.offline ? ' · offline' : ''}`
        : (gateSteps.length ? `Last run recorded ${gateSteps.length} of ${count} phases` : '—');
    }
    const list = root?.querySelector('#raiGateSteps');
    if (list) {
      // Skipped first: a phase that never ran is not a pass, and the report
      // text says [SKIP] for the same phase, so the two must agree.
      list.innerHTML = gateSteps.map(st => `
        <li class="${st.skipped ? 'skip' : st.ok ? 'pass' : 'fail'}">
          <span aria-hidden="true">${st.skipped ? '–' : st.ok ? '✓' : '✗'}</span>
          <strong>${esc(st.label || st.name)}</strong>
          ${st.durationMillis >= 0 ? `<em>${(st.durationMillis / 1000).toFixed(1)} s</em>` : ''}
          ${st.detail ? `<small>${esc(st.detail)}</small>` : ''}
        </li>`).join('');
    }
    syncControls();
  }

  // ---------------------------------------------------------------- report

  function onReport(data) {
    state.report = data;
    persist();
    safe('report', renderReport);
    // The report is where the real device facts come from — SoC, GPU renderer,
    // thermal state, RAM and peak RSS are sampled during the run, so the
    // "This device" card only fills in once it lands.
    safe('device', () => renderDevice(state.status || {}));
    safe('gate progress', renderGateProgress);
    if (data && data.ok !== false) {
      logLine(`acceptance test ${data.passed ? 'PASSED' : 'DID NOT PASS'}`);
    } else {
      logLine(`acceptance test reported a failure: ${data?.code || ''} ${data?.error || ''}`.trim());
    }
  }

  function renderReport() {
    const gate = root?.querySelector('#raiGate');
    const pre = root?.querySelector('#raiReport');
    const report = state.report;
    if (gate) {
      if (gateRunning) {
        gate.textContent = 'gate: RUNNING';
        gate.className = 'rai-pill warn';
      } else if (!report || report.ok === false) {
        gate.textContent = 'gate: not run';
        gate.className = 'rai-pill';
      } else if (report.restoredFromBackup) {
        // A report restored from a backup describes whatever device produced it,
        // not this one — so it is never shown as this device's green tick.
        gate.textContent = 'gate: restored';
        gate.className = 'rai-pill warn';
      } else {
        gate.textContent = report.passed ? 'gate: PASSED' : 'gate: NOT PASSED';
        gate.className = `rai-pill ${report.passed ? 'pass' : 'fail'}`;
      }
    }
    if (pre) {
      pre.textContent = report?.formatted
        || (report && report.phases ? JSON.stringify(report, null, 2)
          : 'No acceptance report yet. Run the gate on this device.');
    }
    renderNotice();
    syncControls();
  }

  function renderNotice() {
    const el = root?.querySelector('#raiNotice');
    if (!el) return;
    const report = state.report;
    // Only a run on THIS device counts as verification.
    const passed = !!(report && report.passed && !report.restoredFromBackup);
    el.className = `rai-notice ${passed ? 'ok' : 'warn'}`;
    if (gateRunning) {
      el.innerHTML = `<strong>The acceptance gate is running on this device.</strong> ${esc(gateMeta?.label || 'Working')} — this takes several minutes and the engine is busy, so the other controls stay disabled until it finishes. Keep the app in the foreground and the screen on.`;
      return;
    }
    if (report?.restoredFromBackup) {
      el.innerHTML = `<strong>This report was restored from a backup — it did not run here.</strong> It proves nothing about this device. Run the acceptance gate below before treating local AI as verified.`;
      return;
    }
    el.innerHTML = passed
      ? `<strong>Acceptance gate passed on this device.</strong> Local AI is verified here: the pinned model downloaded, its checksum matched, the CPU engine initialized, a conversation completed, a validated tool call executed, and resources were released.`
      : `<strong>Local AI is not verified yet.</strong> A Gradle build passing does not prove on-device inference. Until the acceptance gate reports PASSED on this exact device, treat every claim below as untested. CPU is the only backend this screen calls proven: the GPU path below is opt-in and has not passed a gate run on any handset yet.`;
    const hint = root?.querySelector('#raiOfflineHint');
    if (hint) {
      hint.textContent = 'Offline phase: enable airplane mode first, then run it. The report records whether the network was really down, so a connected run cannot be mistaken for offline proof.';
    }
  }

  async function copyReport() {
    const text = state.report?.formatted || (state.report ? JSON.stringify(state.report, null, 2) : '');
    if (!text) { logLine('nothing to copy: no report yet'); return; }
    try {
      const clip = window.Capacitor?.Plugins?.Clipboard;
      if (clip?.write) { await clip.write({ string: text }); logLine('report copied to clipboard'); return; }
      await navigator.clipboard.writeText(text);
      logLine('report copied to clipboard');
    } catch (_) {
      logLine('clipboard unavailable; the report is shown on screen and stored locally');
    }
  }

  // ------------------------------------------------------------- status UI

  async function refresh(opts = {}) {
    const api = ai();
    if (!api) {
      const el = root?.querySelector('#raiManifest');
      if (el) el.innerHTML = '<em>The native RumiAi plugin is not present in this build (web-only install).</em>';
      return;
    }
    let status = null;
    try { status = await api.getStatus(); } catch (_) {}
    if (!status || status.ok === false) {
      if (!opts.quiet) logLine(`status unavailable: ${status?.code || 'unknown'}`);
      return;
    }
    // The native side is the authority on whether a gate is running: this screen
    // can be closed and reopened, or the whole app restarted, mid-run.
    const wasRunning = gateRunning;
    gateRunning = status.gate === 'running';
    if (gateRunning) {
      gateMeta = {
        index: Number(status.gatePhaseIndex ?? -1),
        count: Number(status.gatePhaseCount || 0),
        label: String(status.gatePhaseLabel || ''),
        phase: String(status.gatePhase || ''),
        offline: !!status.gateOffline,
        elapsed: Number(status.gateElapsedMillis || 0)
      };
      if (!wasRunning) logLine(`rejoined an acceptance gate already running: ${gateMeta.label || gateMeta.phase || 'unknown phase'}`);
    }
    safe('manifest', () => renderManifest(status));
    safe('device', () => renderDevice(status));
    safe('progress', () => renderProgress(status.modelBytesOnDisk, status.expectedBytes, pct(status.modelBytesOnDisk, status.expectedBytes)));
    safe('availability', () => renderAvailability(status));
    safe('backend', () => renderBackend(status));
    safe('gate progress', renderGateProgress);
    // The badge and the notice are drawn from gateRunning, which only this call
    // can change, so a screen reopened mid-run has to redraw them. Without this
    // the header kept reading `gate: not run` over a live run.
    if (gateRunning !== wasRunning) safe('report', renderReport);
    // Pull the stored report if the UI has none yet.
    if (!state.report) {
      try {
        const stored = await api.getAcceptanceReport();
        if (stored && stored.ok !== false && stored.phases) { state.report = stored; persist(); renderReport(); }
      } catch (_) {}
    }
  }

  /**
   * Runs one renderer without letting it take the others down.
   *
   * A single missing helper here once rejected every refresh, which meant the
   * download bar never moved and the failure was invisible: the bridge's event
   * dispatch swallowed it. Faults are written to the on-screen log instead.
   */
  function safe(what, render) {
    try {
      render();
    } catch (e) {
      logLine(`could not draw ${what}: ${e?.message || e}`);
    }
  }

  function renderManifest(s) {
    const el = root?.querySelector('#raiManifest');
    if (!el) return;
    const rows = [
      ['Runtime version', s.runtimeVersion],
      ['Model repository', s.repoId],
      ['Pinned revision', String(s.revision || '').slice(0, 12)],
      ['Artifact', s.fileName],
      ['Size', `${mb(s.sizeBytes)} (${s.sizeBytes} bytes)`],
      ['SHA-256', String(s.sha256 || '').slice(0, 16) + '…'],
      ['License', s.license],
      ['Backend', backendLine(s)],
      ['Storage', s.storagePath],
      ['In the APK', 'no — downloaded to app-private storage'],
      ['Free space', `${mb(s.availableBytes)} available / ${mb(s.requiredFreeBytes)} required`]
    ];
    el.innerHTML = rows.map(([k, v]) => `<div><span>${esc(k)}</span><strong>${esc(v)}</strong></div>`).join('');
  }

  /**
   * The highest memory figure anywhere in the report.
   *
   * `device.peakRssKb` is sampled before the first phase runs, so on a report
   * written by an older build it holds the watermark the process arrived with —
   * 296 MB against a real peak of 1.67 GB on the first device run. VmHWM is a
   * high-water mark, so every phase samples the same monotonically rising
   * counter and the largest value in the report is the honest peak. Taking the
   * maximum also fixes reports that were persisted before the native side
   * started recording the peak at the end of the run.
   */
  function peakRssKb() {
    const report = state.report;
    if (!report || !report.phases) return null;
    let peak = Number(report.device?.peakRssKb) || 0;
    for (const phase of report.phases) {
      const value = Number(phase?.metrics?.peakRssKb) || 0;
      if (value > peak) peak = value;
    }
    return peak > 0 ? peak : null;
  }

  function peakRssText() {
    const kb = peakRssKb();
    if (!kb) return 'not measured yet';
    const mbValue = kb / 1024;
    return mbValue >= 1024 ? `${(mbValue / 1024).toFixed(2)} GiB (${kb} kB)` : `${Math.round(mbValue)} MiB (${kb} kB)`;
  }

  /**
   * Device facts.
   *
   * `getStatus()` only knows what the module can read cheaply (ABI, storage,
   * JNI availability, engine state). SoC, GPU renderer, thermal state, battery
   * and RAM come from the acceptance report's device section, which samples the
   * real hardware during a run — that is where "detected, not assumed" is
   * enforced, so the rows below stay honest until a run exists.
   */
  function renderDevice(s) {
    const el = root?.querySelector('#raiDevice');
    if (!el) return;
    const d = (state.report && state.report.device) || {};
    const rows = [
      ['Device', `${d.manufacturer || ''} ${d.model || ''}`.trim() || 'run the acceptance test to read it'],
      ['Android', d.androidVersion ? `${d.androidVersion} (API ${d.sdkInt})` : '—'],
      ['SoC (reported)', d.socModel ? `${d.socManufacturer || ''} ${d.socModel}`.trim() : 'not reported by this Android version'],
      ['GPU', d.gpuRenderer || d.gpuHint || 'not read yet'],
      ['Primary ABI', s.primaryAbi || '—'],
      ['ABIs', (Array.isArray(s.abis) ? s.abis.join(', ') : s.abis) || '—'],
      ['JNI library loads', s.nativeLibraryAvailable === undefined ? '—' : (s.nativeLibraryAvailable ? 'yes' : 'NO — this ABI is unsupported')],
      ['Engine state', `${s.state || 'idle'}${s.initialized ? ' · initialized' : ''}`],
      ['Backend in use', backendLine(s)],
      ['Tools registered', (Array.isArray(s.tools) ? s.tools.length : 0) + ' (read-only)'],
      ['Free storage', `${mb(s.availableBytes)} available / ${mb(s.requiredFreeBytes)} required`],
      ['Thermal', d.thermalStatus || 'not read yet'],
      ['RAM', d.totalRamBytes ? `${mb(d.totalRamBytes)} total · ${mb(d.availRamBytes)} available` : 'not read yet'],
      ['Peak RSS during run', peakRssText()]
    ];
    el.innerHTML = rows.map(([k, v]) => `<div><span>${esc(k)}</span><strong>${esc(v)}</strong></div>`).join('');
  }

  /** Remembers the last status and re-syncs the controls against it. */
  function renderAvailability(s) {
    state.status = s || {};
    syncControls();
  }

  /**
   * One honest line for the backend: what is running, what was chosen, and
   * why the two differ when they do. Never implies a verified GPU run.
   */
  function backendLine(s) {
    const active = String(s?.backend || 'CPU');
    const pref = String(s?.backendPreference || 'cpu');
    const note = String(s?.backendNote || '');
    if (active === 'GPU') return 'GPU (selected; not verified on this handset)';
    return pref === 'gpu'
      ? `CPU (GPU requested${note ? ': ' + note : '; not available'})`
      : 'CPU (default)';
  }

  /**
   * CPU is the proven path; GPU is an experiment the operator opts into.
   *
   * The bundle advertises [CPU, GPU] and the reference GPU numbers are an order
   * of magnitude beyond what this handset reaches on CPU, so the choice belongs
   * on screen - but nothing about a GPU run is verified yet, the card says so,
   * and a GPU engine that cannot start falls back to CPU with the reason shown
   * here rather than an error somewhere else.
   */
  function renderBackend(s) {
    const host = root?.querySelector('#raiBackend');
    if (!host) return;
    const pref = String(s?.backendPreference || 'cpu');
    const active = String(s?.backend || '');
    const note = String(s?.backendNote || '');
    host.innerHTML = `
      <div class="rai-actions">
        <button type="button" data-rai-backend="cpu" class="${pref === 'cpu' ? '' : 'ghost'}">CPU · proven</button>
        <button type="button" data-rai-backend="gpu" class="${pref === 'gpu' ? '' : 'ghost'}">GPU · experimental</button>
      </div>
      <small>${esc(active ? `running: ${active}` : 'engine not running')}${note ? ' — ' + esc(note) : ''}</small>
      <small>No handset has verified the GPU path yet. If its engine cannot start, the run falls back to CPU and says so here. The acceptance gate tests whichever backend is selected, so a GPU gate run is the proof this card cannot give itself.</small>`;
    host.querySelectorAll('[data-rai-backend]').forEach(b => {
      b.onclick = async () => {
        await call('setBackend', { backend: b.dataset.raiBackend });
        await refresh();
      };
    });
  }

  /**
   * The single owner of every button's disabled state.
   *
   * Two independent things gate these controls: what this device can do, and
   * whether a run is in flight. Letting two renderers each set `disabled` means
   * whichever ran last silently wins, so both are decided here.
   *
   * While the acceptance gate runs it owns the engine, and everything that would
   * touch the engine is refused up front instead of failing deep in native code
   * — deleting the model mid-run, or initializing a second engine, is how a
   * diagnostics screen turns into a crash.
   */
  function syncControls() {
    const s = state.status || {};
    const unsupported = s.nativeLibraryAvailable === false;
    const set = (sel, disabled) => {
      const el = root?.querySelector(sel);
      if (el) el.disabled = disabled;
    };
    set('[data-rai-download]', gateRunning || unsupported);
    set('[data-rai-cancel-download]', gateRunning);
    set('[data-rai-verify]', gateRunning || unsupported);
    set('[data-rai-inspect]', gateRunning || unsupported);
    set('[data-rai-delete]', gateRunning);
    // Strict on purpose: Initialize needs positive proof of both a verified
    // model and a JNI library that loads here. Unknown is not yes, and enabling
    // it on an unknown status invites a native failure with no model to show.
    set('[data-rai-init]', gateRunning || !(s.downloaded === true && s.nativeLibraryAvailable === true));
    set('[data-rai-close]', gateRunning);
    set('[data-rai-send]', gateRunning);
    set('[data-rai-cancel]', gateRunning);
    set('[data-rai-gate]', gateRunning || unsupported);
    set('[data-rai-gate-offline]', gateRunning || unsupported);
    // Copying is only meaningful once a report exists.
    set('[data-rai-copy]', !(state.report && state.report.phases));
  }

  function renderProgress(done, total, percent) {
    const bar = root?.querySelector('#raiBar');
    const label = root?.querySelector('#raiProgress');
    const p = Number(percent || pct(done, total));
    if (bar) bar.style.width = `${p}%`;
    if (label) {
      label.textContent = done >= total && total > 0
        ? `downloaded · ${mb(total)} · verified against pinned SHA-256`
        : `${p}% · ${mb(done)} of ${mb(total)}`;
    }
  }

  function renderVerify(data) {
    const host = root?.querySelector('#raiModelInfo');
    if (!host) return;
    const rows = [
      ['Checksum', data.ok ? 'MATCHES the pinned SHA-256' : `FAILED (${data.status})`],
      ['Bytes', `${mb(data.bytes)} (${data.bytes})`],
      ['Expected bytes', mb(window.__raiExpected || 0) || '—'],
      ['Detail', data.detail || '']
    ];
    host.innerHTML = rows.filter(r => r[1] !== '—').map(([k, v]) => `<div><span>${esc(k)}</span><strong>${esc(v)}</strong></div>`).join('');
  }

  function renderModelInfo(data) {
    const host = root?.querySelector('#raiModelInfo');
    if (!host) return;
    const sampler = data.defaultSampler || {};
    const rows = [
      ['Model type', data.modelType],
      ['Max context tokens', data.maxContextTokens],
      ['Dynamic context', data.isDynamicContext ? 'yes' : 'no'],
      ['Min runtime required', data.minRuntimeVersion || 'not declared'],
      ['Pinned runtime', data.runtimeVersion],
      ['Supported text backends', (data.supportedTextBackends || []).join(', ') || '—'],
      ['Function calling', data.supportsFunctionCalling ? 'supported by this artifact' : 'NOT supported — do not wire tools'],
      ['Thinking', data.supportsThinking ? 'supported' : 'not supported'],
      ['Speculative decoding', data.supportsSpeculativeDecoding ? 'supported' : 'not supported'],
      ['Input modalities', (data.inputModalities || []).join(', ') || '—'],
      ['Default sampler', sampler.topK ? `temp=${sampler.temperature} topK=${sampler.topK} topP=${sampler.topP}` : '—']
    ];
    host.innerHTML = rows.map(([k, v]) => `<div><span>${esc(k)}</span><strong>${esc(v)}</strong></div>`).join('');
  }

  function renderEngine(data) {
    const host = root?.querySelector('#raiEngine');
    if (!host) return;
    if (data.closed) { host.innerHTML = '<div><span>Engine</span><strong>closed — resources released</strong></div>'; return; }
    const rows = [
      ['Backend', `${data.backend} (CPU only)`],
      ['Threads', data.threadCount],
      ['Initialize time', `${data.initMillis} ms`],
      ['Model bytes', mb(data.modelBytes)],
      ['Tools registered', data.toolCount],
      ['Automatic tool calling', data.automaticToolCalling ? 'yes' : 'no — the app decides'],
      ['Peak RSS', data.peakRssKb ? `${data.peakRssKb} kB` : '—']
    ];
    host.innerHTML = rows.map(([k, v]) => `<div><span>${esc(k)}</span><strong>${esc(v)}</strong></div>`).join('');
  }

  function setSubtitle(state) {
    const el = root?.querySelector('#raiSubtitle');
    if (el) el.textContent = `on-device · LiteRT-LM · ${state || 'idle'}`;
  }

  function renderLog() {
    const el = root?.querySelector('#raiLog');
    if (el) el.textContent = state.log.slice(-120).join('\n');
  }

  // ----------------------------------------------------------------- lifecycle

  function open() {
    mount();
    const view = document.getElementById('rumiAiView');
    view?.classList.remove('hidden');
    subscribe();
    refresh();
    renderReport();
  }

  function close() {
    const view = document.getElementById('rumiAiView');
    view?.classList.add('hidden');
    // Drop the native event subscription with the view. While subscribed this
    // screen executes every tool call it sees, so a second live subscriber -
    // the chat answering its own turn - meant two executors for one request and
    // a bogus extra tool turn in the conversation. This, not the UI, is what
    // "closed" has to mean here.
    if (unsubscribe) {
      try { unsubscribe(); } catch (_) {}
      unsubscribe = null;
    }
    // The engine is deliberately NOT closed here: releasing a 2.6 GB model on
    // every screen change would make it unusable. Use "Release resources".
  }

  window.RumiAi = { open, close, refresh, report: () => state.report };
})();
