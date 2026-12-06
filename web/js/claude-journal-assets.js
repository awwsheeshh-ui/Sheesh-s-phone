// Journal artwork. Everything is original and drawn in code as SVG, so pages stay
// sharp at any size and no image files need to be hosted.
(() => {
'use strict';
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let seq = 0;
const uidSvg = () => 'jp' + (++seq);
const rect = (x, y, w, h, fill, extra = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" ${extra}/>`;
const line = (x1, y1, x2, y2, stroke, sw = 2, extra = '') => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${stroke}" stroke-width="${sw}" ${extra}/>`;
const txt = (x, y, s, size, fill = '#333', extra = '') => `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" font-family="system-ui,sans-serif" ${extra}>${esc(s)}</text>`;
const emo = (x, y, s, size) => `<text x="${x}" y="${y}" font-size="${size}" text-anchor="middle">${s}</text>`;

function pattern(w, h, tw, th, body) {
  const id = uidSvg();
  return `<defs><pattern id="${id}" width="${tw}" height="${th}" patternUnits="userSpaceOnUse">${body}</pattern></defs>` + rect(0, 0, w, h, `url(#${id})`);
}

// "Paper style" row of the Customize tab.
const PAPERS = {
  blank: () => '',
  dots: (w, h) => pattern(w, h, 45, 45, '<circle cx="22" cy="22" r="2.6" fill="#c4c4cc"/>'),
  grid: (w, h) => pattern(w, h, 64, 64, '<path d="M64 0H0V64" fill="none" stroke="#cfcfd4" stroke-width="2"/>'),
  lines: (w, h) => pattern(w, h, w, 62, line(70, 60, w - 70, 60, '#cfcfd4')),
  widelines: (w, h) => pattern(w, h, w, 84, line(0, 82, w, 82, '#cfcfd4')),
  smallgrid: (w, h) => pattern(w, h, 44, 44, '<path d="M44 0H0V44" fill="none" stroke="#d4d4d8" stroke-width="2"/>'),
  diagonal: (w, h) => pattern(w, h, 30, 30, '<path d="M-5-5 35 35M-5 25 5 35M25-5 35 5" stroke="#c9c9ce" stroke-width="2"/>'),
  plus: (w, h) => pattern(w, h, 52, 52, '<path d="M18 26h16M26 18v16" stroke="#c4c4cc" stroke-width="2.4"/>'),
  finegrid: (w, h) => pattern(w, h, 24, 24, '<path d="M24 0H0V24" fill="none" stroke="#d4d4d8" stroke-width="1.5"/>'),
  dashed: (w, h) => pattern(w, h, w, 40, line(0, 38, w, 38, '#cfcfd4', 2, 'stroke-dasharray="10 8"')),
};

// Paper tab, "Basic paper 1" and "Basic paper 2". They tint with the page colour.
const rule = (w, h, gap, color, sw = 2, extra = '') => pattern(w, h, w, gap, line(0, gap - 2, w, gap - 2, color, sw, extra));
const squares = (w, h, s, color) => pattern(w, h, s, s, `<path d="M${s} 0H0V${s}" fill="none" stroke="${color}" stroke-width="2"/>`);
const margin = (w, h) => line(w * .17, 0, w * .17, h, '#ff6b6b', 5);
const SHEETS = {
  p1plain: () => '',
  p1lined: (w, h) => rule(w, h, 62, '#cdd0d6'),
  p1grid: (w, h) => squares(w, h, 62, '#cdd0d6'),
  p1dots: PAPERS.dots,
  p2fine: (w, h) => squares(w, h, 30, '#c3c9bd'),
  p2margin: (w, h) => rule(w, h, 34, '#6fb7a8') + margin(w, h),
  p2mgrid: (w, h) => squares(w, h, 38, '#9a9a8a') + margin(w, h),
  p2dash: (w, h) => rule(w, h, 36, '#5cb6a4', 3, 'stroke-dasharray="22 12"'),
  p2columns: (w, h) => rule(w, h, 30, '#a8ad9a', 2, 'stroke-dasharray="8 6"') + line(w * .2, 0, w * .2, h, '#a8ad9a', 2, 'stroke-dasharray="8 6"') + line(w * .4, 0, w * .4, h, '#a8ad9a', 2, 'stroke-dasharray="8 6"'),
  p2gingham: (w, h) => pattern(w, h, 56, 56, '<rect width="28" height="56" fill="#d9b98a" opacity=".18"/><rect width="56" height="28" fill="#d9b98a" opacity=".18"/>'),
  p2staff: (w, h) => pattern(w, h, w, 110, [20, 34, 48, 62, 76].map(y => line(40, y, w - 40, y, '#777c72')).join('')),
  p2dark: (w, h) => squares(w, h, 44, '#85857a'),
  p2center: (w, h) => rule(w, h, 40, '#8cc7d0') + line(w / 2, 0, w / 2, h, '#4aa9bd', 5),
  p2boxes: (w, h) => pattern(w, h, 60, 52, '<rect x="4" y="12" width="52" height="30" fill="none" stroke="#8d7a4c" stroke-width="3"/>'),
};

// A tiny layout language for planner pages: coordinates are percentages.
function board(w, h, def) {
  const X = v => v * w / 100, Y = v => v * h / 100, fs = Math.min(w, h * .62) / 100;
  const accent = def.accent || '#f4c6cf', ink = def.ink || '#3b3b45';
  let out = def.bg ? rect(0, 0, w, h, def.bg) : '';
  if (def.frame) out += rect(X(1.5), Y(1), X(97), Y(98), 'none', `stroke="${def.frame}" stroke-width="${X(2.4)}" rx="${X(2)}" ${def.frameDash ? `stroke-dasharray="${X(2.4)} ${X(1.2)}"` : ''}`);
  if (def.header) out += rect(0, 0, w, Y(5.5), accent);
  if (def.rings) for (let i = 0; i < 22; i++) out += rect(X(.5), Y(4 + i * 4.2), X(6), Y(.9), '#3c3c44', `rx="${Y(.45)}"`) + `<circle cx="${X(7)}" cy="${Y(4.45 + i * 4.2)}" r="${X(1)}" fill="#fff" stroke="#999"/>`;
  if (def.title) out += txt(X(def.tx ?? 50), Y(def.ty ?? 6.4), def.title, fs * (def.ts || 7), def.titleColor || ink, `text-anchor="${def.anchor || 'middle'}" font-weight="700" ${def.font ? `style="font-family:${def.font}"` : ''}`);
  for (const b of def.blocks || []) {
    const [type, x, y] = b;
    // Text items are written as (type, x, y, text, options); blocks also carry a size.
    const isText = type === 'label' || type === 'art';
    const [bw, bh, label] = isText ? [0, 0, b[3]] : b.slice(3, 6);
    const opt = (isText ? b[4] : b[6]) || {}, color = opt.c || accent;
    if (type === 'box' || type === 'lines' || type === 'checks') {
      if (type === 'box' || opt.fill) out += rect(X(x), Y(y), X(bw), Y(bh), opt.fill || 'none', `stroke="${color}" stroke-width="${opt.sw ?? 2}" rx="${X(opt.r ?? 1.2)}" ${opt.dash ? 'stroke-dasharray="10 7"' : ''}`);
      if (label) out += rect(X(x), Y(y), X(bw), Y(2.6), color, `rx="${X(1)}" opacity=".85"`) + txt(X(x + bw / 2), Y(y + 1.9), label, fs * 2.7, ink, 'text-anchor="middle" font-weight="600"');
      if (type !== 'box') {
        const step = opt.step || 3, start = y + (label ? 5 : step);
        for (let yy = start; yy <= y + bh - .4; yy += step) {
          const left = type === 'checks' ? x + 5 : x + 1.5;
          if (type === 'checks') out += rect(X(x + 1.4), Y(yy) - X(2.6), X(2.2), X(2.2), '#fff', `stroke="${opt.k || '#9a9aa5'}" stroke-width="1.6" rx="3"`);
          out += line(X(left), Y(yy), X(x + bw - 1.5), Y(yy), opt.l || '#c9c5cc', 1.6, opt.dash ? 'stroke-dasharray="8 6"' : '');
        }
      }
    } else if (type === 'rows') {
      const n = opt.n || 7, step = bh / n;
      for (let i = 0; i < n; i++) out += rect(X(x), Y(y + i * step), X(bw), Y(step - .8), opt.fill || '#fff7f0', `stroke="${color}" stroke-width="2" rx="6"`) + txt(X(x + 1.4), Y(y + i * step + 1.8), (opt.labels || [])[i] || '', fs * 2.2, ink);
    } else if (type === 'times') {
      const n = opt.n || 16, step = bh / n;
      if (label) out += txt(X(x), Y(y - 1), label, fs * 2.9, ink, 'font-weight="700"');
      for (let i = 0; i < n; i++) out += txt(X(x), Y(y + (i + .75) * step), String(5 + i).padStart(2, '0') + ':00', fs * 2.1, '#777') + line(X(x + 8), Y(y + (i + 1) * step), X(x + bw), Y(y + (i + 1) * step), '#cfccd3', 1.5);
    } else if (type === 'table') {
      const cols = opt.cols || 4, rows = opt.n || 12;
      out += rect(X(x), Y(y), X(bw), Y(bh), opt.fill || '#fff', `stroke="${color}" stroke-width="3" rx="10"`);
      for (let c = 1; c < cols; c++) out += line(X(x + bw * c / cols), Y(y), X(x + bw * c / cols), Y(y + bh), color, 2);
      for (let r = 1; r < rows; r++) out += line(X(x), Y(y + bh * r / rows), X(x + bw), Y(y + bh * r / rows), color, 2);
      (opt.head || []).forEach((s, c) => out += txt(X(x + bw * (c + .5) / cols), Y(y + bh / rows * .68), s, fs * 2.4, ink, 'text-anchor="middle" font-weight="700"'));
      (opt.side || []).forEach((s, r) => out += txt(X(x + bw / cols / 2), Y(y + bh * (r + 1.68) / rows), s, fs * 2.4, ink, 'text-anchor="middle"'));
    } else if (type === 'label') out += txt(X(x), Y(y), label, fs * (opt.s || 3), opt.c || ink, `font-weight="700" text-anchor="${opt.a || 'start'}"`);
    else if (type === 'art') out += emo(X(x), Y(y), label, fs * (opt.s || 8));
  }
  return out;
}

const DAYS = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const T = {};
const add = (id, group, name, def) => { T[id] = {id, group, name, def}; };
const B = (...a) => a;

// Paper tab, "Basic paper 3".
add('todolist', 'p3', 'To-do list', {title: 'To-do list', tx: 8, anchor: 'start', ty: 10, accent: '#8d8d93', blocks: [B('checks', 5, 12, 52, 62, '', {step: 4.2}), B('box', 61, 18, 34, 56, 'notes', {r: 14}), B('box', 5, 78, 52, 18, 'Water'), B('art', 31, 90, '🥛🥛🥛🥛', {s: 7}), B('box', 61, 78, 34, 18, 'Mood'), B('art', 78, 90, '🙂😌😔', {s: 7})]});
add('weekplan', 'p3', 'Weekly planner', {bg: '#fffdf8', title: 'WEEKLY PLANNER', ts: 8, accent: '#e9c9a8', blocks: [B('label', 5, 11, 'week of ______________'), B('rows', 5, 14, 90, 83, '', {n: 7, labels: DAYS})]});
add('budgetm', 'p3', 'Monthly budget', {title: 'Monthly Budget Plan', ts: 6, accent: '#f6ddca', font: 'cursive', blocks: [B('lines', 5, 13, 50, 20, 'Incomes'), B('box', 60, 13, 35, 20, 'Notes'), B('lines', 5, 37, 43, 38, 'Fixed Expenses'), B('lines', 52, 37, 43, 38, 'Variable Expenses'), B('lines', 5, 79, 90, 16, 'Summary')]});
add('weekly', 'p3', 'Weekly', {title: 'weekly', ts: 10, accent: '#eadfe2', titleColor: '#c99aa5', font: 'cursive', ty: 9, blocks: [B('lines', 6, 14, 88, 14, 'MOST IMPORTANT'), B('rows', 6, 34, 52, 60, '', {fill: '#f6f0f1', labels: DAYS.map(d => d.slice(0, 3))}), B('lines', 62, 34, 32, 60, 'GOALS')]});
add('dailyp', 'p3', 'Daily Planner', {title: 'Daily Planner', accent: '#cdeee2', font: 'cursive', blocks: [B('times', 6, 16, 42, 56, 'To Do', {n: 14}), B('checks', 54, 13, 41, 36, 'Goals'), B('box', 54, 53, 41, 19, "Today's feeling"), B('art', 74.5, 66, '😄🙂😐🙁', {s: 7}), B('box', 6, 76, 89, 20, 'Notes', {fill: '#e8f8f1'})]});
add('meal', 'p3', 'Meal Planner', {bg: '#f1dcdc', title: 'Meal Planner', accent: '#e4b9bd', font: 'cursive', blocks: [...['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map((d, i) => B('lines', 4 + (i % 3) * 31.5, 11 + Math.floor(i / 3) * 29, 29, 26, d, {fill: '#fff', step: 4})), B('lines', 35.5, 69, 60.5, 26, 'Shopping list', {fill: '#fff'})]});
add('project', 'p3', 'Project Planner', {bg: '#f6f7ff', title: 'PROJECT PLANNER', ts: 5.5, accent: '#b9c0fb', blocks: [B('lines', 6, 12, 50, 20, 'The plan'), B('lines', 62, 12, 32, 20, 'Date'), B('lines', 6, 38, 88, 27, 'Action'), B('checks', 6, 72, 41, 24, 'Materials'), B('lines', 53, 72, 41, 24, 'Next')]});
add('budget', 'p3', 'Budget plan', {bg: '#fbeac1', frame: '#bb9470', title: 'Budget plan', titleColor: '#7a3f23', accent: '#b98a63', ty: 9, blocks: [B('table', 7, 14, 86, 78, '', {cols: 4, n: 14, fill: '#fcefce', head: ['Month', 'Income', 'Expenses', 'Balance'], side: [...MONTHS, 'Total']})]});
add('daysched', 'p3', 'Daily schedule', {title: 'DAILY PLANNER | DATE:', ts: 5, accent: '#e5e5e8', blocks: [B('times', 5, 13, 38, 70, 'SCHEDULE', {n: 17}), B('lines', 47, 11, 24, 24, 'Top priorities'), B('lines', 47, 38, 24, 56, 'To do'), B('lines', 74, 11, 22, 30, 'Daily task'), B('lines', 74, 45, 22, 24, 'Reminders'), B('lines', 74, 72, 22, 22, 'Notes'), B('lines', 5, 86, 38, 10, 'Meals')]});
add('vacation', 'p3', 'Vacation itinerary', {title: 'Vacation', tx: 6, anchor: 'start', ty: 8, ts: 8, accent: '#8fbfae', blocks: [B('label', 7, 12, 'I T I N E R A R Y'), B('art', 80, 12, '🌍🧳', {s: 12}), ...['#8fbfae', '#eaa0b0', '#f2bd5c', '#9cc7d8', '#51667d', '#e08a62'].map((c, i) => B('lines', 5 + (i % 2) * 46, 18 + Math.floor(i / 2) * 22, 44, 20, ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY'][i], {c, fill: '#fff'})), B('box', 5, 85, 90, 11, 'Departure notes', {dash: 1})]});

// Templates tab.
const routine = (id, name, bg, accent, rings, alt) => add(id, 'routine', name, {bg, accent, rings, title: 'Daily Routine', ts: 6, blocks: alt ? [B('times', 10, 14, 42, 80, 'Schedule', {n: 17}), B('checks', 56, 11, 40, 26, 'To do list', {fill: '#fff'}), B('box', 56, 41, 40, 24, 'Today’s goals', {fill: '#eef2ff'}), B('lines', 56, 69, 40, 27, 'Notes', {fill: '#fdeaf4'})] : [B('checks', 10, 11, 40, 40, 'To do list'), B('lines', 53, 11, 43, 22, 'Morning routine'), B('box', 53, 37, 43, 25, 'I am grateful for', {fill: '#e4eefb'}), B('box', 10, 55, 40, 24, 'Goals', {fill: '#f1f0d8'}), B('box', 53, 66, 43, 12, 'Hours of sleep'), B('art', 74.500, 76, '🌙4h 6h 8h', {s: 4}), B('box', 53, 82, 43, 14, 'Affirmations', {fill: '#f6e3f2'}), B('label', 10, 85, 'Productivity'), B('art', 30, 92, '☆☆☆☆☆', {s: 8})]});
routine('routine1', 'Cream routine', '#fffaf0', '#ead9c2', true);
routine('routine2', 'Blue routine', '#ffffff', '#c4ddfb', true, true);
routine('routine3', 'Beige routine', '#fdf8ee', '#eadcc0', true, true);
routine('routine4', 'Sage routine', '#fbfaf3', '#d9d8ae', false);
routine('routine5', 'Rose routine', '#fff7f7', '#efb9bd', false, true);
routine('routine6', 'Lilac routine', '#fdfbff', '#d7ccee', false);
const check = (id, name, bg, accent, heads, extra = {}) => add(id, 'checklist', name, {bg, accent, title: name, ts: 5.5, ...extra, blocks: heads.map((s, i) => B('checks', extra.rings ? 10 + (i % 2) * 44 : 4 + (i % 2) * 47, 11 + Math.floor(i / 2) * (86 / Math.ceil(heads.length / 2)), extra.rings ? 42 : 45, 86 / Math.ceil(heads.length / 2) - 3, s))});
check('travel', 'Travel Checklist', '#fff8f8', '#f4c1c7', ['Important', 'Toiletries', 'Clothes', 'Snacks', 'Health', 'Other']);
check('grocery', 'Grocery List', '#ffffff', '#e6e2d6', ['Vegetables', 'Grains', 'Dairy', 'Beverages', 'Pantry', 'Frozen'], {rings: true});
check('selfcare', 'Self-care Checklist', '#f5f3ee', '#d9cdb8', ['Morning', 'Afternoon', 'Evening', 'Tonight']);
check('pastel', 'Packing Checklist', '#ffffff', '#cfd9f6', ['Clothing', 'Toiletries', 'Food', 'Misc', 'Health', 'Accessories']);
check('pets', 'Daily Checklist', '#fffdf7', '#d6e2c8', ['Morning', 'Tasks', 'Pets', 'Home']);
check('clean', 'Cleaning Checklist', '#ffffff', '#e3e3e8', ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Weekend'], {rings: true});

const noteLines = (y, extra = {}) => B('lines', extra.x ?? 3, y, extra.w ?? 94, 97 - y, '', {step: extra.step || 4.7, dash: 1, l: extra.l || '#f0b5bd'});
add('notes-pink', 'note', 'Pink notes', {header: true, accent: '#fbcdd2', title: 'NOTES', tx: 75, ts: 6, ty: 6.2, ink: '#111', blocks: [noteLines(7)]});
add('notes-check', 'note', 'Gingham notes', {bg: '#fff', frame: '#cfc6e8', frameDash: 1, title: 'Notes', titleColor: '#5b45a0', blocks: [noteLines(11, {x: 7, w: 86, step: 7, l: '#cfc8da'})]});
add('notes-tulip', 'note', 'Tulip notes', {bg: '#fffdfd', accent: '#f1d9f0', blocks: [noteLines(10, {x: 5, w: 42, l: '#e5e0e8'}), B('box', 53, 14, 41, 36, '', {fill: '#f2e8f5'}), B('art', 73.500, 47, '🌷🌷🌷', {s: 11}), B('box', 53, 54, 41, 40, '', {fill: '#f7e2e4'}), B('art', 88, 8, '🥨', {s: 10})]});
add('notes-honey', 'note', 'Honey notes', {bg: '#fdf0da', accent: '#c59a58', blocks: [B('box', 8, 7, 84, 88, '', {fill: '#fffdf8'}), noteLines(12, {x: 12, w: 76, step: 6, l: '#e9dcc4'}), B('box', 34, 4, 32, 5, '', {fill: '#c59a58'}), B('art', 88, 8, '🍯', {s: 10})]});
add('notes-sun', 'note', 'Sunny notes', {bg: '#fff', header: true, accent: '#f7d489', title: 'Notes', tx: 74, ts: 5.5, ty: 6.2, blocks: [B('art', 85, 14, '☀️', {s: 10}), B('art', 76, 90, '🪟', {s: 22})]});
add('notes-cocoa', 'note', 'Cocoa notes', {bg: '#fdf8ef', frame: '#8d6e5c', blocks: [B('box', 20, 4, 60, 4, '', {fill: '#fff'}), noteLines(12, {x: 9, w: 82, step: 6.5, l: '#d8ccbc'})]});
add('notes-daily', 'note', 'Daily notes', {bg: '#fff', title: '✎ Daily Notes', ts: 5, blocks: [B('lines', 4, 8, 92, 89, '', {step: 2.4, l: '#e8e8ee'})]});
add('notes-clip', 'note', 'Cloud notes', {bg: '#fff', title: 'Notes', ts: 5, blocks: [B('box', 6, 10, 55, 16, '', {c: '#888', dash: 1}), B('art', 66, 24, '⭐', {s: 10}), B('art', 20, 80, '☁️', {s: 14}), B('lines', 6, 70, 48, 27, 'Remember', {c: '#bfe0fb', fill: '#fff'})]});
const diary = (id, name, bg, accent, rings, kind) => add(id, 'diary', name, {bg, accent, rings, title: 'My Diary', tx: rings ? 14 : 50, anchor: rings ? 'start' : 'middle', ts: 6, blocks: kind === 1 ? [B('box', 56, 15, 34, 20, '', {fill: '#fff'}), B('box', 16, 52, 44, 15, '', {fill: '#fffaf0'}), B('box', 18, 73, 38, 20, '', {fill: '#fff'}), B('art', 60, 17, '📎', {s: 6})] : kind === 2 ? [B('lines', 10, 9, 86, 88, '', {step: 5.6, l: '#cfc8c4'})] : kind === 3 ? [B('box', 7, 12, 42, 22, '', {fill: accent}), B('box', 54, 12, 40, 34, '', {fill: '#fdeaf2'}), B('lines', 7, 38, 42, 56, '', {step: 5}), B('box', 54, 51, 40, 43, '', {fill: '#fff'})] : [B('box', 10, 16, 36, 30, '', {fill: '#fff'}), B('box', 38, 33, 28, 18, '', {fill: '#fff'}), B('box', 14, 66, 54, 27, '', {fill: '#d6c7bd'}), B('lines', 6, 52, 88, 12, '', {step: 4})]});
diary('diary1', 'Taped diary', '#f8eeea', '#e5d5cc', true, 1);
diary('diary2', 'Ring diary', '#faf8f4', '#ddd6cf', true, 2);
diary('diary3', 'Lilac diary', '#fcfaff', '#ddd5f3', false, 3);
diary('diary4', 'Rose diary', '#fdeef1', '#f3c9d2', false, 3);
diary('diary5', 'Kraft diary', '#faf3ee', '#e3d3c8', false, 4);
add('shop1', 'shopping', 'Fresh list', {bg: '#fffef6', title: 'SHOPPING LIST', tx: 6, anchor: 'start', ts: 5, blocks: [B('checks', 5, 10, 42, 34, 'Produce', {c: '#fbd9a0'}), B('box', 5, 48, 42, 28, '', {fill: '#c9f0db'}), B('box', 5, 80, 42, 16, '', {fill: '#dccdee'}), B('checks', 52, 10, 43, 56, 'Pantry', {c: '#d8ecc9'}), B('box', 52, 70, 43, 26, '', {fill: '#f3e6d4'})]});
add('shop2', 'shopping', 'Pink list', {bg: '#fff', title: 'Shopping List', ts: 6, accent: '#f4cfd2', font: 'cursive', blocks: [0, 1, 2, 3, 4, 5].map(i => B('checks', 5 + (i % 3) * 31, 14 + Math.floor(i / 3) * 31, 28, 28, '', {fill: '#f9e4e6', step: 3.4})).concat([B('lines', 5, 78, 90, 19, 'Notes')])});
add('shop3', 'shopping', 'Stripe list', {bg: '#fbfffd', title: 'Shopping List', ts: 6, accent: '#a9d6cf', blocks: [B('rows', 5, 12, 56, 85, '', {n: 14, fill: '#eef7f4'}), B('box', 66, 14, 29, 24, '', {fill: '#f8e3f0'}), B('box', 66, 42, 29, 28, '', {fill: '#e2f4f3'}), B('lines', 66, 74, 29, 23, 'Notes')]});

// Daily and weekly organizers.
const horiz = (id, name, accent) => add(id, 'daily-h', name, {accent, title: 'DAILY PLAN', tx: 5, anchor: 'start', ts: 4.5, blocks: [B('times', 4, 13, 30, 83, 'SCHEDULE', {n: 19}), B('checks', 36, 10, 30, 28, 'PRIORITIES'), B('checks', 36, 41, 30, 35, 'TO DO'), B('lines', 36, 79, 30, 18, 'UNFINISHED'), B('lines', 69, 10, 28, 28, 'SHOPPING'), B('lines', 69, 41, 28, 35, 'BUDGET'), B('lines', 69, 79, 28, 18, 'TODAY')]});
horiz('dh1', 'Daily plan', '#f3d3d8');
horiz('dh2', 'Focus planner', '#e4e4e8');
add('dh3', 'daily-h', 'Column planner', {accent: '#e5e5e9', title: 'DAILY PLANNER', ts: 5, blocks: [B('box', 4, 3, 24, 4, 'Date'), B('table', 4, 10, 92, 86, '', {cols: 4, n: 2})]});
add('dv1', 'daily-v', 'Daily planning', {title: 'Daily planning', titleColor: '#9cae55', accent: '#e8ecd2', font: 'serif', blocks: [B('lines', 6, 9, 88, 20, 'Today I am grateful for'), B('lines', 6, 33, 42, 63, 'Schedule'), B('checks', 52, 33, 42, 36, 'To do'), B('lines', 52, 72, 42, 24, 'Notes')]});
add('dv2', 'daily-v', 'Simple day', {accent: '#e3ebf5', title: 'TODAY', blocks: [B('checks', 6, 10, 88, 45, 'Tasks'), B('lines', 6, 58, 88, 38, 'Notes')]});
add('w1', 'weekly-org', 'Weekly to do', {accent: '#ececf0', title: 'WEEKLY TO DO', tx: 5, anchor: 'start', ts: 4.5, blocks: [B('lines', 4, 10, 29, 87, ''), ...DAYS.map((d, i) => B('box', 35, 10 + i * 12.5, 35, 11.8, d)), B('lines', 72, 10, 25, 87, 'NOTES')]});
add('w2', 'weekly-org', 'Weekly schedule', {accent: '#d9d9de', title: 'WEEKLY SCHEDULE', ts: 4.5, blocks: [B('table', 4, 11, 92, 85, '', {cols: 7, n: 18, head: ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN']})]});

const GROUPS = {routine: 'Daily routine', checklist: 'Checklist', note: 'Note', diary: 'Diary', shopping: 'Shopping List', 'daily-h': 'Horizontal', 'daily-v': 'Vertical', 'weekly-org': 'Weekly organizer'};

function scene(w, h, sky, ground, items) {
  const id = uidSvg();
  let out = `<defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${sky[0]}"/><stop offset="1" stop-color="${sky[1]}"/></linearGradient></defs>` + rect(0, 0, w, h, `url(#${id})`);
  if (ground) out += `<path d="M0 ${h * .88}Q${w * .5} ${h * .84} ${w} ${h * .89}V${h}H0Z" fill="${ground}"/>`;
  for (const [x, y, s, e] of items) out += emo(x * w, y * h, e, s * w);
  return out;
}
const corners = (a, b, c) => [[.86, .07, .15, a], [.68, .045, .08, b], [.94, .16, .08, c], [.12, .96, .16, a], [.31, .975, .09, c], [.06, .87, .09, b]];
const BACKGROUNDS = {
  fruit: (w, h) => scene(w, h, ['#fffdf3', '#fffdf3'], null, [[.09, .06, .13, '🍉'], [.91, .08, .12, '🍋'], [.07, .5, .1, '🥝'], [.93, .55, .12, '🍍'], [.12, .95, .13, '🍊'], [.88, .94, .13, '🍓']]),
  cute: (w, h) => scene(w, h, ['#fff9fb', '#fff9fb'], null, [[.9, .06, .1, '💗'], [.8, .11, .05, '💕'], [.11, .95, .11, '🌈'], [.88, .95, .1, '🦄'], [.07, .07, .05, '✨']]),
  beach: (w, h) => scene(w, h, ['#b8ecff', '#eefaff'], '#f7dfae', [[.4, .92, .12, '🍉'], [.57, .92, .11, '🍍'], [.82, .96, .07, '🐚']]),
  hills: (w, h) => scene(w, h, ['#35b6ee', '#d5f1ff'], '#c98a4b', [[.12, .9, .17, '🌳'], [.33, .91, .11, '🍂'], [.82, .89, .19, '⛰️']]),
  coast: (w, h) => scene(w, h, ['#ffd3bd', '#ffe3d1'], '#9bd8e4', [[.12, .08, .12, '🎆'], [.18, .93, .13, '🌴'], [.76, .95, .1, '🛟']]),
  spring: (w, h) => scene(w, h, ['#fffdf0', '#fffbea'], null, [[.9, .95, .12, '🌼'], [.76, .97, .08, '🦋'], [.07, .06, .06, '🌸']]),
  night: (w, h) => scene(w, h, ['#8d9bf4', '#aebcff'], null, [[.14, .07, .12, '🌙'], [.8, .1, .06, '⭐'], [.3, .94, .2, '☁️'], [.65, .96, .26, '☁️'], [.1, .86, .08, '✨']]),
  party: (w, h) => scene(w, h, ['#ffd6ea', '#ffe6f2'], null, [[.2, .04, .1, '🎏'], [.5, .05, .1, '🎊'], [.84, .94, .17, '🎂'], [.86, .07, .12, '🎈']]),
  autumn: (w, h) => scene(w, h, ['#ffe2bd', '#ffe9ce'], null, corners('🍁', '🍂', '🌰')),
};

const BOOKS = ['none', '#a4122e', '#b9823f', '#8f9296', '#7a4a2a', '#4d4650', '#a9a1dd', '#f3b6c2'];
function book(w, h, index) {
  const color = BOOKS[index];
  if (!index || !color) return '';
  const bw = w * .94, bh = Math.min(h * .9, bw * .68), x = (w - bw) / 2, y = (h - bh) / 2;
  let out = rect(x, y, bw, bh, color, 'rx="18"') + rect(x + 12, y + 10, bw / 2 - 12, bh - 20, '#fff', 'rx="8"') + rect(w / 2, y + 10, bw / 2 - 12, bh - 20, '#fff', 'rx="8"') + line(w / 2, y + 10, w / 2, y + bh - 10, '#ccc');
  if (index === 2 || index === 3 || index === 6) for (let i = 0; i < 16; i++) out += rect(w / 2 - 16, y + 24 + i * (bh - 48) / 16, 32, 7, color, 'rx="3"');
  return out;
}

const PAGE_COLORS = [null, '#f3f1ec', '#fdecec', '#fff3e8', '#f6e4ef', '#f8ebf7', '#dcf0f8'];

function pageSize(style) {
  const long = style.size === 'a1' ? 1273 : 1600;
  return style.orient === 'l' ? [long, 900] : [900, long];
}
function pageBackground(style, w, h) {
  if (style.template && T[style.template]) return rect(0, 0, w, h, '#fff') + board(w, h, T[style.template].def);
  let out = rect(0, 0, w, h, style.color || (style.sheet && SHEETS[style.sheet] ? '#fafbdf' : '#fff'));
  if (style.sheet && SHEETS[style.sheet]) return out + SHEETS[style.sheet](w, h);
  if (style.bg && BACKGROUNDS[style.bg]) out = BACKGROUNDS[style.bg](w, h) + (style.color ? rect(0, 0, w, h, style.color, 'opacity=".45"') : '');
  out += book(w, h, style.book || 0);
  out += (PAPERS[style.paper] || PAPERS.blank)(w, h);
  if (style.format === 'spread') out += line(w / 2, 0, w / 2, h, '#e2c36b', 5);
  return out;
}

// Shapes panel, in the order shown in the picker.
const SHAPES = ['rect', 'rounded', 'square', 'circle', 'ellipse', 'triangle', 'parallelogram', 'diamond', 'barrel', 'trapezoid', 'speech', 'bubble', 'star', 'window', 'dashline', 'line'];
function shapeMarkup(o, w, h) {
  const sw = o.sw ?? 5, p = sw / 2, W = w - sw, H = h - sw;
  const at = pts => 'M' + pts.map(([x, y]) => `${p + x * W} ${p + y * H}`).join('L') + 'Z';
  const ell = `M${p} ${h / 2}a${W / 2} ${H / 2} 0 1 0 ${W} 0a${W / 2} ${H / 2} 0 1 0 ${-W} 0Z`;
  const paths = {
    rect: at([[0, 0], [1, 0], [1, 1], [0, 1]]), square: at([[0, 0], [1, 0], [1, 1], [0, 1]]), circle: ell, ellipse: ell,
    rounded: `M${p + W * .15} ${p}H${p + W * .85}Q${p + W} ${p} ${p + W} ${p + H * .2}V${p + H * .8}Q${p + W} ${p + H} ${p + W * .85} ${p + H}H${p + W * .15}Q${p} ${p + H} ${p} ${p + H * .8}V${p + H * .2}Q${p} ${p} ${p + W * .15} ${p}Z`,
    triangle: at([[.5, 0], [1, 1], [0, 1]]), parallelogram: at([[0, 0], [.86, 0], [1, 1], [.14, 1]]), diamond: at([[.5, 0], [1, .5], [.5, 1], [0, .5]]),
    barrel: `M${p + W * .12} ${p}H${p + W * .88}Q${p + W * 1.04} ${h / 2} ${p + W * .88} ${p + H}H${p + W * .12}Q${p - W * .04} ${h / 2} ${p + W * .12} ${p}Z`,
    hexagon: at([[.25, 0], [.75, 0], [1, .5], [.75, 1], [.25, 1], [0, .5]]),
    trapezoid: at([[.18, 0], [.82, 0], [1, 1], [0, 1]]), speech: at([[0, 0], [1, 0], [1, .74], [.6, .74], [.5, 1], [.4, .74], [0, .74]]),
    bubble: `M${p + W * .22} ${p + H * .74}C${p - W * .2} ${p + H * .55} ${p} ${p} ${w / 2} ${p}S${p + W * 1.2} ${p + H * .6} ${p + W * .5} ${p + H * .8}L${p + W * .2} ${p + H}Z`,
    star: at([[.5, 0], [.62, .37], [1, .38], [.69, .61], [.81, 1], [.5, .76], [.19, 1], [.31, .61], [0, .38], [.38, .37]]),
    window: at([[0, 0], [1, 0], [1, 1], [0, 1]]) + `M${p} ${p + H * .24}H${p + W}`,
    dashline: `M${p} ${h / 2}H${p + W}`, line: `M${p} ${h / 2}H${p + W}`,
  };
  return `<path d="${paths[o.shape] || paths.rect}" fill="${o.shape === 'line' || o.shape === 'dashline' ? 'none' : o.fill || 'none'}" stroke="${o.stroke || '#111'}" stroke-width="${sw}" stroke-linejoin="round" ${o.shape === 'dashline' ? `stroke-dasharray="${sw * 3} ${sw * 2}"` : ''}/>`;
}

const CAL_PALETTES = ['#c65b5f', '#c9b75c', '#59c562', '#58c3b0', '#4c9fc4', '#c98a5e', '#7a6fc4', '#c46f9d', '#8a9a5b', '#d9824a', '#5d7f9e', '#b0524f'];
const MONTH_NAMES = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'];
const CAL_PACKS = [
  {id: 'jazzy26', name: '2026 Jazzy', year: 2026, tint: '#f8dbe6', color: '#c46f9d'}, {id: 'essence26', name: 'Pure Essence 2026', year: 2026, tint: '#f0eed8', color: '#a99a68'},
  {id: 'spectrum26', name: 'Spectrum 2026', year: 2026, tint: '#f8dbe6'}, {id: 'spectrum27', name: 'Spectrum 2027', year: 2027, tint: '#e3ecfa'},
  {id: 'essence27', name: 'Pure Essence 2027', year: 2027, tint: '#f0eed8', color: '#a99a68'},
];
function calendarMarkup(o) {
  const color = o.color || CAL_PALETTES[o.month % 12];
  const first = (new Date(o.year, o.month, 1).getDay() + 6) % 7, days = new Date(o.year, o.month + 1, 0).getDate();
  let out = rect(0, 0, 400, 400, color, 'rx="56"') + rect(16, 82, 368, 300, '#fff', 'rx="34"') + rect(16, 82, 368, 60, '#fff');
  out += txt(200, 56, MONTH_NAMES[o.month], 38, '#fff', 'text-anchor="middle" style="font-family:serif"');
  'MTWTFSS'.split('').forEach((d, i) => out += txt(44 + i * 52, 116, d, 28, '#111', 'text-anchor="middle" style="font-family:serif"'));
  for (let d = 1; d <= days; d++) { const n = first + d - 1; out += txt(44 + (n % 7) * 52, 160 + Math.floor(n / 7) * 40, d, 24, '#111', 'text-anchor="middle" style="font-family:serif"'); }
  return out;
}

const split = s => s.split(' ');
const STICKERS = [
  {id: 'flower', name: 'Flower', tint: '#f9dbe3', items: split('🌸 🌹 🌻 🌷 🌺 🌼 💐 🏵️ 🪷 🥀 💮 🐝')},
  {id: 'plant', name: 'Plant', tint: '#d6e8f8', items: split('🪴 🌵 🌿 🍀 🌱 🌲 🌳 🌴 🍃 🎋 🍄 🌾')},
  {id: 'cute', name: 'Cute', tint: '#fbe6c6', items: split('🐱 🧸 🐰 🐼 🧋 ☕ 🍰 🧁 🐻 🐥 🎀 💖')},
  {id: 'inspiration', name: 'Inspiration', tint: '#e6dbf7', badges: ['Life is good', 'You are loved', 'Start today', 'Be grateful', 'Peace & love', 'Choose joy', 'Doing my best', 'Dream big', 'One step', 'Stay kind']},
  {id: 'weather', name: 'Weather & Season', tint: '#f2e2d6', items: split('☀️ 🌤️ 🌧️ ⛈️ ❄️ ⛄ 🌈 🍦 🍁 🌂 🌙 💧')},
  {id: 'work', name: 'Work', tint: '#d9f3df', items: split('💻 📎 📌 📘 📊 ✂️ 📁 🗓️ 📞 🖊️ 🧵 ❤️')},
  {id: 'fun', name: 'Entertainment', tint: '#fdf3cf', items: split('🍉 🚲 🪑 🎮 🎧 🎬 🎸 🎨 📷 🏠 🎲 🎤')},
  {id: 'study', name: 'Study', tint: '#d3f0f7', items: split('📚 🎒 🧮 ⏰ 💡 🔍 🌍 🏀 ✏️ 📐 🔬 🎓')},
  {id: 'agenda', name: 'Agenda', tint: '#f9dbe6', packs: true},
  {id: 'festive', name: 'Festive Day', tint: '#fbdde0', items: split('🎅 🎄 🎁 🏮 🧧 🎩 🍪 🪔 🎆 🎃 🦁 🍊')},
  {id: 'ocean', name: 'Ocean', tint: '#daf1e8', items: split('🐠 🐟 🐡 🦀 ⭐ 🐚 🐙 🐳 🛟 🪸 🐬 🦑')},
];
const BADGE_COLORS = ['#bfe3f5', '#8d4f3c', '#3b4a7a', '#8f9aa8', '#cfeaf0', '#4b5666', '#7a4ea0', '#e58ca4', '#7ea887', '#e2a35c'];

window.ShytphoneClaudeJournalArt = {esc, rect, line, txt, PAPERS, SHEETS, T, GROUPS, BACKGROUNDS, BOOKS, PAGE_COLORS, SHAPES, STICKERS, CAL_PACKS, CAL_PALETTES, MONTH_NAMES, BADGE_COLORS, pageSize, pageBackground, board, shapeMarkup, calendarMarkup};
})();
