// TaskPilot, the demo app. This file also contains the kind of ordinary
// happy-path test a team would already have. That test passes on the fixed app
// and, by design, also on the version with the planted regression: it never
// makes a mistake, so it cannot see what happens after one.

import assert from 'node:assert/strict';
import path from 'node:path';
import { after, before, test } from 'node:test';

import type { Browser, Page } from '../flowguard/src/run/browser.ts';
import { firstInvalidField, isPastDate, isRealDate, validateProject } from '../apps/taskpilot/src/lib/validation.ts';
import { HORIZONTAL_OVERFLOW, ROOT, UNNAMED_CONTROLS, openBrowser, servePreview } from './helpers.ts';
import type { Served } from './helpers.ts';

// The verification script points this at a build with the planted regression to
// show that the ordinary happy-path test cannot see it.
const external = process.env.TASKPILOT_ORIGIN;
let served: Served | undefined;
let origin = external ?? '';
let browser: Browser;

before(async () => {
  if (!external) {
    served = await servePreview(path.join(ROOT, 'apps', 'taskpilot'));
    origin = served.origin;
  }
  browser = await openBrowser();
});
after(async () => {
  await browser?.close();
  await served?.stop();
});

async function freshPage(viewport = { width: 1280, height: 800 }): Promise<Page> {
  const context = await browser.newContext({ viewport });
  context.setDefaultTimeout(5_000);
  return context.newPage();
}

async function fillValidProject(page: Page): Promise<void> {
  await page.getByLabel('Project name', { exact: true }).fill('Website Redesign');
  await page.getByLabel('Description', { exact: true }).fill('Refresh the marketing site before the spring launch.');
  await page.getByLabel('Due date', { exact: true }).fill('2027-03-15');
  await page.getByLabel('Teammate email', { exact: true }).fill('priya.shah@example.test');
}

test('ordinary happy-path test: a valid project is saved with a pending teammate', { concurrency: false }, async () => {
  const page = await freshPage();
  await page.goto(`${origin}/projects/new`);
  await fillValidProject(page);
  await page.getByRole('button', { name: 'Create project' }).click();
  await page.getByRole('heading', { name: 'Project saved' }).waitFor();
  assert.match(page.url(), /\/projects\/p-[0-9a-z]+$/);
  await page.getByText('Website Redesign').first().waitFor();
  await page.getByText('priya.shah@example.test').first().waitFor();
  await page.getByText('Invite pending').waitFor();
  await page.getByText('15 March 2027').waitFor();

  // It is really stored: the list shows it after a reload.
  await page.goto(`${origin}/`);
  await page.getByRole('link', { name: /Website Redesign/ }).waitFor();
  await page.context().close();
});

// Everything below describes the fixed app. It is skipped when the file is
// pointed at another build.
const fixedOnly = { skip: external ? 'only the happy-path test runs against an external build' : false };

for (const width of [390, 1280]) {
  test('inline date confirmation survives email rejection at ' + width, fixedOnly, async () => {
    const page = await freshPage({ width, height: 844 });
    try {
      await page.goto(`${origin}/projects/new`);
      await fillValidProject(page);
      const date = page.getByLabel('Due date', { exact: true });
      const note = page.locator('form [role="status"][id$="-written"]');
      assert.equal(await note.count(), 1);
      assert.equal(await note.isVisible(), true);
      assert.equal(await note.textContent(), '15 March 2027');
      // Firedrill found that the summary sat below the submit button on a
      // phone. Text anywhere in the DOM is insufficient for this regression.
      const inputBox = await date.boundingBox();
      const noteBox = await note.boundingBox();
      const submitBox = await page.getByRole('button', { name: 'Create project' }).boundingBox();
      assert.ok(inputBox && noteBox && submitBox);
      const gap = noteBox.y - (inputBox.y + inputBox.height);
      assert.ok(gap >= -1 && gap <= 32, 'Keep the readable date directly below the date control');
      assert.ok(noteBox.y + noteBox.height <= submitBox.y, 'Show the date before the submit button');
      assert.ok(noteBox.x >= 0 && noteBox.x + noteBox.width <= width + 1, 'Keep the date on screen horizontally');
      assert.ok((await date.getAttribute('aria-describedby'))?.split(' ').includes((await note.getAttribute('id'))!));
      await date.fill('2027-04-03');
      await page.getByLabel('Teammate email', { exact: true }).fill('priya.shah@example');
      await page.getByRole('button', { name: 'Create project' }).click();
      await page.getByRole('alert').waitFor();
      assert.equal(await note.textContent(), '3 April 2027');
      await date.fill('');
      assert.equal(await note.textContent(), '');
    } finally {
      await page.context().close();
    }
  });
}

