#!/usr/bin/env node
// The proof run. Executes every case from the brief, checks real exit codes and
// real report contents, prints a table, and writes .verify/results.{json,md}.
//
//   npm run verify
//
// Nothing is retried and nothing is hidden: a failing case is listed as FAIL and
// the script exits 1. Cases that cannot run on this machine are listed as NOT RUN
// with the reason.

import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

import { applyPatch, patchState } from './lib/patch.mjs';
import { FLOWGUARD_BIN, FLOWGUARD_DIR, ROOT, TSC_BIN, VITE_BIN, heading, node, npm, requireNode, run } from './lib/run.mjs';

requireNode();

const WORK = path.join(ROOT, '.verify');
const PATCH = readFileSync(path.join(ROOT, 'demo', 'regression', 'lost-input-on-invalid-email.patch'), 'utf8');
const RECOVERY_FILE = 'journeys/recover-from-invalid-teammate-email.yaml';
const RECOVERY_NAME = 'Recover from an invalid teammate email';
const HAPPY_NAME = 'Create a project (happy path)';

/** @type {{ id: string, name: string, expected: string, observed: string, status: 'PASS' | 'FAIL' | 'NOT RUN', evidence: string }[]} */
const results = [];
const cleanups = [];

function record(id, name, expected, observed, ok, evidence = '') {
  const status = ok === null ? 'NOT RUN' : ok ? 'PASS' : 'FAIL';
  results.push({ id, name, expected, observed, status, evidence });
  console.log(`${status.padEnd(7)} ${id}  ${name}`);
  console.log(`        expected: ${expected}`);
  console.log(`        observed: ${observed}`);
  if (evidence) console.log(`        evidence: ${evidence}`);
}

const firstMatch = (text, pattern) => (pattern.exec(text)?.[0] ?? '').trim();
const freePort = () =>
  new Promise((resolve) => {
    const server = http.createServer();
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });

async function waitFor(url, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const ok = await new Promise((resolve) => {
      const request = http.get(url, (response) => {
        response.resume();
        resolve((response.statusCode ?? 500) < 500);
      });
      request.on('error', () => resolve(false));
      request.setTimeout(1_000, () => request.destroy());
    });
    if (ok) return;
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error(`Nothing answered at ${url} within ${timeoutMs / 1000} s`);
}

/** Serves a built app folder and returns its origin. Stopped at the end of the script. */
async function preview(appDir) {
  const { spawn } = await import('node:child_process');
  const port = await freePort();
  const child = spawn(process.execPath, [VITE_BIN, 'preview', appDir, '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
    cwd: ROOT,
    stdio: 'ignore',
    windowsHide: true,
  });
  cleanups.push(() => child.kill());
  const origin = `http://127.0.0.1:${port}`;
  await waitFor(`${origin}/`);
  return origin;
}

function digestOf(dir) {
  const hash = createHash('sha256');
  for (const name of readdirSync(dir).sort()) {
    hash.update(name);
    hash.update(readFileSync(path.join(dir, name)));
  }
  return hash.digest('hex');
}

function readReport(dir) {
  try {
    return JSON.parse(readFileSync(path.join(dir, 'report.json'), 'utf8'));
  } catch {
    return undefined;
  }
}

function lineOf(file, needle) {
  const lines = readFileSync(path.join(ROOT, file), 'utf8').split(/\r?\n/);
  return lines.findIndex((line) => line.trim() === needle) + 1;
}

const flowguard = (args, options = {}) => node([FLOWGUARD_BIN, ...args], options);
const journeysRun = (origin, reportName, extra = []) =>
  flowguard(['run', '--base-url', origin, '--no-server', '--report-dir', path.join(WORK, reportName), '--annotations', 'off', ...extra]);

