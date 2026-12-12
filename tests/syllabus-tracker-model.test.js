import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// records-model.js is a browser classic script that also assigns module.exports;
// the package is ESM, so it is evaluated directly instead of being imported.
const source = fs.readFileSync(path.resolve(import.meta.dirname, '../web/js/records-model.js'), 'utf8');
const moduleShim = { exports: {} };
new Function('module', 'exports', `${source}\n;return module.exports;`)(moduleShim, moduleShim.exports);
const M = moduleShim.exports;

const legacyDb = () => ({
  trackers: [{ id: 't1', name: 'Mock scores', icon: '📈', fields: [], records: [{ id: 'r1', title: 'Test 01', values: {} }] }],
  syllabi: [
    {
      id: 's1',
      name: 'NEET 2027',
      mode: 'subjects',
      subjects: [
        {
          id: 'sub1',
          name: 'Biology',
          chapters: [
            {
              id: 'c1',
              name: 'Cell cycle',
              manualComplete: false,
              events: [],
              subtasks: [{ id: 'k1', name: 'Reading', done: true, history: [{ done: true, at: '2026-01-01T00:00:00.000Z' }] }]
            }
          ]
        }
      ],
      chapters: []
    }
  ],
  revisionItems: [{ id: 'v1', topic: 'Plant growth', status: 'pending' }],
  marksTests: [{ id: 'm1', name: 'Test 01', marks: {} }]
});

test('legacy Records data survives normalization and gains the new fields', () => {
  const before = legacyDb();
  const db = M.normalizeDb(before);

  assert.equal(db.schemaVersion, M.SCHEMA_VERSION);
  assert.equal(db.syllabi[0].subjects[0].chapters[0].subtasks[0].name, 'Reading');
  assert.equal(db.syllabi[0].subjects[0].chapters[0].subtasks[0].done, true);
  assert.equal(db.trackers[0].records[0].title, 'Test 01');
  assert.deepEqual(db.revisionItems, before.revisionItems);
  assert.deepEqual(db.marksTests, before.marksTests);
  assert.deepEqual(db.templates, []);
  assert.deepEqual(db.subjectDefaults.biology, { templateId: '', enabled: false });
  assert.equal(db.subjectDefaults.custom.enabled, false);

  // Stored object is untouched by normalization (no destructive migration).
  assert.equal(before.templates, undefined);
  assert.ok(M.needsMigration(before));
  assert.ok(!M.needsMigration(db));
});

test('templates can be created, renamed, reordered, duplicated and deleted', () => {
  const db = M.normalizeDb(legacyDb());
  const bio = M.createTemplate(db, { name: 'bio default', tasks: ['Reading', 'Topic wise QP', 'PYQ'] });
  assert.ok(bio.id);
  assert.deepEqual(bio.tasks, ['Reading', 'Topic wise QP', 'PYQ']);

  M.updateTemplate(db, bio.id, { name: 'bio core' });
  assert.equal(db.templates[0].name, 'bio core');

  M.moveTemplateTask(bio, 2, -1);
  assert.deepEqual(bio.tasks, ['Reading', 'PYQ', 'Topic wise QP']);

  const copy = M.duplicateTemplate(db, bio.id);
  assert.notEqual(copy.id, bio.id);
  assert.equal(copy.name, 'bio core copy');
  assert.equal(db.templates.length, 2);

  // The copy is independent from its source.
  M.updateTemplate(db, copy.id, { tasks: ['Reading'] });
  assert.deepEqual(db.templates.find(t => t.id === bio.id).tasks, ['Reading', 'PYQ', 'Topic wise QP']);

  assert.equal(M.deleteTemplate(db, copy.id), true);
  assert.equal(db.templates.length, 1);
  assert.equal(M.deleteTemplate(db, 'missing'), false);
});