test('a rejected submission explains itself, keeps every field and moves focus', fixedOnly, async () => {
  const page = await freshPage();
  await page.goto(`${origin}/projects/new`);
  await fillValidProject(page);
  await page.getByLabel('Teammate email', { exact: true }).fill('priya.shah@example');
  await page.getByRole('button', { name: 'Create project' }).click();

  const alert = page.getByRole('alert');
  await alert.waitFor();
  assert.match((await alert.textContent()) ?? '', /Fix 1 field to create the project/);
  await page.getByText('Enter a valid email address, like name@example.com.').first().waitFor();

  assert.equal(await page.getByLabel('Project name', { exact: true }).inputValue(), 'Website Redesign');
  assert.equal(await page.getByLabel('Description', { exact: true }).inputValue(), 'Refresh the marketing site before the spring launch.');
  assert.equal(await page.getByLabel('Due date', { exact: true }).inputValue(), '2027-03-15');

  const email = page.getByLabel('Teammate email', { exact: true });
  assert.equal(await email.evaluate((element) => element === document.activeElement), true, 'focus moves to the invalid field');
  assert.equal(await email.getAttribute('aria-invalid'), 'true');
  const describedBy = (await email.getAttribute('aria-describedby')) ?? '';
  assert.ok(describedBy.split(' ').length >= 2, 'the field points at its hint and its error');

  // Correcting the field clears its message without another submit.
  await email.fill('priya.shah@example.test');
  assert.equal(await page.getByRole('alert').count(), 0);
  await page.getByRole('button', { name: 'Create project' }).click();
  await page.getByRole('heading', { name: 'Project saved' }).waitFor();
  await page.context().close();
});

test('every required field is validated, in order', fixedOnly, async () => {
  const page = await freshPage();
  await page.goto(`${origin}/projects/new`);
  await page.getByRole('button', { name: 'Create project' }).click();
  const items = await page.getByRole('alert').getByRole('listitem').allTextContents();
  assert.deepEqual(items, [
    'Project name: Enter a project name.',
    'Description: Add a short description so your teammate knows what this is.',
    'Due date: Choose a due date.',
    "Teammate email: Enter your teammate's email address.",
  ]);
  assert.equal(await page.getByLabel('Project name', { exact: true }).evaluate((element) => element === document.activeElement), true);
  // The links in the summary lead to the fields.
  await page.getByRole('link', { name: /Due date: Choose a due date/ }).click();
  assert.equal(await page.getByLabel('Due date', { exact: true }).evaluate((element) => element === document.activeElement), true);
  await page.context().close();
});

test('the form works with the keyboard alone', fixedOnly, async () => {
  const page = await freshPage();
  await page.goto(`${origin}/projects/new`);
  await page.getByLabel('Project name', { exact: true }).focus();
  await page.keyboard.type('Quarterly Planning');
  await page.keyboard.press('Tab');
  await page.keyboard.type('Agree on the three goals for next quarter.');
  await page.keyboard.press('Tab');
  await page.getByLabel('Due date', { exact: true }).fill('2027-06-30');
  await page.getByLabel('Teammate email', { exact: true }).focus();
  await page.keyboard.type('jordan.lee@example.test');
  await page.keyboard.press('Enter');
  await page.getByRole('heading', { name: 'Project saved' }).waitFor();
  assert.equal(await page.getByRole('heading', { name: 'Project saved' }).evaluate((element) => element === document.activeElement), true);
  await page.context().close();
});

test('a draft survives a reload and is cleared once the project is saved', fixedOnly, async () => {
  const page = await freshPage();
  await page.goto(`${origin}/projects/new`);
  await page.getByLabel('Project name', { exact: true }).fill('Half-typed idea');
  await page.getByLabel('Description', { exact: true }).fill('Still thinking about this one.');
  await page.reload();
  assert.equal(await page.getByLabel('Project name', { exact: true }).inputValue(), 'Half-typed idea');
  assert.equal(await page.getByLabel('Description', { exact: true }).inputValue(), 'Still thinking about this one.');

  await page.getByLabel('Due date', { exact: true }).fill('2027-09-01');
  await page.getByLabel('Teammate email', { exact: true }).fill('sam.ortiz@example.test');
  await page.getByRole('button', { name: 'Create project' }).click();
  await page.getByRole('heading', { name: 'Project saved' }).waitFor();
  await page.getByRole('link', { name: 'Create another project' }).click();
  assert.equal(await page.getByLabel('Project name', { exact: true }).inputValue(), '');
  await page.context().close();
});

test('demo data can be reset, with a confirmation step', fixedOnly, async () => {
  const page = await freshPage();
  await page.goto(`${origin}/projects/new`);
  await fillValidProject(page);
  await page.getByRole('button', { name: 'Create project' }).click();
  await page.getByRole('heading', { name: 'Project saved' }).waitFor();

  await page.getByRole('button', { name: 'Reset demo data' }).click();
  await page.getByRole('button', { name: 'Keep my data' }).click();
  await page.goto(`${origin}/`);
  await page.getByRole('link', { name: /Website Redesign/ }).waitFor();

  await page.getByRole('button', { name: 'Reset demo data' }).click();
  await page.getByRole('button', { name: 'Yes, reset' }).click();
  await page.getByText('No projects yet').waitFor();
  await page.getByText('Demo data was reset.').waitFor();
  assert.equal(await page.evaluate(() => window.localStorage.length), 0);
  await page.context().close();
});

