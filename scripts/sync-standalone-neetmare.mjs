#!/usr/bin/env node
/*
 * Refresh the standalone NEETMARE APK's bundled web UI from the canonical UI
 * sources. The Android package has its own native shell and app-private data.
 */
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const target = path.join(root, 'neetmare-standalone/src/main/assets/public');
const files = [
  ['web/js/question-format.js', 'js/question-format.js'],
  ['web/js/nightmare-core.js', 'js/nightmare-core.js'],
  ['web/js/nightmare-gate.js', 'js/nightmare-gate.js'],
  ['web/js/nightmare-gate-page.js', 'js/nightmare-gate-page.js'],
  ['web/js/blue-art.js', 'js/blue-art.js'],
  ['web/js/companion-art.js', 'js/companion-art.js'],
  ['web/js/nightmare.js', 'js/nightmare.js'],
  ['web/css/nightmare.css', 'css/nightmare.css'],
  ['web/css/companion.css', 'css/companion.css'],
  ['web/nightmare-gate.html', 'nightmare-gate.html'],
  ['web/assets/neetmare-logo.png', 'assets/neetmare-logo.png']
];
const check = process.argv.includes('--check');
let stale = false;
for (const [from, to] of files) {
  const source = fs.readFileSync(path.join(root, from));
  const destination = path.join(target, to);
  if (check) {
    if (!fs.existsSync(destination) || !fs.readFileSync(destination).equals(source)) {
      console.error(`stale: ${from} -> neetmare-standalone/src/main/assets/public/${to}`);
      stale = true;
    }
  } else {
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.writeFileSync(destination, source);
    console.log(`copied ${from} -> neetmare-standalone/src/main/assets/public/${to}`);
  }
}
if (stale) process.exitCode = 1;
