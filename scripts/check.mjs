import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
const dirs = ['web/js', 'tgcloud/lib', 'tgcloud/endpoints', 'tgcloud/handlers'];
const files = ['tgcloud/schema.js', ...dirs.flatMap(dir => readdirSync(dir).filter(name => name.endsWith('.js')).map(name => `${dir}/${name}`))];
for (const file of files) {
  const result = spawnSync(process.execPath, ['--check', file], { stdio: 'inherit' });
  if (result.status !== 0) process.exit(result.status || 1);
}