test('unknown projects and unknown pages say so', fixedOnly, async () => {
  const page = await freshPage();
  await page.goto(`${origin}/projects/p-missing`);
  await page.getByRole('heading', { name: 'Project not found' }).waitFor();
  await page.goto(`${origin}/somewhere/else`);
  await page.getByRole('heading', { name: 'Page not found' }).waitFor();
  await page.context().close();
});

for (const [name, viewport] of [
  ['a 390 px phone', { width: 390, height: 844 }],
  ['a desktop window', { width: 1280, height: 800 }],
] as const) {
  test(`every page fits ${name} and every control has a name`, fixedOnly, async () => {
    const page = await freshPage(viewport);
    for (const route of ['/', '/projects/new']) {
      await page.goto(`${origin}${route}`);
      assert.ok(Number(await page.evaluate(HORIZONTAL_OVERFLOW)) <= 0, `${route} scrolls sideways`);
      assert.deepEqual(await page.evaluate(UNNAMED_CONTROLS), [], `${route} has unnamed controls`);
    }
    await page.goto(`${origin}/projects/new`);
    await page.getByRole('button', { name: 'Create project' }).click();
    await page.getByRole('alert').waitFor();
    assert.ok(Number(await page.evaluate(HORIZONTAL_OVERFLOW)) <= 0, 'the form with errors scrolls sideways');
    await fillValidProject(page);
    await page.getByRole('button', { name: 'Create project' }).click();
    await page.getByRole('heading', { name: 'Project saved' }).waitFor();
    assert.ok(Number(await page.evaluate(HORIZONTAL_OVERFLOW)) <= 0, 'the saved page scrolls sideways');
    assert.deepEqual(await page.evaluate(UNNAMED_CONTROLS), []);
    await page.context().close();
  });
}

test('the app makes no request to any other origin', fixedOnly, async () => {
  const page = await freshPage();
  const foreign: string[] = [];
  page.on('request', (request) => {
    const url = request.url();
    if (/^https?:/.test(url) && !url.startsWith(origin)) foreign.push(url);
  });
  await page.goto(`${origin}/projects/new`);
  await fillValidProject(page);
  await page.getByRole('button', { name: 'Create project' }).click();
  await page.getByRole('heading', { name: 'Project saved' }).waitFor();
  assert.deepEqual(foreign, []);
  await page.context().close();
});

// ---------------------------------------------------------------------------
// Validation rules (no browser)
// ---------------------------------------------------------------------------

test('validation: accepts a complete project and trims it', () => {
  const result = validateProject({ name: '  Website Redesign ', description: ' Refresh it. ', dueDate: '2027-03-15', teammateEmail: ' priya.shah@example.test ' });
  assert.equal(result.ok, true);
  assert.deepEqual(result.ok && result.project, {
    name: 'Website Redesign',
    description: 'Refresh it.',
    dueDate: '2027-03-15',
    teammateEmail: 'priya.shah@example.test',
  });
});

test('validation: email addresses', () => {
  const check = (teammateEmail: string) => validateProject({ name: 'Abc', description: 'd', dueDate: '2027-01-01', teammateEmail }).errors.teammateEmail;
  for (const good of ['a@b.co', 'priya.shah@example.test', 'first+tag@sub.example.org']) assert.equal(check(good), undefined, good);
  for (const bad of ['priya.shah@example', 'priya.shah', '@example.test', 'a b@example.test', 'a@b.c']) {
    assert.equal(check(bad), 'Enter a valid email address, like name@example.com.', bad);
  }
  assert.equal(check('   '), "Enter your teammate's email address.");
});

test('validation: names, descriptions and dates', () => {
  const base = { name: 'Abc', description: 'd', dueDate: '2027-01-01', teammateEmail: 'a@b.co' };
  assert.match(validateProject({ ...base, name: 'ab' }).errors.name ?? '', /at least 3/);
  assert.match(validateProject({ ...base, name: 'x'.repeat(61) }).errors.name ?? '', /60 characters or fewer/);
  assert.match(validateProject({ ...base, description: 'x'.repeat(281) }).errors.description ?? '', /280 characters or fewer/);
  assert.match(validateProject({ ...base, dueDate: '2027-02-30' }).errors.dueDate ?? '', /real calendar date/);
  assert.equal(isRealDate('2028-02-29'), true);
  assert.equal(isRealDate('2027-02-29'), false);
  assert.equal(isRealDate('15/03/2027'), false);
  assert.equal(isPastDate('2020-01-01', new Date(2027, 0, 15)), true);
  assert.equal(isPastDate('2027-01-15', new Date(2027, 0, 15)), false);
  assert.equal(firstInvalidField({ dueDate: 'x', teammateEmail: 'y' }), 'dueDate');
});
