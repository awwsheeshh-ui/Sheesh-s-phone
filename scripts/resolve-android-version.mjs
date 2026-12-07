#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const ANDROID_MAX_VERSION_CODE = 2100000000;

export function parseVersionProperties(raw) {
  const props = {};
  for (const line of String(raw || '').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    props[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
  }
  const major = Number.parseInt(props.VERSION_MAJOR ?? '1', 10);
  const minor = Number.parseInt(props.VERSION_MINOR ?? '1', 10);
  const minVersionCode = Number.parseInt(props.MIN_VERSION_CODE ?? '1000', 10);
  const localVersionCode = Number.parseInt(props.LOCAL_VERSION_CODE ?? String(minVersionCode), 10);
  if (!Number.isInteger(major) || major < 0 || !Number.isInteger(minor) || minor < 0) {
    throw new Error('Invalid VERSION_MAJOR or VERSION_MINOR in android/version.properties');
  }
  if (!Number.isInteger(minVersionCode) || minVersionCode < 1 || minVersionCode > ANDROID_MAX_VERSION_CODE) {
    throw new Error('Invalid MIN_VERSION_CODE in android/version.properties');
  }
  return { major, minor, minVersionCode, localVersionCode };
}

export function extractMaxTagSequence(tags) {
  let maxSeq = 0;
  for (const tag of tags) {
    const m = /^v(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/.exec(String(tag || '').trim());
    if (!m) continue;
    const patch = Number.parseInt(m[3], 10);
    if (Number.isInteger(patch) && patch > maxSeq) {
      maxSeq = patch;
    }
  }
  return maxSeq;
}

export function computeAndroidVersion({
  major,
  minor,
  minVersionCode,
  commitCount,
  tags = [],
  baseOffset = 1000
}) {
  const safeCommitCount = Number.isInteger(commitCount) && commitCount > 0 ? commitCount : 1;
  const maxTagSeq = extractMaxTagSequence(tags);
  // Keep stable releases one sequence ahead of commit-count-based branch/debug builds.
  // This prevents a newer locally installed build from outrunning the latest stable tag.
  const releaseSeq = maxTagSeq + 1;
  const effectiveBase = Math.max(minVersionCode, baseOffset);
  const versionCode = effectiveBase + releaseSeq;

  if (!Number.isInteger(versionCode) || versionCode < 1 || versionCode > ANDROID_MAX_VERSION_CODE) {
    throw new Error(
      `Computed versionCode (${versionCode}) exceeds Android/Play Store valid range [1, ${ANDROID_MAX_VERSION_CODE}]`
    );
  }

  const versionName = `${major}.${minor}.${releaseSeq}`;
  const releaseTag = `v${versionName}`;
  return {
    major,
    minor,
    releaseSeq,
    maxTagSeq,
    commitCount: safeCommitCount,
    versionCode,
    versionName,
    releaseTag
  };
}

export function computeAndroidPreviewVersion({
  major, minor, minVersionCode, commitCount, tags = [], baseOffset = 1000
}) {
  const safeCommitCount = Number.isInteger(commitCount) && commitCount > 0 ? commitCount : 1;
  const maxTagSeq = extractMaxTagSequence(tags);
  const effectiveBase = Math.max(minVersionCode, baseOffset);
  // PR/feature debug APKs must never outrank the latest stable install.
  const versionCode = effectiveBase + maxTagSeq;
  if (!Number.isInteger(versionCode) || versionCode < 1 || versionCode > ANDROID_MAX_VERSION_CODE) {
    throw new Error(`Computed preview versionCode (${versionCode}) exceeds Android/Play Store valid range [1, ${ANDROID_MAX_VERSION_CODE}]`);
  }
  const versionName = `${major}.${minor}.${maxTagSeq}-dev`;
  return { major, minor, releaseSeq: maxTagSeq, maxTagSeq, commitCount: safeCommitCount,
    versionCode, versionName, releaseTag: `v${versionName}` };
}

function readGitCommitCount(rootDir) {
  try {
    const out = execFileSync('git', ['rev-list', '--count', 'HEAD'], {
      cwd: rootDir,
      encoding: 'utf8'
    }).trim();
    const n = Number.parseInt(out, 10);
    return Number.isInteger(n) && n > 0 ? n : 1;
  } catch {
    return 1;
  }
}

function readGitTags(rootDir) {
  try {
    const out = execFileSync('git', ['tag', '--list'], {
      cwd: rootDir,
      encoding: 'utf8'
    });
    return out.split(/\r?\n/).filter(Boolean);
  } catch {
    return [];
  }
}

export function resolveFromWorkspace(rootDir, { githubRef = process.env.GITHUB_REF || '' } = {}) {
  const propsPath = path.join(rootDir, 'android', 'version.properties');
  const props = parseVersionProperties(fs.readFileSync(propsPath, 'utf8'));
  const commitCount = readGitCommitCount(rootDir);
  const tags = readGitTags(rootDir);
  const input = { ...props, commitCount, tags };
  if (githubRef && githubRef !== 'refs/heads/main') return computeAndroidPreviewVersion(input);
  return computeAndroidVersion(input);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const resolved = resolveFromWorkspace(rootDir);
  const args = new Set(process.argv.slice(2));

  if (args.has('--github-env')) {
    const envFile = process.env.GITHUB_ENV;
    if (!envFile) {
      throw new Error('--github-env specified but GITHUB_ENV is not set');
    }
    fs.appendFileSync(
      envFile,
      `SHEESH_VERSION_CODE=${resolved.versionCode}\nSHEESH_VERSION_NAME=${resolved.versionName}\nSHEESH_RELEASE_TAG=${resolved.releaseTag}\n`
    );
  }

  if (args.has('--json')) {
    process.stdout.write(JSON.stringify(resolved, null, 2) + '\n');
  } else {
    process.stdout.write(
      `versionCode=${resolved.versionCode} versionName=${resolved.versionName} tag=${resolved.releaseTag} (commitCount=${resolved.commitCount}, maxTagSeq=${resolved.maxTagSeq})\n`
    );
  }
}
