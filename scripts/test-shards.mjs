#!/usr/bin/env node
/**
 * [114] Split the unit and e2e test files into CI shards of about equal run time.
 *
 * Vitest's and Playwright's own --shard split by file or test count, so a few slow files can land on one shard and
 * make it the long pole. This keeps the files in order and cuts the list where each shard's share of the recorded run
 * time ends: every file is in exactly one shard, and files stay next to their neighbours, as with Playwright's split.
 * Recorded run times: scripts/test-durations.json (seconds per file); a file not recorded yet counts as the average.
 *
 *   node scripts/test-shards.mjs list <unit|e2e> <shard> <count>     the files of one shard, one per line
 *   node scripts/test-shards.mjs check <unit|e2e> <count>            fail unless the test runner, given each shard's
 *                                                                    files, runs every test file exactly once
 *   node scripts/test-shards.mjs record <unit|e2e> <report.json>...  record run times from reports: for unit, the file
 *                                                                    scripts/unit-durations-reporter.mjs writes; for
 *                                                                    e2e, Playwright's JSON reports
 *
 * Run it from the repo root. Plain Node, no dependencies. When to refresh the run times, and how:
 * docs/quality/build-speed.md.
 */
import {execFileSync} from 'node:child_process';
import {readFileSync, writeFileSync} from 'node:fs';
import {dirname, join, relative} from 'node:path';

const DURATIONS_FILE = 'scripts/test-durations.json';
const UTF8 = 'utf8';

/** Each suite's test runner: its test files (narrowed to `filters` when given) and the run times in its report. */
const SUITES = {
  unit: {
    // One path per line. Not --json: it takes an optional file to write to, and would overwrite the first test file.
    listFiles: (filters) => npx(['vitest', 'list', '--filesOnly', ...filters]).trim().split('\n'),
    // Seconds per file, as scripts/unit-durations-reporter.mjs writes them.
    readSeconds: (report) => Object.entries(report),
  },
  e2e: {
    listFiles: (filters) => {
      const report = JSON.parse(npx(['playwright', 'test', '--list', '--reporter=json', ...filters]));
      return report.suites.map((file) => playwrightPath(report, file));
    },
    // One suite per file: the sum of its tests' run times.
    readSeconds: (report) => report.suites.map((file) => [playwrightPath(report, file), suiteSeconds(file)]),
  },
};

function npx(args) {
  return execFileSync('npx', args, {encoding: UTF8, stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 64 << 20});
}

/** A Playwright file as a path from the repo root, wherever the report was made (CI or here). */
function playwrightPath(report, file) {
  return relative(dirname(report.config.configFile), join(report.config.rootDir, file.file));
}

function suiteSeconds(suite) {
  const results = (suite.specs ?? []).flatMap((spec) => spec.tests.flatMap((test) => test.results));
  const own = results.reduce((total, result) => total + result.duration / 1000, 0);
  return (suite.suites ?? []).reduce((total, child) => total + suiteSeconds(child), own);
}

function readDurations() {
  return JSON.parse(readFileSync(DURATIONS_FILE, UTF8));
}

/** The recorded run time of each file; a file not recorded yet counts as the average of the recorded ones. */
function secondsOf(suite, files) {
  const recorded = readDurations()[suite] ?? {};
  const known = files.filter((file) => file in recorded).map((file) => recorded[file]);
  const average = known.length ? known.reduce((a, b) => a + b, 0) / known.length : 1;
  return files.map((file) => recorded[file] ?? average);
}

/** Every test file, in order, cut into `count` shards: a file goes to the shard its middle falls in. */
function split(suite, count) {
  const files = SUITES[suite].listFiles([]).sort();
  const seconds = secondsOf(suite, files);
  const total = seconds.reduce((a, b) => a + b, 0);
  const shards = Array.from({length: count}, () => ({files: [], seconds: 0}));
  let before = 0;
  files.forEach((file, i) => {
    const shard = shards[Math.min(count - 1, Math.floor(((before + seconds[i] / 2) / total) * count))];
    shard.files.push(file);
    shard.seconds += seconds[i];
    before += seconds[i];
  });
  return {files, shards};
}

function list(suite, shard, count) {
  const {files} = split(suite, Number(count)).shards[Number(shard) - 1] ?? {files: []};
  // An empty list would make the runner run every file.
  if (!files.length) {
    console.error(`test-shards: ${suite} shard ${shard} of ${count} has no files`);
    process.exit(1);
  }
  console.log(files.join('\n'));
}

function check(suite, count) {
  const {files, shards} = split(suite, Number(count));
  // What the runner itself picks for each shard's arguments, so a name that matches two files is caught too.
  const ran = shards.flatMap((shard) => (shard.files.length ? SUITES[suite].listFiles(shard.files) : [])).sort();
  if (ran.join('\n') !== files.join('\n')) {
    console.error(`test-shards: the ${count} ${suite} shards do not run every test file exactly once.`);
    console.error(`  Not run: ${files.filter((file) => !ran.includes(file)).join(', ')}`);
    console.error(`  Run twice: ${ran.filter((file, i) => ran.indexOf(file) !== i).join(', ')}`);
    process.exit(1);
  }
  const estimates = shards.map((shard) => Math.round(shard.seconds)).join(', ');
  console.log(`test-shards: ${suite}: each of ${files.length} files runs in exactly one of ${count} shards (${estimates} s)`);
}

function record(suite, ...reports) {
  const seconds = {};
  for (const report of reports) {
    for (const [file, time] of SUITES[suite].readSeconds(JSON.parse(readFileSync(report, UTF8)))) {
      seconds[file] = Math.round(time * 10) / 10;
    }
  }
  const sorted = Object.fromEntries(Object.entries(seconds).sort(([a], [b]) => (a < b ? -1 : 1)));
  writeFileSync(DURATIONS_FILE, `${JSON.stringify({...readDurations(), [suite]: sorted}, null, 2)}\n`);
  console.log(`test-shards: recorded ${Object.keys(sorted).length} ${suite} files in ${DURATIONS_FILE}`);
}

const COMMANDS = {list, check, record};
const [command, suite, ...args] = process.argv.slice(2);
if (!COMMANDS[command] || !SUITES[suite]) {
  console.error('Usage: node scripts/test-shards.mjs list|check|record unit|e2e ... (see the top of this file)');
  process.exit(2);
}
COMMANDS[command](suite, ...args);
