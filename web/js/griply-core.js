/* Griply shared domain model. This file is used by the in-phone app and the standalone APK. */
(() => {
  'use strict';

  const SCHEMA_VERSION = 1;
  const COLLECTIONS = Object.freeze(['tasks', 'habits', 'goals', 'projects', 'lifeAreas', 'events', 'notes', 'tags']);
  const clone = value => value == null ? value : JSON.parse(JSON.stringify(value));
  const today = (date = new Date()) => {
    const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const shiftDate = (date, days) => {
    const shifted = new Date(date);
    shifted.setDate(shifted.getDate() + days);
    return shifted;
  };
  const makeId = (prefix = 'gr') => `${prefix}_${globalThis.crypto?.randomUUID?.() || (Date.now().toString(36) + Math.random().toString(36).slice(2, 10))}`;
  const emptyDocument = () => ({
    schemaVersion: SCHEMA_VERSION,
    data: {
      tasks: [], habits: [], goals: [], projects: [], lifeAreas: [], events: [], notes: [], tags: [],
      settings: { theme: 'dark', weekStartsOn: 1, firstDayOfWeek: 1, timeFormat: '24h' }
    },
    updatedAt: 0
  });

  function normalizeDocument(raw) {
    const empty = emptyDocument();
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return empty;
    // V0 stored the collections at the root. Keep every record while wrapping it in the stable V1 envelope.
    const source = raw.data && typeof raw.data === 'object' ? raw.data : raw;
    const data = {};
    for (const name of COLLECTIONS) {
      const items = Array.isArray(source[name]) ? source[name] : [];
      data[name] = items.filter(item => item && typeof item === 'object' && !Array.isArray(item)).map(item => ({
        ...item,
        id: String(item.id || makeId(name.slice(0, 2))),
        createdAt: Number(item.createdAt) || Date.now(),
        updatedAt: Number(item.updatedAt) || Number(item.createdAt) || Date.now()
      }));
    }
    const settings = source.settings && typeof source.settings === 'object' ? source.settings : {};
    const weekStartsOn = [0, 1, 6].includes(Number(settings.weekStartsOn)) ? Number(settings.weekStartsOn) : [0, 1, 6].includes(Number(settings.firstDayOfWeek)) ? Number(settings.firstDayOfWeek) : 1;
    data.settings = {
      ...empty.data.settings,
      ...settings,
      theme: ['dark', 'light', 'system'].includes(settings.theme) ? settings.theme : 'dark',
      weekStartsOn,
      firstDayOfWeek: weekStartsOn,
      timeFormat: settings.timeFormat === '12h' ? '12h' : '24h'
    };
    return {
      schemaVersion: SCHEMA_VERSION,
      data,
      updatedAt: Math.max(0, Number(raw.updatedAt) || 0)
    };
  }

  function validateDocument(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'Griply data must be a JSON object.' };
    if (raw.schemaVersion !== SCHEMA_VERSION) return { ok: false, error: `Unsupported Griply schema version: ${raw.schemaVersion ?? 'missing'}.` };
    if (!raw.data || typeof raw.data !== 'object' || Array.isArray(raw.data)) return { ok: false, error: 'Griply data envelope is missing.' };
    for (const name of COLLECTIONS) {
      if (!Array.isArray(raw.data[name])) return { ok: false, error: `Griply collection “${name}” is invalid.` };
      const ids = new Set();
      for (const item of raw.data[name]) {
        if (!item || typeof item !== 'object' || Array.isArray(item) || typeof item.id !== 'string' || !item.id.trim()) {
          return { ok: false, error: `Griply collection “${name}” contains a record without an ID.` };
        }
        if (ids.has(item.id)) return { ok: false, error: `Griply collection “${name}” contains a duplicate ID.` };
        ids.add(item.id);
      }
    }
    if (!raw.data.settings || typeof raw.data.settings !== 'object' || Array.isArray(raw.data.settings)) {
      return { ok: false, error: 'Griply settings are invalid.' };
    }
    return { ok: true };
  }

  function dateFromISO(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return null;
    const [y, m, d] = String(value).split('-').map(Number);
    const result = new Date(y, m - 1, d);
    return result.getFullYear() === y && result.getMonth() === m - 1 && result.getDate() === d ? result : null;
  }

  function nextRepeatDate(task, fromDate = task?.dueDate || today()) {
    const base = dateFromISO(fromDate) || dateFromISO(today());
    const rule = task?.repeat;
    if (!base || !rule || rule === 'none') return '';
    const next = new Date(base);
    if (rule === 'daily') next.setDate(next.getDate() + 1);
    else if (rule === 'weekly') next.setDate(next.getDate() + 7);
    else if (rule === 'monthly') next.setMonth(next.getMonth() + 1);
    else if (rule === 'yearly') next.setFullYear(next.getFullYear() + 1);
    else return '';
    return today(next);
  }

  function isHabitScheduled(habit, date = today()) {
    const d = dateFromISO(date);
    if (!d || habit?.archived || habit?.deletedAt) return false;
    const repeat = habit?.schedule || 'daily';
    if (repeat === 'daily') return true;
    if (repeat === 'weekdays') return d.getDay() > 0 && d.getDay() < 6;
    if (repeat === 'weekends') return d.getDay() === 0 || d.getDay() === 6;
    if (repeat === 'weekly') {
      const days = Array.isArray(habit.days) ? habit.days.map(Number) : [];
      return days.length ? days.includes(d.getDay()) : d.getDay() === Number(habit.weekday ?? 1);
    }
    if (repeat === 'monthly') {
      const requested = Number(habit.monthDay) || 1;
      const day = Math.min(new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(), Math.max(1, requested));
      return d.getDate() === day;
    }
    return true;
  }

  function habitStreak(habit, endDate = today()) {
    const doneDays = new Set(Array.isArray(habit?.logs) ? habit.logs : []);
    let cursor = dateFromISO(endDate);
    if (!cursor) return 0;
    if (isHabitScheduled(habit, today(cursor)) && !doneDays.has(today(cursor))) cursor = shiftDate(cursor, -1);
    let streak = 0;
    for (let i = 0; i < 370; i++) {
      const day = today(cursor);
      if (isHabitScheduled(habit, day) && !doneDays.has(day)) break;
      if (doneDays.has(day)) streak++;
      cursor = shiftDate(cursor, -1);
    }
    return streak;
  }

  function habitConsistency(habit, days = 30, endDate = today()) {
    const end = dateFromISO(endDate);
    if (!end) return 0;
    let scheduled = 0, completed = 0;
    const logs = new Set(Array.isArray(habit?.logs) ? habit.logs : []);
    for (let i = 0; i < days; i++) {
      const d = shiftDate(end, -i);
      const key = today(d);
      if (!isHabitScheduled(habit, key)) continue;
      scheduled++;
      if (logs.has(key)) completed++;
    }
    return scheduled ? Math.round(completed / scheduled * 100) : 0;
  }

  function goalProgress(goal, tasks = []) {
    const linked = tasks.filter(task => task.goalId === goal?.id && !task.deletedAt);
    if (linked.length) return Math.round(linked.filter(task => task.completed).length / linked.length * 100);
    const value = Number(goal?.progress) || 0;
    return Math.max(0, Math.min(100, Math.round(value)));
  }

  function createStore(adapter = {}, options = {}) {
    const now = options.now || (() => Date.now());
    let document = emptyDocument();
    let revision = 0;
    let ready = false;
    let saving = Promise.resolve();
    async function load() {
      try {
        const record = await adapter.load?.();
        if (record?.data) document = normalizeDocument(record.data);
        else if (record && record.schemaVersion) document = normalizeDocument(record);
        revision = Math.max(0, Number(record?.revision) || 0);
      } catch (_) {
        document = normalizeDocument(adapter.readFallback?.());
      }
      ready = true;
      return snapshot();
    }
    function snapshot() { return clone(document); }
    function list(collection, { includeDeleted = false } = {}) {
      if (!COLLECTIONS.includes(collection)) return [];
      return clone(document.data[collection].filter(item => includeDeleted || !item.deletedAt));
    }
    async function commit(mutator) {
      if (!ready) await load();
      const draft = snapshot();
      const result = mutator(draft.data, now());
      draft.updatedAt = now();
      draft.schemaVersion = SCHEMA_VERSION;
      const validation = validateDocument(draft);
      if (!validation.ok) throw new Error(validation.error);
      document = draft;
      saving = saving.then(async () => {
        const response = await adapter.save?.(clone(draft), revision);
        if (response && response.ok === false && response.conflict) {
          options.onConflict?.({ local: clone(draft), revision: Number(response.revision) || revision });
          return { ...response, localSaved: false };
        }
        if (response && response.ok === false) throw new Error(response.error || 'Could not save Griply data.');
        revision = Number(response?.revision) || revision + 1;
        adapter.writeFallback?.(clone(draft));
        return { ok: true, revision };
      });
      const saved = await saving;
      return { value: result, ...saved };
    }
    async function add(collection, fields = {}) {
      if (!COLLECTIONS.includes(collection)) throw new Error('Unknown Griply collection.');
      const id = String(fields.id || makeId(collection.slice(0, 2)));
      return commit((data, timestamp) => {
        if (data[collection].some(item => item.id === id)) throw new Error('A record with this ID already exists.');
        const record = { ...clone(fields), id, createdAt: Number(fields.createdAt) || timestamp, updatedAt: timestamp };
        data[collection].unshift(record);
        return clone(record);
      });
    }
    async function update(collection, id, fields = {}) {
      if (!COLLECTIONS.includes(collection)) throw new Error('Unknown Griply collection.');
      return commit((data, timestamp) => {
        const item = data[collection].find(record => record.id === String(id));
        if (!item) throw new Error('Record not found.');
        Object.assign(item, clone(fields), { id: item.id, updatedAt: timestamp });
        return clone(item);
      });
    }
    async function remove(collection, id, { permanent = false } = {}) {
      if (!COLLECTIONS.includes(collection)) throw new Error('Unknown Griply collection.');
      return commit((data, timestamp) => {
        const item = data[collection].find(record => record.id === String(id));
        if (!item) return false;
        if (permanent || collection !== 'tasks') data[collection] = data[collection].filter(record => record.id !== item.id);
        else { item.deletedAt = timestamp; item.updatedAt = timestamp; }
        return true;
      });
    }
    async function completeTask(id, date = today()) {
      const task = document.data.tasks.find(item => item.id === String(id));
      if (!task) throw new Error('Task not found.');
      const wasDone = !!task.completed;
      const result = await update('tasks', id, { completed: !wasDone, completedAt: wasDone ? null : now() });
      if (!wasDone && task.repeat && task.repeat !== 'none') {
        const dueDate = nextRepeatDate(task, task.dueDate || date);
        if (dueDate && !document.data.tasks.some(item => item.sourceTaskId === task.id && item.dueDate === dueDate && !item.deletedAt)) {
          await add('tasks', { ...task, id: undefined, completed: false, completedAt: null, dueDate, sourceTaskId: task.id, createdAt: now() });
        }
      }
      return result;
    }
    async function toggleHabit(id, date = today()) {
      const habit = document.data.habits.find(item => item.id === String(id));
      if (!habit) throw new Error('Habit not found.');
      const logs = new Set(Array.isArray(habit.logs) ? habit.logs : []);
      if (logs.has(date)) logs.delete(date); else logs.add(date);
      return update('habits', id, { logs: [...logs].sort() });
    }
    async function updateSettings(fields = {}) {
      return commit(data => {
        Object.assign(data.settings, clone(fields));
        data.settings.theme = ['dark', 'light', 'system'].includes(data.settings.theme) ? data.settings.theme : 'dark';
        data.settings.weekStartsOn = [0, 1, 6].includes(Number(data.settings.weekStartsOn)) ? Number(data.settings.weekStartsOn) : 1;
        data.settings.firstDayOfWeek = data.settings.weekStartsOn;
        data.settings.timeFormat = data.settings.timeFormat === '12h' ? '12h' : '24h';
        return clone(data.settings);
      });
    }
    async function replace(raw) {
      if (raw && typeof raw === 'object' && raw.schemaVersion != null && ![0, SCHEMA_VERSION].includes(Number(raw.schemaVersion))) {
        throw new Error(`Unsupported Griply schema version: ${raw.schemaVersion}.`);
      }
      const normalized = normalizeDocument(raw);
      const validation = validateDocument(normalized);
      if (!validation.ok) throw new Error(validation.error);
      document = normalized;
      const response = await adapter.save?.(clone(document), revision);
      if (response && response.ok === false) throw new Error(response.error || 'Could not import Griply data.');
      revision = Number(response?.revision) || revision + 1;
      adapter.writeFallback?.(clone(document));
      ready = true;
      return snapshot();
    }
    function flush() { return saving; }
    return { load, snapshot, list, add, update, remove, completeTask, toggleHabit, updateSettings, replace, flush, get revision() { return revision; }, get ready() { return ready; } };
  }

  const api = Object.freeze({ SCHEMA_VERSION, COLLECTIONS, emptyDocument, normalizeDocument, validateDocument, dateFromISO, nextRepeatDate, isHabitScheduled, habitStreak, habitConsistency, goalProgress, createStore, makeId, today });
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.GriplyCore = api;
})();
