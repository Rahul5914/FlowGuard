// The Builder: authoring, validation, and the export/import round trip through
// the real command line.

import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';

import { parseJourney } from '../flowguard/src/journey/index.ts';
import type { Browser, Page } from '../flowguard/src/run/browser.ts';
import { startApp } from '../flowguard/test/fixtures/app-server.mjs';
import { HORIZONTAL_OVERFLOW, ROOT, UNNAMED_CONTROLS, flowguard, openBrowser, servePreview, tempDir } from './helpers.ts';
import type { Served } from './helpers.ts';

const REPO_JOURNEY = path.join(ROOT, 'journeys', 'recover-from-invalid-teammate-email.yaml');

let builder: Served;
let taskpilot: Served;
let browser: Browser;

before(async () => {
  // Store each handle immediately so after() can stop it if the next
  // preview fails. Starting one at a time also avoids racing for a port.
  builder = await servePreview(path.join(ROOT, 'apps', 'builder'));
  taskpilot = await servePreview(path.join(ROOT, 'apps', 'taskpilot'));
  browser = await openBrowser();
});
after(async () => {
  await browser?.close();
  await builder?.stop();
  await taskpilot?.stop();
});

async function open(viewport = { width: 1440, height: 900 }): Promise<Page> {
  const context = await browser.newContext({ viewport, acceptDownloads: true });
  context.setDefaultTimeout(5_000);
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: builder.origin });
  const page = await context.newPage();
  await page.goto(`${builder.origin}/`);
  await page.getByTestId('validation-status').waitFor();
  return page;
}

const preview = (page: Page): Promise<string> =>
  page.getByTestId('yaml-preview').evaluate((element) =>
    Array.from(element.querySelectorAll('.code__text'), (line) => line.textContent ?? '').join('\n'),
  );

async function exportTo(page: Page, dir: string): Promise<{ file: string; name: string; text: string }> {
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /^Export / }).click()]);
  const name = download.suggestedFilename();
  const file = path.join(dir, name);
  mkdirSync(dir, { recursive: true });
  await download.saveAs(file);
  return { file, name, text: readFileSync(file, 'utf8') };
}

test('opens with an editable example that is valid', async () => {
  const page = await open();
  assert.equal(await page.getByTestId('validation-status').textContent(), 'Valid. Ready to export.');
  assert.equal(await page.getByLabel('Journey name', { exact: true }).inputValue(), 'Recover from an invalid teammate email');
  assert.equal(await page.locator('.step').count(), 16);
  assert.equal(await page.locator('.step--guard-start').count(), 1, 'the remembered span is marked');
  assert.equal(await page.locator('.step--guard-end').count(), 1);
  assert.equal(`${await preview(page)}\n`, readFileSync(REPO_JOURNEY, 'utf8'), 'the example is the journey this repository runs');
  await page.context().close();
});

test('round trip: the exported file runs in the real CLI and imports back unchanged', async () => {
  const work = tempDir();
  try {
    const page = await open();
    await page.getByLabel('Journey name', { exact: true }).fill('Exported from the Builder: recovery "round trip"');
    const exported = await exportTo(page, path.join(work.dir, 'journeys'));
    assert.equal(exported.name, 'exported-from-the-builder-recovery-round-trip.yaml');
    assert.equal(exported.text, `${await preview(page)}\n`, 'the file is exactly what the preview shows');

    // 1. The real command line accepts it without any edits ...
    const validated = await flowguard(['validate', exported.file], work.dir);
    assert.equal(validated.code, 0, validated.output);
    // 2. ... and runs it in a browser against the demo app.
    const ran = await flowguard(['run', '--base-url', taskpilot.origin, '--no-server'], work.dir);
    assert.equal(ran.code, 0, ran.output);
    assert.match(ran.output, /PASS {2}Exported from the Builder: recovery "round trip" {2}\[desktop 1280x800\] {2}16 steps/);
    assert.match(ran.output, /PASS {2}Exported from the Builder: recovery "round trip" {2}\[mobile 390x844\]/);

    // 3. Importing the file into an empty Builder gives the same file again.
    await page.getByRole('button', { name: 'Start empty' }).click();
    assert.equal(await page.locator('.step').count(), 0);
    await page.getByLabel('Import a journey file').setInputFiles(exported.file);
    await page.getByText(`Imported ${exported.name}. Comments in the file are not kept.`).waitFor();
    assert.equal(`${await preview(page)}\n`, exported.text);
    assert.equal(await page.getByTestId('validation-status').textContent(), 'Valid. Ready to export.');
    const again = await exportTo(page, path.join(work.dir, 'second'));
    assert.equal(again.text, exported.text);
    await page.context().close();
  } finally {
    work.cleanup();
  }
});

