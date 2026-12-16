/*
 * Widget Gallery V2 — Design Registry + Customization Engine.
 *
 * Pure data and pure functions (no DOM). Loaded in the browser as
 * `window.WidgetGallery.registry / .engine` and in Node for tests via
 * module.exports.
 *
 * Model
 *  - A *design* is a reusable template (layout + default look). Many widget
 *    instances can be created from one design, each with a private config.
 *  - A config is `{ v: 2, type, designId, size, style, opts }`.
 *      style  → colours + typography + shape shared by every widget
 *               (two-colour model: `primary` = header / accent surface,
 *               `bg` = content surface, plus `text`, `accent`, `iconColor`…)
 *      opts   → widget-specific settings (declared per widget type below).
 *  - Every widget type declares its own customization TABS. The editor builds
 *    itself from this schema, so a clock never shows to-do settings.
 *  - Sizes are not a scale factor: each size has its own unit scale and the
 *    renderers choose different layouts/row counts per size.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) { root.WidgetGallery = root.WidgetGallery || {}; Object.assign(root.WidgetGallery, api); }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const CONFIG_VERSION = 3;

  /* ------------------------------------------------------------ sizes */
  /*
   * `cols`/`height` are the launcher presets (unchanged, so saved layouts keep working).
   * `aspect` is the proportion of the widget on a typical 360 dp phone and is what every
   * preview uses, so previews are the real shape of the widget.
   * `k` is the unit scale: renderers measure in "units" (1 unit = 1% of the widget height
   * × k), which keeps a large widget denser than a medium one instead of simply bigger.
   */
  const SIZES = {
    small: { label: 'Small', cols: 2, height: 112, aspect: 1.5, previewAspect: 1, k: 1, android: '2 × 2', refW: 168, previewW: 170 },
    medium: { label: 'Medium', cols: 4, height: 150, aspect: 2.267, previewAspect: 2.1, k: 1, android: '4 × 2', refW: 340, previewW: 340 },
    large: { label: 'Large', cols: 4, height: 205, aspect: 1.659, previewAspect: 1, k: 0.8, android: '4 × 4', refW: 340, previewW: 300 }
  };
  /*
   * `aspect`/`height` are the in-app launcher presets (unchanged, saved layouts keep working).
   * `previewAspect` is the shape a real Android launcher gives the same size class (2×2 ≈ 1:1,
   * 4×2 ≈ 2.1:1, 4×4 ≈ 1:1), used by every Gallery preview so the stage matches the home screen.
   * The renderer never trusts either number for layout when it can measure the real host
   * (`ctx.aspect`), and the Android renderer always uses the size the launcher reports.
   */
  const SIZE_IDS = Object.keys(SIZES);

  const FONTS = {
    sans: { label: 'Modern Sans', css: "system-ui,-apple-system,'Segoe UI',Roboto,sans-serif" },
    serif: { label: 'Classic Serif', css: "Georgia,'Times New Roman',serif" },
    mono: { label: 'Monospace', css: "ui-monospace,SFMono-Regular,Menlo,Consolas,monospace" },
    display: { label: 'Display', css: "'Bricolage Grotesque',system-ui,sans-serif" },
    techno: { label: 'Technical', css: "'Chakra Petch',system-ui,sans-serif" },
    rounded: { label: 'Rounded', css: "ui-rounded,'Nunito','Varela Round',system-ui,sans-serif" },
    condensed: { label: 'Condensed', css: "'Arial Narrow','Roboto Condensed',system-ui,sans-serif" }
  };

  /* Two-colour palettes: `primary` (header / accent surface) + `bg` (content surface). */
  const PALETTES = [
    { id: 'rose', label: 'Rose', primary: '#e8638f', bg: '#e6dde0', bg2: '#f3c9d8', text: '#1a1214', accent: '#e8638f' },
    { id: 'graphite', label: 'Graphite', primary: '#6f7cf0', bg: '#1b1d23', bg2: '#2c3038', text: '#f2f3f6', accent: '#8b9bff' },
    { id: 'midnight', label: 'Midnight', primary: '#3d56e8', bg: '#0e1230', bg2: '#27206b', text: '#eef0ff', accent: '#7fd6ff' },
    { id: 'ocean', label: 'Ocean', primary: '#0f7c8e', bg: '#0b2f3a', bg2: '#1b7f8e', text: '#eafafb', accent: '#ffd166' },
    { id: 'forest', label: 'Forest', primary: '#2f7d5b', bg: '#13241f', bg2: '#2d5a47', text: '#eef7ef', accent: '#b6e36b' },
    { id: 'sunset', label: 'Sunset', primary: '#e2684d', bg: '#3a1230', bg2: '#e2684d', text: '#fff4ec', accent: '#ffd9a0' },
    { id: 'paper', label: 'Paper', primary: '#c2453d', bg: '#fbf7ec', bg2: '#efe6d2', text: '#2c2a26', accent: '#c2453d' },
    { id: 'lavender', label: 'Lavender', primary: '#8b6cf0', bg: '#efeafc', bg2: '#d9cffa', text: '#231a42', accent: '#6d4de0' },
    { id: 'mint', label: 'Mint', primary: '#2fb98f', bg: '#e6f6f0', bg2: '#bfe9d9', text: '#0f2a22', accent: '#1d8f6c' },
    { id: 'sand', label: 'Sand', primary: '#d99a3c', bg: '#f6ecd9', bg2: '#ecd6ac', text: '#3a2a10', accent: '#b9741a' },
    { id: 'mono', label: 'Mono', primary: '#111111', bg: '#ffffff', bg2: '#e6e6e6', text: '#111111', accent: '#111111' },
    { id: 'noir', label: 'Noir', primary: '#f5f5f5', bg: '#0c0c0e', bg2: '#25252b', text: '#f5f5f5', accent: '#f5f5f5' }
  ];

  const BASE_STYLE = {
    bgMode: 'solid', bg: '#1b1d23', bg2: '#2c3038', gradAngle: 145, bgImage: '', imageDim: 35,
    bgOpacity: 100, opacity: 100,
    primary: '#6f7cf0', iconColor: '', headerText: '', text: '#f2f3f6', accent: '#8b9bff', progress: '',
    font: 'sans', fontSize: 100, fontWeight: 500, align: 'left',
    padding: 5.5, spacing: 2.5, radius: 15, borderWidth: 0, borderColor: '#ffffff40', shadow: 'none'
  };
  const RANGES = {
    gradAngle: [0, 360], imageDim: [0, 80], bgOpacity: [0, 100], opacity: [25, 100], fontSize: [70, 140],
    fontWeight: [300, 900], padding: [0, 14], spacing: [0, 10], radius: [0, 32], borderWidth: [0, 6]
  };
  const COLOR_KEYS = ['bg', 'bg2', 'primary', 'text', 'accent', 'borderColor'];
  const OPTIONAL_COLOR_KEYS = ['iconColor', 'headerText', 'progress'];
  const SHADOWS = { none: 'none', soft: '0 4px 14px rgba(0,0,0,.18)', medium: '0 8px 24px rgba(0,0,0,.3)', strong: '0 14px 38px rgba(0,0,0,.45)' };

  /* ------------------------------------------------------------ widget types */
  const TYPES = {
    todo: { id: 'todo', label: 'To-do', kind: 'connected', app: 'todo', appLabel: 'To-Do', blurb: 'Your real tasks. View, complete and add without opening the app.' },
    habit: { id: 'habit', label: 'Habits', kind: 'connected', app: 'sheeshLyfPro', appLabel: "Sheesh's Lyf Pro", blurb: 'Today’s habits from Sheesh’s Lyf Pro. Tap to mark complete.' },
    goal: { id: 'goal', label: 'Goals', kind: 'connected', app: 'goals', appLabel: 'Goals', blurb: 'Selected goals with progress, milestones and achievements.' },
    syllabus: { id: 'syllabus', label: 'Syllabus', kind: 'connected', app: 'records', appLabel: 'Syllabus Tracker', blurb: 'Subject-wise chapter progress from Syllabus Tracker.' },
    countdown: { id: 'countdown', label: 'Countdown', kind: 'independent', blurb: 'Days remaining to the dates that matter.' },
    analog: { id: 'analog', label: 'Analog Clock', kind: 'independent', blurb: 'Large, legible clock faces with their own dials and hands.' },
    digital: { id: 'digital', label: 'Digital Clock', kind: 'independent', blurb: 'Typography-led digital time with optional date and seconds.' },
    quote: { id: 'quote', label: 'Quotes', kind: 'independent', blurb: 'Your own quotes, favourites and automatic rotation.' },
    timeprogress: { id: 'timeprogress', label: 'Time Progress', kind: 'independent', blurb: 'How far through the day, week, month and year you are.' }
  };
  const TYPE_IDS = Object.keys(TYPES);

  /* ------------------------------------------------------------ customization tabs per widget */
  /*
   * Each tab lists built-in `blocks` (typography, shape, palettes, colours, background, spacing)
   * and automatically receives every option whose `tab` equals the tab id.
   */
  const T = (id, label, blocks) => ({ id, label, blocks: blocks || [] });
  const TABS = {
    todo: [T('style', 'Style', ['typography', 'shape']), T('layout', 'Layout'), T('content', 'Content'), T('colours', 'Colours', ['palettes', 'colours']), T('background', 'Background', ['background']), T('advanced', 'Advanced', ['spacing', 'opacity'])],
    habit: [T('style', 'Style', ['typography', 'shape']), T('layout', 'Layout'), T('progress', 'Progress'), T('content', 'Content'), T('colours', 'Colours', ['palettes', 'colours', 'background']), T('advanced', 'Advanced', ['spacing', 'opacity'])],
    goal: [T('style', 'Style', ['typography', 'shape']), T('layout', 'Layout'), T('progress', 'Progress'), T('content', 'Content'), T('colours', 'Colours', ['palettes', 'colours', 'background']), T('advanced', 'Advanced', ['spacing', 'opacity'])],
    syllabus: [T('style', 'Style', ['typography', 'shape']), T('layout', 'Layout'), T('progress', 'Progress'), T('content', 'Content'), T('colours', 'Colours', ['palettes', 'colours', 'background']), T('advanced', 'Advanced', ['spacing', 'opacity'])],
    countdown: [T('style', 'Style', ['typography', 'shape']), T('layout', 'Layout'), T('content', 'Content'), T('colours', 'Colours', ['palettes', 'colours']), T('background', 'Background', ['background']), T('advanced', 'Advanced', ['spacing', 'opacity'])],
    analog: [T('face', 'Clock Face', ['shape']), T('hands', 'Hands'), T('dial', 'Dial'), T('colours', 'Colours', ['palettes', 'colours']), T('background', 'Background', ['background']), T('advanced', 'Advanced', ['opacity'])],
    digital: [T('style', 'Typography', ['typography']), T('layout', 'Layout', ['shape']), T('content', 'Content'), T('colours', 'Colours', ['palettes', 'colours']), T('background', 'Background', ['background']), T('advanced', 'Advanced', ['spacing', 'opacity'])],
    quote: [T('style', 'Typography', ['typography']), T('layout', 'Layout', ['shape']), T('content', 'Quotes'), T('colours', 'Colours', ['palettes', 'colours']), T('background', 'Background', ['background']), T('advanced', 'Advanced', ['spacing', 'opacity'])],
    timeprogress: [T('style', 'Style', ['typography', 'shape']), T('layout', 'Layout'), T('content', 'Periods'), T('colours', 'Colours', ['palettes', 'colours']), T('background', 'Background', ['background']), T('advanced', 'Advanced', ['spacing', 'opacity'])]
  };
  /* Labels for the colour pickers of each widget (style key → label). */
  const COLOUR_FIELDS = {
    todo: [['primary', 'Header colour'], ['bg', 'Content colour'], ['text', 'Task text'], ['headerText', 'Header text (auto)'], ['iconColor', 'Header icons (auto)'], ['accent', 'Checkbox / accent']],
    habit: [['primary', 'Primary colour'], ['bg', 'Surface colour'], ['text', 'Text'], ['accent', 'Accent'], ['progress', 'Completed colour (auto)']],
    goal: [['primary', 'Primary colour'], ['bg', 'Surface colour'], ['text', 'Text'], ['accent', 'Accent'], ['progress', 'Progress colour (auto)']],
    syllabus: [['primary', 'Primary colour'], ['bg', 'Surface colour'], ['text', 'Text'], ['accent', 'Accent'], ['progress', 'Progress colour (auto)']],
    countdown: [['primary', 'Highlight colour'], ['bg', 'Surface colour'], ['text', 'Text'], ['accent', 'Number / ring colour'], ['progress', 'Ring colour (auto)']],
    analog: [['primary', 'Face accent'], ['bg', 'Widget background'], ['text', 'Numerals & text'], ['accent', 'Date & label accent']],
    digital: [['primary', 'Highlight colour'], ['bg', 'Surface colour'], ['text', 'Time colour'], ['accent', 'Accent (seconds, colon)']],
    quote: [['primary', 'Highlight colour'], ['bg', 'Surface colour'], ['text', 'Quote text'], ['accent', 'Author & marks']],
    timeprogress: [['primary', 'Highlight colour'], ['bg', 'Surface colour'], ['text', 'Text'], ['accent', 'Bar / ring colour'], ['progress', 'Progress colour (auto)']]
  };

  /* ------------------------------------------------------------ option helpers */
  const o = (k, t, label, def, extra) => Object.assign({ k, t, label, def }, extra || {});
  const toggle = (k, label, def, tab) => o(k, 'toggle', label, def, { tab: tab || 'layout', vis: true });
  const TITLE = (def, tab) => o('title', 'text', 'Title', def, { tab: tab || 'content', content: true, max: 28 });
  const range = (k, label, def, min, max, step, tab, unit) => o(k, 'range', label, def, { tab, min, max, step: step || 1, unit: unit || '' });
  const color = (k, label, tab) => o(k, 'color', label, '', { tab });

  const TYPE_OPTS = {
    todo: [
      TITLE('All Tasks'),
      o('filter', 'select', 'Show tasks', 'all', { tab: 'content', content: true, choices: [['all', 'All open tasks'], ['today', 'Due today & overdue'], ['overdue', 'Overdue only'], ['upcoming', 'Upcoming'], ['starred', 'Starred']] }),
      o('listId', 'todoList', 'List', 'all', { tab: 'content', content: true }),
      o('sort', 'select', 'Order', 'smart', { tab: 'content', content: true, choices: [['smart', 'Priority, then date'], ['due', 'Due date'], ['alpha', 'A → Z']] }),
      o('group', 'select', 'Group tasks by', 'date', { tab: 'layout', choices: [['date', 'Date (Previous / Today / Upcoming)'], ['list', 'List'], ['none', 'No grouping']] }),
      o('dateFormat', 'select', 'Date format', 'dd-MM', { tab: 'layout', choices: [['dd-MM', '25-11'], ['d MMM', '25 Nov'], ['EEE d MMM', 'Tue 25 Nov'], ['dd/MM/yyyy', '25/11/2025']] }),
      toggle('uppercase', 'UPPERCASE titles', false),
      toggle('subtasks', 'Subtasks', true),
      toggle('checks', 'Completion circles', true),
      toggle('due', 'Dates', true),
      toggle('count', 'Remaining count', true),
      toggle('quickAdd', 'Add (+) button', true),
      range('actionButtonSize', 'Header button size', 6.4, 4.5, 10.4, 0.4, 'layout', ' units'),
      o('doneStyle', 'select', 'Completed tasks', 'strike', { tab: 'advanced', choices: [['strike', 'Strike through'], ['fade', 'Fade out'], ['hide', 'Hide']] })
    ],
    habit: [
      TITLE('Habits'),
      o('habitIds', 'habitPicker', 'Habits to show (none = all active)', [], { tab: 'content', content: true }),
      range('ringWidth', 'Ring thickness', 9, 4, 16, 1, 'progress'),
      toggle('streak', 'Streak counts', true),
      toggle('summary', 'Done / total summary', true),
      toggle('names', 'Habit names', true)
    ],
    goal: [
      TITLE('Goals'),
      o('goalIds', 'goalPicker', 'Goals to show (none = top goals)', [], { tab: 'content', content: true }),
      o('progressLabel', 'select', 'Progress label', 'percent', { tab: 'progress', choices: [['percent', 'Percentage'], ['fraction', 'Milestones (4/7)'], ['both', 'Both']] }),
      range('barHeight', 'Bar thickness', 2.4, 1, 6, 0.2, 'progress'),
      toggle('percent', 'Percentages', true, 'progress'),
      toggle('milestones', 'Milestone counts', true),
      toggle('achievements', 'Achievements', true),
      toggle('deadline', 'Target dates', true),
      toggle('image', 'Goal image / icon', true)
    ],
    syllabus: [
      TITLE('Syllabus'),
      o('subjects', 'subjectPicker', 'Subjects', ['biology', 'physics', 'chemistry'], { tab: 'content', content: true }),
      o('metric', 'select', 'Measure progress by', 'chapters', { tab: 'progress', content: true, choices: [['chapters', 'Completed chapters'], ['tasks', 'Completed chapter tasks']] }),
      range('barHeight', 'Bar thickness', 2.4, 1, 6, 0.2, 'progress'),
      toggle('percent', 'Percentages', true, 'progress'),
      toggle('counts', 'Chapters done / total', true, 'progress'),
      toggle('overall', 'Overall progress', true)
    ],
    countdown: [
      o('countdowns', 'countdowns', 'Countdowns', [], { tab: 'content', content: true }),
      o('auto', 'toggle', 'Always show the next upcoming', true, { tab: 'content', content: true }),
      o('unit', 'select', 'Remaining time as', 'days', { tab: 'layout', choices: [['days', 'Days'], ['weeks', 'Weeks + days'], ['auto', 'Automatic']] }),
      o('dateFormat', 'select', 'Date format', 'long', { tab: 'layout', choices: [['long', 'Fri, 14 Mar 2031'], ['short', '14 Mar'], ['numeric', '14/03/2031'], ['iso', '2031-03-14']] }),
      toggle('showTitle', 'Event title', true), toggle('showDate', 'Date and time', true), toggle('showLabel', 'Unit label', true),
      o('doneText', 'text', 'Text on the day', 'Today!', { tab: 'advanced', max: 18 }),
      o('unitLabel', 'text', 'Custom “days left” label', '', { tab: 'advanced', max: 16 })
    ],
    analog: [
      o('shape', 'select', 'Face shape', 'circle', { tab: 'face', choices: [['circle', 'Circle'], ['squircle', 'Rounded square']] }),
      range('faceSize', 'Face size', 96, 70, 100, 1, 'face', '%'),
      toggle('showDate', 'Date window', true, 'face'),
      o('dateFormat', 'select', 'Date format', 'short', { tab: 'face', choices: [['short', 'Fri 14'], ['long', 'Fri, 14 Mar'], ['day', '14'], ['iso', '2031-03-14']] }),
      toggle('showLabel', 'Dial text', true, 'face'),
      o('label', 'text', 'Dial text', '', { tab: 'face', max: 16 }),
      o('handStyle', 'select', 'Hand style', 'classic', { tab: 'hands', choices: [['classic', 'Classic tapered'], ['slim', 'Slim'], ['bold', 'Bold'], ['baton', 'Baton']] }),
      toggle('showSeconds', 'Seconds hand', true, 'hands'),
      o('sweep', 'toggle', 'Smooth sweeping seconds', false, { tab: 'hands' }),
      range('handWidth', 'Hand thickness', 100, 60, 180, 5, 'hands', '%'),
      color('handColor', 'Hour & minute hands (auto)', 'hands'),
      color('secondColor', 'Seconds hand (auto)', 'hands'),
      o('markers', 'select', 'Markers', 'lines', { tab: 'dial', choices: [['lines', 'Lines'], ['dots', 'Dots'], ['numerals', 'Numerals'], ['roman', 'Roman numerals'], ['none', 'None']] }),
      toggle('minuteTicks', 'Minute ticks', true, 'dial'),
      color('dialColor', 'Dial fill (auto)', 'dial'),
      color('bezelColor', 'Bezel colour (auto)', 'dial'),
      range('bezel', 'Bezel thickness', 2.4, 0, 8, 0.2, 'dial'),
      o('dialFill', 'select', 'Dial finish', 'flat', { tab: 'dial', choices: [['flat', 'Flat'], ['gradient', 'Soft gradient'], ['sunburst', 'Sunburst']] })
    ],
    digital: [
      o('label', 'text', 'Label', '', { tab: 'content', max: 20 }),
      o('hour12', 'toggle', '12-hour format', false, { tab: 'layout' }),
      o('seconds', 'toggle', 'Show seconds', false, { tab: 'layout' }),
      o('blink', 'toggle', 'Blinking colon', true, { tab: 'advanced' }),
      o('dateFormat', 'text', 'Date format (EEEE EEE d dd MMMM MMM MM yyyy)', 'EEE, d MMM', { tab: 'advanced', max: 30 }),
      toggle('showDate', 'Date', true), toggle('showAmPm', 'AM / PM', true), toggle('showLabel', 'Label', true)
    ],
    quote: [
      o('quotes', 'quotes', 'Quotes', [], { tab: 'content', content: true }),
      o('rotate', 'select', 'Rotate automatically', '60', { tab: 'content', content: true, choices: [['0', 'Off'], ['1', 'Every minute'], ['15', 'Every 15 minutes'], ['60', 'Every hour'], ['1440', 'Daily']] }),
      o('favOnly', 'toggle', 'Only favourites', false, { tab: 'content', content: true }),
      o('order', 'select', 'Order', 'shuffle', { tab: 'content', content: true, choices: [['shuffle', 'Shuffled'], ['sequential', 'In order']] }),
      o('italic', 'toggle', 'Italic text', false, { tab: 'style' }),
      toggle('showAuthor', 'Author', true), toggle('showMarks', 'Quote marks', true), toggle('favBtn', 'Favourite button', true)
    ],
    timeprogress: [
      o('periods', 'periodPicker', 'Periods', ['day', 'week', 'month', 'year'], { tab: 'content', content: true }),
      o('weekStart', 'select', 'Week starts on', 'monday', { tab: 'content', content: true, choices: [['monday', 'Monday'], ['sunday', 'Sunday'], ['saturday', 'Saturday']] }),
      range('thickness', 'Ring / bar thickness', 8, 4, 16, 1, 'layout'),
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
      featured: !!extra.featured,
      native: extra.native || id      // design id the Android Canvas renderer draws for this design
    });
  }

  /* ---- To-do */
  D('todo.clean', 'todo', 'Clean List', 'Modern', 'A coloured header with + / refresh / settings and a grouped, easy-to-scan task list.', { primary: '#e8638f', bg: '#e6dde0', bg2: '#f3c9d8', text: '#1a1214', accent: '#e8638f', radius: 14, font: 'sans', fontWeight: 600 }, { featured: true });
  D('todo.checklist', 'todo', 'Editorial Checklist', 'Editorial', 'Ruled paper, a red margin and a classic serif masthead.', { primary: '#c2453d', bg: '#fbf7ec', bg2: '#efe6d2', text: '#2c2a26', accent: '#c2453d', font: 'serif', radius: 8, shadow: 'soft', fontWeight: 500 }, { opts: { title: 'Today', filter: 'today', group: 'none' }, featured: true });
  D('todo.cards', 'todo', 'Compact Cards', 'Modern', 'Every task is its own card on a deep gradient.', { bgMode: 'gradient', primary: '#8c9bff', bg: '#161a33', bg2: '#2a2f66', text: '#f1f2ff', accent: '#8c9bff', radius: 17, fontWeight: 600 }, { opts: { title: 'Tasks', group: 'none' } });
  D('todo.focus', 'todo', 'Minimal Daily', 'Minimal', 'The big day number and a quiet three-line list.', { primary: '#f4f4f5', bg: '#101114', text: '#f4f4f5', accent: '#f4f4f5', font: 'display', radius: 19, fontWeight: 700 }, { opts: { title: 'Today', filter: 'today', group: 'none', due: false } });
  D('todo.calendar', 'todo', 'Calendar Tasks', 'Calendar', 'A week strip showing which days have tasks, with the day’s list below.', { primary: '#3b6cf6', bg: '#f6f7f9', bg2: '#e4e8f2', text: '#16181d', accent: '#3b6cf6', radius: 16, shadow: 'soft', fontWeight: 600 }, { opts: { title: 'This week', filter: 'all', group: 'none' }, sizes: ['medium', 'large'], native: 'todo.cards' });
  D('todo.ring', 'todo', 'Progress Focus', 'Playful', 'A ring that tracks today’s progress beside the next tasks.', { bgMode: 'gradient', primary: '#3a1d12', bg: '#ffcf70', bg2: '#ff8a6b', text: '#3a1d12', accent: '#3a1d12', font: 'rounded', radius: 20, fontWeight: 700 }, { opts: { title: 'Today', filter: 'today', group: 'none' }, sizes: ['medium', 'large'] });

  /* ---- Habits */
  D('habit.rings', 'habit', 'Daily Rings', 'Playful', 'A ring per habit that fills when you check in.', { bgMode: 'gradient', primary: '#ffb3de', bg: '#2b1c4f', bg2: '#5a2d82', text: '#fbf3ff', accent: '#ffb3de', font: 'rounded', radius: 18, fontWeight: 700 }, { featured: true });
  D('habit.list', 'habit', 'Checklist', 'Modern', 'Tap-to-complete rows with streak flames.', { primary: '#34d399', bg: '#13171c', text: '#f3f6f8', accent: '#34d399', radius: 15, fontWeight: 600 }, { native: 'habit.streak' });
  D('habit.streak', 'habit', 'Streak Ledger', 'Editorial', 'A clean ledger of habits with their running streaks.', { primary: '#1f6f54', bg: '#f4f1ea', text: '#1f1f1f', accent: '#1f6f54', font: 'serif', radius: 9, shadow: 'soft' });
  D('habit.week', 'habit', 'Week Strip', 'Modern', 'Seven days at a glance for each habit.', { bgMode: 'gradient', primary: '#5ff0c1', bg: '#0f2027', bg2: '#2c5364', text: '#eafff8', accent: '#5ff0c1', font: 'techno', radius: 14 }, { sizes: ['medium', 'large'] });
  D('habit.focus', 'habit', 'Single Habit', 'Minimal', 'One habit, one large ring, one tap.', { primary: '#ff7a59', bg: '#0b0b0d', text: '#fafafa', accent: '#ff7a59', font: 'display', radius: 21, fontWeight: 700, align: 'center' }, { defaultSize: 'small' });

  /* ---- Goals */
  D('goal.bars', 'goal', 'Progress Bars', 'Modern', 'Goal titles with slim, colour-coded progress bars.', { primary: '#62d2a2', bg: '#14171f', text: '#f2f4f7', accent: '#62d2a2', radius: 15, fontWeight: 600 }, { featured: true });
  D('goal.spotlight', 'goal', 'Spotlight', 'Elegant', 'One goal with its image, a ring and the next milestone.', { bgMode: 'gradient', primary: '#f5d98b', bg: '#2a1b3d', bg2: '#44318d', text: '#f8f3ff', accent: '#f5d98b', font: 'serif', radius: 20, align: 'center' }, { defaultSize: 'small' });
  D('goal.roadmap', 'goal', 'Roadmap', 'Minimal', 'Milestones as a connected stepper towards the goal.', { primary: '#3b6cf6', bg: '#f6f7f9', text: '#16181d', accent: '#3b6cf6', radius: 13, shadow: 'soft' }, { sizes: ['medium', 'large'] });
  D('goal.trophy', 'goal', 'Achievements', 'Playful', 'Recent achievements beside overall progress.', { bgMode: 'gradient', primary: '#c0392b', bg: '#ffe29f', bg2: '#ffa99f', text: '#432818', accent: '#c0392b', font: 'rounded', radius: 18, fontWeight: 700 }, { sizes: ['medium', 'large'] });

  /* ---- Syllabus */
  D('syllabus.bars', 'syllabus', 'Subject Bars', 'Modern', 'Biology, Physics and Chemistry as labelled bars.', { primary: '#4cc38a', bg: '#10151c', text: '#f1f5f9', accent: '#4cc38a', radius: 15, fontWeight: 600 }, { featured: true });
  D('syllabus.rings', 'syllabus', 'Triple Ring', 'Elegant', 'Three concentric rings, one per subject.', { bgMode: 'gradient', primary: '#ffd479', bg: '#0b1026', bg2: '#1a2a5e', text: '#eef2ff', accent: '#ffd479', font: 'serif', radius: 20 }, { sizes: ['medium', 'large'] });
  D('syllabus.columns', 'syllabus', 'Column Gauges', 'Playful', 'Tall gauges that fill as chapters complete.', { primary: '#e8590c', bg: '#fff1d6', text: '#3b2a12', accent: '#e8590c', font: 'rounded', radius: 18, fontWeight: 700 });
  D('syllabus.numbers', 'syllabus', 'Big Numbers', 'Minimal', 'Oversized percentages, nothing else.', { primary: '#0e0e10', bg: '#ffffff', text: '#0e0e10', accent: '#0e0e10', font: 'display', radius: 16, fontWeight: 800, shadow: 'soft' });

  /* ---- Countdown */
  D('countdown.minimal', 'countdown', 'Minimal Typography', 'Minimal', 'A huge number and a whisper of text.', { primary: '#171717', bg: '#f7f5f0', text: '#171717', accent: '#171717', font: 'display', radius: 18, fontWeight: 800 }, { featured: true });
  D('countdown.circle', 'countdown', 'Circular Progress', 'Modern', 'A ring that fills as the date approaches.', { bgMode: 'gradient', primary: '#60a5fa', bg: '#0f172a', bg2: '#1e3a8a', text: '#f1f5ff', accent: '#60a5fa', radius: 20, align: 'center', fontWeight: 700 });
  D('countdown.card', 'countdown', 'Information Card', 'Elegant', 'Title, date, weeks and days — the whole picture.', { primary: '#fbbf24', bg: '#1c1917', text: '#f5f5f4', accent: '#fbbf24', font: 'serif', radius: 13, shadow: 'medium' });
  D('countdown.calendar', 'countdown', 'Calendar Page', 'Playful', 'A tear-off calendar page with the days to go.', { primary: '#e5484d', bg: '#ffffff', text: '#2b2b2b', accent: '#e5484d', font: 'rounded', radius: 14, shadow: 'soft', fontWeight: 700 });
  D('countdown.stack', 'countdown', 'Event Stack', 'Modern', 'Your next events stacked, each with its own days-left chip.', { primary: '#ff7a59', bg: '#17151f', text: '#f6f3ff', accent: '#ff7a59', radius: 16, fontWeight: 600 }, { sizes: ['medium', 'large'], native: 'countdown.card' });

  /* ---- Analog clock */
  D('analog.classic', 'analog', 'Classic', 'Elegant', 'Roman numerals, tapered hands and a brass bezel.', { primary: '#b4572f', bg: '#14161d', text: '#2b2520', accent: '#b4572f', radius: 18, font: 'serif' }, { opts: { markers: 'roman', handStyle: 'classic', dialColor: '#f4efe4', bezelColor: '#b08d57', dialFill: 'gradient', bezel: 3 }, featured: true });
  D('analog.minimal', 'analog', 'Minimal', 'Minimal', 'No clutter: thin hands, dots and one accent.', { primary: '#ff4d2e', bg: '#ffffff', text: '#111111', accent: '#ff4d2e', radius: 18 }, { opts: { markers: 'dots', handStyle: 'slim', minuteTicks: false, bezel: 0, dialColor: '#ffffff', showDate: false, handColor: '#111111' } });
  D('analog.modern', 'analog', 'Modern', 'Modern', 'A dark dial with bold baton hands and lume markers.', { primary: '#f6b93b', bg: '#0b0c10', text: '#f2f3f6', accent: '#f6b93b', radius: 18, font: 'techno' }, { opts: { markers: 'lines', handStyle: 'baton', dialColor: '#16181f', bezelColor: '#2b2f3a', bezel: 2, dialFill: 'sunburst' } });
  D('analog.orbit', 'analog', 'Orbit', 'Playful', 'A colourful face with big numerals and rounded hands.', { bgMode: 'gradient', primary: '#ff9ec7', bg: '#2b1c4f', bg2: '#5a2d82', text: '#ffffff', accent: '#ffd479', radius: 18, font: 'rounded' }, { opts: { markers: 'numerals', handStyle: 'bold', shape: 'squircle', dialColor: '#3b2872', bezelColor: '#ff9ec7', bezel: 2.4, minuteTicks: false } });
  D('analog.bold', 'analog', 'Bold Numerals', 'Modern', 'Oversized numerals on a bright face, readable from across the room.', { primary: '#111111', bg: '#ffd60a', text: '#111111', accent: '#e11d48', radius: 18, font: 'display', fontWeight: 800 }, { opts: { markers: 'numerals', handStyle: 'bold', dialColor: '#ffffff', bezelColor: '#111111', bezel: 3, minuteTicks: false, showDate: false }, native: 'analog.orbit' });

  /* ---- Digital clock */
  D('digital.flip', 'digital', 'Flip Clock', 'Modern', 'Split-flap tiles for hours and minutes.', { primary: '#f87171', bg: '#0b0b0e', text: '#f5f5f5', accent: '#f87171', radius: 18, font: 'techno', fontWeight: 700, align: 'center' }, { featured: true });
  D('digital.minimal', 'digital', 'Minimal Typography', 'Minimal', 'Just the time, huge, in a light weight.', { primary: '#111111', bg: '#f8f7f4', text: '#111111', accent: '#111111', radius: 18, font: 'display', fontWeight: 300 });
  D('digital.display', 'digital', 'LCD Display', 'Playful', 'A segment-style readout with a glowing backlight.', { primary: '#7cffb2', bg: '#06160d', text: '#7cffb2', accent: '#7cffb2', radius: 13, font: 'mono', fontWeight: 700, align: 'center' });
  D('digital.editorial', 'digital', 'Editorial', 'Editorial', 'Serif time with a full written date.', { primary: '#c2453d', bg: '#f4efe4', text: '#2b2520', accent: '#c2453d', radius: 10, font: 'serif', fontWeight: 500, shadow: 'soft' }, { opts: { dateFormat: 'EEEE, d MMMM' } });
  D('digital.stack', 'digital', 'Stacked', 'Elegant', 'Hours over minutes in one tall, confident column.', { bgMode: 'gradient', primary: '#a5b4fc', bg: '#111827', bg2: '#312e81', text: '#eef2ff', accent: '#a5b4fc', radius: 18, font: 'display', fontWeight: 800 }, { native: 'digital.minimal' });

  /* ---- Quotes */
  D('quote.editorial', 'quote', 'Pull Quote', 'Editorial', 'A magazine pull-quote with a red rule.', { primary: '#c2453d', bg: '#f4efe4', text: '#2b2520', accent: '#c2453d', radius: 12, font: 'serif', shadow: 'soft' }, { featured: true });
  D('quote.postcard', 'quote', 'Postcard', 'Elegant', 'Centred text, a double border and a quiet gradient.', { bgMode: 'gradient', primary: '#e8c987', bg: '#14213d', bg2: '#27406e', text: '#f4f1e8', accent: '#e8c987', radius: 14, font: 'serif', align: 'center', borderWidth: 1, borderColor: '#e8c98766' });
  D('quote.plain', 'quote', 'Plain Line', 'Minimal', 'Plain text, nothing in the way.', { primary: '#111111', bg: '#ffffff', text: '#111111', accent: '#6b7280', radius: 18, font: 'sans', fontWeight: 500 });
  D('quote.poster', 'quote', 'Poster', 'Playful', 'Loud type on a bold colour block.', { bgMode: 'gradient', primary: '#111111', bg: '#ff5d8f', bg2: '#ff9a3c', text: '#1a0b14', accent: '#1a0b14', radius: 18, font: 'display', fontWeight: 800 });

  /* ---- Time progress */
  D('timeprogress.rings', 'timeprogress', 'Circular', 'Modern', 'A ring each for the day, week, month and year.', { primary: '#7aa2ff', bg: '#10152b', text: '#eef2ff', accent: '#7aa2ff', radius: 18, fontWeight: 700 }, { featured: true });
  D('timeprogress.bars', 'timeprogress', 'Linear', 'Minimal', 'Labelled progress bars with time remaining.', { primary: '#111111', bg: '#f6f5f2', text: '#111111', accent: '#111111', radius: 15, fontWeight: 600 });
  D('timeprogress.grid', 'timeprogress', 'Dot Grid', 'Playful', 'A dot for every hour, day or week.', { primary: '#34d399', bg: '#0f1a17', text: '#e8fff6', accent: '#34d399', radius: 18, font: 'rounded', fontWeight: 700 }, { extraOpts: [o('gridPeriod', 'select', 'Dots represent', 'year', { tab: 'layout', choices: [['day', 'Today (hours)'], ['month', 'This month (days)'], ['year', 'This year (weeks)']] })] });
  D('timeprogress.type', 'timeprogress', 'Typography', 'Editorial', 'A giant percentage with the rest as footnotes.', { primary: '#c2453d', bg: '#f4efe4', text: '#2b2520', accent: '#c2453d', radius: 12, font: 'serif', fontWeight: 500 });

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
  function tabsFor(type) { return TABS[type] || []; }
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

  /* ------------------------------------------------------------ colour maths */
  const isHex = (v) => /^#[0-9a-f]{3,8}$/i.test(String(v || ''));
  function rgb(hex) {
    let h = String(hex || '#000').replace('#', '');
    if (h.length === 3 || h.length === 4) h = h.split('').map(c => c + c).join('');
    const n = parseInt(h.slice(0, 6), 16) || 0;
    return [n >> 16 & 255, n >> 8 & 255, n & 255];
  }
  function luminance(hex) {
    const f = c => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
    const [r, g, b] = rgb(hex); return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  }
  /** WCAG contrast ratio between two colours (1 – 21). */
  function contrast(a, b) { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }
  /** Dark or white text — whichever reads better on `bg`. */
  function readable(bg) { return luminance(bg) > 0.42 ? '#111216' : '#ffffff'; }
  function hexToRgba(hex, a) { const [r, g, b] = rgb(hex); return 'rgba(' + r + ',' + g + ',' + b + ',' + a + ')'; }

  /* ------------------------------------------------------------ engine */
  const uid = (p) => (p || 'gw') + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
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
    return { v: CONFIG_VERSION, type: d.type, designId, size: d.defaultSize, style: clone(d.style), opts };
  }

  /**
   * Upgrade a V1 configuration (stored by the previous Widget Gallery). V1 measured padding /
   * spacing / radius in px and had no `primary` colour. Nothing the user chose is lost: colours,
   * fonts, content and visibility toggles are kept; the old accent becomes the primary colour.
   */
  function migrate(cfg) {
    if (!cfg || typeof cfg !== 'object') return cfg;
    if ((cfg.v || 1) >= CONFIG_VERSION) return cfg;
    const out = clone(cfg); out.style = out.style || {}; out.opts = out.opts || {};
    const s = out.style;
    if (s.primary === undefined) s.primary = s.accent;
    if (Number.isFinite(+s.padding)) s.padding = Math.round(+s.padding / 2.5 * 2) / 2;
    if (Number.isFinite(+s.spacing)) s.spacing = Math.round(+s.spacing / 2.5 * 2) / 2;
    if (Number.isFinite(+s.radius)) s.radius = Math.round(+s.radius / 1.5);
    if (out.type === 'todo') {
      if (out.opts.filter === undefined) out.opts.filter = 'today';
      if (Number(out.opts.actionButtonSize) === 10.4) out.opts.actionButtonSize = 6.4;
    }
    out.v = CONFIG_VERSION;
    return out;
  }

  /** Fill in anything missing and clamp every value, so any stored/imported config renders. */
  function normalize(input) {
    const cfg = input && byId[input.designId] ? migrate(input) : input;
    if (!cfg || !byId[cfg.designId]) return normalize(defaultsFor('todo.clean'));
    const d = byId[cfg.designId];
    const base = defaultsFor(d.id);
    const out = { v: CONFIG_VERSION, type: d.type, designId: d.id, size: d.sizes.includes(cfg.size) ? cfg.size : d.defaultSize, style: {}, opts: {} };
    Object.keys(base.style).forEach(k => {
      let val = cfg.style && cfg.style[k] !== undefined ? cfg.style[k] : base.style[k];
      if (RANGES[k]) { val = Number(val); if (!Number.isFinite(val)) val = base.style[k]; val = clamp(val, RANGES[k][0], RANGES[k][1]); }
      if (COLOR_KEYS.includes(k) && !isHex(val)) val = base.style[k];
      if (OPTIONAL_COLOR_KEYS.includes(k) && val && !isHex(val)) val = '';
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
      else if (x.t === 'range') { val = Number(val); if (!Number.isFinite(val)) val = x.def; val = clamp(val, x.min, x.max); }
      else if (x.t === 'color') val = isHex(val) ? val : '';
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
  function switchDesign(cfg, designId, keepColours) {
    const next = defaultsFor(designId);
    optsFor(designId).forEach(x => {
      if ((x.content || x.k === 'title') && cfg.opts && cfg.opts[x.k] !== undefined && cfg.type === next.type) next.opts[x.k] = clone(cfg.opts[x.k]);
    });
    if (keepColours && cfg.type === next.type) ['primary', 'bg', 'bg2', 'text', 'accent'].forEach(k => { next.style[k] = cfg.style[k]; });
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
  /** Apply a two-colour palette. */
  function applyPalette(cfg, paletteId) {
    const p = PALETTES.find(x => x.id === paletteId); if (!p) return cfg;
    const next = clone(cfg);
    Object.assign(next.style, { primary: p.primary, bg: p.bg, bg2: p.bg2, text: p.text, accent: p.accent, progress: '', headerText: '', iconColor: '' });
    return normalize(next);
  }
  const progressColor = (style) => style.progress || style.accent;
  /** Text colour that is readable on the header (user override wins). */
  const headerText = (style) => style.headerText || readable(style.primary);
  const iconColor = (style) => style.iconColor || headerText(style);
  /** Warnings the editor shows when the chosen colours are hard to read. */
  function contrastIssues(cfg) {
    const s = cfg.style, issues = [];
    if (contrast(s.text, s.bg) < 3.5) issues.push({ key: 'text', msg: 'Text is hard to read on the content colour.', fix: { 'style.text': readable(s.bg) } });
    if (s.headerText && contrast(s.headerText, s.primary) < 3) issues.push({ key: 'headerText', msg: 'Header text is hard to read on the primary colour.', fix: { 'style.headerText': '' } });
    return issues;
  }

  /** Everything the renderer needs as inline CSS custom properties. */
  function cssVars(cfg) {
    const s = cfg.style, size = SIZES[cfg.size] || SIZES.medium;
    const vars = {
      '--gw-text': s.text, '--gw-accent': s.accent, '--gw-primary': s.primary, '--gw-onprimary': headerText(s), '--gw-icon': iconColor(s),
      '--gw-prog': progressColor(s), '--gw-font': FONTS[s.font].css,
      '--gw-fs': (s.fontSize / 100).toFixed(2), '--gw-k': size.k, '--gw-fw': s.fontWeight, '--gw-align': s.align,
      '--gw-u': 'calc(var(--gw-fs) * var(--gw-k) * 1cqmin)',
      '--gw-pad': 'calc(var(--gw-u) * ' + s.padding + ')', '--gw-gap': 'calc(var(--gw-u) * ' + s.spacing + ')',
      '--gw-r': 'calc(1cqmin * ' + s.radius + ')', '--gw-opacity': (s.opacity / 100).toFixed(2),
      '--gw-bgop': (s.bgOpacity / 100).toFixed(2), '--gw-bw': s.borderWidth + 'px', '--gw-bc': s.borderColor, '--gw-shadow': SHADOWS[s.shadow],
      '--gw-muted': hexToRgba(s.text, 0.62), '--gw-faint': hexToRgba(s.text, 0.14),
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
  /* ------------------------------------------------------------ shared responsive metrics */
  /*
   * ONE set of proportions for both renderers. The web renderer calls `circleMetrics()` directly;
   * the Android renderer receives `LAYOUT_SPEC` inside the native config (`toNative().spec`) and
   * evaluates the same formulas (GalleryWidgetRenderer.circleMetrics) against the real launcher
   * size. All lengths are design units (1 unit = 1% of the smaller side × font scale × size scale).
   */
  const LAYOUT_SPEC = {
    version: 1,
    circle: {
      ringR: 0.42, ringSw: 0.09,        // ring radius / stroke as a share of the ring box
      numRatio: 0.46,                   // countdown number height as a share of the ring box
      numFit: 0.62,                     // widest the number may be, share of the ring box
      glyphW: 0.58,                     // average digit width / font size
      unitRatio: 0.27, unitMin: 4.2, unitMax: 9, unitGap: 0.06,
      titleReserve: 9.5, rowMaxW: 0.42, stackMaxW: 0.9,
      doneRatio: 0.2
    },
    todo: { clean: { head: 16, headMedium: 17, group: 8.2, row: 11.4, rowSmall: 11, headF: 8.4, headFSmall: 7.6, moreH: 6 } }
  };
  /** Countdown "circle" layout in units. `W`,`H` = widget size in units, `pad` = padding in units. */
  function circleMetrics(size, W, H, pad, o) {
    o = o || {}; const S = LAYOUT_SPEC.circle, aw = W - 2 * pad, ah = H - 2 * pad;
    const title = o.showTitle !== false, label = o.showLabel !== false, count = Math.max(1, o.digits || 1);
    let dia, layout, extra = 0;
    if (size === 'medium') { layout = 'row'; dia = Math.min(ah, aw * S.rowMaxW); }
    else {
      layout = 'stack';
      dia = Math.min(aw * S.stackMaxW, ah - (title ? S.titleReserve : 0) - extra);
    }
    dia = Math.max(20, dia);
    let numF;
    if (o.done) numF = Math.min(dia * S.doneRatio, dia * S.numFit / (Math.max(3, count) * S.glyphW * 1.05));
    else numF = Math.min(dia * S.numRatio, dia * S.numFit / (Math.max(1, count) * S.glyphW));
    const unitF = Math.min(S.unitMax, Math.max(S.unitMin, numF * S.unitRatio));
    const showUnit = label && !o.done && dia * S.numFit > 0 && (numF + unitF * (1 + S.unitGap)) <= dia * 0.7;
    const gap = unitF * S.unitGap, block = numF + (showUnit ? gap + unitF : 0);
    return { layout, dia, ringR: S.ringR, ringSw: S.ringSw, numF, unitF, showUnit, gap, block,
      titleF: layout === 'row' ? 7.4 : size === 'small' ? 5.8 : 6.6, dateF: 4.8, aw, ah };
  }

  /**
   * The configuration as the Android Canvas renderer understands it. V2 configs are passed
   * through *unconverted* (`v: 2`): padding / spacing / radius stay in design units and `k`
   * (the size scale) is included, so the native renderer evaluates the same geometry at the size
   * the launcher actually reports. Only designs without a native drawing routine fall back to
   * their closest native sibling (`native` in the registry).
   */
  function toNative(cfg) {
    const d = byId[cfg.designId], style = clone(cfg.style), size = SIZES[cfg.size] || SIZES.medium;
    style.accent2 = cfg.style.accent;
    style.accent = cfg.style.primary || cfg.style.accent;
    return { v: 2, k: size.k, designId: d.native, sourceDesignId: d.id, size: cfg.size, style, opts: cfg.opts, spec: LAYOUT_SPEC };
  }

  return {
    CONFIG_VERSION,
    registry: { LAYOUT_SPEC, circleMetrics, SIZES, SIZE_IDS, FONTS, PALETTES, TYPES, TYPE_IDS, DESIGNS, TAGS, BASE_STYLE, RANGES, SHADOWS, TABS, COLOUR_FIELDS, getDesign, designsOf, optsFor, tabsFor, search, DEFAULT_QUOTES },
    engine: { defaultsFor, normalize, migrate, create, switchDesign, reset, patch, applyPalette, clone, uid, progressColor, headerText, iconColor, contrast, contrastIssues, readable, luminance, cssVars, backgroundCss, hexToRgba, toNative, normalizeCountdowns, normalizeQuotes, defaultCountdown }
  };
});
