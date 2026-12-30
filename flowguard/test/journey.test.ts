import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { ACTIONS, STEP_DEFS, journeyFileName, journeyJsonSchema, parseJourney, pathProblem, serializeJourney } from '../src/journey/index.ts';
import type { Journey } from '../src/journey/index.ts';
import { HEADER, PACKAGE_DIR, journey } from './helpers.ts';

const RECOVERY = `# a comment on line 1
flowguard: 1
journey: Recover from an invalid email
goal: Sign up without retyping valid input.
viewports: [desktop, mobile, 1440x900]
finding:
  observed: Name was cleared.
  expected: Name is kept.
steps:
  - visit: /signup
  - fill: { label: Full name, value: Sam Rivera }
  - fill: { label: Seats, value: 42 }
  - fill: { label: Starts, value: 2027-03-15 }
  - rememberFields: [Full name, Seats]
  - click: { role: button, name: Create account }
  - expectText: Enter a valid email address
  - expectFieldsKept
  - press: Enter
`;

test('parses a journey and keeps the real line of every step', () => {
  const result = parseJourney(RECOVERY);
  assert.equal(result.ok, true, JSON.stringify(result.issues));
  const j = result.journey!;
  assert.equal(j.name, 'Recover from an invalid email');
  assert.deepEqual(j.viewports, ['desktop', 'mobile', '1440x900']);
  assert.deepEqual(j.finding, { observed: 'Name was cleared.', expected: 'Name is kept.' });
  assert.deepEqual(
    j.steps.map((step) => [step.action, step.line]),
    [
      ['visit', 10],
      ['fill', 11],
      ['fill', 12],
      ['fill', 13],
      ['rememberFields', 14],
      ['click', 15],
      ['expectText', 16],
      ['expectFieldsKept', 17],
      ['press', 18],
    ],
  );
});

test('numbers and dates written without quotes are read as the text that was written', () => {
  const j = parseJourney(RECOVERY).journey!;
  assert.deepEqual(j.steps[2], { action: 'fill', line: 12, label: 'Seats', value: '42' });
  assert.deepEqual(j.steps[3], { action: 'fill', line: 13, label: 'Starts', value: '2027-03-15' });
});

test('defaults to the desktop viewport', () => {
  assert.deepEqual(parseJourney(journey('- visit: /')).journey!.viewports, ['desktop']);
});

const INVALID: [name: string, text: string, line: number, pattern: RegExp][] = [
  ['broken YAML', `${HEADER}steps:\n  - visit: /\n - expectText: x\n`, 6, /Invalid YAML/],
  ['a tab used for indentation', `${HEADER}steps:\n  - visit: /\n\t- expectText: x\n`, 6, /Tabs are not allowed/],
  ['an unquoted colon in text', journey('- visit: /\n- expectText: Error: try again'), 6, /Invalid YAML/],
  ['a missing space after the colon', journey('- visit:/'), 5, /Unknown step "visit:\/"/],
  ['unknown step', journey('- visit: /\n- clik: { role: button, name: Save }'), 6, /Unknown step "clik"/],
  ['unknown step, bare word', journey('- visit: /\n- submitForm'), 6, /Unknown step "submitForm"/],
  ['unknown argument', journey('- visit: /\n- fill: { labl: Name, value: x }'), 6, /no argument "labl"/],
  ['missing argument', journey('- visit: /\n- fill: { label: Name }'), 6, /missing "value"/],
  ['empty required text', journey('- visit: /\n- expectText: ""'), 6, /must not be empty/],
  ['bad role', journey('- visit: /\n- click: { role: buton, name: Save }'), 6, /cannot be "buton"/],
  ['bad key', journey('- visit: /\n- press: Enterr'), 6, /cannot be "Enterr"/],
  ['absolute URL in visit', journey('- visit: https://example.com/'), 5, /must start with "\/"/],
  ['protocol-relative URL in visit', journey('- visit: //example.com/x'), 5, /another origin/],
  ['two actions in one step', `${HEADER}steps:\n  - visit: /\n  - fill: { label: A, value: b }\n    click: { role: button, name: C }\n`, 6, /exactly one action/],
  ['first step is not visit', journey('- fill: { label: A, value: b }'), 5, /first step must be "visit"/],
  ['nothing remembered', journey('- visit: /\n- expectText: Hello\n- expectFieldsKept'), 7, /nothing to compare/],
  ['unknown snapshot name', journey('- visit: /\n- rememberFields: [A]\n- expectText: Hello\n- expectFieldsKept: billing'), 8, /snapshot "billing"/],
  [
    'recovery assertion not after an expect step',
    journey('- visit: /\n- rememberFields: [A]\n- click: { role: button, name: Save }\n- expectFieldsKept'),
    8,
    /directly after an expect step/,
  ],
  ['empty field list', journey('- visit: /\n- rememberFields: []'), 6, /non-empty list/],
  ['duplicate field', journey('- visit: /\n- rememberFields: [A, A]'), 6, /lists "A" twice/],
  ['unknown viewport', journey('- visit: /', 'viewports: [phone]\n'), 4, /Unknown viewport "phone"/],
  ['viewport out of range', journey('- visit: /', 'viewports: [200x200]\n'), 4, /out of range/],
  ['duplicate viewport', journey('- visit: /', 'viewports: [mobile, mobile]\n'), 4, /listed twice/],
  ['unknown top-level key', journey('- visit: /', 'retries: 3\n'), 4, /Unknown key "retries"/],
  ['wrong format version', 'flowguard: 2\njourney: A\ngoal: B\nsteps:\n  - visit: /\n', 1, /Unsupported journey format/],
  ['missing name', 'flowguard: 1\ngoal: B\nsteps:\n  - visit: /\n', 1, /Missing "journey"/],
  ['empty steps', `${HEADER}steps: []\n`, 4, /non-empty list/],
  ['anchor', journey('- visit: /\n- fill: &f { label: A, value: b }'), 6, /anchors/],
  ['alias', journey('- visit: &p /\n- visit: *p'), 5, /anchors|aliases/],
  ['tag', journey('- visit: !!str /'), 5, /tags/],
  ['duplicate key', `${HEADER}goal: again\nsteps:\n  - visit: /\n`, 4, /Invalid YAML/],
  ['several documents', `${journey('- visit: /')}---\n${journey('- visit: /')}`, 6, /Invalid YAML/],
];

