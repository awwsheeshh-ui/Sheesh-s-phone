/* Rumi action engine — safe, allow-listed execution of parsed intents.
 *
 * Guarantees:
 *  - Only intent types in HANDLERS can run. There is no eval, no SQL, no shell, no dynamic
 *    dispatch by model-supplied name. Intents come from rumi-intents.js (rules), never from raw
 *    LLM text.
 *  - Every action has a stable id (`a:<messageId>:<type>`). Running the same id twice returns the
 *    recorded result and does NOT mutate again (idempotency, also across restarts when a
 *    persistence adapter is supplied).
 *  - Risky actions (complete / update / delete / cancel / forget / progress) need confirmation,
 *    and confirmations expire.
 *  - Every mutating action records an Undo descriptor from a fixed allow-list of descriptor kinds.
 *  - Life data is mutated ONLY through the existing JS adapters (ShytphoneTodos, SheeshCore,
 *    ShytphoneGoals, ShytphoneClaudeJournal). Nothing here touches kv_store / app_snapshots.
 */
(function () {
  'use strict';

  const CONFIRM_TTL_MS = 5 * 60 * 1000;
  const UNDO_TTL_MS = 30 * 60 * 1000;
  const LEDGER_MAX = 100;
  const CONFIRM_REQUIRED = new Set(['todo.complete', 'todo.update', 'todo.delete', 'reminder.cancel', 'memory.forget', 'goal.progress']);
  const UNDO_KINDS = new Set(['memory.remove', 'memory.reremember', 'todo.remove', 'todo.restore', 'todo.set', 'goal.remove', 'goal.progress', 'habit.remove', 'habit.setlog', 'journal.remove', 'study.stop', 'nudges.restore']);

  const norm = s => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
  const words = s => norm(s).split(' ').filter(w => w.length > 1);

  /** True when a completion target is only filler words ("my todo", "hi todo", "it"). */
  const GENERIC_TARGET_WORDS = new Set(['todo', 'todos', 'to', 'do', 'task', 'tasks', 'it', 'my', 'the', 'hi', 'hey', 'a', 'an', 'list', 'item', 'items', 'thing', 'things', 'stuff', 'one', 'that', 'this', 'first', 'last', 'next', 'as', 'complete', 'completed', 'done', 'finished', 'off', 'of']);
  function isGenericTarget(query) {
    const rest = words(query).filter(w => !GENERIC_TARGET_WORDS.has(w));
    return rest.length === 0;
  }

  /** Find one item by loose title match. Returns {match} | {ambiguous:[...]} | {none:true}. */
  function matchItem(query, items, titleOf) {
    const q = norm(query); if (!q) return { none: true };
    const scored = items.map(item => {
      const t = norm(titleOf(item)); if (!t) return null;
      let score = 0;
      if (t === q) score = 3;
      else if (t.includes(q) || (q.length > 3 && q.includes(t))) score = 2;
      else { const qw = words(q), tw = new Set(words(t)); const hit = qw.filter(w => tw.has(w)).length; if (qw.length && hit / qw.length >= 0.6) score = 1 + hit / (qw.length + 1); }
      return score ? { item, score } : null;
    }).filter(Boolean).sort((a, b) => b.score - a.score);
    if (!scored.length) return { none: true };
    if (scored.length > 1 && scored[0].score === scored[1].score && scored[0].score < 3) return { ambiguous: scored.slice(0, 4).map(s => s.item) };
    return { match: scored[0].item };
  }

  const fmtWhen = (date, time) => [date, time].filter(Boolean).join(' ');
  const isoLocal = ms => new Date(ms).toISOString();

  function createActionEngine({ adapters = {}, persistence = null, now = () => Date.now(), uid = () => Math.random().toString(36).slice(2, 10) } = {}) {
    const A = adapters;
    let ledger = new Map(), pending = new Map(), undoStack = [], loaded = false;

    async function load() {
      if (loaded) return; loaded = true;
      try { const saved = persistence ? await persistence.load('actions') : null; if (Array.isArray(saved)) saved.slice(-LEDGER_MAX).forEach(e => e && e.id && ledger.set(e.id, e)); } catch (_) {}
      undoStack = [...ledger.values()].filter(e => e.state === 'done' && e.undo && UNDO_KINDS.has(e.undo.kind) && now() - e.at < UNDO_TTL_MS).map(e => e.id);
    }
    async function save() {
      if (!persistence) return;
      const entries = [...ledger.values()].slice(-LEDGER_MAX).map(e => ({ id: e.id, type: e.type, state: e.state, at: e.at, message: e.message, undo: e.undo || null }));
      try { await persistence.save('actions', entries); } catch (_) {}
    }
    const record = (id, patch) => { const e = { ...(ledger.get(id) || { id }), ...patch }; ledger.delete(id); ledger.set(id, e); while (ledger.size > LEDGER_MAX) ledger.delete(ledger.keys().next().value); return e; };
    const unavailable = what => ({ error: `${what} isn't available right now.` });

    const openTodos = () => (A.todos?.list?.() || []).filter(t => !t.completed);
    const taskLabel = t => t.title + (t.due ? ` (${fmtWhen(t.due, t.dueTime)})` : '');

    // ---- handlers: prepare(args, ctx) -> { error } | { clarify } | { info } | { summary, run } ----------
    const HANDLERS = {
      'memory.remember': args => !A.memory ? unavailable('Memory') : {
        summary: 'Remember that', async run(ctx) {
          const r = await A.memory.remember(args.text, { source: 'explicit' });
          if (!r.ok) return { message: r.error === 'credential_refused' ? 'I won’t store passwords, PINs or codes. A password manager is a safer place for those. 💜' : r.error === 'limit_reached' ? 'My memory list is full. Delete a few memories and I’ll save this.' : 'I couldn’t save that.', failed: true };
          if (r.duplicate) return { message: 'I already remember that. 💜' };
          const note = r.sensitive?.length ? ' This looks sensitive, so I kept it private to this device (not in backups).' : '';
          return { message: `Got it, I’ll remember: “${r.memory.text}”.${note}`, undo: { kind: 'memory.remove', id: r.memory.id } };
        }
      },
      'memory.forget': args => {
        if (!A.memory) return unavailable('Memory');
        const hits = A.memory.search(args.query, { limit: 3 });
        if (!hits.length) return { info: `I don’t have a memory matching “${args.query}”.` };
        if (hits.length > 1 && A.memory.list().length > 1) {
          const top = hits[0];
          if (hits[1] && norm(hits[1].text).includes(norm(args.query)) && norm(top.text).includes(norm(args.query))) return { clarify: 'Which memory? ' + hits.map(h => `“${h.text}”`).join(' or ') + '. Open Memory to delete a specific one.' };
        }
        const m = hits[0];
        return { summary: `Delete the memory “${m.text}”? Its content will be removed from this device.`, async run() {
          const r = await A.memory.remove(m.id);
          return r.ok ? { message: `Deleted. I no longer have “${m.text}”.`, undo: { kind: 'memory.reremember', text: m.text, category: m.category, private: m.private, pinned: m.pinned } } : { message: 'I couldn’t delete that.', failed: true };
        } };
      },
      'memory.list': () => !A.memory ? unavailable('Memory') : (() => {
        const items = A.memory.list({ includePrivate: true }).slice(0, 8);
        return { info: items.length ? 'Here’s what I remember:\n' + items.map(m => `• ${m.pinned ? '📌 ' : ''}${m.text}${m.private ? ' 🔒' : ''}`).join('\n') : 'I don’t have any saved memories yet. Say “remember that …” and I’ll keep it.' };
      })(),
      'memory.search': args => !A.memory ? unavailable('Memory') : (() => {
        const items = A.memory.search(args.query, { limit: 5 });
        return { info: items.length ? `About “${args.query}”:\n` + items.map(m => `• ${m.text}`).join('\n') : `I don’t have anything saved about “${args.query}”.` };
      })(),

      'todo.create': args => !A.todos?.createFromRumi ? unavailable('To-do') : {
        summary: `Add task “${args.title}”`, async run(ctx) {
          const r = A.todos.createFromRumi({ title: args.title, due: args.due || '', dueTime: args.dueTime || '', priority: args.priority || 'none', duration: args.duration || 0, subtasks: [], completed: false }, ctx.actionId);
          if (!r?.ok || !r.task) return { message: 'I couldn’t add that task.', failed: true };
          return { message: `Added “${r.task.title}”${r.task.due ? ' for ' + fmtWhen(r.task.due, r.task.dueTime) : ''}. ✅`, undo: r.created === false ? null : { kind: 'todo.remove', id: r.task.id } };
        }
      },
      'todo.list': args => {
        if (!A.todos?.list) return unavailable('To-do');
        const today = ctx_today(now()); let items = openTodos();
        if (args.scope === 'today') items = items.filter(t => t.due === today || !t.due);
        if (args.scope === 'tomorrow') items = items.filter(t => t.due === ctx_today(now() + 86400000));
        items.sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999') || (a.dueTime || '').localeCompare(b.dueTime || ''));
        if (args.scope === 'next') items = items.slice(0, 1);
        return { info: items.length ? 'Your open tasks:\n' + items.slice(0, 8).map(t => '• ' + taskLabel(t)).join('\n') : 'No open tasks. 🎉', action: { id: 'open_tasks', label: 'Open To-do' } };
      },
      'todo.complete': args => {
        if (!A.todos?.update) return unavailable('To-do');
        let open = openTodos();
        let r = matchItem(args.query, open, t => t.title);
        // "mark my todo as complete" - or its typo'd phone form - names no
        // specific task. If the remaining words are all filler and exactly one
        // task is open, that is obviously the one; with several, ask which.
        // Confirmation still guards the write either way.
        if (r.none && isGenericTarget(args.query)) {
          if (open.length === 1) r = { match: open[0] };
          else if (open.length > 1) r = { ambiguous: open.slice(0, 5) };
        }
        if (r.none) return { info: `I couldn’t find an open task like “${args.query}”.` };
        if (r.ambiguous) return { clarify: 'Which one? ' + r.ambiguous.map(t => `“${t.title}”`).join(', ') };
        const t = r.match;
        return { summary: `Mark “${t.title}” as done?`, async run() {
          const u = A.todos.update(t.id, { completed: true });
          return u ? { message: `Marked “${t.title}” as done. 🎉`, undo: { kind: 'todo.set', id: t.id, patch: { completed: false } } } : { message: 'I couldn’t update that task.', failed: true };
        } };
      },
      'todo.update': args => {
        if (!A.todos?.update) return unavailable('To-do');
        const r = matchItem(args.query, openTodos(), t => t.title);
        if (r.none) return { info: `I couldn’t find an open task like “${args.query}”.` };
        if (r.ambiguous) return { clarify: 'Which one? ' + r.ambiguous.map(t => `“${t.title}”`).join(', ') };
        const t = r.match;
        return { summary: `Move “${t.title}” to ${fmtWhen(args.due, args.dueTime)}?`, async run() {
          const prev = { due: t.due || '', dueTime: t.dueTime || '' };
          const u = A.todos.update(t.id, { due: args.due, dueTime: args.dueTime || t.dueTime || '' });
          return u ? { message: `Moved “${t.title}” to ${fmtWhen(args.due, args.dueTime)}.`, undo: { kind: 'todo.set', id: t.id, patch: prev } } : { message: 'I couldn’t update that task.', failed: true };
        } };
      },
      'todo.delete': args => {
        if (!A.todos?.removeFromRumi) return unavailable('To-do');
        const r = matchItem(args.query, A.todos.list(), t => t.title);
        if (r.none) return { info: `I couldn’t find a task like “${args.query}”.` };
        if (r.ambiguous) return { clarify: 'Which one? ' + r.ambiguous.map(t => `“${t.title}”`).join(', ') };
        const t = r.match;
        return { summary: `Delete the task “${t.title}”?`, async run() {
          const d = A.todos.removeFromRumi(t.id);
          return d?.ok ? { message: `Deleted “${t.title}”. You can undo this.`, undo: { kind: 'todo.restore', task: d.task } } : { message: 'I couldn’t delete that task.', failed: true };
        } };
      },

      'goal.create': args => !A.goals?.createFromRumi ? unavailable('Goals') : {
        summary: `Add goal “${args.title}”`, async run(ctx) {
          const r = A.goals.createFromRumi({ title: args.title, targetDate: args.targetDate }, ctx.actionId);
          return r?.ok ? { message: `Goal added: “${r.goal.title}”. 🎯`, undo: r.created === false ? null : { kind: 'goal.remove', id: r.goal.id } } : { message: 'I couldn’t add that goal.', failed: true };
        }
      },
      'goal.list': () => {
        const goals = A.goals?.dailySnapshot?.() ; if (!goals) return unavailable('Goals');
        const open = goals.filter(g => !g.done);
        return { info: open.length ? 'Your goals:\n' + open.slice(0, 8).map(g => `• ${g.title} — ${g.progress}%`).join('\n') : 'No active goals yet. Say “add goal …”.' };
      },
      'goal.progress': args => {
        const goals = A.goals?.dailySnapshot?.(); if (!goals || !A.goals.setProgressFromRumi) return unavailable('Goals');
        const r = matchItem(args.query, goals.filter(g => !g.done), g => g.title);
        if (r.none) return { info: `I couldn’t find a goal like “${args.query}”.` };
        if (r.ambiguous) return { clarify: 'Which goal? ' + r.ambiguous.map(g => `“${g.title}”`).join(', ') };
        const g = r.match;
        return { summary: `Set “${g.title}” to ${args.progress}%?`, async run() {
          const u = A.goals.setProgressFromRumi(g.id, args.progress);
          return u?.ok ? { message: `“${g.title}” is now at ${u.progress}%.`, undo: { kind: 'goal.progress', id: g.id, progress: u.previous } } : { message: 'I couldn’t update that goal.', failed: true };
        } };
      },

      'habit.create': args => {
        const C = A.habits; if (!C?.put) return unavailable('Habits');
        return { summary: `Add habit “${args.title}”`, async run(ctx) {
          const id = 'h:rumi-' + ctx.actionId.replace(/[^a-z0-9]/gi, '').slice(-16);
          if (C.get?.(id)) return { message: `“${args.title}” is already in your habits.` };
          const count = C.list('h').length;
          C.put({ id, k: 'h', title: args.title, plant: count % 5, color: '#8b5cf6', days: [], target: 1, unit: '', start: C.ymd(), order: now(), goal: '', rumiReminderEnabled: true, rumiReminderTime: '20:00' });
          return { message: `New habit: “${args.title}”. I’ll check in at 8 pm (change it in Habits). 🌱`, undo: { kind: 'habit.remove', id } };
        } };
      },
      'habit.list': () => {
        const C = A.habits; if (!C?.list) return unavailable('Habits');
        const today = C.ymd(), habits = C.list('h');
        return { info: habits.length ? 'Your habits today:\n' + habits.slice(0, 8).map(h => `• ${C.done(h, today) ? '✅' : '⬜'} ${h.title}`).join('\n') : 'No habits yet. Say “add habit …”.' };
      },
      'habit.checkin': args => {
        const C = A.habits; if (!C?.setLog) return unavailable('Habits');
        const today = C.ymd(), habits = C.list('h');
        const r = matchItem(args.query, habits, h => h.title);
        if (r.none) return { info: `I couldn’t find a habit like “${args.query}”.` };
        if (r.ambiguous) return { clarify: 'Which habit? ' + r.ambiguous.map(h => `“${h.title}”`).join(', ') };
        const h = r.match;
        return { summary: `Check in “${h.title}”`, async run() {
          if (C.done(h, today)) return { message: `“${h.title}” is already done today. 🌸` };
          const previous = C.logValue(h.id, today);
          C.setLog(h.id, today, C.target(h));
          return { message: `Checked in “${h.title}” for today. 🌱`, undo: { kind: 'habit.setlog', id: h.id, date: today, value: previous } };
        } };
      },

      'journal.add': args => !A.journal?.createRumiNote ? unavailable('Journal') : {
        summary: 'Write journal note', async run(ctx) {
          const r = A.journal.createRumiNote(args.text, { requestId: ctx.actionId });
          if (!r?.ok) return { message: r?.retryable ? 'Journal is still loading. Try again in a moment.' : 'I couldn’t write that to your journal.', failed: true };
          return { message: 'Saved to your journal. 📔', undo: r.created === false ? null : { kind: 'journal.remove', requestId: ctx.actionId } };
        }
      },

      'reminder.create': args => !A.todos?.createFromRumi ? unavailable('Reminders') : {
        summary: `Remind you “${args.title}” at ${fmtWhen(args.date, args.time)}`, async run(ctx) {
          const r = A.todos.createFromRumi({ title: args.title, due: args.date, dueTime: args.time, remindAt: isoLocal(args.at), isReminder: true, rumiReminderEnabled: true, subtasks: [], completed: false }, ctx.actionId);
          if (!r?.ok || !r.task) return { message: 'I couldn’t set that reminder.', failed: true };
          const cap = (await A.reminderCapability?.()) || null;
          const caveat = cap && cap.exactAlarms === false ? ' Heads up: exact alarms aren’t allowed, so this reminder is best-effort and may arrive a little late.' : cap && cap.exactAlarms === true ? '' : ' Reminders are best-effort: Android can delay them in battery saver or after a force-stop.';
          return { message: `Okay, I’ll remind you to ${r.task.title} on ${fmtWhen(args.date, args.time)}. ⏰${caveat}`, undo: r.created === false ? null : { kind: 'todo.remove', id: r.task.id } };
        }
      },
      'reminder.list': () => {
        if (!A.todos?.list) return unavailable('Reminders');
        const items = openTodos().filter(t => t.remindAt && t.rumiReminderEnabled !== false).sort((a, b) => new Date(a.remindAt) - new Date(b.remindAt));
        return { info: items.length ? 'Upcoming reminders:\n' + items.slice(0, 8).map(t => `• ${t.title} — ${new Date(t.remindAt).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}`).join('\n') : 'No upcoming reminders.' };
      },
      'reminder.cancel': args => {
        if (!A.todos?.update) return unavailable('Reminders');
        const r = matchItem(args.query, openTodos().filter(t => t.remindAt), t => t.title);
        if (r.none) return { info: `I couldn’t find a reminder like “${args.query}”.` };
        if (r.ambiguous) return { clarify: 'Which reminder? ' + r.ambiguous.map(t => `“${t.title}”`).join(', ') };
        const t = r.match;
        return { summary: `Cancel the reminder “${t.title}”? (The task stays in To-do.)`, async run() {
          A.todos.update(t.id, { rumiReminderEnabled: false });
          return { message: `Reminder cancelled for “${t.title}”.`, undo: { kind: 'todo.set', id: t.id, patch: { rumiReminderEnabled: true } } };
        } };
      },
      'reminder.snooze': args => {
        if (!A.todos?.update) return unavailable('Reminders');
        const due = openTodos().filter(t => t.remindAt && new Date(t.remindAt).getTime() <= now() + 60000 && t.rumiReminderEnabled !== false).sort((a, b) => new Date(b.remindAt) - new Date(a.remindAt))[0];
        if (!due) return { info: 'There’s no reminder to snooze right now.' };
        return { summary: `Snooze “${due.title}” for ${args.minutes} min`, async run() {
          const prev = { remindAt: due.remindAt };
          A.todos.update(due.id, { remindAt: isoLocal(now() + args.minutes * 60000) });
          return { message: `Snoozed “${due.title}” for ${args.minutes} minutes. 😴`, undo: { kind: 'todo.set', id: due.id, patch: prev } };
        } };
      },

      'study.start': args => !A.study?.start ? unavailable('Study mode') : {
        summary: `Start a ${args.minutes}-minute study session`, async run() {
          if (A.study.active?.()) return { message: 'A study session is already running. Say “stop study” to end it.' };
          A.study.start(args.minutes);
          return { message: `Study session started: ${args.minutes} minutes${args.subject ? ' on ' + args.subject : ''}. I’ll stay quiet. 📚`, undo: { kind: 'study.stop' } };
        }
      },
      'study.stop': () => !A.study?.stop ? unavailable('Study mode') : {
        summary: 'Stop study session', async run() { if (!A.study.active?.()) return { message: 'No study session is running.' }; A.study.stop(); return { message: 'Study session ended. Nice work. 💜' }; }
      },
      'study.status': () => {
        const s = A.study?.active?.(); if (s === undefined) return unavailable('Study mode');
        return { info: s ? `Study session running until ${new Date(s.endsAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.` : 'No study session is running.' };
      },
      'study.schedule': args => !A.todos?.createFromRumi ? unavailable('Study schedule') : {
        summary: `Schedule study “${args.subject || 'study block'}” at ${fmtWhen(args.date, args.time)}`, async run(ctx) {
          const r = A.todos.createFromRumi({ title: 'Study' + (args.subject ? ': ' + args.subject : ''), due: args.date, dueTime: args.time, duration: args.minutes, remindAt: isoLocal(args.at), isReminder: true, studyBlock: true, rumiReminderEnabled: true, subtasks: [], completed: false }, ctx.actionId);
          return r?.ok && r.task ? { message: `Study block scheduled for ${fmtWhen(args.date, args.time)} (${args.minutes} min). I’ll remind you. 📚`, undo: r.created === false ? null : { kind: 'todo.remove', id: r.task.id } } : { message: 'I couldn’t schedule that.', failed: true };
        }
      },

      'nudges.pause': args => !A.nudges?.pause ? unavailable('Nudge controls') : {
        summary: `Pause nudges for ${args.minutes} min`, async run() {
          const prev = A.nudges.getPausedUntil?.() || 0; A.nudges.pause(args.minutes);
          return { message: `Nudges paused for ${args.minutes >= 60 ? Math.round(args.minutes / 60) + ' h' : args.minutes + ' min'}. I’ll stay quiet until then.`, undo: { kind: 'nudges.restore', pausedUntil: prev } };
        }
      },
      'nudges.resume': () => !A.nudges?.resume ? unavailable('Nudge controls') : { summary: 'Resume nudges', async run() { A.nudges.resume(); return { message: 'Nudges resumed (if you have them enabled in Rumi settings).' }; } },
      'nudges.why': () => ({ info: A.nudges?.explainLast?.() || 'I haven’t sent you a nudge recently.' }),

      'ui.open_tasks': () => ({ info: 'Opening your tasks.', action: { id: 'open_tasks', label: 'Open To-do', auto: true } }),
      'ui.open_memory': () => ({ info: 'Opening Memory.', action: { id: 'open_memory', label: 'Open Memory', auto: true } }),
      'ui.help': () => ({ info: 'I can: remember things (“remember that I study best at night”), add/complete tasks, set reminders (“remind me to call mum at 6pm”), manage goals and habits, write journal notes (“journal: …”), start study sessions, and pause nudges. Risky changes ask first and can be undone.' })
    };
    const ctx_today = ms => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

    async function handle(intent, { messageId } = {}) {
      await load();
      if (!intent || typeof intent.type !== 'string') return { status: 'none' };
      if (intent.type === 'none') return { status: 'none' };
      if (intent.type === 'clarify') return { status: 'clarify', message: intent.args?.question || 'Could you say that another way?' };
      if (intent.type === 'undo.last') return undo();
      if (!Object.prototype.hasOwnProperty.call(HANDLERS, intent.type)) return { status: 'error', message: 'I can’t do that one.' };
      const actionId = `a:${String(messageId || uid()).slice(0, 60)}:${intent.type}`;
      const prior = ledger.get(actionId);
      if (prior && (prior.state === 'done' || prior.state === 'undone')) return { status: 'done', duplicate: true, actionId, message: prior.message, undoable: prior.state === 'done' && !!prior.undo };
      if (prior && prior.state === 'pending' && pending.has(actionId)) return { status: 'confirm', duplicate: true, actionId, message: prior.message };
      let prepared;
      try { prepared = HANDLERS[intent.type](intent.args || {}, { actionId }); } catch (e) { return { status: 'error', message: 'Something went wrong preparing that.' }; }
      if (prepared.error) return { status: 'error', message: prepared.error };
      if (prepared.clarify) return { status: 'clarify', message: prepared.clarify };
      if (prepared.info !== undefined) return { status: 'info', message: prepared.info, action: prepared.action || null };
      if (CONFIRM_REQUIRED.has(intent.type)) {
        pending.set(actionId, { run: prepared.run, expiresAt: now() + CONFIRM_TTL_MS, type: intent.type });
        record(actionId, { type: intent.type, state: 'pending', at: now(), message: prepared.summary });
        return { status: 'confirm', actionId, message: prepared.summary, expiresAt: now() + CONFIRM_TTL_MS };
      }
      return run(actionId, intent.type, prepared.run);
    }

    async function run(actionId, type, fn) {
      let out;
      try { out = await fn({ actionId }); } catch (e) { out = { message: 'That didn’t work. Nothing was changed that I know of.', failed: true }; }
      const undo = out.undo && UNDO_KINDS.has(out.undo.kind) ? out.undo : null;
      record(actionId, { type, state: out.failed ? 'failed' : 'done', at: now(), message: out.message, undo });
      if (undo) { undoStack = undoStack.filter(x => x !== actionId); undoStack.push(actionId); }
      await save();
      return { status: out.failed ? 'error' : 'done', actionId, message: out.message, undoable: !!undo };
    }

    async function confirm(actionId) {
      await load();
      const p = pending.get(actionId);
      if (!p) { const e = ledger.get(actionId); return e && e.state === 'done' ? { status: 'done', duplicate: true, actionId, message: e.message, undoable: !!e.undo } : { status: 'error', message: 'That confirmation is no longer valid.' }; }
      pending.delete(actionId);
      if (now() > p.expiresAt) { record(actionId, { state: 'expired' }); return { status: 'error', message: 'That confirmation expired. Ask me again.' }; }
      return run(actionId, p.type, p.run);
    }
    async function cancel(actionId) {
      await load();
      if (!pending.delete(actionId)) return { status: 'error', message: 'Nothing to cancel.' };
      record(actionId, { state: 'cancelled' }); await save();
      return { status: 'cancelled', message: 'Okay, I didn’t change anything.' };
    }
    const pendingList = () => [...pending.entries()].filter(([, p]) => now() <= p.expiresAt).map(([id, p]) => ({ actionId: id, type: p.type }));

    async function undo(actionId) {
      await load();
      const id = actionId || undoStack[undoStack.length - 1];
      const e = id && ledger.get(id);
      if (!e || e.state !== 'done' || !e.undo) return { status: 'error', message: 'There’s nothing to undo.' };
      if (now() - e.at > UNDO_TTL_MS) return { status: 'error', message: 'That’s too long ago to undo from chat. You can change it in the app.' };
      const d = e.undo; let ok = false;
      try {
        switch (d.kind) {
          case 'memory.remove': ok = !!(await A.memory?.remove(d.id))?.ok; break;
          case 'memory.reremember': ok = !!(await A.memory?.remember(d.text, { category: d.category, private: d.private, pinned: d.pinned }))?.ok; break;
          case 'todo.remove': ok = !!A.todos?.removeFromRumi?.(d.id)?.ok; break;
          case 'todo.restore': ok = !!A.todos?.restoreFromRumi?.(d.task)?.ok; break;
          case 'todo.set': ok = !!A.todos?.update?.(d.id, d.patch); break;
          case 'goal.remove': ok = !!A.goals?.removeFromRumi?.(d.id)?.ok; break;
          case 'goal.progress': ok = !!A.goals?.setProgressFromRumi?.(d.id, d.progress)?.ok; break;
          case 'habit.remove': A.habits?.remove(d.id); ok = !!A.habits; break;
          case 'habit.setlog': A.habits?.setLog(d.id, d.date, d.value); ok = !!A.habits; break;
          case 'journal.remove': ok = !!A.journal?.removeRumiNote?.(d.requestId)?.ok; break;
          case 'study.stop': A.study?.stop?.(); ok = !!A.study; break;
          case 'nudges.restore': A.nudges?.setPausedUntil?.(d.pausedUntil || 0); ok = !!A.nudges; break;
        }
      } catch (_) { ok = false; }
      if (!ok) return { status: 'error', message: 'I couldn’t undo that. It may already have changed.' };
      record(id, { state: 'undone', undo: null }); undoStack = undoStack.filter(x => x !== id); await save();
      return { status: 'done', undone: true, actionId: id, message: `Undone: ${e.message}`, undoable: false };
    }

    return {
      handle, confirm, cancel, undo, pendingList, matchItem,
      lastUndoable: () => { const id = undoStack[undoStack.length - 1]; const e = id && ledger.get(id); return e && e.state === 'done' && e.undo ? { actionId: id, message: e.message } : null; },
      ledger: () => [...ledger.values()].map(e => ({ id: e.id, type: e.type, state: e.state, at: e.at })),
      handlerTypes: () => Object.keys(HANDLERS)
    };
  }

  const api = { createActionEngine, matchItem, CONFIRM_REQUIRED: [...CONFIRM_REQUIRED], UNDO_KINDS: [...UNDO_KINDS] };
  if (typeof window !== 'undefined') window.RumiActions = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
