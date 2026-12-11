#!/usr/bin/env node
/*
 * Copy the Syllabus Tracker UI from web/ into the standalone Android module.
 * The standalone APK must ship its own assets and never depend on a checkout,
 * so the copies are refreshed (and committed) by this script.
 */
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const target = path.join(root, 'syllabus-tracker-standalone/src/main/assets/public');

const files = [
  ['web/js/records-model.js', 'js/records-model.js'],
  ['web/js/records.js', 'js/records.js'],
  ['web/css/app.css', 'css/app.css'],
  ['web/assets/syllabus-tracker-logo.png', 'assets/syllabus-tracker-logo.png']
];

for (const [from, to] of files) {
  const source = path.join(root, from);
  const destination = path.join(target, to);
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.copyFileSync(source, destination);
  console.log(`copied ${from} -> syllabus-tracker-standalone/src/main/assets/public/${to}`);
}
