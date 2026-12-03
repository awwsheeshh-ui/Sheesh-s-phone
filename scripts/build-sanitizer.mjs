import { build } from 'esbuild';
await build({entryPoints:['scripts/sanitizer-source.mjs'],outfile:'tgcloud/lib/sanitize.js',bundle:true,platform:'browser',format:'esm',target:'es2022',minify:true,legalComments:'none',banner:{js:'// Generated from scripts/sanitizer-source.mjs; licenses: docs/vendor-licenses.md'}});
