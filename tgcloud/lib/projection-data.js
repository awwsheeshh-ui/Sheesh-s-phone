// Build per-feature projections without assuming that old snapshots are valid
// modern objects. Original snapshots remain the source of truth.
const array = value => Array.isArray(value) ? value : [];
export function projectionData(feature, snapshot) {
  switch (feature) {
    case 'notes': return { noteItems: array(snapshot) };
    case 'journal': return { journalEntries: array(snapshot) };
    case 'todos': return { todoItems: array(snapshot?.todos), todoLists: array(snapshot?.lists) };
    case 'goals': return { goalItems: array(snapshot?.goals), goalTasks: array(snapshot?.tasks) };
    case 'shytlyf': return {
      shytLyfGoals: array(snapshot?.goals), shytLyfHabits: array(snapshot?.habits),
      shytLyfPlan: array(snapshot?.plan), shytLyfCheckins: array(snapshot?.checkins),
      shytLyfJournal: array(snapshot?.journal), shytLyfEvents: array(snapshot?.events),
    };
    case 'preferences': {
      const source = snapshot && typeof snapshot === 'object' ? snapshot : {};
      let bookmarks=[];
      try { bookmarks=array(JSON.parse(source['shytphone-browser-bookmarks-v1'] || '[]')); } catch (_) {}
      const widgetKeys=['shytphone-launcher-layout-v3','shytphone-widget-todo-v2','shytphone-countdown-v1','shytphone-clock-widget-v1','shytphone-widget-gallery-instances-v1','shytphone-widget-gallery-designs-v1','shytphone-widget-gallery-prefs-v1','shytphone-widget-gallery-migrated-v1','shytphone-removed-home-apps-v1'];
      const widgets=widgetKeys.filter(key=>typeof source[key]==='string').map(key=>({id:key, value:source[key]}));
      return { userBookmarks: bookmarks, userWidgets: widgets };
    }
    default: return null;
  }
}
