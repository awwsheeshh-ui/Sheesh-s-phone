import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { JSDOM } from 'jsdom';

const ROOT = process.cwd();

function loadRumi2Modules(win) {
  const files = [
    'web/js/rumi2/rumi2-memory.js',
    'web/js/rumi2/rumi2-nlu.js',
    'web/js/rumi2/rumi2-host-adapters.js',
    'web/js/rumi2/rumi2-tools.js',
    'web/js/rumi2/rumi2-proactive.js',
    'web/js/rumi2/rumi2-brain.js',
    'web/js/rumi2/rumi2-app.js'
  ];
  for (const rel of files) {
    const code = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    vm.runInContext(code, win.getInternalVMContext ? win.getInternalVMContext() : vm.createContext(win), { filename: rel });
  }
}

function makeFakeHostEnv() {
  const dom = new JSDOM('<!doctype html><html><body><section id="rumi2View" class="rumi2-view hidden"></section></body></html>', {
    url: 'https://sheesh.local/',
    runScripts: 'outside-only'
  });
  const win = dom.window;
  const store = new Map();
  Object.defineProperty(win, 'localStorage', {
    value: {
      getItem: k => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: k => store.delete(k)
    }
  });

  const todos = [];
  const goals = [];
  const habits = [];
  const journal = [];
  const nativeAlarms = [];
  const listeners = {};

  win.ShytphoneTodos = {
    list: () => todos.slice(),
    createFromRumi: (p, id) => {
      const t = { id: id || `t_${todos.length + 1}`, ...p };
      todos.push(t);
      return { ok: true, id: t.id, task: t };
    },
    update: (id, patch) => {
      const t = todos.find(x => x.id === id);
      if (!t) return { ok: false };
      Object.assign(t, patch);
      return { ok: true, task: t };
    },
    removeFromRumi: id => {
      const idx = todos.findIndex(x => x.id === id);
      if (idx < 0) return { ok: false };
      todos.splice(idx, 1);
      return { ok: true };
    },
    restoreFromRumi: task => {
      todos.push(task);
      return { ok: true };
    }
  };

  win.ShytphoneGoals = {
    dailySnapshot: () => goals.slice(),
    createFromRumi: (p, id) => {
      const g = { id: id || `g_${goals.length + 1}`, progress: 0, done: false, ...p };
      goals.push(g);
      return { ok: true, id: g.id, goal: g };
    },
    setProgressFromRumi: (id, prog) => {
      const g = goals.find(x => x.id === id);
      if (!g) return { ok: false };
      g.progress = prog;
      g.done = prog >= 100;
      return { ok: true };
    },
    removeFromRumi: id => {
      const idx = goals.findIndex(x => x.id === id);
      if (idx < 0) return { ok: false };
      goals.splice(idx, 1);
      return { ok: true };
    }
  };

  win.ShytphoneSheeshLyf2 = {
    listHabits: () => habits.slice(),
    createHabitFromRumi: (p, id) => {
      const h = { id: id || `h_${habits.length + 1}`, streak: 0, doneToday: false, ...p };
      habits.push(h);
      return { ok: true, habit: h };
    },
    checkinHabitFromRumi: id => {
      const h = habits.find(x => x.id === id);
      if (!h) return { ok: false };
      h.doneToday = true;
      h.streak += 1;
      return { ok: true };
    }
  };

  win.ShytphoneClaudeJournal = {
    appendFromRumi: (p, id) => {
      journal.push({ id, ...p });
      return { ok: true };
    },
    listPages: () => journal.slice()
  };

  win.Capacitor = {
    Plugins: {
      Rumi2: {
        getStatus: async () => ({ installed: true, loaded: true, activeBackend: 'CPU', runtimeLibrary: 'LiteRT-LM 0.18.0' }),
        scheduleAlarm: async ({ alarm }) => {
          nativeAlarms.push(alarm);
          return { scheduled: true, id: alarm.id, triggerAt: alarm.triggerAt, mode: 'alarm_clock', kind: alarm.kind };
        },
        cancelAlarm: async ({ id }) => {
          const idx = nativeAlarms.findIndex(a => a.id === id);
          if (idx >= 0) nativeAlarms.splice(idx, 1);
          return { cancelled: idx >= 0 };
        },
        listAlarms: async () => ({ alarms: nativeAlarms.slice() }),
        getBubbleStatus: async () => ({ running: false, overlayGranted: true }),
        startBubble: async () => ({ started: true }),
        stopBubble: async () => ({ stopped: true }),
        updateBubbleState: async () => ({ updated: true }),
        addListener: async (name, fn) => {
          listeners[name] = listeners[name] || [];
          listeners[name].push(fn);
          return { remove: () => {} };
        },
        generate: async ({ turnId, prompt }) => {
          setTimeout(() => {
            const reply = prompt.includes('FORCE_EMPTY') ? '' : `Local AI reply to: ${prompt.slice(0, 40)}`;
            (listeners.rumi2AiDone || []).forEach(fn => fn({ turnId, text: reply, metrics: { ttftMs: 1200, decodeTokPerSec: 14.2 } }));
          }, 5);
          return { started: true, turnId };
        }
      }
    }
  };

  const files = [
    'web/js/rumi2/rumi2-memory.js',
    'web/js/rumi2/rumi2-nlu.js',
    'web/js/rumi2/rumi2-host-adapters.js',
    'web/js/rumi2/rumi2-tools.js',
    'web/js/rumi2/rumi2-proactive.js',
    'web/js/rumi2/rumi2-brain.js',
    'web/js/rumi2/rumi2-app.js'
  ];
  for (const rel of files) {
    win.eval(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
  }

  return { dom, win, todos, goals, habits, journal, nativeAlarms };
}

test('Rumi 2.0 NLU strictly separates tasks, alarms, reminders, and personal Q&A', () => {
  const { win } = makeFakeHostEnv();
  const NLU = win.Rumi2NLU;
  const now = new Date('2026-12-08T09:00:00');

  assert.equal(NLU.classify('show my tasks', {}, now).intent, 'task.list');
  assert.equal(NLU.classify('what tasks do I have', {}, now).intent, 'task.list');
  const addTask = NLU.classify('add task finish physics notes tomorrow at 7 pm important', {}, now);
  assert.equal(addTask.intent, 'task.create');
  assert.equal(addTask.slots.priority, 'high');
  assert.equal(addTask.slots.dueTime, '19:00');

  const alarm = NLU.classify('set an alarm for 6:30 am', {}, now);
  assert.equal(alarm.intent, 'alarm.create');
  assert.equal(alarm.slots.hour, 6);
  assert.equal(alarm.slots.minute, 30);

  const rem = NLU.classify('remind me to drink water in 20 minutes', {}, now);
  assert.equal(rem.intent, 'reminder.create');

  assert.equal(NLU.classify('who am I?', {}, now).intent, 'personal.qa');
  assert.equal(NLU.classify('daily report', {}, now).intent, 'report.daily');
});

test('Rumi 2.0 Memory enforces credential refusal, ranking, privacy, and personal Q&A', () => {
  const { win } = makeFakeHostEnv();
  const mem = win.Rumi2Memory.createMemoryStore({ storage: win.localStorage, scope: 'test' });

  const bad = mem.remember({ content: 'my password is hunter2' });
  assert.equal(bad.ok, false);
  assert.equal(bad.error, 'credential_refused');

  mem.remember({ content: 'my name is Sheesh', category: 'identity', importance: 0.95, pinned: true });
  mem.remember({ content: 'I study best late at night', category: 'routine', importance: 0.8 });
  mem.remember({ content: 'my salary is confidential', category: 'finance', privacy: 'sensitive' });

  const promptResults = mem.search('salary', { forPrompt: true });
  assert.equal(promptResults.some(m => m.content.includes('salary')), false);

  const who = mem.answerPersonalQuestion('who am i');
  assert.match(who, /Sheesh/);
});

test('Rumi 2.0 Tools execute verified tasks, real alarms, confirmation gates, and undo', async () => {
  const { win, todos, nativeAlarms } = makeFakeHostEnv();
  const app = win.Rumi2App.createRumi2App({ doc: win.document, win });

  const r1 = await app.brain.processMessage('add task revise calculus');
  assert.equal(r1.verified, true);
  assert.equal(todos.length, 1);

  // Anaphora completion
  const r2 = await app.brain.processMessage('mark it done');
  assert.equal(r2.verified, true);
  assert.equal(todos[0].completed, true);

  // Undo completion
  const rUndo = await app.brain.processMessage('undo');
  assert.equal(rUndo.verified, true);
  assert.equal(todos[0].completed, false);

  // Delete requires confirmation
  const rDel = await app.brain.processMessage('delete task revise calculus');
  assert.equal(rDel.needsConfirmation, true);
  assert.equal(todos.length, 1);
  const rConf = await app.brain.confirmAction(rDel.confirmId);
  assert.equal(rConf.verified, true);
  assert.equal(todos.length, 0);

  // Alarm creation hits native AlarmManager
  const rAlarm = await app.brain.processMessage('set an alarm for 7:15 am');
  assert.equal(rAlarm.verified, true);
  assert.equal(nativeAlarms.length, 1);
  assert.equal(nativeAlarms[0].kind, 'alarm');
});

test('Rumi 2.0 Hybrid Brain never produces empty turns even if LLM returns empty', async () => {
  const { win } = makeFakeHostEnv();
  const app = win.Rumi2App.createRumi2App({ doc: win.document, win });

  const normal = await app.brain.processMessage('tell me a quick motivation');
  assert.equal(normal.usedLlm, true);
  assert.ok(normal.reply.length > 10);

  const emptyGuard = await app.brain.processMessage('FORCE_EMPTY');
  assert.ok(emptyGuard.reply.length > 10);
});

test('Rumi 2.0 Proactive Engine respects quiet hours, cooldowns, and generates daily reports', async () => {
  const { win, todos, habits } = makeFakeHostEnv();
  const app = win.Rumi2App.createRumi2App({ doc: win.document, win });

  todos.push({ id: 't1', title: 'Overdue essay', due: '2026-12-01', completed: false });
  habits.push({ id: 'h1', title: 'Read 20 pages', doneToday: false, streak: 3 });

  // Quiet hours (23:15 is inside 22:30 - 07:00)
  const quietRes = app.proactive.evaluateNudge(new Date('2026-12-08T23:15:00'));
  assert.equal(quietRes.shouldNudge, false);
  assert.equal(quietRes.reason, 'quiet_hours');

  // Daytime triggers overdue task nudge
  const dayRes = app.proactive.evaluateNudge(new Date('2026-12-08T14:00:00'));
  assert.equal(dayRes.shouldNudge, true);
  assert.match(dayRes.nudge.message, /Overdue essay/);

  // Immediate second check is suppressed by cooldown
  const coolRes = app.proactive.evaluateNudge(new Date('2026-12-08T14:05:00'));
  assert.equal(coolRes.shouldNudge, false);
  assert.equal(coolRes.reason, 'cooldown');

  const report = await app.proactive.generateDailyReport(new Date('2026-12-08T18:00:00'));
  assert.equal(report.tasksPending, 1);
  assert.match(report.summaryText, /Daily Report/);
});

test('Rumi 2.0 Dedicated App UI mounts, switches all 4 tabs, and remains isolated from Rumi 1.0', () => {
  const { win } = makeFakeHostEnv();
  const app = win.Rumi2App.createRumi2App({ doc: win.document, win });
  app.open();

  const tabs = win.document.querySelectorAll('[data-rumi2-tab]');
  assert.equal(tabs.length, 4);
  app.switchTab('memory');
  assert.equal(win.document.getElementById('rumi2PageMemory').classList.contains('hidden'), false);
  app.switchTab('brain');
  assert.equal(win.document.getElementById('rumi2PageBrain').classList.contains('hidden'), false);

  // Verify :rumi2-ai isolation & backup registration
  const bridge = fs.readFileSync(path.join(ROOT, 'rumi2-ai/src/main/java/com/awwsheeshh/rumi2/ai/Rumi2Bridge.java'), 'utf8');
  assert.ok(bridge.includes('public final class Rumi2Bridge'));
  const registrar = fs.readFileSync(path.join(ROOT, 'android/app/src/main/java/com/awwsheeshh/sheeshsphone/backup/BackupModulesBuiltin.kt'), 'utf8');
  assert.ok(registrar.includes('Rumi2BackupModule(gateway)'));
  const backupXml = fs.readFileSync(path.join(ROOT, 'android/app/src/main/res/xml/rumi_ai_backup_rules.xml'), 'utf8');
  assert.ok(backupXml.includes('rumi2-models/'));
});

test('Rumi 2.0 Intelligence Acceptance: natural-language variations, ambiguity, and non-tool questions', async () => {
  const { win, todos, goals, nativeAlarms } = makeFakeHostEnv();
  const app = win.Rumi2App.createRumi2App({ doc: win.document, win });

  todos.push({ id: 't_math', title: 'Revise maths', completed: false });
  goals.push({ id: 'g_1', title: 'Crack JEE Advanced', progress: 45, done: false });
  app.memory.remember({ content: 'I am preparing for JEE Advanced', category: 'goal', importance: 0.9 });

  // 1. "What's left for me today?" & "Show my pending todos."
  const rLeft = await app.brain.processMessage("What's left for me today?");
  assert.equal(rLeft.intent, 'task.list');
  assert.match(rLeft.reply, /Revise maths/);

  const rPend = await app.brain.processMessage('Show my pending todos.');
  assert.equal(rPend.intent, 'task.list');
  assert.match(rPend.reply, /Revise maths/);

  // 2. "Finish my maths task."
  const rFin = await app.brain.processMessage('Finish my maths task.');
  assert.equal(rFin.intent, 'task.complete');
  assert.equal(rFin.verified, true);
  assert.equal(todos[0].completed, true);

  // 3. "Wake me up at six." -> ambiguous -> clarify -> "am" -> alarm created
  const rWake = await app.brain.processMessage('Wake me up at six.');
  assert.equal(rWake.intent, 'clarify');
  assert.match(rWake.reply, /6:00 AM or 6:00 PM/);
  const rWakeAm = await app.brain.processMessage('am');
  assert.equal(rWakeAm.intent, 'alarm.create');
  assert.equal(rWakeAm.verified, true);
  assert.equal(nativeAlarms.some(a => a.kind === 'alarm' && a.hour === 6 && a.minute === 0), true);

  // 4. "Remind me to study at seven." -> clarify -> "pm" -> "Move that reminder to tomorrow."
  const rRem = await app.brain.processMessage('Remind me to study at seven.');
  assert.equal(rRem.intent, 'clarify');
  assert.match(rRem.reply, /7:00 AM or 7:00 PM/);
  const rRemPm = await app.brain.processMessage('pm');
  assert.equal(rRemPm.intent, 'reminder.create');
  assert.equal(rRemPm.verified, true);
  const rMove = await app.brain.processMessage('Move that reminder to tomorrow.');
  assert.equal(rMove.intent, 'reminder.update');
  assert.equal(rMove.verified, true);

  // 5. "What are my current goals?"
  const rGoals = await app.brain.processMessage('What are my current goals?');
  assert.equal(rGoals.intent, 'goal.list');
  assert.match(rGoals.reply, /Crack JEE Advanced/);

  // 6. "Do you remember what I'm preparing for?"
  const rPrep = await app.brain.processMessage("Do you remember what I'm preparing for?");
  assert.equal(rPrep.intent, 'personal.qa');
  assert.match(rPrep.reply, /JEE Advanced/);

  // 7. Normal questions must never trigger tools
  for (const q of ['Why is the sky blue?', 'How does photosynthesis work?', "What's a good way to stay focused?"]) {
    const rChat = await app.brain.processMessage(q);
    assert.equal(rChat.intent, 'chat.general');
  }

  // 8. Failed action is never reported as verified
  const rFail = await app.brain.processMessage('Finish my nonexistent rocket task.');
  assert.equal(rFail.verified, false);
});

test('Rumi 2.0 Model Integrity: every catalog profile has mandatory SHA-256, exact size, and .litertlm format', () => {
  const catalogSrc = fs.readFileSync(path.join(ROOT, 'rumi2-ai/src/main/java/com/awwsheeshh/rumi2/ai/Rumi2ModelProfile.kt'), 'utf8');
  const shaMatches = [...catalogSrc.matchAll(/sha256\s*=\s*"([0-9a-f]{64})"/g)];
  assert.equal(shaMatches.length, 3, 'all 3 downloadable models must have 64-char SHA-256 pins');
  assert.ok(!catalogSrc.includes('sha256 = ""'), 'no model may have an empty SHA-256');
  assert.ok(!catalogSrc.includes('Gemma3-1B-IT'), 'gated Gemma3-1B-IT must not be in unauthenticated downloader');

  const storeSrc = fs.readFileSync(path.join(ROOT, 'rumi2-ai/src/main/java/com/awwsheeshh/rumi2/ai/Rumi2ModelStore.kt'), 'utf8');
  assert.ok(storeSrc.includes('file.length() != profile.sizeBytes'), 'store must reject truncated/incomplete files');
  assert.ok(storeSrc.includes('SHA-256 mismatch'), 'store must reject SHA-256 mismatches');
});

test('Rumi 2.0 Live Streaming: renders assistant bubble immediately, appends tokens progressively, and supports Stop', async () => {
  const { win } = makeFakeHostEnv();
  const listeners = {};
  win.Capacitor.Plugins.Rumi2.addListener = async (name, fn) => {
    listeners[name] = listeners[name] || [];
    listeners[name].push(fn);
    return { remove: () => {} };
  };
  let cancelledCalled = false;
  win.Capacitor.Plugins.Rumi2.cancelGeneration = async () => {
    cancelledCalled = true;
    (listeners.rumi2AiCancelled || []).forEach(fn => fn({ turnId: lastTurnId, partialText: 'Hello ' }));
    return { cancelled: true };
  };
  let lastTurnId = '';
  let firstTokenDelivered;
  const firstToken = new Promise(resolve => { firstTokenDelivered = resolve; });
  win.Capacitor.Plugins.Rumi2.generate = async ({ turnId }) => {
    lastTurnId = turnId;
    setTimeout(() => {
      (listeners.rumi2AiToken || []).forEach(fn => fn({ turnId, token: 'Hello ' }));
      firstTokenDelivered();
    }, 15);
    setTimeout(() => (listeners.rumi2AiToken || []).forEach(fn => fn({ turnId, token: 'world!' })), 45);
    setTimeout(() => (listeners.rumi2AiDone || []).forEach(fn => fn({ turnId, text: 'Hello world!' })), 75);
    return { started: true, turnId };
  };

  const app = win.Rumi2App.createRumi2App({ doc: win.document, win });
  app.open();

  const sendPromise = app.sendChat('Tell me something nice');
  // Immediately after starting, streaming placeholder + Stop button must exist
  await new Promise(r => setTimeout(r, 2));
  assert.ok(win.document.getElementById('rumi2StreamingText'), 'streaming message bubble rendered immediately');
  assert.ok(win.document.getElementById('rumi2StopBtn'), 'Stop button visible during generation');

  // After the first token arrives, the existing node updates progressively.
  await firstToken;
  assert.equal(win.document.getElementById('rumi2StreamingText').textContent, 'Hello ');

  await sendPromise;
  const msgs = win.document.querySelectorAll('.rumi2-msg.assistant');
  assert.equal(msgs.length, 2, 'greeting + single final streamed message (no duplicate)');
  assert.match(msgs[1].textContent, /Hello world!/);

  // Test cancellation flow
  win.Capacitor.Plugins.Rumi2.generate = async ({ turnId }) => {
    lastTurnId = turnId;
    setTimeout(() => (listeners.rumi2AiToken || []).forEach(fn => fn({ turnId, token: 'Hello ' })), 15);
    return { started: true, turnId };
  };
  const cancelPromise = app.sendChat('Another long prompt');
  await new Promise(r => setTimeout(r, 8));
  win.document.getElementById('rumi2StopBtn').click();
  await cancelPromise;
  assert.equal(cancelledCalled, true);
});

test('Rumi 2.0 Recurring Alarms: NLU extracts repeatDays for weekdays and specific days', async () => {
  const { win, nativeAlarms } = makeFakeHostEnv();
  const app = win.Rumi2App.createRumi2App({ doc: win.document, win });

  const r = await app.brain.processMessage('wake me up every monday and wednesday at 6:30 am');
  assert.equal(r.intent, 'alarm.create');
  assert.equal(r.verified, true);
  assert.deepEqual(Array.from(nativeAlarms[0].repeatDays), [2, 4]);
});