test('subject defaults: enable, disable, invalid ids and deleted templates', () => {
  const db = M.normalizeDb(legacyDb());
  const bio = M.createTemplate(db, { name: 'bio default', tasks: ['Reading', 'PYQ'] });
  const chem = M.createTemplate(db, { name: 'chem default', tasks: ['NCERT', 'PYQ'] });

  assert.equal(M.resolveDefaultTemplate(db, 'biology'), null);

  M.setSubjectDefault(db, 'biology', { templateId: bio.id, enabled: true });
  M.setSubjectDefault(db, 'chemistry', { templateId: chem.id, enabled: false });
  assert.equal(M.resolveDefaultTemplate(db, 'biology').id, bio.id);
  assert.equal(M.resolveDefaultTemplate(db, 'chemistry'), null, 'disabled default must not resolve');

  // Unknown template ids never become defaults.
  M.setSubjectDefault(db, 'physics', { templateId: 'nope', enabled: true });
  assert.deepEqual(db.subjectDefaults.physics, { templateId: '', enabled: false });

  // Deleting a template clears (does not repoint) the default that used it.
  M.deleteTemplate(db, bio.id);
  assert.deepEqual(db.subjectDefaults.biology, { templateId: '', enabled: false });
  assert.equal(M.resolveDefaultTemplate(db, 'biology'), null);

  assert.equal(M.subjectKeyFor('Biology'), 'biology');
  assert.equal(M.subjectKeyFor('Physics paper 2'), 'physics');
  assert.equal(M.subjectKeyFor('Optional maths'), 'custom');
  assert.equal(M.setSubjectDefault(db, 'history', { templateId: chem.id }), null);
});

test('applying a template creates independent task instances', () => {
  const db = M.normalizeDb(legacyDb());
  const template = M.createTemplate(db, { name: 'bio default', tasks: ['Reading', 'Topic wise QP', 'PYQ'] });
  const chapter = db.syllabi[0].subjects[0].chapters[0];
  const existing = chapter.subtasks.length;

  const result = M.applyTemplateToChapter(chapter, template, '2026-02-02T00:00:00.000Z');
  assert.equal(result.added, 3);
  assert.equal(chapter.subtasks.length, existing + 3);
  assert.ok(result.tasks.every(task => task.done === false && task.fromTemplate === template.id));
  assert.equal(chapter.subtasks[0].name, 'Reading', 'existing chapter tasks are preserved in place');

  // Mutating the template afterwards must not touch applied instances.
  M.updateTemplate(db, template.id, { tasks: ['Reading'] });
  assert.deepEqual(chapter.subtasks.slice(existing).map(task => task.name), ['Reading', 'Topic wise QP', 'PYQ']);
  M.deleteTemplate(db, template.id);
  assert.equal(chapter.subtasks.length, existing + 3);

  // Applied tasks carry their own ids.
  const ids = new Set(chapter.subtasks.map(task => task.id));
  assert.equal(ids.size, chapter.subtasks.length);

  // Empty templates add nothing.
  const empty = M.createTemplate(db, { name: 'empty', tasks: [] });
  assert.equal(M.applyTemplateToChapter(chapter, empty).added, 0);
});

test('v3 link migration preserves Tracker records and treats legacy chapter To-dos as associations', () => {
  const raw = legacyDb(), chapter = raw.syllabi[0].subjects[0].chapters[0];
  chapter.link = { goal: { id: 'goal-legacy', title: 'Keep me' }, todo: { id: 'todo-legacy', title: 'Old linked task' } };
  const db = M.normalizeDb(raw), migrated = db.syllabi[0].subjects[0].chapters[0];
  assert.equal(db.schemaVersion, 3);
  assert.equal(migrated.id, chapter.id);
  assert.equal(migrated.subtasks[0].id, chapter.subtasks[0].id);
  assert.equal(migrated.link.goal.id, 'goal-legacy');
  assert.equal(migrated.link.todo.id, 'todo-legacy');
  assert.equal(migrated.link.todo.mode, 'associated-task');
  migrated.subtasks[0].done = false;
  assert.deepEqual(M.applyTodoState(db, 'todo-legacy', true), []);
  assert.equal(M.chapterComplete(migrated), false);
});

test('goal links drive goal progress from tracker state', () => {
  const db = M.normalizeDb(legacyDb());
  const chapter = db.syllabi[0].subjects[0].chapters[0];
  chapter.subtasks.push({ id: 'k2', name: 'PYQ', done: false, history: [] });

  M.linkToGoal(chapter, 'goal-bio', 'Complete Biology');
  const progress = M.goalProgress(db, 'goal-bio');
  assert.deepEqual(progress, { goalId: 'goal-bio', total: 1, done: 0, progress: 0 });

  chapter.subtasks[1].done = true;
  assert.equal(M.goalProgress(db, 'goal-bio').progress, 100);

  // Relinking replaces the link instead of duplicating one.
  M.linkToGoal(chapter, 'goal-two', 'Second');
  assert.equal(chapter.link.goal.id, 'goal-two');
  assert.equal(M.goalProgress(db, 'goal-bio'), null);

  assert.equal(M.unlinkGoal(chapter), true);
  assert.equal(chapter.link.goal, undefined);
  assert.equal(M.unlinkGoal(chapter), false, 'unlink is idempotent');

  // A subject-level link counts the subject once, and follows its chapters.
  const subject = db.syllabi[0].subjects[0];
  M.linkToGoal(subject, 'goal-subject', 'Finish Biology syllabus');
  assert.deepEqual(M.goalProgress(db, 'goal-subject'), { goalId: 'goal-subject', total: 1, done: 1, progress: 100 });
  subject.chapters.push({ id: 'c2', name: 'Genetics', manualComplete: false, events: [], subtasks: [{ id: 'k3', name: 'Reading', done: false, history: [] }] });
  assert.deepEqual(M.goalProgress(db, 'goal-subject'), { goalId: 'goal-subject', total: 2, done: 1, progress: 50 });

  assert.deepEqual([...M.linkedGoals(db)].sort(), ['goal-subject']);
});

