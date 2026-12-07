#!/usr/bin/env node
/* Report why an Android Gradle run failed, as GitHub check annotations.
 *
 * The console summary in CI is length-capped, and that cap hides exactly the
 * detail needed to fix a failure: which jar a Kotlin version conflict points
 * at, and the exception behind each failed unit test (Gradle prints only
 * "FAILED"). This reads the captured Gradle log plus the JUnit XML reports and
 * emits one focused `::error::` annotation per finding.
 *
 * Usage: node scripts/report-android-failures.mjs [gradleLogPath]
 * Run from anywhere; test reports are located from the repository root.
 */
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const logPath = process.argv[2] || '/tmp/gradle-debug.log';
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const CAP_MESSAGE = 600;
const MAX_COMPILER_ERRORS = 6;
const MAX_TEST_FAILURES = 8;

/** Emits one annotation, capped so GitHub keeps it readable. */
function annotate(label, text) {
  const oneLine = String(text || '').replace(/\s+/g, ' ').trim();
  if (!oneLine) return;
  process.stdout.write(`::error::${label}: ${oneLine.slice(0, CAP_MESSAGE)}\n`);
}

function unescapeXml(value) {
  return String(value || '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&amp;/g, '&');
}

function attr(tag, name) {
  const match = new RegExp(`${name}="([^"]*)"`).exec(tag);
  return match ? unescapeXml(match[1]) : '';
}

/** Every test-results XML under a directory tree, without following node_modules. */
function findTestXml(dir, depth = 0, out = []) {
  if (depth > 8) return out;
  let entries;
  try {
    entries = readdirSync(dir);
  } catch {
    return out;
  }
  for (const name of entries) {
    if (name === 'node_modules' || name === '.git' || name === '.cache') continue;
    const full = join(dir, name);
    let stats;
    try {
      stats = statSync(full);
    } catch {
      continue;
    }
    if (stats.isDirectory()) {
      if (name === 'test-results' || name.startsWith('test-results')) {
        collectXml(full, out);
      } else {
        findTestXml(full, depth + 1, out);
      }
    }
  }
  return out;
}

function collectXml(dir, out) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) collectXml(full, out);
    else if (name.startsWith('TEST-') && name.endsWith('.xml')) out.push(full);
  }
}

/** Pulls failures/errors out of one JUnit XML report. */
function failuresIn(xmlPath) {
  let xml;
  try {
    xml = readFileSync(xmlPath, 'utf8');
  } catch {
    return [];
  }
  const found = [];
  // Passing tests are written as self-closing <testcase .../>. Left in place they
  // would match as an opening tag and swallow the next test's failure, blaming
  // the wrong test — so drop them first.
  const xmlCases = xml.replace(/<testcase\b[^>]*\/>/g, '');
  const caseRe = /<testcase\b([^>]*?)>([\s\S]*?)<\/testcase>/g;
  let testCase;
  while ((testCase = caseRe.exec(xmlCases)) !== null) {
    const tag = testCase[1];
    const body = testCase[2];
    const failRe = /<(failure|error)\b([^>]*)>([\s\S]*?)<\/\1>/g;
    let fail;
    while ((fail = failRe.exec(body)) !== null) {
      const message = attr(fail[2], 'message');
      const type = attr(fail[2], 'type');
      const stack = unescapeXml(fail[3]);
      found.push({
        name: `${attr(tag, 'classname')}.${attr(tag, 'name')}`,
        detail: [type, message, stack].filter(Boolean).join(' | ')
      });
    }
  }
  return found;
}

let emitted = 0;

// 1. Kotlin/Java compiler errors keep their full jar paths, one per annotation.
if (existsSync(logPath)) {
  const log = readFileSync(logPath, 'utf8');
  const compilerErrors = log.split('\n').filter(line => /^e: /.test(line));
  for (const line of compilerErrors.slice(0, MAX_COMPILER_ERRORS)) {
    annotate('Compiler error', line.replace(/^e: /, ''));
    emitted++;
  }

  // 1b. javac writes "path:NN: error: message" followed by the symbol and its
  //     location, which is the part that actually identifies the problem.
  const lines = log.split('\n');
  let javacShown = 0;
  for (let i = 0; i < lines.length && javacShown < MAX_COMPILER_ERRORS; i++) {
    if (!/^(.*\.java:\d+: )?error: /.test(lines[i].trim()) && !/\berror: /.test(lines[i])) continue;
    if (!/error: /.test(lines[i])) continue;
    const detail = [lines[i], lines[i + 1], lines[i + 2], lines[i + 3]]
      .filter(part => part && /error: |symbol:|location:|required:|found:|reason:/.test(part))
      .join(' ~ ');
    if (!detail.includes('error: ')) continue;
    annotate('Java compiler', detail);
    javacShown++;
    emitted++;
    i += 3;
  }

  // 2. Gradle's own "What went wrong" section names the failing task.
  const wrong = /\* What went wrong:[\s\S]*?(?=\n\* Try:|\nBUILD FAILED)/.exec(log);
  if (wrong) {
    annotate('Gradle reported', wrong[0]);
    emitted++;
  }

  // 3. Which tasks failed, so a parallel failure is not mistaken for the first.
  const failedTasks = [...new Set((log.match(/> Task [^\n]*FAILED/g) || []))];
  if (failedTasks.length) {
    annotate('Failed tasks', failedTasks.join(' , '));
    emitted++;
  }
}

// 4. The real reason each unit test failed. :rumi-ai builds outside android/,
//    so the scan starts at the repository root.
let testFailures = 0;
for (const xmlPath of findTestXml(repoRoot)) {
  for (const failure of failuresIn(xmlPath)) {
    annotate(`Test ${failure.name}`, failure.detail);
    testFailures++;
    emitted++;
    if (testFailures >= MAX_TEST_FAILURES) break;
  }
  if (testFailures >= MAX_TEST_FAILURES) break;
}

if (emitted === 0) {
  annotate('No details found', `Neither ${logPath} nor any JUnit XML report explained the failure; see the raw step log.`);
}
