// Exit codes and messages of the real command line, started as a child process.
// None of these cases may start a browser or an app.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cpSync, existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { ACTIONS } from '../src/journey/steps.ts';
import { HEADER, FIXTURE_SERVER, PACKAGE_DIR, journey, spawnCli, tempRepo, write } from './helpers.ts';

// If the runner touched the browser or the app in these tests, these would make it fail loudly.
const TRAPS = { FLOWGUARD_CHROMIUM_PATH: '/nonexistent/chromium-trap', APP_FAIL_AT_START: '1' };
const TRAP_CONFIG = JSON.stringify({
  baseUrl: 'http://127.0.0.1:9',
  server: { command: `node "${FIXTURE_SERVER}"`, startTimeoutMs: 3000 },
});

test('an empty journeys folder passes with an explicit skip, before app or browser', async () => {
  const repo = tempRepo();
  try {
    write(repo.dir, 'flowguard.config.json', TRAP_CONFIG);
    write(repo.dir, 'journeys/.gitkeep', '');
    write(repo.dir, 'journeys/README.md', 'not a journey');
    const result = await spawnCli(['run'], repo.dir, TRAPS);
    assert.equal(result.code, 0, result.output);
    assert.match(result.output, /SKIP {2}No journeys configured/);
    assert.match(result.output, /The app and the browser were not started/);
    assert.match(result.output, /Result: {2}SKIPPED, nothing to check \(exit 0\)/);
    assert.doesNotMatch(result.output, /Starting app|Browser:/);
    assert.equal(existsSync(path.join(repo.dir, 'flowguard-report')), false, 'a skip must not create a report folder');
  } finally {
    repo.cleanup();
  }
});

test('no config and no journeys folder at all also passes with a skip', async () => {
  const repo = tempRepo();
  try {
    const result = await spawnCli(['run'], repo.dir, TRAPS);
    assert.equal(result.code, 0, result.output);
    assert.match(result.output, /SKIP {2}No journeys configured/);
  } finally {
    repo.cleanup();
  }
});

test('invalid YAML fails with file, line and reason, and exit 2', async () => {
  const repo = tempRepo();
  try {
    write(repo.dir, 'flowguard.config.json', TRAP_CONFIG);
    write(repo.dir, 'journeys/broken.yaml', `${HEADER}steps:\n  - visit: /\n  - fill: { label: Name, value: x\n  - expectText: Saved\n`);
    const result = await spawnCli(['run'], repo.dir, TRAPS);
    assert.equal(result.code, 2, result.output);
    assert.match(result.output, /ERROR journeys\/broken\.yaml:7:3 {2}Invalid YAML: Flow map/);
    assert.match(result.output, /usually on the line before/);
    assert.match(result.output, /No journey was run/);
    assert.match(result.output, /Kind {6}infrastructure, not a product regression \(exit 2\)/);
    assert.doesNotMatch(result.output, /Starting app|Browser:/);
  } finally {
    repo.cleanup();
  }
});

test('an unsupported operation fails with file, line and reason, and exit 2', async () => {
  const repo = tempRepo();
  try {
    write(repo.dir, 'flowguard.config.json', TRAP_CONFIG);
    write(repo.dir, 'journeys/a-good.yaml', journey('- visit: /'));
    write(repo.dir, 'journeys/b-bad.yaml', journey('- visit: /\n- runScript: "document.title"\n- exec: rm -rf /\n- visit: https://example.com/'));
    const result = await spawnCli(['run'], repo.dir, TRAPS);
    assert.equal(result.code, 2, result.output);
    assert.match(result.output, /ERROR journeys\/b-bad\.yaml:6:5 {2}Unknown step "runScript"\./);
    assert.match(result.output, /ERROR journeys\/b-bad\.yaml:7:5 {2}Unknown step "exec"\./);
    assert.match(result.output, /ERROR journeys\/b-bad\.yaml:8:12 {2}"visit\.path" is not a usable path/);
    assert.match(result.output, /3 problems in 1 journey file\. No journey was run\./);
    assert.doesNotMatch(result.output, /Starting app|Browser:/);
  } finally {
    repo.cleanup();
  }
});