test('two-way To-do sync is idempotent, reversible and loop-safe', () => {
  const db = M.normalizeDb(legacyDb());
  const chapter = db.syllabi[0].subjects[0].chapters[0];
  chapter.subtasks[0].done = false;
  M.linkToTodo(chapter, 'todo-cell', 'Cell cycle tasks', 'chapter-completion');

  assert.equal(M.applyTodoState(db, 'todo-cell', false).length, 0, 'no change for an event that matches state');

  const completed = M.applyTodoState(db, 'todo-cell', true, '2026-03-03T00:00:00.000Z');
  assert.equal(completed.length, 1);
  assert.equal(chapter.subtasks[0].done, true);
  assert.equal(chapter.subtasks[0].history.at(-1).at, '2026-03-03T00:00:00.000Z');
  assert.equal(M.chapterComplete(chapter), true);

  // Repeating the same event is a no-op: this is what stops sync loops.
  assert.deepEqual(M.applyTodoState(db, 'todo-cell', true), []);
  assert.equal(chapter.subtasks[0].history.length, 2);

  // Un-completing flows back too.
  assert.equal(M.applyTodoState(db, 'todo-cell', false).length, 1);
  assert.equal(chapter.subtasks[0].done, false);

  // Tracker → To-do patch reflects the canonical tracker state.
  chapter.subtasks[0].done = true;
  assert.deepEqual(M.todoPatchFor(chapter), { id: 'todo-cell', changes: { completed: true } });

  // Unlinked entities plan no writes.
  const task = chapter.subtasks[0];
  assert.equal(M.todoPatchFor(task), null);
  M.linkToTodo(task, 'todo-task');
  task.done = false;
  assert.deepEqual(M.todoPatchFor(task), { id: 'todo-task', changes: { completed: false } });

  // Todo events for unknown ids are ignored.
  assert.deepEqual(M.applyTodoState(db, 'todo-unknown', true), []);
});

test('associated To-do is not a chapter completion task; stable sources dedupe and reverse', () => {
  const db = M.normalizeDb(legacyDb());
  const subject = db.syllabi[0].subjects[0], chapter = subject.chapters[0], task = chapter.subtasks[0];
  task.done = false; chapter.manualComplete = false; chapter.subtasks.forEach(x => x.done = false);
  M.linkToTodo(chapter, 'todo-study'); // association-only default
  M.linkToTodo(task, 'todo-study');
  assert.deepEqual(M.applyTodoState(db, 'todo-study', true).map(x => x.kind), ['task']);
  assert.equal(task.done, true);
  assert.equal(M.chapterComplete(chapter), false, 'task completion must not complete its chapter');
  assert.deepEqual(M.applyTodoState(db, 'todo-study', true), [], 'repeat sync is a no-op');
  assert.deepEqual(M.applyTodoState(db, 'todo-study', false).map(x => x.kind), ['task'], 'reopen reverses task completion');
  assert.equal(task.done, false);

  M.linkToGoal(subject, 'goal-x');
  M.linkToGoal(chapter, 'goal-x');
  M.linkToGoal(task, 'goal-x');
  const refs = M.goalSources(db, 'goal-x');
  assert.equal(refs.filter(x => x.ref === 'tracker:chapter:' + chapter.id).length, 1, 'subject and chapter links collapse to one stable source');
  assert.equal(M.goalProgress(db, 'goal-x').total, 2, 'one chapter unit plus its explicitly linked task unit');
  task.done = true;
  const after = M.goalSources(db, 'goal-x');
  assert.deepEqual(after.map(x => x.ref), refs.map(x => x.ref), 'completion changes state, not source identity');
  assert.equal(M.goalProgress(db, 'goal-x').progress, 50, 'task completion contributes without claiming chapter completion');
});