async function main() {
  const started = Date.now();
  rmSync(WORK, { recursive: true, force: true });
  mkdirSync(WORK, { recursive: true });

  if (!existsSync(path.join(FLOWGUARD_DIR, 'node_modules', 'playwright-core'))) {
    console.error('The portable check is not installed yet. Run "npm run setup" first.');
    process.exit(2);
  }
  if (patchState(PATCH, { root: ROOT }) !== 'original') {
    console.error('The planted regression is applied to the working tree. Run "npm run demo:fix" first: verification must start from the shipped app.');
    process.exit(2);
  }

  // -------------------------------------------------------------------------
  heading('A. Static checks and builds');

  let failedProjects = [];
  for (const project of ['flowguard', 'apps/taskpilot', 'apps/builder', 'tests']) {
    if ((await node([TSC_BIN, '-p', project])).code !== 0) failedProjects.push(project);
  }
  record('A1', 'Type check of all four TypeScript projects', 'exit 0 for each', failedProjects.length === 0 ? 'exit 0 for each' : `failed: ${failedProjects.join(', ')}`, failedProjects.length === 0);

  const buildTaskpilot = await node([VITE_BIN, 'build', path.join(ROOT, 'apps', 'taskpilot'), '--logLevel', 'warn']);
  const buildBuilder = await node([VITE_BIN, 'build', path.join(ROOT, 'apps', 'builder'), '--logLevel', 'warn']);
  record('A2', 'Production build of TaskPilot and the Builder', 'exit 0, exit 0', `exit ${buildTaskpilot.code}, exit ${buildBuilder.code}`, buildTaskpilot.code === 0 && buildBuilder.code === 0);

  const doctor = await flowguard(['doctor']);
  record('A3', 'flowguard doctor: browser, fonts, loopback, egress guard', 'exit 0, READY', `exit ${doctor.code}, ${firstMatch(doctor.output, /Result:.*/)}`, doctor.code === 0, firstMatch(doctor.output, /OK {4}Browser:.*/));

  // -------------------------------------------------------------------------
  heading('B. Automated tests');

  const portableTests = await node(['--test', '--test-concurrency=1', '--test-reporter=spec', 'test/**/*.test.ts'], { cwd: FLOWGUARD_DIR });
  if (portableTests.code !== 0) writeFileSync(path.join(WORK, 'portable-tests.log'), portableTests.output);
  record('B1', 'Tests of the portable check (flowguard/test), incl. real-browser tests', 'exit 0, 0 failed', `exit ${portableTests.code}, ${firstMatch(portableTests.output, /ℹ pass \d+/)}, ${firstMatch(portableTests.output, /ℹ fail \d+/)}`, portableTests.code === 0);

  const repoTests = await node(['--test', '--test-concurrency=1', '--test-reporter=spec', 'tests/**/*.test.ts'], { cwd: ROOT });
  if (repoTests.code !== 0) writeFileSync(path.join(WORK, 'repository-tests.log'), repoTests.output);
  record('B2', 'Repository tests (tests/): demo app, Builder, patch tooling', 'exit 0, 0 failed', `exit ${repoTests.code}, ${firstMatch(repoTests.output, /ℹ pass \d+/)}, ${firstMatch(repoTests.output, /ℹ fail \d+/)}`, repoTests.code === 0);

  const roundTrip = /✔ round trip: the exported file runs in the real CLI and imports back unchanged/.test(repoTests.output);
  record('B3', 'Builder export runs in the real CLI and imports back unchanged', 'the round-trip test passes', roundTrip ? 'passed' : 'did not pass', roundTrip, 'tests/builder.test.ts, "round trip"');

  // -------------------------------------------------------------------------
  heading('C. Exit codes without an app or a browser');

  // If the runner touched the app or the browser in these cases, the traps would make it fail.
  const traps = { FLOWGUARD_CHROMIUM_PATH: path.join(WORK, 'no-such-browser') };
  const trapConfig = JSON.stringify({ baseUrl: 'http://127.0.0.1:9', server: { command: 'node -e "process.exit(7)"', startTimeoutMs: 3000 } });

  const emptyDir = path.join(WORK, 'case empty');
  mkdirSync(path.join(emptyDir, 'journeys'), { recursive: true });
  writeFileSync(path.join(emptyDir, 'flowguard.config.json'), trapConfig);
  const empty = await flowguard(['run'], { cwd: emptyDir, env: traps });
  record(
    'C1',
    'Empty journeys folder passes, without starting the app or the browser',
    'exit 0, SKIP message, no app, no browser',
    `exit ${empty.code}, ${/SKIP {2}No journeys configured/.test(empty.output) ? 'SKIP message' : 'no SKIP message'}, ${/Starting app|Browser:/.test(empty.output) ? 'app or browser was started' : 'no app, no browser'}`,
    empty.code === 0 && /SKIP {2}No journeys configured/.test(empty.output) && !/Starting app|Browser:/.test(empty.output),
    firstMatch(empty.output, /SKIP.*/),
  );

  const invalidDir = path.join(WORK, 'case invalid yaml');
  mkdirSync(path.join(invalidDir, 'journeys'), { recursive: true });
  writeFileSync(path.join(invalidDir, 'flowguard.config.json'), trapConfig);
  writeFileSync(path.join(invalidDir, 'journeys', 'broken.yaml'), 'flowguard: 1\njourney: Broken\ngoal: Show a syntax error.\nsteps:\n  - visit: /\n  - fill: { label: Name, value: x\n  - expectText: Saved\n');
  const invalid = await flowguard(['run'], { cwd: invalidDir, env: traps });
  const invalidLine = firstMatch(invalid.output, /ERROR journeys\/broken\.yaml:\d+:\d+ {2}Invalid YAML.*/);
  record('C2', 'Invalid YAML fails with location and reason', 'exit 2, "journeys/broken.yaml:LINE:COL  Invalid YAML: ..."', `exit ${invalid.code}, ${invalidLine || 'no location line'}`, invalid.code === 2 && invalidLine !== '' && !/Browser:/.test(invalid.output), invalidLine);

  const unknownDir = path.join(WORK, 'case unsupported step');
  mkdirSync(path.join(unknownDir, 'journeys'), { recursive: true });
  writeFileSync(path.join(unknownDir, 'flowguard.config.json'), trapConfig);
  writeFileSync(path.join(unknownDir, 'journeys', 'unsupported.yaml'), 'flowguard: 1\njourney: Unsupported\ngoal: Show an unsupported operation.\nsteps:\n  - visit: /\n  - runScript: document.title\n');
  const unknown = await flowguard(['run'], { cwd: unknownDir, env: traps });
  const unknownLine = firstMatch(unknown.output, /ERROR journeys\/unsupported\.yaml:6:\d+ {2}Unknown step "runScript"\./);
  record('C3', 'Unsupported operation fails with location and reason', 'exit 2, "journeys/unsupported.yaml:6:COL  Unknown step "runScript"."', `exit ${unknown.code}, ${unknownLine || 'no location line'}`, unknown.code === 2 && unknownLine !== '' && !/Browser:/.test(unknown.output), unknownLine);

  // -------------------------------------------------------------------------
  heading('D. The recovery example: same journeys, fixed app versus planted regression');

  const journeysDir = path.join(ROOT, 'journeys');
  const digestBefore = digestOf(journeysDir);

  // The regressed variant is built from a copy, so the working tree is never touched.
  const regressedDir = path.join(WORK, 'taskpilot-regressed');
  cpSync(path.join(ROOT, 'apps', 'taskpilot'), regressedDir, { recursive: true, filter: (source) => !/[\\/](dist|node_modules)$/.test(source) });
  applyPatch(PATCH, { root: ROOT, map: { 'apps/taskpilot': regressedDir } });
  const buildRegressed = await node([VITE_BIN, 'build', regressedDir, '--logLevel', 'warn']);
  if (buildRegressed.code !== 0) throw new Error(`Building the regressed copy failed:\n${buildRegressed.output}`);

  const fixedOrigin = await preview(path.join(ROOT, 'apps', 'taskpilot'));
  const regressedOrigin = await preview(regressedDir);

  const happyFixed = await journeysRun(fixedOrigin, 'report-happy-fixed', ['--grep', HAPPY_NAME]);
  record('D1', 'Happy-path journey on the fixed app', 'exit 0', `exit ${happyFixed.code}, ${firstMatch(happyFixed.output, /Summary:.*/)}`, happyFixed.code === 0);

  const happyRegressed = await journeysRun(regressedOrigin, 'report-happy-regressed', ['--grep', HAPPY_NAME]);
  record('D2', 'Happy-path journey on the planted regression (it cannot see the bug)', 'exit 0', `exit ${happyRegressed.code}, ${firstMatch(happyRegressed.output, /Summary:.*/)}`, happyRegressed.code === 0);

  const ordinary = await node(['--test', '--test-reporter=spec', 'tests/taskpilot.test.ts'], { cwd: ROOT, env: { TASKPILOT_ORIGIN: regressedOrigin } });
  const ordinaryPassed = /✔ ordinary happy-path test/.test(ordinary.output);
  record('D3', 'An ordinary scripted happy-path test on the planted regression', 'passes (exit 0)', `exit ${ordinary.code}, ${ordinaryPassed ? 'happy-path test passed' : 'happy-path test did not pass'}`, ordinary.code === 0 && ordinaryPassed);

  const recoveryRegressed = await journeysRun(regressedOrigin, 'report-recovery-regressed', ['--grep', RECOVERY_NAME]);
  const regressedReport = readReport(path.join(WORK, 'report-recovery-regressed'));
  const failures = (regressedReport?.results ?? []).map((result) => result.failure).filter(Boolean);
  const expectedLine = lineOf(RECOVERY_FILE, '- expectFieldsKept');
  const lostFieldAssertion =
    failures.length === 2 &&
    failures.every(
      (failure) =>
        failure.kind === 'fields_lost' &&
        failure.step.action === 'expectFieldsKept' &&
        failure.step.line === expectedLine &&
        JSON.stringify(failure.fields) === JSON.stringify([{ label: 'Project name', change: 'became_empty' }, { label: 'Description', change: 'became_empty' }]),
    );
  record(
    'D4',
    'Recovery journey on the planted regression fails on the lost-field assertion',
    `exit 1; desktop and mobile both fail at ${RECOVERY_FILE}:${expectedLine} (expectFieldsKept) with "Project name" and "Description" emptied`,
    `exit ${recoveryRegressed.code}; ${failures.length} failing runs; ${failures.map((failure) => `${failure.kind} at line ${failure.step.line}`).join(', ') || 'no failure recorded'}`,
    recoveryRegressed.code === 1 && lostFieldAssertion,
    firstMatch(recoveryRegressed.output, /Observed {2}.*/),
  );
  const screenshots = existsSync(path.join(WORK, 'report-recovery-regressed')) ? readdirSync(path.join(WORK, 'report-recovery-regressed')).filter((name) => name.endsWith('.png')) : [];
  record('D5', 'A screenshot and a JSON report are written for the failure', '2 screenshots, report.json with outcome "failed"', `${screenshots.length} screenshots, outcome "${regressedReport?.outcome}"`, screenshots.length === 2 && regressedReport?.outcome === 'failed', screenshots.join(', '));

  const recoveryFixed = await journeysRun(fixedOrigin, 'report-recovery-fixed', ['--grep', RECOVERY_NAME]);
  const fixedReport = readReport(path.join(WORK, 'report-recovery-fixed'));
  const sameDigest = fixedReport?.journeys?.digest === regressedReport?.journeys?.digest && digestOf(journeysDir) === digestBefore;
  record(
    'D6',
    'The same recovery journey passes on the fixed app, with unchanged test files',
    'exit 0; same journeys digest as the failing run; files on disk unchanged',
    `exit ${recoveryFixed.code}; digest ${sameDigest ? 'identical' : 'DIFFERENT'} (sha256:${String(fixedReport?.journeys?.digest).slice(0, 12)})`,
    recoveryFixed.code === 0 && sameDigest,
  );

  const allFixed = await journeysRun(fixedOrigin, 'report-all-fixed');
  const allReport = readReport(path.join(WORK, 'report-all-fixed'));
  const viewports = [...new Set((allReport?.results ?? []).filter((result) => result.status === 'passed').map((result) => result.viewport.name))].sort();
  record(
    'D7',
    'Every journey passes on the fixed app on desktop and on mobile',
    'exit 0; all runs passed; viewports desktop and mobile',
    `exit ${allFixed.code}; ${allReport?.summary?.passed}/${allReport?.summary?.runs} runs passed; viewports ${viewports.join(' and ')}`,
    allFixed.code === 0 && allReport?.summary?.failed === 0 && viewports.join(',') === 'desktop,mobile',
  );

  for (const stop of cleanups.splice(0)) stop();

  const managed = await flowguard(['run', '--report-dir', path.join(WORK, 'report-managed'), '--annotations', 'off']);
  record(
    'D8',
    'The documented command (npm run flowguard): FlowGuard builds, starts, tests and stops the app itself',
    'exit 0; "App is ready"; PASSED',
    `exit ${managed.code}; ${/App is ready at/.test(managed.output) ? 'app started by FlowGuard' : 'app not started'}; ${firstMatch(managed.output, /Result:.*/)}`,
    managed.code === 0 && /App is ready at/.test(managed.output),
  );

  const annotated = await journeysRunAnnotated(regressedDir);
  record('D9', 'Chainguard annotation points at the journey file and line of the failure', `"::error file=${RECOVERY_FILE},line=${expectedLine},..." and a summary block`, annotated.line || 'no annotation line', annotated.ok, annotated.line.slice(0, 140));

  // -------------------------------------------------------------------------
  heading('E. Portability: a second app, a clean folder, only the copied check');

  await portability();

  // -------------------------------------------------------------------------
  heading('F. Chainguard');

  await checkCommandsLocally();

  const chainctl = await run('chainctl', ['version']);
  if (chainctl.code === 127 || /not found|ENOENT/i.test(chainctl.output)) {
    record('F1', 'chainctl checks validate .', 'exit 0', 'chainctl is not installed on this machine', null, 'Run it yourself: chainctl checks validate .');
  } else {
    const validate = await run('chainctl', ['checks', 'validate', '.'], { cwd: ROOT });
    record('F1', 'chainctl checks validate .', 'exit 0', `exit ${validate.code}`, validate.code === 0, validate.output.trim().split('\n').slice(-2).join(' | '));
  }
  record('F2', 'The checks run inside a Chainguard microVM on a pull request', 'journeys check passes on the fixed app and fails on the regression', 'cannot be run from a local machine', null, 'See HANDOFF.md for the steps.');

  // -------------------------------------------------------------------------
  const failed = results.filter((result) => result.status === 'FAIL');
  const notRun = results.filter((result) => result.status === 'NOT RUN');
  const passed = results.filter((result) => result.status === 'PASS');
  const seconds = Math.round((Date.now() - started) / 1000);

  const browserLine = firstMatch(doctor.output, /Chromium [\d.]+ started \([^)]*\)/);
  const environment = {
    date: new Date().toISOString(),
    platform: `${os.type()} ${os.release()} ${os.arch()}`,
    node: process.version,
    browser: browserLine,
    durationSeconds: seconds,
  };
  writeFileSync(path.join(WORK, 'results.json'), `${JSON.stringify({ environment, summary: { passed: passed.length, failed: failed.length, notRun: notRun.length }, results }, null, 2)}\n`);

  const cell = (text) => String(text).replace(/\|/g, '\\|').replace(/\n/g, ' ');
  const markdown = [
    '# Verification results',
    '',
    `Produced by \`npm run verify\` on ${environment.date} (${environment.platform}, Node.js ${environment.node}, ${environment.browser || 'browser unknown'}). Took ${seconds} s.`,
    '',
    `**${passed.length} passed, ${failed.length} failed, ${notRun.length} not run.** "Not run" means the case needs something this machine does not have. It is not a pass.`,
    '',
    '| ID | Case | Expected | Observed | Result |',
    '|---|---|---|---|---|',
    ...results.map((result) => `| ${result.id} | ${cell(result.name)} | ${cell(result.expected)} | ${cell(result.observed)} | ${result.status} |`),
    '',
  ].join('\n');
  writeFileSync(path.join(WORK, 'results.md'), markdown);

  console.log('\n' + '-'.repeat(78));
  for (const result of results) console.log(`${result.status.padEnd(7)} ${result.id}  ${result.name}`);
  console.log('-'.repeat(78));
  console.log(`${passed.length} passed, ${failed.length} failed, ${notRun.length} not run, in ${seconds} s.`);
  console.log(`Details: .verify/results.md and .verify/results.json`);
  process.exitCode = failed.length === 0 ? 0 : 1;
}

