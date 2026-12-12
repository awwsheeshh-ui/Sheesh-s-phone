export const PREFERENCE_KEYS = [
  'shytphone-launcher-layout-v3', 'shytphone-widget-todo-v2',
  'shytphone-countdown-v1', 'shytphone-clock-widget-v1', 'shytphone-widget-gallery-instances-v1', 'shytphone-widget-gallery-designs-v1', 'shytphone-widget-gallery-prefs-v1', 'shytphone-widget-gallery-migrated-v1',
  'shytphone-removed-home-apps-v1', 'shytphone-browser-bookmarks-v1',
  'shytphone-recent-apps-v1', 'shytphone-notes-view-mode-v1',
  'shytphone-rumi-daily-v1',
];

export function validatePreferences(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
  if (JSON.stringify(data).length > 250000) return false;
  return Object.entries(data).every(([key, value]) => {
    if (!PREFERENCE_KEYS.includes(key) || typeof value !== 'string' || value.length > 100000) return false;
    if (key === 'shytphone-notes-view-mode-v1') return value === 'grid' || value === 'list';
    try { JSON.parse(value); return true; } catch (_) { return false; }
  });
}