test('only an explicitly assigned chapter completion To-do can complete a chapter', () => {
  const db = M.normalizeDb(legacyDb());
  const chapter = db.syllabi[0].subjects[0].chapters[0];
  chapter.manualComplete = false; chapter.subtasks.forEach(x => x.done = false);
  M.linkToTodo(chapter, 'todo-associated');
  assert.deepEqual(M.applyTodoState(db, 'todo-associated', true), []);
  assert.equal(M.chapterComplete(chapter), false);
  M.linkToTodo(chapter, 'todo-explicit', 'Chapter final task', 'chapter-completion');
  assert.equal(M.applyTodoState(db, 'todo-explicit', true).length, 1);
  assert.equal(M.chapterComplete(chapter), true);
  assert.equal(M.applyTodoState(db, 'todo-explicit', false).length, 1);
  assert.equal(M.chapterComplete(chapter), false);
});

test('syncPlan bundles the To-do patch and the goal progress push', () => {
  const db = M.normalizeDb(legacyDb());
  const chapter = db.syllabi[0].subjects[0].chapters[0];
  M.linkToTodo(chapter, 'todo-1', '', 'chapter-completion');
  M.linkToGoal(chapter, 'goal-1', 'Complete Biology');
  chapter.subtasks[0].done = true;

  const plan = M.syncPlan(db, chapter);
  assert.deepEqual(plan.todos, [{ id: 'todo-1', changes: { completed: true } }]);
  assert.deepEqual(plan.goals, [{ goalId: 'goal-1', total: 1, done: 1, progress: 100 }]);

  const unlinked = { id: 'x', name: 'Loose task', done: true, history: [] };
  assert.deepEqual(M.syncPlan(db, unlinked), { todos: [], goals: [] });
});

test('import accepts stored data or a backup payload and merges without data loss', () => {
  const current = M.normalizeDb(legacyDb());
  const incoming = M.normalizeDb({
    templates: [{ id: 'tpl-1', name: 'bio default', tasks: ['Reading', 'PYQ'] }],
    subjectDefaults: { biology: { templateId: 'tpl-1', enabled: true } },
    syllabi: [{ id: 's1', name: 'Imported NEET', mode: 'subjects', subjects: [], chapters: [] }, { id: 's2', name: 'Class 12', mode: 'chapters', chapters: [] }],
    trackers: [{ id: 't1', name: 'Existing id must not overwrite' }],
    revisionItems: [{ id: 'v2', topic: 'Imported revision' }],
    marksTests: []
  });

  const merged = M.mergeImport(current, incoming);
  assert.equal(merged.templates.length, 1);
  assert.equal(merged.subjectDefaults.biology.templateId, 'tpl-1');
  assert.equal(merged.syllabi.length, 2, 'new syllabi are added');
  assert.equal(merged.syllabi.find(s => s.id === 's1').name, 'NEET 2027', 'existing ids win, nothing is overwritten');
  assert.equal(merged.trackers[0].name, 'Mock scores');
  assert.equal(merged.revisionItems.length, 2);

  // Re-importing the same payload is idempotent.
  const twice = M.mergeImport(merged, incoming);
  assert.equal(twice.syllabi.length, 2);
  assert.equal(twice.templates.length, 1);

  // Payload extraction accepts raw stored JSON, a kv bundle and junk.
  assert.ok(M.extractImportPayload(JSON.stringify(legacyDb())));
  assert.ok(M.extractImportPayload({ kv: { 'shytphone:guest:progress-records-v1': JSON.stringify(legacyDb()) } }));
  assert.ok(M.extractImportPayload({ modules: [{ payload: { kv: { 'x:progress-records-v1': JSON.stringify(legacyDb()) } } }] }));
  assert.equal(M.extractImportPayload('not json'), null);
  assert.equal(M.extractImportPayload({ kv: {} }), null);
});

test('summarize reports templates, chapters and link counts', () => {
  const db = M.normalizeDb(legacyDb());
  M.createTemplate(db, { name: 'bio default', tasks: ['Reading'] });
  const chapter = db.syllabi[0].subjects[0].chapters[0];
  M.linkToGoal(chapter, 'goal-1', 'Biology');
  M.linkToTodo(chapter, 'todo-1', 'Biology tasks');

  assert.deepEqual(M.summarize(db), {
    schemaVersion: M.SCHEMA_VERSION,
    templates: 1,
    chapters: 1,
    chaptersDone: 1,
    linkedGoals: 1,
    linkedTodos: 1
  });
});