/** Runs the recovery journey with Chainguard annotations on, from a scratch repository, against the regressed build. */
async function journeysRunAnnotated(regressedDir) {
  const origin = await preview(regressedDir);
  const repo = path.join(WORK, 'case annotations');
  mkdirSync(path.join(repo, '.git'), { recursive: true });
  cpSync(path.join(ROOT, 'journeys'), path.join(repo, 'journeys'), { recursive: true });
  writeFileSync(path.join(repo, 'flowguard.config.json'), JSON.stringify({ baseUrl: origin }));
  const result = await flowguard(['run', '--no-server', '--annotations', 'chainguard', '--grep', RECOVERY_NAME], { cwd: repo });
  for (const stop of cleanups.splice(0)) stop();
  const line = firstMatch(result.output, /^::error file=.*$/m);
  const expected = new RegExp(`^::error file=${RECOVERY_FILE.replace(/[.]/g, '\\.')},line=${lineOf(RECOVERY_FILE, '- expectFieldsKept')},title=FlowGuard `);
  return { line, ok: result.code === 1 && expected.test(line) && /::sandbox-summary::[\s\S]*::end-sandbox-summary::\s*$/.test(result.output) };
}

/**
 * Takes the commands of the "journeys" check from .chainguard/ci.yaml and runs
 * them here, in order, without a shell, in a clean copy of the repository. This
 * is an emulation on this machine, not a run in Chainguard: it proves that the
 * commands are right as written, not that the microVM has what they need.
 */