test('a journey written from scratch in the Builder runs in the CLI', async () => {
  const work = tempDir();
  try {
    const page = await open();
    await page.getByRole('button', { name: 'Start empty' }).click();
    await page.getByText('No steps yet').waitFor();
    assert.match((await page.getByTestId('validation-status').textContent()) ?? '', /problems to fix/);
    assert.equal(await page.getByRole('button', { name: /^Export / }).isDisabled(), true);

    await page.getByLabel('Journey name', { exact: true }).fill('Short name is rejected');
    await page.getByLabel('User goal', { exact: true }).fill('Create a project; a two-letter name is rejected and the description survives.');
    await page.getByLabel('Mobile', { exact: false }).check();
    await page.getByLabel('Desktop', { exact: false }).uncheck();

    await page.getByRole('button', { name: 'Add “Visit a page”' }).click();
    await page.locator('.step').nth(0).getByLabel('Path').fill('/projects/new');

    const add = async (title: string, fields: Record<string, string>): Promise<void> => {
      await page.getByLabel('Add a step', { exact: true }).selectOption({ label: title });
      await page.getByRole('button', { name: 'Add step', exact: true }).click();
      const card = page.locator('.step').last();
      for (const [label, value] of Object.entries(fields)) {
        const control = card.getByLabel(label, { exact: false });
        if ((await control.evaluate((element) => element.tagName)) === 'SELECT') await control.selectOption(value);
        else await control.fill(value);
      }
    };
    await add('Fill a field', { 'Field label': 'Project name', Value: 'Hi' });
    await add('Fill a field', { 'Field label': 'Description', Value: 'Keep: this "quoted" text, with a colon.' });
    await add('Remember field values', { 'Field labels': 'Description' });
    await add('Click a control', { Role: 'button', 'Accessible name': 'Create project' });
    await add('Expect visible text', { Text: 'Use at least 3 characters' });
    await add('Expect fields were kept', {});
    await add('Expect keyboard focus', { 'Field label': 'Project name' });

    assert.equal(await page.getByTestId('validation-status').textContent(), 'Valid. Ready to export.');
    const exported = await exportTo(page, path.join(work.dir, 'journeys'));
    const parsed = parseJourney(exported.text);
    assert.equal(parsed.ok, true);
    assert.deepEqual(parsed.journey!.viewports, ['mobile']);
    assert.deepEqual(parsed.journey!.steps.map((step) => step.action), [
      'visit', 'fill', 'fill', 'rememberFields', 'click', 'expectText', 'expectFieldsKept', 'expectFocused',
    ]);

    const ran = await flowguard(['run', '--base-url', taskpilot.origin, '--no-server'], work.dir);
    assert.equal(ran.code, 0, ran.output);
    assert.match(ran.output, /PASS {2}Short name is rejected {2}\[mobile 390x844\] {2}8 steps/);
    await page.context().close();
  } finally {
    work.cleanup();
  }
});

