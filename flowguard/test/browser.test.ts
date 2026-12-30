// Journeys in a real browser against a small fixture app that is independent of
// the TaskPilot demo. One browser start per case, like a real run.

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';

import type { Report } from '../src/report/model.ts';
import { startApp } from './fixtures/app-server.mjs';
import { FIXTURE_SERVER, freePort, journey, outsideServer, runCli, spawnCli, tempRepo, write } from './helpers.ts';

const SECRET = 'S3CR3T-VALUE-9911';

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

const recovery = (mode: string, viewports = 'desktop'): string =>
  journey(
    `
- visit: /form?mode=${mode}
- fill: { label: Full name, value: ${SECRET} }
- fill: { label: Notes, value: Vegetarian lunch please }
- select: { label: Plan, option: Professional }
- check: Send me updates
- fill: { label: Contact email, value: sam@example }
- rememberFields: [Full name, Notes, Plan, Send me updates]
- click: { role: button, name: Sign up }
- expectText: Enter a valid contact email
- expectFieldsKept
- fill: { label: Contact email, value: sam@example.test }
- press: { key: Enter, label: Contact email }
- expectText: Thanks, you are signed up
`,
    `viewports: [${viewports}]\n`,
  );

interface Outcome {
  code: number;
  output: string;
  report: Report;
  dir: string;
  summary: string;
}

async function run(files: Record<string, string>, extraArgs: string[] = [], config: Record<string, unknown> = {}): Promise<Outcome> {
  const repo = tempRepo();
  try {
    write(repo.dir, 'flowguard.config.json', JSON.stringify({ baseUrl: app.origin, timeouts: { stepMs: 1500, journeyMs: 20000 }, ...config }));
    for (const [name, text] of Object.entries(files)) write(repo.dir, `journeys/${name}`, text);
    const result = await runCli(['run', '--no-server', ...extraArgs], repo.dir);
    const reportDir = path.join(repo.dir, 'flowguard-report');
    const report = JSON.parse(readFileSync(path.join(reportDir, 'report.json'), 'utf8')) as Report;
    const summary = readFileSync(path.join(reportDir, 'summary.md'), 'utf8');
    const screenshots = readdirSync(reportDir).filter((name) => name.endsWith('.png'));
    return { ...result, report, summary, dir: screenshots.join(',') };
  } finally {
    repo.cleanup();
  }
}

test('a journey whose form keeps valid input passes on desktop and mobile', async () => {
  const result = await run({ 'keeps.yaml': recovery('keeps', 'desktop, mobile') });
  assert.equal(result.code, 0, result.output);
  assert.equal(result.report.outcome, 'passed');
  assert.deepEqual(result.report.summary, { runs: 2, passed: 2, failed: 0, errors: 0 });
  assert.deepEqual(
    result.report.results.map((r) => [r.viewport.name, r.viewport.width, r.viewport.mobile, r.status]),
    [
      ['desktop', 1280, false, 'passed'],
      ['mobile', 390, true, 'passed'],
    ],
  );
  assert.equal(result.dir, '', 'no screenshots when everything passes');
  assert.match(result.output, /PASS {2}Test journey {2}\[mobile 390x844\] {2}13 steps/);
});