async function checkCommandsLocally() {
  const { parse } = await import('yaml');
  const config = parse(readFileSync(path.join(ROOT, '.chainguard', 'ci.yaml'), 'utf8'));
  const steps = config.checks.journeys.steps;
  const copy = mkdtempSync(path.join(os.tmpdir(), 'flowguard checks copy '));
  try {
    cpSync(ROOT, copy, {
      recursive: true,
      filter: (source) => !/[\\/](node_modules|dist|\.verify|flowguard-report|\.git)$/.test(source) && !/\.zip$/i.test(source),
    });
    mkdirSync(path.join(copy, '.git'));

    // The variables a Checks VM sets, and the ones from the config whose paths exist here.
    const env = { CI: 'true', CG_DEADLINE: new Date(Date.now() + 3_600_000).toISOString(), CHAINGUARD_BASE_REVISION: '0'.repeat(40) };
    const skipped = [];
    for (const [name, value] of Object.entries(config.environment?.vars ?? {})) {
      if (name === 'FLOWGUARD_CHROMIUM_PATH' && !existsSync(value)) skipped.push(`${name} (no ${value} on this machine)`);
      else env[name] = value;
    }

    const exits = [];
    let last = { code: 1, output: '' };
    for (const step of steps) {
      const [command, ...args] = step.cmd.split(/\s+/);
      last = command === 'npm' ? await npm(args, { cwd: copy, env }) : command === 'node' ? await node(args, { cwd: copy, env }) : await run(command, args, { cwd: copy, env });
      exits.push(`${step.cmd}: exit ${last.code}`);
      if (last.code !== 0) break;
    }
    const allPassed = exits.length === steps.length && exits.every((line) => line.endsWith('exit 0'));
    const summary = /::sandbox-summary::[\s\S]*::end-sandbox-summary::\s*$/.test(last.output);
    record(
      'F0',
      'The commands of the journeys check, taken from .chainguard/ci.yaml and run locally in order without a shell (an emulation, not a Chainguard run)',
      `${steps.length} commands exit 0; the run ends with a Chainguard summary block`,
      `${exits.join('; ')}; summary block ${summary ? 'printed' : 'missing'}${skipped.length > 0 ? `; not applied: ${skipped.join(', ')}` : ''}`,
      allPassed && summary,
      firstMatch(last.output, /Result:.*/),
    );
  } finally {
    rmSync(copy, { recursive: true, force: true });
  }
}

