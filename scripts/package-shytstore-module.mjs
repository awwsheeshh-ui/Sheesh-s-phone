#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [moduleId, version, mode = '--write'] = process.argv.slice(2);
if (!moduleId || !/^\d+\.\d+\.\d+$/.test(version || '') || !['--write', '--check'].includes(mode)) {
  console.error('Usage: node scripts/package-shytstore-module.mjs <app-id> <semver> [--write|--check]');
  process.exit(2);
}
const readJson = async file => JSON.parse(await readFile(path.join(root, file), 'utf8'));
const registry = await readJson('store/modules/registry.json');
const config = registry.modules?.[moduleId];
if (!config) throw new Error(`No Shytstore module configuration for ${moduleId}`);
/* A module may be one script or several (an engine plus its UI). Several are
   concatenated in registry order into the single payload the loader evals. */
const jsSources = Array.isArray(config.javascript) ? config.javascript : [config.javascript];
if (!jsSources.length || jsSources.some(f => typeof f !== 'string' || !f)) throw new Error(`Invalid javascript list for ${moduleId}`);
const [js, css] = await Promise.all([
  Promise.all(jsSources.map(f => readFile(path.join(root, f), 'utf8'))).then(parts => parts.join('\n')),
  readFile(path.join(root, config.stylesheet), 'utf8')
]);
const packageData = { schemaVersion: 1, appId: moduleId, version, assets: { js, css } };
const bytes = Buffer.from(JSON.stringify(packageData));
const sha256 = createHash('sha256').update(bytes).digest('hex');
const packagePath = `store/modules/releases/${moduleId}-v${version}.json`;
const moduleUrl = `https://raw.githubusercontent.com/awwsheeshh-ui/Sheesh-s-phone/main/${packagePath}`;
const manifest = await readJson('store/manifest.json');
const app = manifest.apps?.find(item => item.id === moduleId);
if (!app || app.platforms?.internal?.available !== true) throw new Error(`Manifest app ${moduleId} must have an available internal edition`);
const expected = { id: moduleId, version, url: moduleUrl, sha256 };
if (mode === '--check') {
  const actualPackage = await readFile(path.join(root, packagePath));
  const internalModule = app.platforms.internal.module;
  if (!actualPackage.equals(bytes)) throw new Error(`${packagePath} is stale; rerun this script with --write`);
  if (JSON.stringify(internalModule) !== JSON.stringify(expected)) throw new Error(`Manifest module metadata is stale for ${moduleId}; rerun this script with --write`);
  console.log(`${moduleId} ${version}: packaged module and catalog digest match (${sha256})`);
} else {
  await mkdir(path.dirname(path.join(root, packagePath)), { recursive: true });
  await writeFile(path.join(root, packagePath), bytes);
  app.platforms.internal.module = expected;
  manifest.generatedAt = new Date().toISOString();
  await writeFile(path.join(root, 'store/manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  console.log(`Wrote ${packagePath}`);
  console.log(`Updated store/manifest.json with SHA-256 ${sha256}`);
}
