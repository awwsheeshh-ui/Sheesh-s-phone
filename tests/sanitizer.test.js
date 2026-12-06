import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeRichHtml } from '../tgcloud/lib/sanitize.js';
import { validatePreferences } from '../tgcloud/lib/preferences.js';

test('server sanitizer preserves supported formatting but removes active content', () => {
  const html='<div>Hello <strong>world</strong><script>alert(1)</script><img src="x" onerror="alert(2)"><a href="java&#x73;cript:alert(3)" onclick="evil()">link</a><svg><a href="javascript:evil()">bad</a></svg></div>';
  const result=sanitizeRichHtml(html);
  assert.match(result,/<strong>world<\/strong>/);
  assert.doesNotMatch(result,/script|onerror|onclick|<svg|alert\(/i);
  assert.match(result,/<a>link<\/a>/);
});
test('server sanitizer allows safe images, links and editor styling', () => {
  const html='<span class="note-img-wrap malicious" style="width:46%;background:url(evil)"><img src="data:image/png;base64,YWJj" onerror="evil()"></span><a href="https://example.com/?a=1&amp;b=2">ok</a>';
  const result=sanitizeRichHtml(html);
  assert.match(result,/class="note-img-wrap"/);
  assert.match(result,/width:46%/);
  assert.match(result,/data:image\/png;base64,YWJj/);
  assert.match(result,/href="https:\/\/example.com\/\?a=1&amp;b=2"/);
  assert.doesNotMatch(result,/malicious|onerror|background/);
  assert.equal(sanitizeRichHtml('<img src="data:image/svg+xml;base64,AAAA">'),'');
});
test('preference validation restricts keys, types and sizes', () => {
  assert.equal(validatePreferences({'shytphone-browser-bookmarks-v1':'[]','shytphone-notes-view-mode-v1':'grid','shytphone-rumi-daily-v1':'{"version":1,"paused":false}'}),true);
  assert.equal(validatePreferences({'other':'[]'}),false);
  assert.equal(validatePreferences({'shytphone-notes-view-mode-v1':'bogus'}),false);
  assert.equal(validatePreferences({'shytphone-browser-bookmarks-v1':'not json'}),false);
});

test('checked-in isolate sanitizer is reproducible from its source', async () => {
  const { build } = await import('esbuild');
  const { readFile } = await import('node:fs/promises');
  const result = await build({entryPoints:['scripts/sanitizer-source.mjs'],outfile:'tgcloud/lib/sanitize.js',bundle:true,platform:'browser',format:'esm',target:'es2022',minify:true,legalComments:'none',banner:{js:'// Generated from scripts/sanitizer-source.mjs; licenses: docs/vendor-licenses.md'},write:false});
  assert.equal(result.outputFiles[0].text,await readFile('tgcloud/lib/sanitize.js','utf8'));
});
