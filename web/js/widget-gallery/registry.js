/*
 * Widget Gallery — Design Registry + Customization Engine.
 *
 * Pure data and pure functions (no DOM). Loaded in the browser as
 * `window.WidgetGallery.registry / .engine` and in Node for tests via
 * module.exports. A *design* is reusable: any number of widget instances can
 * be created from one design, each with its own configuration.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) { root.WidgetGallery = root.WidgetGallery || {}; Object.assign(root.WidgetGallery, api); }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /* ------------------------------------------------------------ constants */
  const SIZES = {
    // Same presets the launcher always used (columns of the 4-column grid, height in px).
    small: { label: 'Small', cols: 2, height: 112, android: '2 × 2' },
    medium: { label: 'Medium', cols: 4, height: 150, android: '4 × 2' },
    large: { label: 'Large', cols: 4, height: 205, android: '4 × 4' }
  };
  const SIZE_IDS = Object.keys(SIZES);

  const FONTS = {
    sans: { label: 'Modern Sans', css: "system-ui,-apple-system,'Segoe UI',Roboto,sans-serif" },
    serif: { label: 'Classic Serif', css: "Georgia,'Times New Roman',serif" },
    mono: { label: 'Monospace', css: "ui-monospace,SFMono-Regular,Menlo,Consolas,monospace" },
    display: { label: 'Display', css: "'Bricolage Grotesque',system-ui,sans-serif" },
    techno: { label: 'Technical', css: "'Chakra Petch',system-ui,sans-serif" },
    rounded: { label: 'Rounded', css: "ui-rounded,'Nunito','Varela Round',system-ui,sans-serif" }
  };

  const PALETTES = [
    { id: 'paper', label: 'Paper', bg: '#fbf7ec', bg2: '#efe6d2', text: '#2c2a26', accent: '#c2453d' },
    { id: 'graphite', label: 'Graphite', bg: '#1b1d23', bg2: '#2c3038', text: '#f2f3f6', accent: '#8b9bff' },
    { id: 'midnight', label: 'Midnight', bg: '#0e1230', bg2: '#27206b', text: '#eef0ff', accent: '#7fd6ff' },
    { id: 'ocean', label: 'Ocean', bg: '#0f4c5c', bg2: '#1b7f8e', text: '#f1fbfc', accent: '#ffd166' },
    { id: 'forest', label: 'Forest', bg: '#16302b', bg2: '#2d5a47', text: '#eef7ef', accent: '#b6e36b' },
    { id: 'sunset', label: 'Sunset', bg: '#7a1f3d', bg2: '#e2684d', text: '#fff4ec', accent: '#ffd9a0' },
    { id: 'blush', label: 'Blush', bg: '#fde7ef', bg2: '#f7c6d8', text: '#4a2236', accent: '#d6477f' },
    { id: 'mono', label: 'Mono', bg: '#ffffff', bg2: '#e6e6e6', text: '#111111', accent: '#111111' }
  ];

  const BASE_STYLE = {
    bgMode: 'solid', bg: '#1b1d23', bg2: '#2c3038', gradAngle: 145, bgImage: '', imageDim: 35,
    bgOpacity: 100, opacity: 100, text: '#f2f3f6', accent: '#8b9bff', progress: '',
    font: 'sans', fontSize: 100, fontWeight: 500, align: 'left', padding: 14, spacing: 6,
    radius: 22, borderWidth: 0, borderColor: '#ffffff40', shadow: 'none'
  };
  const RANGES = {
    gradAngle: [0, 360], imageDim: [0, 80], bgOpacity: [0, 100], opacity: [25, 100], fontSize: [70, 150],
    fontWeight: [300, 900], padding: [0, 36], spacing: [0, 28], radius: [0, 48], borderWidth: [0, 6]
  };
  const SHADOWS = { none: 'none', soft: '0 4px 14px rgba(0,0,0,.18)', medium: '0 8px 24px rgba(0,0,0,.3)', strong: '0 14px 38px rgba(0,0,0,.45)' };

  /* ------------------------------------------------------------ widget types */
  const TYPES = {
    todo: { id: 'todo', label: 'To-do', kind: 'connected', app: 'todo', appLabel: 'To-Do', blurb: 'Your real tasks. View, complete and add without opening the app.' },
    habit: { id: 'habit', label: 'Habits', kind: 'connected', app: 'sheeshLyfPro', appLabel: "Sheesh's Lyf Pro", blurb: 'Today’s habits from Sheesh’s Lyf Pro. Tap to mark complete.' },
    goal: { id: 'goal', label: 'Goals', kind: 'connected', app: 'goals', appLabel: 'Goals', blurb: 'Selected goals with progress, milestones and achievements.' },
    syllabus: { id: 'syllabus', label: 'Syllabus', kind: 'connected', app: 'records', appLabel: 'Syllabus Tracker', blurb: 'Biology, Physics and Chemistry progress from Syllabus Tracker.' },
    countdown: { id: 'countdown', label: 'Countdown', kind: 'independent', blurb: 'Days remaining to the dates that matter.' },
    analog: { id: 'analog', label: 'Analog Clock', kind: 'independent', blurb: 'Clock faces with different dials, hands and markers.' },
    digital: { id: 'digital', label: 'Digital Clock', kind: 'independent', blurb: 'Typography-led digital time with optional date and seconds.' },
    quote: { id: 'quote', label: 'Quotes', kind: 'independent', blurb: 'Your own quotes, favourites and automatic rotation.' },
    timeprogress: { id: 'timeprogress', label: 'Time Progress', kind: 'independent', blurb: 'How far through the day, week, month and year you are.' }
  };
  const TYPE_IDS = Object.keys(TYPES);

  /* ------------------------------------------------------------ option helpers */
  const o = (k, t, label, def, extra) => Object.assign({ k, t, label, def }, extra || {});
  const toggle = (k, label, def, group) => o(k, 'toggle', label, def, { group: group || 'Layout', vis: true });
  const TITLE = (def) => o('title', 'text', 'Title', def, { group: 'Content', content: true, max: 28 });

  /* Option sets per widget type. `content: true` options survive "Reset to defaults". */
  const TYPE_OPTS = {
    todo: [
      TITLE('Today'),
      o('filter', 'select', 'Show tasks', 'today', { group: 'Content', content: true, choices: [['today', 'Due today & overdue'], ['upcoming', 'Upcoming'], ['starred', 'Starred'], ['all', 'All open tasks']] }),
      o('listId', 'todoList', 'List', 'all', { group: 'Content', content: true }),
      o('doneStyle', 'select', 'Completed tasks', 'strike', { group: 'Advanced', choices: [['strike', 'Strike through'], ['fade', 'Fade out'], ['hide', 'Hide']] }),
      toggle('quickAdd', 'Quick-add button', true),
      toggle('checks', 'Checkboxes', true),
      toggle('count', 'Remaining count', true),
      toggle('due', 'Due dates', true)
    ],
    habit: [
      TITLE('Habits'),
      o('habitIds', 'habitPicker', 'Habits to show (none = all active)', [], { group: 'Content', content: true }),
      toggle('streak', 'Streak counts', true),
      toggle('summary', 'Done / total summary', true),
      toggle('names', 'Habit names', true)
    ],
    goal: [
      TITLE('Goals'),
      o('goalIds', 'goalPicker', 'Goals to show (none = top goals)', [], { group: 'Content', content: true }),
      toggle('percent', 'Percentages', true),
      toggle('milestones', 'Milestone counts', true),
      toggle('achievements', 'Achievements', true),
      toggle('deadline', 'Target dates', true)
    ],
    syllabus: [
      TITLE('Syllabus'),
      o('subjects', 'subjectPicker', 'Subjects', ['biology', 'physics', 'chemistry'], { group: 'Content', content: true }),
      o('metric', 'select', 'Measure progress by', 'chapters', { group: 'Content', content: true, choices: [['chapters', 'Completed chapters'], ['tasks', 'Completed chapter tasks']] }),
      toggle('percent', 'Percentages', true),
      toggle('counts', 'Done / total counts', true)
    ],
    countdown: [
      o('countdowns', 'countdowns', 'Countdowns', [], { group: 'Content', content: true }),
      o('auto', 'toggle', 'Always show the next upcoming', true, { group: 'Content', content: true }),
      o('unit', 'select', 'Remaining time as', 'days', { group: 'Advanced', choices: [['days', 'Days'], ['weeks', 'Weeks + days'], ['auto', 'Automatic']] }),
      o('dateFormat', 'select', 'Date format', 'long', { group: 'Advanced', choices: [['long', 'Fri, 14 Mar 2031'], ['short', '14 Mar'], ['numeric', '14/03/2031'], ['iso', '2031-03-14']] }),
      o('doneText', 'text', 'Text on the day', 'Today!', { group: 'Advanced', max: 18 }),
      o('unitLabel', 'text', 'Custom “days left” label', '', { group: 'Advanced', max: 16 }),
      toggle('showTitle', 'Title', true), toggle('showDate', 'Target date', true), toggle('showLabel', 'Unit label', true)
    ],
    analog: [
      o('label', 'text', 'Dial text', '', { group: 'Content', max: 16 }),
      o('showSeconds', 'toggle', 'Seconds hand', true, { group: 'Layout' }),
      o('markers', 'select', 'Hour markers', 'lines', { group: 'Layout', choices: [['lines', 'Lines'], ['dots', 'Dots'], ['numerals', 'Numerals'], ['none', 'None']] }),
      o('dateFormat', 'select', 'Date format', 'short', { group: 'Advanced', choices: [['short', 'Fri 14'], ['long', 'Fri, 14 Mar'], ['day', '14'], ['iso', '2031-03-14']] }),
      toggle('showDate', 'Date', true), toggle('showLabel', 'Dial text', true)
    ],
    digital: [
      o('label', 'text', 'Label', '', { group: 'Content', max: 20 }),
      o('hour12', 'toggle', '12-hour format', false, { group: 'Layout' }),
      o('seconds', 'toggle', 'Show seconds', false, { group: 'Layout' }),
      o('dateFormat', 'text', 'Date format (EEEE EEE d dd MMMM MMM MM yyyy)', 'EEE, d MMM', { group: 'Advanced', max: 30 }),
      toggle('showDate', 'Date', true), toggle('showAmPm', 'AM / PM', true), toggle('showLabel', 'Label', true)
    ],
    quote: [
      o('quotes', 'quotes', 'Quotes', [], { group: 'Content', content: true }),
      o('rotate', 'select', 'Rotate automatically', '60', { group: 'Content', content: true, choices: [['0', 'Off'], ['1', 'Every minute'], ['15', 'Every 15 minutes'], ['60', 'Every hour'], ['1440', 'Daily']] }),
      o('favOnly', 'toggle', 'Only favourites', false, { group: 'Content', content: true }),
      o('order', 'select', 'Order', 'shuffle', { group: 'Content', content: true, choices: [['shuffle', 'Shuffled'], ['sequential', 'In order']] }),
      o('italic', 'toggle', 'Italic text', false, { group: 'Advanced' }),
      toggle('showAuthor', 'Author', true), toggle('showMarks', 'Quote marks', true), toggle('favBtn', 'Favourite button', true)
    ],
    timeprogress: [
      o('periods', 'periodPicker', 'Periods', ['day', 'week', 'month', 'year'], { group: 'Content', content: true }),
      o('weekStart', 'select', 'Week starts on', 'monday', { group: 'Content', content: true, choices: [['monday', 'Monday'], ['sunday', 'Sunday'], ['saturday', 'Saturday']] }),
      toggle('showLabels', 'Period labels', true), toggle('showPercent', 'Percentages', true), toggle('showRemaining', 'Time remaining', true)
    ]
  };

  /* ------------------------------------------------------------ designs */
  const DESIGNS = [];
  const S = (over) => Object.assign({}, BASE_STYLE, over || {});
  /** Register a design. `opts` overrides option defaults; `extraOpts` adds design-specific options. */
  function D(id, type, name, tag, blurb, style, extra) {
    extra = extra || {};
    DESIGNS.push({
      id, type, name, tag, blurb,
      style: S(style),
      sizes: extra.sizes || SIZE_IDS,
      defaultSize: extra.defaultSize || (extra.sizes && !extra.sizes.includes('medium') ? extra.sizes[0] : 'medium'),
      opts: extra.opts || {},
      show: extra.show || {},
      extraOpts: extra.extraOpts || [],
      featured: !!extra.featured
    });
  }

  /* ---- To-do (connected) */
  D('todo.checklist', 'todo', 'Paper Checklist', 'Editorial', 'Ruled paper with a red margin and a classic serif.', { bg: '#fbf7ec', bg2: '#efe6d2', text: '#2c2a26', accent: '#c2453d', font: 'serif', radius: 10, shadow: 'soft' }, { featured: true });
  D('todo.cards', 'todo', 'Task Cards', 'Modern', 'Each task is a card with an accent edge on a deep gradient.', { bgMode: 'gradient', bg: '#161a33', bg2: '#2a2f66', accent: '#8c9bff', radius: 24, fontWeight: 600 });
  D('todo.focus', 'todo', 'Focus One', 'Minimal', 'One big next task and a quiet count of what follows.', { bg: '#101114', text: '#f4f4f5', accent: '#f4f4f5', font: 'display', radius: 28, fontWeight: 700 }, { opts: { title: 'Next up' }, show: { quickAdd: false } });
  D('todo.ring', 'todo', 'Day Ring', 'Playful', 'A ring that tracks today, with the next few tasks.', { bgMode: 'gradient', bg: '#ffcf70', bg2: '#ff8a6b', text: '#3a1d12', accent: '#3a1d12', font: 'rounded', radius: 30, fontWeight: 700 }, { sizes: ['medium', 'large'] });

  /* ---- Habits (connected) */
  D('habit.rings', 'habit', 'Daily Rings', 'Playful', 'A ring per habit that fills when you check in.', { bgMode: 'gradient', bg: '#2b1c4f', bg2: '#5a2d82', accent: '#ffb3de', font: 'rounded', radius: 28, fontWeight: 700 }, { featured: true });
  D('habit.streak', 'habit', 'Streak Ledger', 'Editorial', 'A clean ledger of habits with their running streaks.', { bg: '#f4f1ea', text: '#1f1f1f', accent: '#1f6f54', font: 'serif', radius: 12, shadow: 'soft' });
  D('habit.week', 'habit', 'Week Strip', 'Modern', 'Seven days at a glance for each habit.', { bgMode: 'gradient', bg: '#0f2027', bg2: '#2c5364', accent: '#5ff0c1', font: 'techno', radius: 20 }, { sizes: ['medium', 'large'] });
  D('habit.focus', 'habit', 'Single Habit', 'Minimal', 'One habit, one large ring, one tap.', { bg: '#0b0b0d', text: '#fafafa', accent: '#ff7a59', font: 'display', radius: 32, fontWeight: 700, align: 'center' }, { defaultSize: 'small' });

  /* ---- Goals (connected) */
  D('goal.bars', 'goal', 'Progress Bars', 'Modern', 'Goal titles with slim, colour-coded progress bars.', { bg: '#14171f', accent: '#62d2a2', radius: 22, fontWeight: 600 }, { featured: true });
  D('goal.spotlight', 'goal', 'Spotlight', 'Elegant', 'A single goal in a large ring, with its next milestone.', { bgMode: 'gradient', bg: '#2a1b3d', bg2: '#44318d', accent: '#f5d98b', font: 'serif', radius: 30, align: 'center' }, { defaultSize: 'small' });
  D('goal.roadmap', 'goal', 'Roadmap', 'Minimal', 'Milestones as a connected stepper towards the goal.', { bg: '#f6f7f9', text: '#16181d', accent: '#3b6cf6', radius: 18, shadow: 'soft' }, { sizes: ['medium', 'large'] });
  D('goal.trophy', 'goal', 'Achievements', 'Playful', 'Recent achievements beside overall progress.', { bgMode: 'gradient', bg: '#ffe29f', bg2: '#ffa99f', text: '#432818', accent: '#c0392b', font: 'rounded', radius: 26, fontWeight: 700 }, { sizes: ['medium', 'large'] });

  /* ---- Syllabus (connected) */
  D('syllabus.bars', 'syllabus', 'Subject Bars', 'Modern', 'Biology, Physics and Chemistry as labelled bars.', { bg: '#10151c', accent: '#4cc38a', radius: 22, fontWeight: 600 }, { featured: true });
  D('syllabus.rings', 'syllabus', 'Triple Ring', 'Elegant', 'Three concentric rings, one per subject.', { bgMode: 'gradient', bg: '#0b1026', bg2: '#1a2a5e', accent: '#ffd479', font: 'serif', radius: 30 }, { sizes: ['medium', 'large'] });
  D('syllabus.columns', 'syllabus', 'Column Gauges', 'Playful', 'Three tall gauges that fill as chapters complete.', { bg: '#fff1d6', text: '#3b2a12', accent: '#e8590c', font: 'rounded', radius: 26, fontWeight: 700 });
  D('syllabus.numbers', 'syllabus', 'Big Numbers', 'Minimal', 'Oversized percentages, nothing else.', { bg: '#ffffff', text: '#0e0e10', accent: '#0e0e10', font: 'display', radius: 24, fontWeight: 800, shadow: 'soft' });

  /* ---- Countdown */
  D('countdown.minimal', 'countdown', 'Minimal Typography', 'Minimal', 'A huge number and a whisper of text.', { bg: '#f7f5f0', text: '#171717', accent: '#171717', font: 'display', radius: 26, fontWeight: 800 }, { featured: true });
  D('countdown.circle', 'countdown', 'Circular Progress', 'Modern', 'A ring that fills as the date approaches.', { bgMode: 'gradient', bg: '#0f172a', bg2: '#1e3a8a', accent: '#60a5fa', radius: 30, align: 'center', fontWeight: 700 }, { extraOpts: [o('start', 'date', 'Progress starts on', '', { group: 'Advanced', hint: 'Leave empty to count from the day you made the widget.' })] });
  D('countdown.card', 'countdown', 'Information Card', 'Elegant', 'Title, date, weeks and days — the whole picture.', { bg: '#1c1917', text: '#f5f5f4', accent: '#fbbf24', font: 'serif', radius: 18, shadow: 'medium' });
  D('countdown.calendar', 'countdown', 'Calendar Page', 'Playful', 'A tear-off calendar page with the days to go.', { bg: '#ffffff', text: '#2b2b2b', accent: '#e5484d', font: 'rounded', radius: 20, shadow: 'soft', fontWeight: 700 });

  /* ---- Analog clock */
  D('analog.classic', 'analog', 'Classic', 'Elegant', 'Numerals, tapered hands and a brass bezel.', { bg: '#f4efe4', text: '#2b2520', accent: '#b4572f', font: 'serif', radius: 48, shadow: 'medium', borderWidth: 3, borderColor: '#b08d57' }, { opts: { markers: 'numerals' }, featured: true });
  D('analog.minimal', 'analog', 'Minimal', 'Minimal', 'No numerals, thin hands and a single accent.', { bg: '#ffffff', text: '#111111', accent: '#ff4d2e', radius: 48, shadow: 'soft' }, { opts: { markers: 'dots' } });
  D('analog.modern', 'analog', 'Modern', 'Modern', 'Bold bar hands over a graphite dial with a date window.', { bg: '#15171c', text: '#eef0f4', accent: '#ffb020', font: 'techno', radius: 48, fontWeight: 600 }, { opts: { markers: 'lines' } });
  D('analog.orbit', 'analog', 'Orbit', 'Playful', 'Experimental: time travels on orbiting dots instead of hands.', { bgMode: 'gradient', bg: '#1a0f3a', bg2: '#05060f', text: '#e9e4ff', accent: '#ff6ec7', radius: 48, font: 'display' }, { opts: { markers: 'none' } });

  /* ---- Digital clock */
  D('digital.flip', 'digital', 'Flip Clock', 'Modern', 'Split-flap tiles for hours and minutes.', { bg: '#101010', text: '#f2f2f2', accent: '#ff5a36', font: 'display', radius: 24, fontWeight: 800 }, { featured: true });
  D('digital.minimal', 'digital', 'Minimal Typography', 'Minimal', 'Ultra-light numerals and generous space.', { bg: '#f5f5f2', text: '#161616', accent: '#161616', fontWeight: 300, radius: 28 });
  D('digital.display', 'digital', 'Digital Display', 'Playful', 'Seven-segment style readout on a glowing screen.', { bgMode: 'gradient', bg: '#04140b', bg2: '#082614', text: '#53ff8c', accent: '#53ff8c', font: 'mono', fontWeight: 700, radius: 14, borderWidth: 2, borderColor: '#1d6b3c', align: 'center' });
  D('digital.editorial', 'digital', 'Editorial', 'Editorial', 'A serif time with a magazine-style dateline.', { bg: '#efe9de', text: '#1c1b19', accent: '#a23b2a', font: 'serif', fontWeight: 600, radius: 14, shadow: 'soft' });

  /* ---- Quote */
  D('quote.editorial', 'quote', 'Pull Quote', 'Editorial', 'Large serif pull-quote with a hairline rule.', { bg: '#f6f1e7', text: '#23201b', accent: '#a23b2a', font: 'serif', radius: 12, shadow: 'soft' }, { featured: true });
  D('quote.postcard', 'quote', 'Postcard', 'Elegant', 'A framed card with a gilded quote mark.', { bgMode: 'gradient', bg: '#1f2937', bg2: '#374151', text: '#f9fafb', accent: '#e0b861', font: 'serif', radius: 20, align: 'center', borderWidth: 1, borderColor: '#e0b86188' });
  D('quote.plain', 'quote', 'Plain Line', 'Minimal', 'Just the words, set quietly.', { bg: '#0d0d0f', text: '#e9e9ee', accent: '#8d8d99', fontWeight: 400, radius: 24 });
  D('quote.poster', 'quote', 'Poster', 'Playful', 'Bold, stacked, uppercase — shouted in colour.', { bgMode: 'gradient', bg: '#ff5e62', bg2: '#ff9966', text: '#fff7ef', accent: '#2b0f12', font: 'display', fontWeight: 800, radius: 26 });

  /* ---- Time progress */
  D('timeprogress.rings', 'timeprogress', 'Circular', 'Modern', 'A ring each for day, week, month and year.', { bgMode: 'gradient', bg: '#0f1226', bg2: '#202a5c', accent: '#8ea2ff', radius: 26, align: 'center', fontWeight: 600 }, { featured: true });
  D('timeprogress.bars', 'timeprogress', 'Linear', 'Minimal', 'Slim horizontal bars with remaining time.', { bg: '#ffffff', text: '#18181b', accent: '#18181b', radius: 20, shadow: 'soft' });
  D('timeprogress.grid', 'timeprogress', 'Dot Grid', 'Playful', 'A grid of dots — each one an hour, day or week gone.', { bg: '#121212', text: '#f5f5f5', accent: '#c3f53c', radius: 22, font: 'mono' }, { extraOpts: [o('gridPeriod', 'select', 'Grid shows', 'year', { group: 'Layout', choices: [['day', 'Today (hours)'], ['month', 'This month (days)'], ['year', 'This year (weeks)']] })] });
  D('timeprogress.type', 'timeprogress', 'Typography', 'Editorial', 'Percentages set as big editorial type.', { bg: '#f1ece2', text: '#1b1a17', accent: '#b4361f', font: 'serif', radius: 12, fontWeight: 700 });

  /* ------------------------------------------------------------ registry API */
  const byId = {};
  DESIGNS.forEach(d => { byId[d.id] = d; });

  function getDesign(id) { return byId[id] || null; }
  function designsOf(type) { return DESIGNS.filter(d => d.type === type); }
  function optsFor(designId) {
    const d = byId[designId]; if (!d) return [];
    const base = (TYPE_OPTS[d.type] || []).map(x => {
      const def = d.opts[x.k] !== undefined ? d.opts[x.k] : d.show[x.k] !== undefined ? d.show[x.k] : x.def;
      return Object.assign({}, x, { def });
    });
    return base.concat(d.extraOpts);
  }
  function search(query, filter) {
    const q = String(query || '').trim().toLowerCase();
    filter = filter || {};
    return DESIGNS.filter(d => {
      const t = TYPES[d.type];
      if (filter.type && d.type !== filter.type) return false;
      if (filter.kind && t.kind !== filter.kind) return false;
      if (filter.tag && d.tag !== filter.tag) return false;
      if (!q) return true;
      return [d.name, d.tag, d.blurb, t.label, t.kind, t.appLabel || ''].join(' ').toLowerCase().includes(q);
    });
  }
  const TAGS = ['Minimal', 'Editorial', 'Modern', 'Playful', 'Elegant'];

  /* ------------------------------------------------------------ engine */
  const uid = (p) => (p || 'gw') + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
  const isHex = (v) => /^#[0-9a-f]{3,8}$/i.test(String(v || ''));
  const clone = (v) => JSON.parse(JSON.stringify(v));

  const DEFAULT_QUOTES = [
    ['It does not matter how slowly you go as long as you do not stop.', 'Confucius'],
    ['We suffer more often in imagination than in reality.', 'Seneca'],
    ['A journey of a thousand miles begins with a single step.', 'Lao Tzu'],
    ['Go confidently in the direction of your dreams. Live the life you have imagined.', 'Henry David Thoreau'],
    ['The best way out is always through.', 'Robert Frost'],
    ['Well begun is half done.', 'Aristotle']
  ];
  function defaultCountdown() {
    const d = new Date(); d.setMonth(d.getMonth() + 3);
    const p = n => String(n).padStart(2, '0');
    return { id: uid('cd'), title: 'My countdown', date: d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T09:00' };
  }
  function normalizeCountdowns(list) {
    const arr = (Array.isArray(list) ? list : []).filter(c => c && typeof c === 'object').slice(0, 8).map(c => ({
      id: String(c.id || uid('cd')), title: String(c.title || 'Countdown').slice(0, 40), date: String(c.date || '').slice(0, 25)
    }));
    return arr.length ? arr : [defaultCountdown()];
  }
  function normalizeQuotes(list) {
    const arr = (Array.isArray(list) ? list : []).filter(q => q && typeof q === 'object' && String(q.text || '').trim()).slice(0, 60).map(q => ({
      id: String(q.id || uid('q')), text: String(q.text).slice(0, 280), author: String(q.author || '').slice(0, 60), fav: !!q.fav
    }));
    return arr.length ? arr : DEFAULT_QUOTES.map(([text, author]) => ({ id: uid('q'), text, author, fav: false }));
  }

  function defaultsFor(designId) {
    const d = byId[designId]; if (!d) throw new Error('Unknown design: ' + designId);
    const opts = {};
    optsFor(designId).forEach(x => { opts[x.k] = clone(x.def); });
    return { v: 1, type: d.type, designId, size: d.defaultSize, style: clone(d.style), opts };
  }

  /** Fill in anything missing and clamp every value, so any stored/imported config renders. */
  function normalize(cfg) {
    if (!cfg || !byId[cfg.designId]) return normalize(defaultsFor('todo.checklist'));
    const d = byId[cfg.designId];
    const base = defaultsFor(d.id);
    const out = { v: 1, type: d.type, designId: d.id, size: d.sizes.includes(cfg.size) ? cfg.size : d.defaultSize, style: {}, opts: {} };
    Object.keys(base.style).forEach(k => {
      let val = cfg.style && cfg.style[k] !== undefined ? cfg.style[k] : base.style[k];
      if (RANGES[k]) { val = Number(val); if (!Number.isFinite(val)) val = base.style[k]; val = clamp(val, RANGES[k][0], RANGES[k][1]); }
      if (['bg', 'bg2', 'text', 'accent', 'borderColor'].includes(k) && !isHex(val)) val = base.style[k];
      if (k === 'progress' && val && !isHex(val)) val = '';
      if (k === 'font' && !FONTS[val]) val = base.style.font;
      if (k === 'shadow' && !SHADOWS[val]) val = 'none';
      if (k === 'align' && !['left', 'center', 'right'].includes(val)) val = 'left';
      if (k === 'bgMode' && !['solid', 'gradient', 'image'].includes(val)) val = 'solid';
      out.style[k] = val;
    });
    optsFor(d.id).forEach(x => {
      let val = cfg.opts && cfg.opts[x.k] !== undefined ? cfg.opts[x.k] : x.def;
      if (x.t === 'toggle') val = !!val;
      else if (x.t === 'text' || x.t === 'date') val = String(val == null ? '' : val).slice(0, x.max || 40);
      else if (x.t === 'select' && !x.choices.some(c => c[0] === val)) val = x.def;
      else if (['habitPicker', 'goalPicker', 'subjectPicker', 'periodPicker'].includes(x.t)) val = Array.isArray(val) ? val.map(String).slice(0, 24) : clone(x.def);
      else if (x.t === 'countdowns') val = normalizeCountdowns(val);
      else if (x.t === 'quotes') val = normalizeQuotes(val);
      else if (x.t === 'todoList') val = String(val || 'all');
      out.opts[x.k] = val;
    });
    return out;
  }

  function create(designId, overrides) {
    const cfg = defaultsFor(designId);
    if (overrides) {
      if (overrides.size) cfg.size = overrides.size;
      Object.assign(cfg.style, overrides.style || {});
      Object.assign(cfg.opts, overrides.opts || {});
    }
    return normalize(cfg);
  }
  /** Change design but keep the user's content (titles, dates, quotes, data selections) and size. */
  function switchDesign(cfg, designId) {
    const next = defaultsFor(designId);
    optsFor(designId).forEach(x => {
      if ((x.content || x.k === 'title') && cfg.opts && cfg.opts[x.k] !== undefined && cfg.type === next.type) next.opts[x.k] = clone(cfg.opts[x.k]);
    });
    if (byId[designId].sizes.includes(cfg.size)) next.size = cfg.size;
    return normalize(next);
  }
  /** Reset appearance + layout to the design defaults; the content the user typed is kept. */
  function reset(cfg) { return switchDesign(cfg, cfg.designId); }
  function patch(cfg, path, value) {
    const next = clone(cfg);
    if (path === 'size') next.size = value;
    else if (path.startsWith('style.')) next.style[path.slice(6)] = value;
    else if (path.startsWith('opts.')) next.opts[path.slice(5)] = value;
    return normalize(next);
  }
  const progressColor = (style) => style.progress || style.accent;

  function hexToRgba(hex, a) {
    let h = String(hex || '#000').replace('#', '');
    if (h.length === 3) h = h.split('').map(c => c + c).join('');
    const n = parseInt(h.slice(0, 6), 16) || 0;
    return 'rgba(' + (n >> 16 & 255) + ',' + (n >> 8 & 255) + ',' + (n & 255) + ',' + a + ')';
  }
  /** Everything the renderer needs as inline CSS custom properties. */
  function cssVars(cfg) {
    const s = cfg.style;
    const vars = {
      '--gw-text': s.text, '--gw-accent': s.accent, '--gw-prog': progressColor(s), '--gw-font': FONTS[s.font].css,
      '--gw-fs': (s.fontSize / 100).toFixed(2), '--gw-fw': s.fontWeight, '--gw-align': s.align, '--gw-pad': s.padding + 'px',
      '--gw-gap': s.spacing + 'px', '--gw-r': s.radius + 'px', '--gw-opacity': (s.opacity / 100).toFixed(2),
      '--gw-bgop': (s.bgOpacity / 100).toFixed(2), '--gw-bw': s.borderWidth + 'px', '--gw-bc': s.borderColor, '--gw-shadow': SHADOWS[s.shadow],
      '--gw-muted': hexToRgba(s.text, 0.62), '--gw-faint': hexToRgba(s.text, 0.16),
      '--gw-flex': s.align === 'center' ? 'center' : s.align === 'right' ? 'flex-end' : 'flex-start'
    };
    return Object.keys(vars).map(k => k + ':' + vars[k]).join(';');
  }
  function backgroundCss(cfg) {
    const s = cfg.style;
    if (s.bgMode === 'gradient') return 'linear-gradient(' + s.gradAngle + 'deg,' + s.bg + ',' + s.bg2 + ')';
    if (s.bgMode === 'image' && s.bgImage) { const dim = (s.imageDim / 100).toFixed(2); return 'linear-gradient(rgba(0,0,0,' + dim + '),rgba(0,0,0,' + dim + ')),url("' + String(s.bgImage).replace(/"/g, '%22') + '") center/cover'; }
    return s.bg;
  }

  return {
    registry: { SIZES, SIZE_IDS, FONTS, PALETTES, TYPES, TYPE_IDS, DESIGNS, TAGS, BASE_STYLE, RANGES, SHADOWS, getDesign, designsOf, optsFor, search, DEFAULT_QUOTES },
    engine: { defaultsFor, normalize, create, switchDesign, reset, patch, clone, uid, progressColor, cssVars, backgroundCss, hexToRgba, normalizeCountdowns, normalizeQuotes, defaultCountdown }
  };
});