test('invalid files are reported as Chainguard annotations with repository-relative paths', async () => {
  const repo = tempRepo();
  try {
    write(repo.dir, '.git/HEAD', 'ref: refs/heads/main\n');
    write(repo.dir, 'web/flowguard.config.json', JSON.stringify({ baseUrl: 'http://127.0.0.1:9' }));
    write(repo.dir, 'web/journeys/bad.yaml', journey('- visit: /\n- clik: { role: button, name: Save }'));
    const result = await spawnCli(['run', '--annotations', 'chainguard'], path.join(repo.dir, 'web'));
    assert.equal(result.code, 2, result.output);
    assert.match(result.output, /^::error file=web\/journeys\/bad\.yaml,line=6,title=FlowGuard journey file is invalid::Unknown step "clik"\./m);
    assert.match(result.output, /::sandbox-summary::\n## FlowGuard could not run[\s\S]*::end-sandbox-summary::/);
  } finally {
    repo.cleanup();
  }
});

test('validate checks files without a config, a browser or an app', async () => {
  const repo = tempRepo();
  try {
    const good = write(repo.dir, 'journeys/good.yaml', journey('- visit: /\n- expectText: Hello'));
    const ok = await spawnCli(['validate'], repo.dir, TRAPS);
    assert.equal(ok.code, 0, ok.output);
    assert.match(ok.output, /OK {4}journeys\/good\.yaml {2}"Test journey" {2}2 steps {2}\[desktop\]/);
    assert.match(ok.output, /Result: {2}VALID, 1 journey file, digest sha256:[0-9a-f]{12}/);

    write(repo.dir, 'elsewhere/bad.yaml', journey('- expectText: Hello'));
    const bad = await spawnCli(['validate', good, 'elsewhere'], repo.dir, TRAPS);
    assert.equal(bad.code, 2, bad.output);
    assert.match(bad.output, /ERROR elsewhere\/bad\.yaml:5:1 {2}The first step must be "visit"/);
    assert.match(bad.output, /Result: {2}INVALID, 1 problem in 1 file \(exit 2\)/);
  } finally {
    repo.cleanup();
  }
});

test('configuration and usage mistakes exit 2 and say what to do', async () => {
  const repo = tempRepo();
  try {
    write(repo.dir, 'journeys/a.yaml', journey('- visit: /'));

    const noOrigin = await spawnCli(['run'], repo.dir, TRAPS);
    assert.equal(noOrigin.code, 2, noOrigin.output);
    assert.match(noOrigin.output, /no test origin is configured/);

    const remote = await spawnCli(['run', '--base-url', 'https://example.com'], repo.dir, TRAPS);
    assert.equal(remote.code, 2, remote.output);
    assert.match(remote.output, /"example\.com" is not on this machine/);

    const grep = await spawnCli(['run', '--base-url', 'http://127.0.0.1:9', '--grep', 'nothing matches this'], repo.dir, TRAPS);
    assert.equal(grep.code, 2, grep.output);
    assert.match(grep.output, /matches no journey/);

    const flag = await spawnCli(['run', '--retries', '3'], repo.dir, TRAPS);
    assert.equal(flag.code, 2, flag.output);
    assert.match(flag.output, /Unknown option '--retries'/);

    const command = await spawnCli(['frobnicate'], repo.dir, TRAPS);
    assert.equal(command.code, 2, command.output);
    assert.match(command.output, /Unknown command "frobnicate"/);
  } finally {
    repo.cleanup();
  }
});

test('nothing listening and a missing browser are infrastructure failures, not regressions', async () => {
  const repo = tempRepo();
  try {
    write(repo.dir, 'journeys/a.yaml', journey('- visit: /'));

    const dead = await spawnCli(['run', '--base-url', 'http://127.0.0.1:9', '--no-server'], repo.dir);
    assert.equal(dead.code, 2, dead.output);
    assert.match(dead.output, /Nothing healthy is answering at http:\/\/127\.0\.0\.1:9/);
    assert.match(dead.output, /COULD NOT RUN, infrastructure problem \(exit 2\)/);

    const report = JSON.parse(readFileSync(path.join(repo.dir, 'flowguard-report', 'report.json'), 'utf8'));
    assert.equal(report.outcome, 'error');
    assert.equal(report.exitCode, 2);
    assert.equal(report.infrastructure[0].kind, 'server');
    assert.deepEqual(report.results, []);
  } finally {
    repo.cleanup();
  }
});

test('an app that fails to start is reported with its last output', async () => {
  const repo = tempRepo();
  try {
    write(repo.dir, 'flowguard.config.json', JSON.stringify({
      baseUrl: 'http://127.0.0.1:9',
      server: { command: `node "${FIXTURE_SERVER}"`, startTimeoutMs: 5000 },
    }));
    write(repo.dir, 'journeys/a.yaml', journey('- visit: /'));
    const result = await spawnCli(['run'], repo.dir, { APP_FAIL_AT_START: '1' });
    assert.equal(result.code, 2, result.output);
    assert.match(result.output, /The app did not become ready: the command exited early \(exit code 7\)/);
    assert.match(result.output, /fixture: refusing to start/);
    assert.doesNotMatch(result.output, /Browser:/);
  } finally {
    repo.cleanup();
  }
});

test('help, version, schema and init work without any setup', async () => {
  const repo = tempRepo();
  try {
    assert.equal((await spawnCli(['--version'], repo.dir)).output.trim(), '0.1.0');
    const help = await spawnCli(['help'], repo.dir);
    assert.equal(help.code, 0);
    assert.match(help.output, /Exit codes/);

    const schema = await spawnCli(['schema'], repo.dir);
    assert.equal(JSON.parse(schema.output).title, 'FlowGuard journey');

    const init = await spawnCli(['init', '--base-url', 'http://localhost:5173', '--start', 'npm run dev'], repo.dir);
    assert.equal(init.code, 0, init.output);
    const config = JSON.parse(readFileSync(path.join(repo.dir, 'flowguard.config.json'), 'utf8'));
    assert.equal(config.baseUrl, 'http://localhost:5173');
    assert.equal(config.server.command, 'npm run dev');

    // The scaffold is inert until a real journey exists, and its example is valid.
    const run = await spawnCli(['run'], repo.dir, TRAPS);
    assert.equal(run.code, 0, run.output);
    assert.match(run.output, /SKIP/);
    const example = await spawnCli(['validate', 'journeys/recover-from-invalid-email.yaml.example'], repo.dir);
    assert.equal(example.code, 0, example.output);

    const again = await spawnCli(['init'], repo.dir);
    assert.equal(again.code, 2);
    assert.match(again.output, /already exists/);
  } finally {
    repo.cleanup();
  }
});

test('a fresh copy without node_modules skips cleanly, and says what to install once a journey exists', async () => {
  const repo = tempRepo('flowguard fresh copy ');
  try {
    // Only what "copy the folder" brings along, minus node_modules.
    const copy = path.join(repo.dir, 'flowguard');
    for (const part of ['bin', 'src', 'examples', 'schema', 'package.json', 'package-lock.json']) {
      cpSync(path.join(PACKAGE_DIR, part), path.join(copy, part), { recursive: true });
    }
    const cli = path.join(copy, 'bin', 'flowguard.mjs');
    const call = (args: string[]): Promise<{ code: number; output: string }> =>
      new Promise((resolve) => {
        const child = spawn(process.execPath, [cli, ...args], { cwd: repo.dir });
        let output = '';
        child.stdout.on('data', (chunk: Buffer) => (output += chunk.toString()));
        child.stderr.on('data', (chunk: Buffer) => (output += chunk.toString()));
        child.on('close', (code) => resolve({ code: code ?? -1, output }));
      });

    const skipped = await call(['run']);
    assert.equal(skipped.code, 0, skipped.output);
    assert.match(skipped.output, /SKIP {2}No journeys configured/);

    write(repo.dir, 'journeys/a.yaml', journey('- visit: /'));
    const missing = await call(['run', '--base-url', 'http://127.0.0.1:9']);
    assert.equal(missing.code, 2, missing.output);
    assert.match(missing.output, /The "yaml" package is not installed/);
    assert.match(missing.output, /Run "npm ci" inside the flowguard folder/);
  } finally {
    repo.cleanup();
  }
});

test('the README documents every step and every exit code', () => {
  const readme = readFileSync(path.join(PACKAGE_DIR, 'README.md'), 'utf8');
  for (const action of ACTIONS) assert.match(readme, new RegExp(`\\| \`${action}\` \\|`), `README.md does not document "${action}"`);
  for (const code of [0, 1, 2]) assert.match(readme, new RegExp(`\\| ${code} \\|`));
});