test('steps can be reordered, duplicated and removed with the keyboard, and focus follows', async () => {
  const page = await open();
  const actions = (): Promise<string[]> => page.locator('.step .step__action').evaluateAll((selects) => selects.map((select) => (select as HTMLSelectElement).value));
  const before = await actions();

  await page.getByRole('button', { name: 'Move step 2 down', exact: true }).focus();
  await page.keyboard.press('Enter');
  const moved = await actions();
  assert.deepEqual(moved.slice(0, 3), [before[0], before[2], before[1]]);
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Move step 3 down', 'focus stays on the moved step');
  assert.match((await page.getByTestId('announcer').textContent()) ?? '', /Step moved to position 3 of 16/);

  await page.getByRole('button', { name: 'Duplicate step 1', exact: true }).click();
  assert.equal((await actions()).length, 17);
  await page.getByRole('button', { name: 'Remove step 2', exact: true }).click();
  assert.equal((await actions()).length, 16);
  assert.equal(await page.getByRole('button', { name: 'Move step 1 up', exact: true }).isDisabled(), true);
  assert.equal(await page.getByRole('button', { name: 'Move step 16 down', exact: true }).isDisabled(), true);
  await page.context().close();
});

test('problems are shown on the field or step that causes them, with the YAML line', async () => {
  const page = await open();
  await page.getByLabel('Journey name', { exact: true }).fill('');
  await page.getByText('Give the journey a short name.').waitFor();
  assert.equal(await page.getByLabel('Journey name', { exact: true }).getAttribute('aria-invalid'), 'true');

  // Step 9 is the recovery assertion. Moving it above the message check breaks the rule.
  await page.getByRole('button', { name: 'Move step 9 up', exact: true }).click();
  assert.equal(await page.getByTestId('validation-status').textContent(), '2 problems to fix before exporting');
  const card = page.locator('.step--invalid');
  assert.equal(await card.count(), 1);
  assert.match((await card.textContent()) ?? '', /Line 18: "expectFieldsKept" must come directly after an expect step/);
  assert.equal(await page.locator('.code__line--flagged').count(), 2);
  assert.equal(await page.getByRole('button', { name: /^Export / }).isDisabled(), true);

  await page.getByRole('button', { name: 'Move step 8 down', exact: true }).click();
  await page.getByLabel('Journey name', { exact: true }).fill('Fixed again');
  assert.equal(await page.getByTestId('validation-status').textContent(), 'Valid. Ready to export.');
  await page.context().close();
});

test('private notes and replay links stay out of exports and storage unless asked for', async () => {
  const work = tempDir();
  try {
    const page = await open();
    await page.getByLabel('Replay reference', { exact: true }).fill('https://replays.example/session/abc123?t=83');
    await page.getByLabel('Private notes', { exact: true }).fill('Customer Acme saw this on Tuesday.');

    const text = await preview(page);
    assert.doesNotMatch(text, /replays\.example|Acme|private:/);
    const exported = await exportTo(page, work.dir);
    assert.doesNotMatch(exported.text, /replays\.example|Acme|private:/);
    await page.getByText('Private fields are left out of this file.').waitFor();

    const stored = await page.evaluate(() => JSON.stringify(window.localStorage));
    assert.doesNotMatch(stored, /replays\.example|Acme/, 'private fields must not be written to localStorage');

    await page.getByLabel('Include the private fields in the exported file').check();
    await page.getByText('This export includes the private fields.').waitFor();
    const withPrivate = await exportTo(page, path.join(work.dir, 'private'));
    assert.match(withPrivate.text, /private:\n {2}replay: https:\/\/replays\.example\/session\/abc123\?t=83\n {2}notes: Customer Acme saw this on Tuesday\./);

    // The runner accepts such a file, warns, and prints none of it.
    const validated = await flowguard(['validate', withPrivate.file], work.dir);
    assert.equal(validated.code, 0, validated.output);
    assert.match(validated.output, /WARN .*contains a "private" block/);
    assert.doesNotMatch(validated.output, /replays\.example|Acme/);

    // Importing a file with a private block restores the fields, and exporting is private again by default.
    await page.getByRole('button', { name: 'Start empty' }).click();
    await page.getByLabel('Import a journey file').setInputFiles(withPrivate.file);
    await page.getByText(/^Imported .* Comments in the file are not kept\.$/).waitFor();
    assert.equal(await page.getByLabel('Replay reference', { exact: true }).inputValue(), 'https://replays.example/session/abc123?t=83');
    assert.equal(await page.getByLabel('Include the private fields in the exported file').isChecked(), false);
    assert.doesNotMatch(await preview(page), /replays\.example/);
    await page.context().close();
  } finally {
    work.cleanup();
  }
});