test('the recovery assertion fails when a rejected submission clears valid input', async () => {
  const result = await run({ 'clears.yaml': recovery('clears') });
  assert.equal(result.code, 1, result.output);
  const failed = result.report.results[0]!;
  const failure = failed.failure!;
  assert.equal(result.report.outcome, 'failed');
  assert.equal(failure.kind, 'fields_lost');
  assert.equal(failure.step.action, 'expectFieldsKept');
  assert.equal(failure.step.line, 15, 'the line of the failing step in the journey file');
  assert.equal(failure.step.index, 10);
  assert.deepEqual(failure.fields, [
    { label: 'Full name', change: 'became_empty' },
    { label: 'Notes', change: 'became_empty' },
  ]);
  assert.match(failure.expected, /remembered at line 12/);
  assert.match(failure.observed, /2 of 4 remembered fields changed: "Full name" became empty; "Notes" became empty\. Still intact: "Plan", "Send me updates"\./);
  assert.equal(failure.pagePath, '/form');
  assert.equal(failure.screenshot, 'clears--desktop.png');
  assert.equal(result.dir, 'clears--desktop.png');
  assert.deepEqual(failed.steps.map((s) => s.status).slice(8), ['passed', 'failed', 'not_run', 'not_run', 'not_run']);

  assert.match(result.output, /FAIL {2}Test journey {2}\[desktop 1280x800\] {2}step 10 of 13/);
  assert.match(result.output, /journeys\/clears\.yaml:15 {2}expectFieldsKept/);
  assert.match(result.output, /Kind {6}product regression/);
  assert.match(result.output, /Result: {2}FAILED, product regression \(exit 1\)/);
  assert.match(result.summary, /### First broken step: `journeys\/clears\.yaml:15`/);
  assert.match(result.summary, /\| Affected fields \| "Full name" became empty; "Notes" became empty \|/);
});

test('values typed into fields never reach the log, the report or the summary', async () => {
  const result = await run({ 'clears.yaml': recovery('clears'), 'keeps.yaml': recovery('keeps') });
  assert.equal(result.code, 1);
  for (const [where, text] of Object.entries({ output: result.output, report: JSON.stringify(result.report), summary: result.summary })) {
    assert.equal(text.includes(SECRET), false, `the field value leaked into the ${where}`);
    assert.equal(text.includes('Vegetarian'), false, `a field value leaked into the ${where}`);
    assert.equal(text.includes('sam@example'), false, `a field value leaked into the ${where}`);
  }
});

test('a reset that lands shortly after the error message is still caught', async () => {
  const result = await run({ 'late.yaml': recovery('clears-late') });
  assert.equal(result.code, 1, result.output);
  assert.equal(result.report.results[0]!.failure!.kind, 'fields_lost');
  assert.deepEqual(result.report.results[0]!.failure!.fields!.map((f) => f.label), ['Full name', 'Notes']);
});

test('fields that are rebuilt empty are reported as lost, not as missing', async () => {
  const result = await run({ 'remounts.yaml': recovery('remounts') });
  assert.equal(result.code, 1, result.output);
  const failure = result.report.results[0]!.failure!;
  assert.equal(failure.kind, 'fields_lost');
  assert.deepEqual(failure.fields, [
    { label: 'Full name', change: 'became_empty' },
    { label: 'Notes', change: 'became_empty' },
    { label: 'Plan', change: 'became_empty' },
    { label: 'Send me updates', change: 'unticked' },
  ]);
});

// A classic form post: the server answers with a whole new page, slowly.
const posted = (drop: string, delay: number, defer = 0): string =>
  journey(`
- visit: /posted?drop=${drop}&delay=${delay}&defer=${defer}
- fill: { label: Full name, value: Sam Rivera }
- fill: { label: Contact email, value: sam@example }
- click: { role: button, name: Send }
- expectText: Enter a valid contact email
- rememberFields: [Full name]
- fill: { label: Contact email, value: sam.rivera@example }
- click: { role: button, name: Send }
- expectText: Enter a valid contact email
- expectFieldsKept
`);

test('server-rendered forms: a slow reload is waited for, so the old page cannot give a false pass', async () => {
  // The second rejection loses the name. The error text is already on screen from
  // the first rejection, and the answer takes longer than the settle window, so a
  // runner that looked at the page too early would see the old, intact form.
  const lost = await run({ 'posted.yaml': posted('second', 600) });
  assert.equal(lost.code, 1, lost.output);
  const failure = lost.report.results[0]!.failure!;
  assert.equal(failure.kind, 'fields_lost');
  assert.deepEqual(failure.fields, [{ label: 'Full name', change: 'became_empty' }]);
  assert.equal(failure.pagePath, '/posted');

  const kept = await run({ 'posted.yaml': posted('never', 600) });
  assert.equal(kept.code, 0, kept.output);
});

test('server-rendered forms: a submission that starts a moment after the click is still judged on the new page', async () => {
  // A script submits the form 80 ms after the click, and the server takes 500 ms.
  // The click is long over, and the error text from the first rejection is still
  // showing, when the browser starts to load the page that lost the name.
  const lost = await run({ 'posted.yaml': posted('second', 500, 80) });
  assert.equal(lost.code, 1, lost.output);
  assert.deepEqual(lost.report.results[0]!.failure!.fields, [{ label: 'Full name', change: 'became_empty' }]);

  const kept = await run({ 'posted.yaml': posted('never', 500, 80) });
  assert.equal(kept.code, 0, kept.output);
});

test('server-rendered forms: values that are not sent back are reported as lost', async () => {
  const result = await run({
    'posted.yaml': journey(`
- visit: /posted?drop=always
- fill: { label: Full name, value: Sam Rivera }
- fill: { label: Contact email, value: sam@example }
- rememberFields: [Full name, Contact email]
- click: { role: button, name: Send }
- expectText: Enter a valid contact email
- expectFieldsKept
`),
  });
  assert.equal(result.code, 1, result.output);
  const failure = result.report.results[0]!.failure!;
  assert.equal(failure.kind, 'fields_lost');
  assert.deepEqual(failure.fields, [{ label: 'Full name', change: 'became_empty' }]);
  assert.match(failure.observed, /Still intact: "Contact email"/);
});

test('checkboxes and dropdowns are compared too', async () => {
  const result = await run({ 'unticks.yaml': recovery('unticks') });
  assert.equal(result.code, 1, result.output);
  assert.deepEqual(result.report.results[0]!.failure!.fields, [
    { label: 'Plan', change: 'became_empty' },
    { label: 'Send me updates', change: 'unticked' },
  ]);
});

test('the same files give the same digest, and the digest is printed', async () => {
  const first = await run({ 'keeps.yaml': recovery('keeps') });
  const second = await run({ 'keeps.yaml': recovery('keeps').replace(/\n/g, '\r\n') });
  const changed = await run({ 'keeps.yaml': recovery('keeps').replace('Sign up', 'Sign up ') });
  assert.match(first.report.journeys.digest ?? '', /^[0-9a-f]{64}$/);
  assert.equal(second.report.journeys.digest, first.report.journeys.digest, 'line endings must not change the digest');
  assert.notEqual(changed.report.journeys.digest, first.report.journeys.digest);
  assert.match(first.output, new RegExp(`digest sha256:${first.report.journeys.digest!.slice(0, 12)}`));
});

test('assertions on values, focus, paths and disappearing text', async () => {
  const result = await run({
    'asserts.yaml': journey(`
- visit: /form?mode=keeps
- fill: { label: Full name, value: Ada }
- expectValue: { label: Full name, value: Ada }
- select: { label: Plan, option: Standard }
- expectValue: { label: Plan, value: std }
- check: Send me updates
- expectValue: { label: Send me updates, value: checked }
- uncheck: Send me updates
- expectValue: { label: Send me updates, value: unchecked }
- click: { role: button, name: Sign up }
- expectText: enter a valid CONTACT email
- expectFocused: Contact email
- fill: { label: Contact email, value: ada@example.test }
- press: Enter
- expectPath: /done
- expectNoText: Enter a valid contact email
- expectNoText: Hidden helper text
`),
  });
  assert.equal(result.code, 0, result.output);
});

const FAILING: [name: string, steps: string, kind: string, line: number, observed: RegExp][] = [
  ['a field that does not exist', '- visit: /form\n- fill: { label: Phone, value: "1" }', 'field_not_found', 6, /Labelled fields on the page: "Full name", "Notes", "Plan", "Send me updates", "Contact email"/],
  ['a control that does not exist', '- visit: /form\n- click: { role: button, name: Register }', 'control_not_found', 6, /Controls with that role on the page: "Sign up", "Locked action"/],
  ['a disabled control', '- visit: /form\n- click: { role: button, name: Locked action }', 'not_actionable', 6, /it is disabled/],
  ['two fields with the same label', '- visit: /twins\n- fill: { label: Reference, value: x }', 'ambiguous_target', 6, /2 elements match/],
  ['text that never appears', '- visit: /form\n- click: { role: button, name: Sign up }\n- expectText: Welcome aboard', 'text_not_visible', 7, /did not appear within/],
  ['text that is in the page but hidden', '- visit: /form\n- expectText: Hidden helper text', 'text_not_visible', 6, /hidden from view/],
  ['text that should be gone', '- visit: /form\n- expectNoText: Workshop sign-up', 'text_still_visible', 6, /still visible/],
  ['a wrong value', '- visit: /form\n- fill: { label: Full name, value: Ada }\n- expectValue: { label: Full name, value: Grace }', 'value_mismatch', 7, /holds a different value/],
  ['an empty value', '- visit: /form\n- expectValue: { label: Full name, value: Grace }', 'value_mismatch', 6, /The field is empty/],
  ['focus in the wrong place', '- visit: /form\n- fill: { label: Notes, value: x }\n- expectFocused: Full name', 'focus_mismatch', 7, /Focus is on the textarea "Notes"/],
  ['the wrong path', '- visit: /form\n- expectPath: /done', 'path_mismatch', 6, /The path is \/form/],
  ['an option that is not offered', '- visit: /form\n- select: { label: Plan, option: Enterprise }', 'option_not_found', 6, /Options offered: "Choose a plan", "Standard", "Professional"/],
  ['fill used on a dropdown', '- visit: /form\n- fill: { label: Plan, value: Standard }', 'unsupported_field', 6, /different kind of control/],
  ['a page that answers 404', '- visit: /nowhere', 'navigation_failed', 5, /HTTP 404/],
];

for (const [name, steps, kind, line, observed] of FAILING) {
  test(`diagnoses ${name}`, async () => {
    const result = await run({ 'case.yaml': journey(steps) });
    assert.equal(result.code, 1, result.output);
    const failure = result.report.results[0]!.failure!;
    assert.equal(failure.kind, kind, result.output);
    assert.equal(failure.step.line, line);
    assert.match(failure.observed, observed);
    assert.ok(failure.hint.length > 20);
  });
}

test('uncaught page errors are listed next to the failure', async () => {
  const result = await run({ 'broken.yaml': journey('- visit: /broken\n- expectText: This never shows') });
  assert.equal(result.code, 1);
  assert.deepEqual(result.report.results[0]!.failure!.pageErrors, ['boom from the page']);
  assert.match(result.output, /PageError boom from the page/);
});

test('--grep runs a subset and the rerun command names the failing journey', async () => {
  const files = {
    'a.yaml': recovery('keeps').replace('Test journey', 'Alpha keeps'),
    'b.yaml': recovery('clears').replace('Test journey', 'Beta "clears"'),
  };
  const all = await run(files);
  assert.equal(all.code, 1);
  assert.match(all.report.reproduce ?? '', /run --grep "Beta \\"clears\\""$/);
  const subset = await run(files, ['--grep', 'alpha']);
  assert.equal(subset.code, 0, subset.output);
  assert.equal(subset.report.summary.runs, 1);
});

test('a journey that takes too long is stopped by the journey time limit', async () => {
  const result = await run(
    { 'slow.yaml': journey('- visit: /form\n- expectText: Never one\n- expectText: Never two') },
    [],
    { timeouts: { stepMs: 800, journeyMs: 1000 } },
  );
  assert.equal(result.code, 1);
  assert.equal(result.report.results[0]!.failure!.kind, 'text_not_visible');
  assert.ok(result.report.results[0]!.durationMs < 4000);
});

test('screenshots can be turned off or masked', async () => {
  const off = await run({ 'clears.yaml': recovery('clears') }, [], { report: { screenshots: 'off' } });
  assert.equal(off.code, 1);
  assert.equal(off.dir, '');
  assert.equal(off.report.results[0]!.failure!.screenshot, undefined);
  const masked = await run({ 'clears.yaml': recovery('clears') }, [], { report: { maskFields: true } });
  assert.equal(masked.dir, 'clears--desktop.png');
});

test('a screenshot that cannot be written never hides the real failure', async () => {
  const repo = tempRepo();
  try {
    write(repo.dir, 'flowguard.config.json', JSON.stringify({ baseUrl: app.origin, timeouts: { stepMs: 1500 } }));
    write(repo.dir, 'journeys/clears.yaml', recovery('clears'));
    // A folder where the screenshot file should go makes the write fail.
    mkdirSync(path.join(repo.dir, 'flowguard-report', 'clears--desktop.png'), { recursive: true });
    const result = await runCli(['run', '--no-server'], repo.dir);
    assert.equal(result.code, 1, result.output);
    const report = JSON.parse(readFileSync(path.join(repo.dir, 'flowguard-report', 'report.json'), 'utf8')) as Report;
    const failure = report.results[0]!.failure!;
    assert.equal(failure.kind, 'fields_lost', 'the original failure is still the one reported');
    assert.equal(failure.screenshot, undefined);
    assert.ok((failure.screenshotError ?? '').length > 0);
    assert.match(result.output, /Evidence {2}no screenshot \(/);
    assert.match(result.output, /Result: {2}FAILED, product regression \(exit 1\)/);
  } finally {
    repo.cleanup();
  }
});

test('Chainguard annotations point at the journey file and line', async () => {
  const result = await run({ 'clears.yaml': recovery('clears') }, ['--annotations', 'chainguard']);
  assert.equal(result.code, 1);
  const annotation = result.output.split('\n').find((line) => line.startsWith('::error '));
  assert.ok(annotation, result.output);
  assert.match(annotation, /^::error file=.*journeys\/clears\.yaml,line=15,title=FlowGuard Valid input was lost while recovering from a mistake::Test journey \(desktop\)\. Expected: /);
  assert.equal(annotation.includes(SECRET), false);
  const lines = result.output.split('\n');
  assert.ok(lines.indexOf('::sandbox-summary::') > lines.indexOf(annotation));
  assert.equal(lines.at(-1), '::end-sandbox-summary::', 'the summary block is the last thing printed');
  const quiet = await run({ 'clears.yaml': recovery('clears') }, ['--annotations', 'off']);
  assert.doesNotMatch(quiet.output, /::error|::sandbox-summary::/);
});

test('FlowGuard starts the app from the config, waits for it and stops it afterwards', async () => {
  const repo = tempRepo('flow guard server ');
  try {
    const port = await freePort();
    const origin = `http://127.0.0.1:${port}`;
    write(repo.dir, 'flowguard.config.json', JSON.stringify({
      baseUrl: origin,
      server: { command: `node "${FIXTURE_SERVER}"`, readyPath: '/health', env: { PORT: String(port) } },
    }));
    write(repo.dir, 'journeys/keeps.yaml', recovery('keeps'));
    const result = await spawnCli(['run'], repo.dir);
    assert.equal(result.code, 0, result.output);
    assert.match(result.output, /Starting app: node /);
    assert.match(result.output, new RegExp(`App is ready at ${origin}`));
    assert.match(result.output, /Result: {2}PASSED \(exit 0\)/);
    await assert.rejects(fetch(`${origin}/health`), 'the app must be stopped after the run');
    assert.ok(existsSync(path.join(repo.dir, 'flowguard-report', 'report.json')));
  } finally {
    repo.cleanup();
  }
});

test('a server that is already running is refused unless --no-server is given', async () => {
  const repo = tempRepo();
  try {
    write(repo.dir, 'flowguard.config.json', JSON.stringify({ baseUrl: app.origin, server: { command: `node "${FIXTURE_SERVER}"`, readyPath: '/health' } }));
    write(repo.dir, 'journeys/keeps.yaml', journey('- visit: /form'));
    const result = await runCli(['run'], repo.dir);
    assert.equal(result.code, 2, result.output);
    assert.match(result.output, /already answering/);
  } finally {
    repo.cleanup();
  }
});

test('a browser that cannot start is an infrastructure failure with instructions', async () => {
  const repo = tempRepo();
  try {
    write(repo.dir, 'flowguard.config.json', JSON.stringify({ baseUrl: app.origin }));
    write(repo.dir, 'journeys/keeps.yaml', journey('- visit: /form'));
    const missing = await spawnCli(['run', '--no-server'], repo.dir, { FLOWGUARD_CHROMIUM_PATH: path.join(repo.dir, 'no-such-browser') });
    assert.equal(missing.code, 2, missing.output);
    assert.match(missing.output, /FLOWGUARD_CHROMIUM_PATH points at .* which does not exist/);

    const notABrowser = await spawnCli(['run', '--no-server', '--chromium', process.execPath], repo.dir);
    assert.equal(notABrowser.code, 2, notABrowser.output);
    assert.match(notABrowser.output, /Chromium could not be started/);
    assert.match(notABrowser.output, /infrastructure, not a product regression/);
  } finally {
    repo.cleanup();
  }
});
