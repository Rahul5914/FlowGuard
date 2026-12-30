// The browser must not be able to reach anything but the configured origin.
// "Outside" here is a second local server that counts every request it receives.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';

import type { Report } from '../src/report/model.ts';
import { startApp } from './fixtures/app-server.mjs';
import { journey, outsideServer, runCli, tempRepo, write } from './helpers.ts';

let app: Awaited<ReturnType<typeof startApp>>;
let outside: Awaited<ReturnType<typeof outsideServer>>;

before(async () => {
  outside = await outsideServer();
  app = await startApp({ outsideOrigin: outside.origin });
});
after(async () => {
  await app.close();
  await outside.close();
});

async function run(steps: string, config: Record<string, unknown> = {}): Promise<{ code: number; output: string; report: Report }> {
  const repo = tempRepo();
  try {
    write(repo.dir, 'flowguard.config.json', JSON.stringify({ baseUrl: app.origin, timeouts: { stepMs: 2000 }, ...config }));
    write(repo.dir, 'journeys/case.yaml', journey(steps));
    const result = await runCli(['run', '--no-server'], repo.dir);
    const report = JSON.parse(readFileSync(path.join(repo.dir, 'flowguard-report', 'report.json'), 'utf8')) as Report;
    return { ...result, report };
  } finally {
    repo.cleanup();
  }
}

const outsideHost = (): string => new URL(outside.origin).host;

test('a request the page makes to another origin is blocked and listed, and the journey goes on', async () => {
  const before = outside.hits();
  const result = await run('- visit: /form?tracker=1\n- expectText: Workshop sign-up');
  assert.equal(result.code, 0, result.output);
  assert.equal(outside.hits(), before, 'the request must never arrive');
  assert.deepEqual(result.report.results[0]!.blockedHosts.map((b) => b.host), [outsideHost()]);
  assert.match(result.output, new RegExp(`Blocked {3}requests to other origins: ${outsideHost().replace(/\./g, '\\.')}`));
});

test('following a link to another origin fails the journey and nothing leaves', async () => {
  const before = outside.hits();
  const result = await run('- visit: /links\n- click: { role: link, name: Partner site }\n- expectText: Elsewhere');
  assert.equal(result.code, 1, result.output);
  assert.equal(outside.hits(), before);
  const failure = result.report.results[0]!.failure!;
  assert.equal(failure.kind, 'left_test_origin');
  assert.equal(failure.step.line, 6);
  assert.match(failure.observed, new RegExp(outsideHost().replace(/\./g, '\\.')));
});

test('a server-side redirect to another origin is blocked as well', async () => {
  const before = outside.hits();
  const result = await run('- visit: /leave\n- expectText: Elsewhere');
  assert.equal(result.code, 1, result.output);
  assert.equal(outside.hits(), before, 'redirect hops must not escape either');
  const failure = result.report.results[0]!.failure!;
  assert.equal(failure.kind, 'left_test_origin');
  assert.equal(failure.step.line, 5);
});

test('an origin listed in allowedOrigins can be reached', async () => {
  const before = outside.hits();
  const result = await run('- visit: /links\n- click: { role: link, name: Partner site }\n- expectText: Elsewhere', { allowedOrigins: [outside.origin] });
  assert.equal(result.code, 0, result.output);
  assert.ok(outside.hits() > before);
  assert.deepEqual(result.report.results[0]!.blockedHosts, []);
});

test('the browser\'s own background traffic is refused and reported apart from the journeys', async () => {
  const result = await run('- visit: /form\n- expectText: Workshop sign-up');
  assert.equal(result.code, 0, result.output);
  // Which hosts a browser build contacts on its own varies; none must be blamed on the journey.
  assert.ok(Array.isArray(result.report.browserBlockedHosts));
  assert.deepEqual(result.report.results[0]!.blockedHosts, []);
  for (const entry of result.report.browserBlockedHosts) {
    assert.doesNotMatch(entry.host, /[/?]/, 'only host names are recorded');
    assert.match(result.output, /Note: {4}the browser itself, not a page, tried to contact/);
  }
});

test('same-origin links keep working', async () => {
  const result = await run('- visit: /links\n- click: { role: link, name: Sign-up form }\n- expectPath: /form\n- expectText: Workshop sign-up');
  assert.equal(result.code, 0, result.output);
});