test('a file that is not a valid journey is refused with line numbers, and the draft is kept', async () => {
  const work = tempDir();
  try {
    const bad = path.join(work.dir, 'bad.yaml');
    writeFileSync(bad, 'flowguard: 1\njourney: Bad\ngoal: Break the import.\nsteps:\n  - visit: /\n  - clik: { role: button, name: Save }\n');
    const page = await open();
    const before = await preview(page);
    await page.getByLabel('Import a journey file').setInputFiles(bad);
    const alert = page.getByRole('alert');
    await alert.waitFor();
    assert.match((await alert.textContent()) ?? '', /bad\.yaml was not imported\. Your current journey is unchanged\./);
    assert.match((await alert.textContent()) ?? '', /Line 6: Unknown step "clik"\..*Did you mean "click"\?/);
    assert.equal(await preview(page), before);
    await page.context().close();
  } finally {
    work.cleanup();
  }
});

test('the draft survives a reload, and "Load the example" brings the example back', async () => {
  const page = await open();
  await page.getByLabel('Journey name', { exact: true }).fill('My own journey');
  await page.reload();
  await page.getByTestId('validation-status').waitFor();
  assert.equal(await page.getByLabel('Journey name', { exact: true }).inputValue(), 'My own journey');
  await page.getByRole('button', { name: 'Load the example' }).click();
  assert.equal(await page.getByLabel('Journey name', { exact: true }).inputValue(), 'Recover from an invalid teammate email');
  await page.context().close();
});

test('copy puts the YAML on the clipboard', async () => {
  const page = await open();
  await page.getByRole('button', { name: 'Copy YAML' }).click();
  await page.getByRole('button', { name: 'Copied' }).waitFor();
  // Windows clipboard text uses CRLF. Keep the YAML and final newline exact
  // after converting platform line endings. File exports stay byte-tested.
  const text = await page.evaluate(() => navigator.clipboard.readText());
  assert.equal(text.replace(/\r\n/g, '\n'), `${await preview(page)}\n`);
  await page.context().close();
});

test('the report view shows a real failing run: first broken step, expected next to observed', async () => {
  const work = tempDir();
  const app = await startApp();
  try {
    // A real run of the real CLI against a small app that loses input.
    writeFileSync(path.join(work.dir, 'flowguard.config.json'), JSON.stringify({ baseUrl: app.origin }));
    mkdirSync(path.join(work.dir, 'journeys'));
    writeFileSync(
      path.join(work.dir, 'journeys', 'signup.yaml'),
      [
        'flowguard: 1',
        'journey: Sign up and recover',
        'goal: Sign up, fixing a mistyped email without retyping.',
        'steps:',
        '  - visit: /form?mode=clears',
        '  - fill: { label: Full name, value: Sam Rivera }',
        '  - fill: { label: Contact email, value: sam@example }',
        '  - rememberFields: [ Full name ]',
        '  - click: { role: button, name: Sign up }',
        '  - expectText: Enter a valid contact email',
        '  - expectFieldsKept',
        '',
      ].join('\n'),
    );
    const ran = await flowguard(['run', '--no-server'], work.dir);
    assert.equal(ran.code, 1, ran.output);
    const reportDir = path.join(work.dir, 'flowguard-report');

    const page = await open();
    await page.getByRole('button', { name: 'Read a report' }).click();
    await page.getByText('No report open').waitFor();
    await page.locator('#report-files').setInputFiles([path.join(reportDir, 'report.json'), path.join(reportDir, 'signup--desktop.png')]);

    assert.match((await page.getByTestId('report-outcome').textContent()) ?? '', /Failed: product regression.*1 run: 0 passed, 1 failed\. Exit code 1\./);
    const broken = page.getByRole('article');
    assert.match((await broken.textContent()) ?? '', /First broken step, journeys\/signup\.yaml:11/);
    await broken.getByRole('heading', { name: 'Valid input was lost while recovering from a mistake' }).waitFor();
    assert.match((await page.getByTestId('report-expected').textContent()) ?? '', /remembered at line 8 still holds what the user entered: "Full name"/);
    assert.match((await page.getByTestId('report-observed').textContent()) ?? '', /1 of 1 remembered field changed: "Full name" became empty/);
    assert.equal(await page.getByRole('list', { name: 'Affected fields' }).getByRole('listitem').count(), 1);
    assert.equal(await page.getByRole('img', { name: 'The page when step 7 failed' }).evaluate((img) => (img as HTMLImageElement).naturalWidth > 0), true);
    assert.doesNotMatch((await page.locator('main').textContent()) ?? '', /Sam Rivera|sam@example/, 'field values are not in the report');

    await page.getByRole('button', { name: 'Copy a brief for a coding agent' }).click();
    await page.getByRole('button', { name: 'Brief copied' }).waitFor();
    const brief = await page.evaluate(() => navigator.clipboard.readText());
    assert.match(brief, /Do not edit the journey file/);
    assert.match(brief, /Failing step: journeys\/signup\.yaml:11/);
    assert.match(brief, /7\. expect remembered fields were kept {2}<-- failed here/);

    // Something that is not a FlowGuard report is refused with a reason.
    const other = path.join(work.dir, 'package.json');
    writeFileSync(other, '{"name":"not-a-report"}');
    await page.locator('#report-files').setInputFiles(other);
    assert.match((await page.getByRole('alert').textContent()) ?? '', /This JSON file was not written by FlowGuard/);
    await page.context().close();
  } finally {
    await app.close();
    work.cleanup();
  }
});