for (const [name, text, line, pattern] of INVALID) {
  test(`rejects ${name} with the line and the reason`, () => {
    const result = parseJourney(text);
    assert.equal(result.ok, false);
    assert.equal(result.journey, undefined);
    const match = result.issues.find((issue) => pattern.test(issue.message));
    assert.ok(match, `no issue matches ${pattern}: ${JSON.stringify(result.issues)}`);
    assert.equal(match.line, line, `${match.message} (reported at line ${match.line})`);
  });
}

test('suggests the closest step and argument names', () => {
  const step = parseJourney(journey('- visit: /\n- clik: { role: button, name: Save }')).issues[0]!;
  assert.match(step.hint ?? '', /Did you mean "click"\?/);
  const arg = parseJourney(journey('- visit: /\n- fill: { labl: A, value: b }')).issues.find((i) => /labl/.test(i.message))!;
  assert.match(arg.hint ?? '', /Did you mean "label"\?/);
});

test('explains the YAML mistakes people make most often', () => {
  const unclosed = parseJourney(journey('- visit: /\n- rememberFields: [A, B\n- expectText: x')).issues[0]!;
  assert.match(unclosed.hint ?? '', /usually on the line before/);
  const colon = parseJourney(journey('- visit: /\n- expectText: Error: try again')).issues[0]!;
  assert.match(colon.hint ?? '', /must be in quotes/);
  const space = parseJourney(journey('- visit:/')).issues[0]!;
  assert.match(space.hint ?? '', /Put a space after the colon: "visit: \/"/);
});

test('reports every problem in a file, in line order', () => {
  const result = parseJourney(journey('- visit: /\n- clik: 1\n- fill: { label: A }\n- press: Nope'));
  assert.deepEqual(result.issues.map((issue) => issue.line), [6, 7, 8]);
});

test('rejects files that are too large before parsing them', () => {
  const result = parseJourney(`${HEADER}steps:\n  - visit: /\n# ${'x'.repeat(300 * 1024)}\n`);
  assert.equal(result.ok, false);
  assert.match(result.issues[0]!.message, /larger than 256 KiB/);
});

test('warns about a private block and about fields that are never checked', () => {
  const result = parseJourney(journey('- visit: /\n- rememberFields: [A]', 'private:\n  replay: https://replays.example/abc\n  notes: internal\n'));
  assert.equal(result.ok, true);
  assert.deepEqual(result.journey!.private, { replay: 'https://replays.example/abc', notes: 'internal' });
  assert.equal(result.warnings.length, 2);
  assert.match(result.warnings[0]!.message, /"private" block/);
  assert.match(result.warnings[1]!.message, /never checked/);
});

test('a visit path can never leave the test origin', () => {
  assert.equal(pathProblem('/projects/new?tab=1#top'), undefined);
  for (const bad of ['projects', 'https://example.com', '//example.com', '/\\example.com', '/a b', 'javascript:alert(1)']) {
    assert.ok(pathProblem(bad), `expected a problem for ${bad}`);
  }
});

// ---------------------------------------------------------------------------
// Serializer
// ---------------------------------------------------------------------------

