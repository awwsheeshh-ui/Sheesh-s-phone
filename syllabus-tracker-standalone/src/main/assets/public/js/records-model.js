/*
 * Syllabus Tracker data model.
 *
 * Pure, dependency-free helpers behind web/js/records.js. Everything the
 * Tracker persists lives inside the existing account-scoped
 * `progress-records-v1` object, so no new store is introduced: templates,
 * subject defaults and Goal/To-do links are additive fields that the existing
 * `records` BackupModule already exports and restores.
 *
 * Loaded in the browser as `window.ShytphoneRecordsModel` and in Node for tests
 * via module.exports.
 */
(function (global, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (global) global.ShytphoneRecordsModel = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const SCHEMA_VERSION = 3;
  const STORAGE_KEY = 'progress-records-v1';
  const SUBJECTS = ['biology', 'chemistry', 'physics', 'custom'];
  const SUBJECT_LABELS = { biology: 'Biology', chemistry: 'Chemistry', physics: 'Physics', custom: 'Custom' };

  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const list = value => (Array.isArray(value) ? value : []);
  const text = value => String(value == null ? '' : value).trim();
  const isObject = value => !!value && typeof value === 'object' && !Array.isArray(value);

  /* ---------------------------------------------------------------- templates */

  function normalizeTemplate(raw) {
    if (!isObject(raw)) return null;
    const name = text(raw.name);
    if (!name) return null;
    return {
      id: text(raw.id) || uid(),
      name: name.slice(0, 120),
      tasks: list(raw.tasks).map(text).filter(Boolean).slice(0, 60),
      createdAt: text(raw.createdAt) || new Date().toISOString(),
      updatedAt: text(raw.updatedAt) || text(raw.createdAt) || new Date().toISOString()
    };
  }

  function normalizeTemplates(raw) {
    const seen = new Set();
    return list(raw).map(normalizeTemplate).filter(template => {
      if (!template || seen.has(template.id)) return false;
      seen.add(template.id);
      return true;
    });
  }

  function createTemplate(db, { name, tasks } = {}) {
    const template = normalizeTemplate({ name, tasks });
    if (!template) return null;
    db.templates = list(db.templates);
    db.templates.unshift(template);
    return template;
  }

  function updateTemplate(db, id, changes = {}) {
    const template = list(db.templates).find(item => item.id === id);
    if (!template) return null;
    if ('name' in changes) {
      const name = text(changes.name);
      if (!name) return null;
      template.name = name.slice(0, 120);
    }
    if ('tasks' in changes) template.tasks = list(changes.tasks).map(text).filter(Boolean).slice(0, 60);
    template.updatedAt = new Date().toISOString();
    return template;
  }

  function duplicateTemplate(db, id, nameSuffix = ' copy') {
    const source = list(db.templates).find(item => item.id === id);
    if (!source) return null;
    const copy = normalizeTemplate({
      name: source.name + nameSuffix,
      tasks: source.tasks.slice()
    });
    copy.id = uid();
    db.templates = list(db.templates);
    db.templates.splice(list(db.templates).indexOf(source) + 1, 0, copy);
    return copy;
  }

  function deleteTemplate(db, id) {
    const before = list(db.templates).length;
    db.templates = list(db.templates).filter(item => item.id !== id);
    // A default that pointed at the deleted template is cleared, never silently
    // re-pointed at some other template.
    for (const subject of SUBJECTS) {
      const entry = (db.subjectDefaults || {})[subject];
      if (entry && entry.templateId === id) db.subjectDefaults[subject] = { templateId: '', enabled: false };
    }
    return before !== db.templates.length;
  }

  /** Move one task inside a template. Returns the template's new task order. */
  function moveTemplateTask(template, index, delta) {
    if (!template || !Array.isArray(template.tasks)) return [];
    const to = index + delta;
    if (index < 0 || index >= template.tasks.length || to < 0 || to >= template.tasks.length) return template.tasks;
    const [item] = template.tasks.splice(index, 1);
    template.tasks.splice(to, 0, item);
    return template.tasks;
  }

  /* -------------------------------------------------------- subject defaults */

  function normalizeDefaults(raw) {
    const source = isObject(raw) ? raw : {};
    const out = {};
    for (const subject of SUBJECTS) {
      const entry = source[subject];
      if (isObject(entry)) {
        out[subject] = { templateId: text(entry.templateId), enabled: entry.enabled === true };
      } else if (typeof entry === 'string') {
        // v2 preview shape: a bare template id meant "enabled".
        out[subject] = { templateId: text(entry), enabled: !!text(entry) };
      } else {
        out[subject] = { templateId: '', enabled: false };
      }
    }
    return out;
  }

  function setSubjectDefault(db, subject, { templateId = '', enabled = true } = {}) {
    if (!SUBJECTS.includes(subject)) return null;
    db.subjectDefaults = normalizeDefaults(db.subjectDefaults);
    const id = text(templateId);
    const template = id ? list(db.templates).find(item => item.id === id) : null;
    // Unknown or deleted templates can never become a default.
    db.subjectDefaults[subject] = { templateId: template ? template.id : '', enabled: !!template && enabled === true };
    return db.subjectDefaults[subject];
  }

  /** The template a chapter should offer by default for a subject key (or null). */
  function resolveDefaultTemplate(db, subjectKey) {
    const key = text(subjectKey).toLowerCase();
    if (!SUBJECTS.includes(key)) return null;
    const entry = normalizeDefaults(db.subjectDefaults)[key];
    if (!entry.enabled || !entry.templateId) return null;
    return list(db.templates).find(item => item.id === entry.templateId) || null;
  }

  /** Map a free-text subject name ("Biology", "Physics 1") onto a default key. */
  function subjectKeyFor(name) {
    const value = text(name).toLowerCase();
    for (const subject of SUBJECTS) if (value.includes(subject)) return subject;
    return 'custom';
  }

  /* ----------------------------------------------------- template → chapter */

  /**
   * Copy a template's tasks into a chapter as independent instances. The
   * template is only read: renaming, editing or deleting it later never mutates
   * the tasks that were already applied.
   */
  function applyTemplateToChapter(chapter, template, now = new Date().toISOString()) {
    if (!isObject(chapter) || !template) return { added: 0, tasks: [] };
    chapter.subtasks = list(chapter.subtasks);
    const added = [];
    for (const name of list(template.tasks)) {
      const label = text(name);
      if (!label) continue;
      const task = {
        id: uid(),
        name: label,
        done: false,
        history: [],
        fromTemplate: template.id,
        appliedAt: now
      };
      chapter.subtasks.push(task);
      added.push(task);
    }
    return { added: added.length, tasks: added };
  }

  /* --------------------------------------------------------------- links */

  function ensureLink(entity) {
    if (!isObject(entity.link)) entity.link = {};
    return entity.link;
  }

  function linkToGoal(entity, goalId, goalTitle = '') {
    const id = text(goalId);
    if (!id) return null;
    const link = ensureLink(entity);
    link.goal = { id, title: text(goalTitle) };
    return link.goal;
  }

  function linkToTodo(entity, todoId, todoTitle = '', mode = 'associated-task') {
    const id = text(todoId);
    if (!id) return null;
    const link = ensureLink(entity);
    // Existing links migrate as associations, never as implicit chapter completion.
    link.todo = { id, title: text(todoTitle), mode: mode === 'chapter-completion' ? mode : 'associated-task' };
    return link.todo;
  }

  function unlinkGoal(entity) {
    if (!isObject(entity?.link)) return false;
    const had = !!entity.link.goal;
    delete entity.link.goal;
    return had;
  }

  function unlinkTodo(entity) {
    if (!isObject(entity?.link)) return false;
    const had = !!entity.link.todo;
    delete entity.link.todo;
    return had;
  }

  /** Every syllabus entity (subject / chapter / chapter task) in a database. */
  function eachEntity(db, visitor) {
    for (const syllabus of list(db.syllabi)) {
      const subjects = list(syllabus.subjects);
      const chapters = syllabus.mode === 'subjects' ? subjects.flatMap(subject => list(subject.chapters)) : list(syllabus.chapters);
      for (const subject of subjects) visitor(subject, 'subject', syllabus, subject);
      for (const chapter of chapters) {
        visitor(chapter, 'chapter', syllabus, null);
        for (const task of list(chapter.subtasks)) visitor(task, 'task', syllabus, chapter);
      }
    }
  }

  /** Entities whose completion changed, described for a goal progress push. */
  function goalSources(db, goalId) {
    const id = text(goalId), sources = new Map();
    if (!id) return [];
    eachEntity(db, (entity, kind, syllabus, parent) => {
      if (entity?.link?.goal?.id !== id) return;
      if (kind === 'subject') {
        // A subject is a container: chapter records are the units, never both.
        for (const chapter of list(entity.chapters)) sources.set('tracker:chapter:' + chapter.id, { ref: 'tracker:chapter:' + chapter.id, title: entity.name + ' · ' + chapter.name, done: chapterComplete(chapter) });
      } else if (kind === 'chapter') {
        // Prefer the chapter source if both its subject and chapter are linked.
        sources.set('tracker:chapter:' + entity.id, { ref: 'tracker:chapter:' + entity.id, title: entity.name, done: chapterComplete(entity) });
      } else {
        sources.set('tracker:task:' + entity.id, { ref: 'tracker:task:' + entity.id, title: entity.name, done: !!entity.done });
      }
    });
    return [...sources.values()];
  }

  function goalProgress(db, goalId) {
    const id = text(goalId), sources = goalSources(db, id);
    if (!id || !sources.length) return null;
    const done = sources.filter(source => source.done).length;
    return { goalId: id, total: sources.length, done, progress: Math.round((done / sources.length) * 100) };
  }

  function linkedTodos(db) {
    const out = new Map();
    eachEntity(db, entity => {
      const id = entity?.link?.todo?.id;
      if (!id) return;
      out.set(id, [...(out.get(id) || []), entity]);
    });
    return out;
  }

  /**
   * Apply a To-do completion event to the tracker. Idempotent: an event that
   * matches the current state changes nothing, which is what stops the
   * tracker → todo → tracker round trip from looping.
   */
  function applyTodoState(db, todoId, completed, at = new Date().toISOString()) {
    const entities = linkedTodos(db).get(text(todoId)) || [];
    const changed = [];
    for (const entity of entities) {
      const isChapter = Array.isArray(entity.subtasks);
      // A generic association is contextual only. Whole-chapter completion is
      // opt-in via the explicit chapter-completion link mode.
      if (isChapter && entity.link?.todo?.mode !== 'chapter-completion') continue;
      const was = isChapter ? chapterComplete(entity) : !!entity.done;
      if (was === !!completed) continue;
      if (isChapter) {
        entity.manualComplete = !!completed;
        if (list(entity.subtasks).length) for (const task of entity.subtasks) setTaskDone(task, !!completed, at);
        entity.events = list(entity.events);
        entity.events.push({ done: !!completed, at, source: 'todo:' + text(todoId) });
      } else {setTaskDone(entity, !!completed, at);entity.todoLinkedCompletionOnly=true;}
      changed.push({ id: entity.id, name: text(entity.name), completed: !!completed, kind: isChapter ? 'chapter' : 'task' });
    }
    return changed;
  }

  function setTaskDone(entity, done, at = new Date().toISOString()) {
    if (!!entity.done === !!done) return false;
    entity.done = !!done;
    entity.history = list(entity.history);
    entity.history.push({ done: !!done, at });
    return true;
  }

  /** Describe what a tracker completion should push to its linked To-do. */
  function todoPatchFor(entity) {
    const todoId = entity?.link?.todo?.id;
    if (!todoId) return null;
    if (Array.isArray(entity.subtasks) && entity.link?.todo?.mode !== 'chapter-completion') return null;
    if (list(entity.subtasks).length) return { id: todoId, changes: { completed: chapterComplete(entity) } };
    return { id: todoId, changes: { completed: !!entity.done } };
  }

  /** Plan the calls records.js should make against window.ShytphoneGoals / ShytphoneTodos. */
  function syncPlan(db, entity) {
    const plan = { todos: [], goals: [] };
    const patch = todoPatchFor(entity);
    if (patch) plan.todos.push(patch);
    const goalIds = new Set();
    if (entity?.link?.goal?.id) goalIds.add(entity.link.goal.id);
    for (const id of goalIds) {
      const progress = goalProgress(db, id);
      if (progress) plan.goals.push(progress);
    }
    return plan;
  }

  /* ------------------------------------------------------------ persistence */

  function normalizeDb(raw) {
    const source = isObject(raw) ? raw : {};
    const db = {
      schemaVersion: SCHEMA_VERSION,
      trackers: list(source.trackers),
      syllabi: list(source.syllabi),
      revisionItems: list(source.revisionItems),
      marksTests: list(source.marksTests),
      templates: normalizeTemplates(source.templates),
      subjectDefaults: normalizeDefaults(source.subjectDefaults)
    };
    // Additive v3 migration: old links remain attached and retain IDs, but a
    // chapter To-do is no longer assumed to mean whole-chapter completion.
    eachEntity(db, entity => {
      if (isObject(entity?.link?.todo) && !['associated-task', 'chapter-completion'].includes(entity.link.todo.mode)) {
        entity.link.todo.mode = 'associated-task';
      }
    });
    return db;
  }

  /** True when normalizeDb would add fields a stored record does not carry yet. */
  function needsMigration(raw) {
    if (!isObject(raw)) return true;
    if (Number(raw.schemaVersion) < SCHEMA_VERSION) return true;
    if (!Array.isArray(raw.templates)) return true;
    return !isObject(raw.subjectDefaults);
  }

  /**
   * Pull the tracker payload out of an import file. Accepts the raw stored
   * object, a `{ kv: { ... } }` backup payload, or a full backup manifest that
   * nests the same shape.
   */
  function extractImportPayload(raw) {
    if (typeof raw === 'string') {
      try {
        return extractImportPayload(JSON.parse(raw));
      } catch (_) {
        return null;
      }
    }
    if (!isObject(raw)) return null;
    if (Array.isArray(raw.syllabi) || Array.isArray(raw.trackers)) return raw;
    const kv = isObject(raw.kv) ? raw.kv : null;
    if (kv) {
      for (const [key, value] of Object.entries(kv)) {
        if (!key.includes(STORAGE_KEY)) continue;
        const parsed = extractImportPayload(value);
        if (parsed) return parsed;
      }
    }
    for (const value of Object.values(raw)) {
      const candidates = Array.isArray(value) ? value : [value];
      for (const candidate of candidates) {
        if (!isObject(candidate)) continue;
        const parsed = extractImportPayload(candidate);
        if (parsed && (parsed.syllabi || parsed.trackers)) return parsed;
      }
    }
    return null;
  }

  /**
   * Merge an imported tracker database into the current one without losing
   * either side: users keep their existing trackers, and imported templates,
   * subject defaults and links come along. Repeated imports are idempotent.
   */
  function mergeImport(current, incoming) {
    const base = normalizeDb(current);
    const add = normalizeDb(incoming);
    const byId = (items, extra) =>
      list(items).map(item => (isObject(item) && text(item.id) ? { ...extra, ...item } : item));
    base.templates = mergeById(base.templates, add.templates);
    base.syllabi = mergeById(base.syllabi, add.syllabi);
    base.trackers = mergeById(base.trackers, add.trackers);
    base.revisionItems = mergeById(base.revisionItems, add.revisionItems);
    base.marksTests = mergeById(base.marksTests, add.marksTests);
    for (const subject of SUBJECTS) {
      const mine = base.subjectDefaults[subject];
      const theirs = add.subjectDefaults[subject];
      if ((!mine || !mine.templateId) && theirs && theirs.templateId) base.subjectDefaults[subject] = theirs;
    }
    return base;
  }

  function mergeById(mine, theirs) {
    const out = list(mine).slice();
    const ids = new Set(out.map(item => text(item?.id)).filter(Boolean));
    for (const item of list(theirs)) {
      const id = text(item?.id);
      if (!id || ids.has(id)) continue;
      ids.add(id);
      out.push(item);
    }
    return out;
  }

  function summarize(db) {
    const normalized = normalizeDb(db);
    let chapters = 0;
    let done = 0;
    for (const syllabus of normalized.syllabi) {
      const all = syllabus.mode === 'subjects'
        ? list(syllabus.subjects).flatMap(subject => list(subject.chapters))
        : list(syllabus.chapters);
      chapters += all.length;
      done += all.filter(chapter => chapterComplete(chapter)).length;
    }
    return {
      schemaVersion: normalized.schemaVersion,
      templates: normalized.templates.length,
      chapters,
      chaptersDone: done,
      linkedGoals: [...linkedGoals(normalized)].length,
      linkedTodos: [...linkedTodos(normalized).keys()].length
    };
  }

  function linkedGoals(db) {
    const ids = new Set();
    eachEntity(db, entity => {
      const id = entity?.link?.goal?.id;
      if (id) ids.add(id);
    });
    return ids;
  }

  function chapterComplete(chapter) {
    if (!isObject(chapter)) return false;
    const tasks = list(chapter.subtasks);
    return !!chapter.manualComplete || (tasks.length > 0 && tasks.every(task => task.done && !task.todoLinkedCompletionOnly));
  }

  return {
    SCHEMA_VERSION,
    STORAGE_KEY,
    SUBJECTS,
    SUBJECT_LABELS,
    uid,
    normalizeDb,
    needsMigration,
    normalizeTemplate,
    normalizeTemplates,
    normalizeDefaults,
    createTemplate,
    updateTemplate,
    duplicateTemplate,
    deleteTemplate,
    moveTemplateTask,
    setSubjectDefault,
    resolveDefaultTemplate,
    subjectKeyFor,
    applyTemplateToChapter,
    linkToGoal,
    linkToTodo,
    unlinkGoal,
    unlinkTodo,
    goalProgress,
    goalSources,
    linkedGoals,
    linkedTodos,
    applyTodoState,
    todoPatchFor,
    syncPlan,
    eachEntity,
    extractImportPayload,
    mergeImport,
    summarize,
    chapterComplete
  };
});