for (const [name, viewport] of [
  ['a 390 px phone', { width: 390, height: 844 }],
  ['a desktop window', { width: 1440, height: 900 }],
] as const) {
  test(`both views fit ${name} and every control has a name`, async () => {
    const page = await open(viewport);
    assert.ok(Number(await page.evaluate(HORIZONTAL_OVERFLOW)) <= 0, 'the authoring view scrolls sideways');
    assert.deepEqual(await page.evaluate(UNNAMED_CONTROLS), []);
    await page.getByLabel('Journey name', { exact: true }).fill('');
    await page.getByRole('button', { name: 'Add recovery check' }).click();
    assert.equal(await page.locator('.step').count(), 20);
    assert.ok(Number(await page.evaluate(HORIZONTAL_OVERFLOW)) <= 0, 'the authoring view with problems scrolls sideways');
    assert.deepEqual(await page.evaluate(UNNAMED_CONTROLS), []);
    await page.getByRole('button', { name: 'Read a report' }).click();
    assert.ok(Number(await page.evaluate(HORIZONTAL_OVERFLOW)) <= 0, 'the report view scrolls sideways');
    assert.deepEqual(await page.evaluate(UNNAMED_CONTROLS), []);
    await page.context().close();
  });
}

test('the Builder makes no request to any other origin', async () => {
  const page = await open();
  const foreign: string[] = [];
  page.on('request', (request) => {
    const url = request.url();
    if (/^https?:/.test(url) && !url.startsWith(builder.origin)) foreign.push(url);
  });
  await page.reload();
  await page.getByTestId('validation-status').waitFor();
  await page.getByRole('button', { name: 'Read a report' }).click();
  assert.deepEqual(foreign, []);
  await page.context().close();
});

test('unticking every viewport is a problem, not a silent default', async () => {
  const page = await open();
  await page.getByLabel('Desktop', { exact: false }).uncheck();
  await page.getByLabel('Mobile', { exact: false }).uncheck();
  await page.getByText('Choose at least one viewport to run on.').first().waitFor();
  assert.equal(await page.getByRole('button', { name: /^Export / }).isDisabled(), true);
  await page.getByLabel('Custom size', { exact: true }).fill('1440x900');
  assert.equal(await page.getByTestId('validation-status').textContent(), 'Valid. Ready to export.');
  assert.match(await preview(page), /viewports: \[ 1440x900 \]/);
  await page.getByLabel('Custom size', { exact: true }).fill('99x99');
  assert.match((await page.getByTestId('validation-status').textContent()) ?? '', /1 problem/);
  await page.context().close();
});