const TRICKY: Journey = {
  name: 'Checkout: "express" lane #2',
  goal: 'Pay for an order.\nKeep the address when the card is declined.',
  viewports: ['mobile', 'desktop'],
  finding: { observed: 'Address: gone, 100% of the time', expected: "It's still there" },
  private: { replay: 'https://replays.example/s/abc?t=83', notes: 'seen by QA' },
  steps: [
    { action: 'visit', path: '/checkout?step=2' },
    { action: 'fill', label: 'Street & number', value: ' 12 Rue de l’Église ' },
    { action: 'fill', label: 'Note', value: '' },
    { action: 'fill', label: 'Code', value: '0042' },
    { action: 'fill', label: 'Flag', value: 'true' },
    { action: 'fill', label: 'Braces', value: '{ a: [1, 2] } # not a comment' },
    { action: 'select', label: 'Country', option: 'Côte d’Ivoire' },
    { action: 'check', label: 'Save this address' },
    { action: 'rememberFields', fields: ['Street & number', 'Country', 'Save this address'], as: 'address' },
    { action: 'click', role: 'button', name: 'Pay now' },
    { action: 'expectText', text: 'Your card was declined: try another card' },
    { action: 'expectFieldsKept', as: 'address' },
    { action: 'press', key: 'Shift+Tab', label: 'Card number' },
    { action: 'press', key: 'Enter' },
    { action: 'expectValue', label: 'Note', value: '' },
    { action: 'expectFocused', label: 'Card number' },
    { action: 'expectPath', path: '/checkout' },
    { action: 'expectNoText', text: 'null' },
    { action: 'uncheck', label: 'Save this address' },
  ],
};

function withoutLines(journey: Journey): Journey {
  return { ...journey, steps: journey.steps.map((step) => ({ ...step, line: undefined }) as never) };
}

test('serialize then parse returns the same journey, including awkward characters', () => {
  const text = serializeJourney(TRICKY, { includePrivate: true });
  const parsed = parseJourney(text);
  assert.equal(parsed.ok, true, JSON.stringify(parsed.issues));
  assert.deepEqual(JSON.parse(JSON.stringify(withoutLines(parsed.journey!))), JSON.parse(JSON.stringify(TRICKY)));
});

test('serializing is idempotent: text -> journey -> text gives the same text', () => {
  const first = serializeJourney(TRICKY, { includePrivate: true });
  const second = serializeJourney(parseJourney(first).journey!, { includePrivate: true });
  assert.equal(second, first);
});

test('private notes and replay links are left out of exports unless asked for', () => {
  const text = serializeJourney(TRICKY);
  assert.doesNotMatch(text, /replays\.example|seen by QA|private:/);
  assert.equal(parseJourney(text).journey!.private, undefined);
  assert.match(serializeJourney(TRICKY, { includePrivate: true }), /private:\n {2}replay: https:\/\/replays\.example/);
});

test('exports are readable: one step per line, short forms where possible', () => {
  const text = serializeJourney({
    name: 'Readable',
    goal: 'Stay readable.',
    viewports: ['desktop'],
    steps: [
      { action: 'visit', path: '/' },
      { action: 'fill', label: 'Email', value: 'a@b.test' },
      { action: 'rememberFields', fields: ['Email'] },
      { action: 'expectText', text: 'Hello' },
      { action: 'expectFieldsKept' },
    ],
  });
  assert.deepEqual(text.trim().split('\n').slice(-5), [
    '  - visit: /',
    '  - fill: { label: Email, value: a@b.test }',
    '  - rememberFields: [ Email ]',
    '  - expectText: Hello',
    '  - expectFieldsKept',
  ]);
});

test('file names are safe on every platform', () => {
  assert.equal(journeyFileName('Recover from an invalid e-mail!'), 'recover-from-an-invalid-e-mail.yaml');
  assert.equal(journeyFileName('../../etc/passwd'), 'etc-passwd.yaml');
  assert.equal(journeyFileName('   '), 'journey.yaml');
});

// ---------------------------------------------------------------------------
// Schema and step table
// ---------------------------------------------------------------------------

test('the published JSON Schema is generated from the step table and is up to date', () => {
  const onDisk = readFileSync(path.join(PACKAGE_DIR, 'schema', 'journey.schema.json'), 'utf8');
  assert.equal(onDisk, `${JSON.stringify(journeyJsonSchema(), null, 2)}\n`, 'run "npm run schema" in the flowguard folder');
});

test('every step is documented and has a parse test path', () => {
  for (const action of ACTIONS) {
    const def = STEP_DEFS[action];
    assert.ok(def.title.length > 3 && def.summary.length > 10, action);
    for (const [name, param] of Object.entries(def.params)) assert.ok((param as { help: string }).help.length > 5, `${action}.${name}`);
  }
  assert.equal(ACTIONS.length, 14);
});
