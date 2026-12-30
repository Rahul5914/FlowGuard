import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';

import { isLoopbackHost, loadConfig, parseOrigin } from '../src/config.ts';
import { bypassRule, hostLabel } from '../src/run/egress.ts';
import { InfraError } from '../src/util/errors.ts';
import { tempRepo, write } from './helpers.ts';

function configError(dir: string, config: unknown): InfraError {
  write(dir, 'flowguard.config.json', typeof config === 'string' ? config : JSON.stringify(config));
  try {
    loadConfig(dir);
  } catch (error) {
    assert.ok(error instanceof InfraError, String(error));
    return error;
  }
  throw new Error('expected the config to be rejected');
}

test('no config file means defaults and nothing to check', () => {
  const repo = tempRepo();
  try {
    const config = loadConfig(repo.dir);
    assert.equal(config.file, undefined);
    assert.equal(config.origin, undefined);
    assert.equal(config.server, undefined);
    assert.equal(config.journeysDir, path.join(repo.dir, 'journeys'));
    assert.deepEqual(config.timeouts, { stepMs: 5000, journeyMs: 60000, settleMs: 250 });
  } finally {
    repo.cleanup();
  }
});

test('relative paths are resolved from the config file, also in folders with spaces', () => {
  const repo = tempRepo('flow guard config ');
  try {
    write(repo.dir, 'ci/flowguard.config.json', JSON.stringify({
      baseUrl: 'http://localhost:3000/',
      journeys: '../tests/journeys',
      server: { command: 'npm start', cwd: '../web' },
      report: { dir: '../out/report', screenshots: 'off', maskFields: true },
      timeouts: { stepMs: 2000 },
    }));
    const config = loadConfig(repo.dir, { configPath: 'ci/flowguard.config.json' });
    assert.equal(config.origin, 'http://localhost:3000');
    assert.equal(config.journeysDir, path.join(repo.dir, 'tests', 'journeys'));
    assert.equal(config.server?.cwd, path.join(repo.dir, 'web'));
    assert.equal(config.server?.readyPath, '/');
    assert.equal(config.report.dir, path.join(repo.dir, 'out', 'report'));
    assert.equal(config.report.screenshots, 'off');
    assert.equal(config.report.maskFields, true);
    assert.equal(config.timeouts.stepMs, 2000);
  } finally {
    repo.cleanup();
  }
});

test('command line overrides win and are resolved from the working directory', () => {
  const repo = tempRepo();
  try {
    write(repo.dir, 'flowguard.config.json', JSON.stringify({ baseUrl: 'http://127.0.0.1:1111', journeys: 'a' }));
    const config = loadConfig(repo.dir, { baseUrl: 'http://127.0.0.1:2222', journeysDir: 'b', reportDir: 'r' });
    assert.equal(config.origin, 'http://127.0.0.1:2222');
    assert.equal(config.journeysDir, path.join(repo.dir, 'b'));
    assert.equal(config.report.dir, path.join(repo.dir, 'r'));
  } finally {
    repo.cleanup();
  }
});

test('rejects unknown keys, bad values and broken JSON, listing every problem', () => {
  const repo = tempRepo();
  try {
    const error = configError(repo.dir, {
      baseURL: 'http://127.0.0.1:1',
      server: { cmd: 'npm start' },
      timeouts: { stepMs: 1 },
      report: { screenshots: 'always' },
    });
    assert.equal(error.kind, 'config');
    const text = error.details.join('\n');
    assert.match(text, /Unknown key "baseURL"/);
    assert.match(text, /Unknown key "cmd" in server/);
    assert.match(text, /server\.command must be/);
    assert.match(text, /timeouts\.stepMs must be a whole number from 500 to 60000/);
    assert.match(text, /report\.screenshots must be/);

    assert.match(configError(repo.dir, '{ "baseUrl": ').message, /not valid JSON/);
    assert.match(configError(repo.dir, '[]').message, /must contain a JSON object/);
  } finally {
    repo.cleanup();
  }
});

test('a missing --config file is an error, not a silent skip', () => {
  const repo = tempRepo();
  try {
    assert.throws(() => loadConfig(repo.dir, { configPath: 'nope.json' }), /Config file not found/);
  } finally {
    repo.cleanup();
  }
});

test('only origins on this machine are accepted by default', () => {
  for (const ok of ['http://127.0.0.1:4173', 'http://localhost:3000', 'https://localhost', 'http://[::1]:8080', 'http://app.localhost:5000', 'http://127.8.9.10']) {
    assert.equal(typeof parseOrigin(ok, false), 'string', ok);
  }
  for (const bad of [
    'https://example.com',
    'http://192.168.1.20:3000',
    'http://10.0.0.5',
    'http://127.0.0.1.evil.example',
    'http://localhost.evil.example',
    'http://0.0.0.0:3000',
    'http://169.254.169.254',
  ]) {
    const result = parseOrigin(bad, false);
    assert.equal(typeof result, 'object', bad);
    assert.match((result as { problem: string }).problem, /not on this machine/);
  }
  assert.equal(parseOrigin('https://staging.example.com', true), 'https://staging.example.com');
});

test('an origin is a scheme, host and port, nothing more', () => {
  for (const bad of ['127.0.0.1:3000', 'ftp://localhost', 'http://user:pw@localhost', 'http://localhost:3000/app', 'http://localhost:3000/?a=1', 'file:///etc/passwd', '', 42]) {
    assert.equal(typeof parseOrigin(bad, true), 'object', String(bad));
  }
  assert.equal(isLoopbackHost('LOCALHOST'), true);
  assert.equal(isLoopbackHost('127.0.0.1'), true);
  assert.equal(isLoopbackHost('128.0.0.1'), false);
});

test('a remote origin in the config is refused unless the config opts in', () => {
  const repo = tempRepo();
  try {
    assert.match(configError(repo.dir, { baseUrl: 'https://example.com' }).details.join(' '), /not on this machine/);
    assert.match(configError(repo.dir, { baseUrl: 'http://127.0.0.1:1', allowedOrigins: ['https://api.example.com'] }).details.join(' '), /allowedOrigins: .*not on this machine/);
    write(repo.dir, 'flowguard.config.json', JSON.stringify({ baseUrl: 'https://example.com', allowNonLocalOrigins: true }));
    assert.equal(loadConfig(repo.dir).origin, 'https://example.com');
  } finally {
    repo.cleanup();
  }
});

test('proxy bypass rules always name an explicit port', () => {
  assert.equal(bypassRule('http://127.0.0.1:4173'), '127.0.0.1:4173');
  assert.equal(bypassRule('http://localhost'), 'localhost:80');
  assert.equal(bypassRule('https://localhost'), 'localhost:443');
  assert.equal(bypassRule('http://[::1]:8080'), '[::1]:8080');
});

test('blocked hosts are labelled by host name, with the port only when it is unusual', () => {
  assert.equal(hostLabel('https://accounts.example.com/signin?user=someone'), 'accounts.example.com');
  assert.equal(hostLabel('accounts.example.com:443'), 'accounts.example.com');
  assert.equal(hostLabel('http://127.0.0.1:8080/api/users/42'), '127.0.0.1:8080');
  assert.equal(hostLabel('127.0.0.1:8080'), '127.0.0.1:8080');
  assert.equal(hostLabel('wss://live.example.com/socket'), 'live.example.com');
});