/** Names of the packages that are really installed in a node_modules folder (npm leaves empty scope folders behind). */
function installedPackages(dir) {
  if (!existsSync(dir)) return [];
  const names = [];
  for (const entry of readdirSync(dir)) {
    if (entry.startsWith('.')) continue;
    if (entry.startsWith('@')) {
      for (const scoped of readdirSync(path.join(dir, entry))) {
        if (existsSync(path.join(dir, entry, scoped, 'package.json'))) names.push(`${entry}/${scoped}`);
      }
    } else if (existsSync(path.join(dir, entry, 'package.json'))) {
      names.push(entry);
    }
  }
  return names.sort();
}

async function portability() {
  const target = mkdtempSync(path.join(os.tmpdir(), 'flowguard portability '));
  try {
    // No node_modules anywhere above the folder: the copy cannot borrow this repository's dependencies.
    const borrowed = [];
    for (let dir = target; ; dir = path.dirname(dir)) {
      if (existsSync(path.join(dir, 'node_modules'))) borrowed.push(dir);
      if (path.dirname(dir) === dir) break;
    }

    cpSync(FLOWGUARD_DIR, path.join(target, 'flowguard'), {
      recursive: true,
      filter: (source) => !/[\\/](node_modules|flowguard-report)$/.test(source),
    });
    const app = path.join(ROOT, 'demo', 'second-app');
    for (const name of ['server.mjs', 'flowguard.config.json', 'journeys']) cpSync(path.join(app, name), path.join(target, name), { recursive: true });

    const install = await npm(['ci', '--omit=dev', '--no-audit', '--no-fund'], { cwd: path.join(target, 'flowguard') });
    const installed = installedPackages(path.join(target, 'flowguard', 'node_modules'));
    record(
      'E1',
      'Clean install of the copied check in a temporary folder (path contains a space, no parent node_modules)',
      'npm ci exit 0; installs exactly playwright-core and yaml; no node_modules above the folder',
      `npm ci exit ${install.code}; installed: ${installed.join(', ') || 'nothing'}; node_modules above: ${borrowed.length}`,
      install.code === 0 && installed.join(',') === 'playwright-core,yaml' && borrowed.length === 0,
      target,
    );

    const cli = path.join(target, 'flowguard', 'bin', 'flowguard.mjs');
    const good = await node([cli, 'run', '--annotations', 'off'], { cwd: target });
    record('E2', 'Second app (other labels, port 4310, server-rendered) passes with its own journey', 'exit 0; desktop and mobile pass', `exit ${good.code}; ${firstMatch(good.output, /Summary:.*/)}`, good.code === 0 && /2 runs, 2 passed/.test(good.output));

    const bad = await node([cli, 'run', '--annotations', 'off'], { cwd: target, env: { REPAIR_SHOP_BUG: 'drop-values' } });
    const report = readReport(path.join(target, 'flowguard-report'));
    const kinds = (report?.results ?? []).map((result) => result.failure?.kind);
    record(
      'E3',
      'The same copied check catches the second app\'s own planted bug',
      'exit 1; fields_lost on both viewports',
      `exit ${bad.code}; ${kinds.join(', ') || 'no failures'}`,
      bad.code === 1 && kinds.length === 2 && kinds.every((kind) => kind === 'fields_lost'),
      firstMatch(bad.output, /Observed {2}.*/).slice(0, 160),
    );
  } finally {
    rmSync(target, { recursive: true, force: true });
  }
}

try {
  await main();
} catch (error) {
  console.error(`\nVerification stopped: ${error instanceof Error ? error.stack : String(error)}`);
  process.exitCode = 2;
} finally {
  for (const stop of cleanups) stop();
}
