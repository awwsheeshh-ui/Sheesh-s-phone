// Pure validation helpers, also usable by tests outside the TGCloud runtime.
export function validateGoals(goals, tasks) {
  if (!Array.isArray(goals) || goals.length > 300 || !Array.isArray(tasks) || tasks.length > 1500) return false;
  if (JSON.stringify({ goals, tasks }).length > 900000) return false;
  const validId = id => typeof id === 'string' && id.length > 0 && id.length <= 100;
  return goals.every(g => g && validId(g.id) && typeof g.title === 'string' && g.title.length <= 240 && (!g.banner || (typeof g.banner === 'string' && g.banner.length <= 450000))) &&
    tasks.every(t => t && validId(t.id) && validId(t.goalId) && typeof t.title === 'string' && t.title.length <= 500);
}

export function validateTodos(data) {
  if (!data || !Array.isArray(data.todos) || data.todos.length > 1000 || !Array.isArray(data.lists) || data.lists.length > 50) return false;
  if (JSON.stringify(data).length > 900000) return false;
  const validId = id => typeof id === 'string' && id.length > 0 && id.length <= 100;
  return data.todos.every(t => t && validId(t.id) && typeof t.title === 'string' && t.title.length <= 500 && (!t.subtasks || (Array.isArray(t.subtasks) && t.subtasks.length <= 100))) &&
    data.lists.every(l => l && validId(l.id) && typeof l.name === 'string' && l.name.length <= 200);
}
