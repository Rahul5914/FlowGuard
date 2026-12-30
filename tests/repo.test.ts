// Promises the repository makes about itself: the check is portable, the
// journeys are in the Builder's own format, versions agree, and the Chainguard
// files only use keys that were verified against the public documentation.

import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { parse as parseYaml } from 'yaml';

import { parseJourney, serializeJourney } from '../flowguard/src/journey/index.ts';
import { ROOT } from './helpers.ts';

const read = (relative: string): string => readFileSync(path.join(ROOT, relative), 'utf8');
const json = (relative: string): Record<string, any> => JSON.parse(read(relative));

function walk(dir: string, skip = new Set(['node_modules', 'dist', '.git'])): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (skip.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full, skip));
    else out.push(full);
  }
  return out;
}

// ---------------------------------------------------------------------------
// The portable check stands on its own
// ---------------------------------------------------------------------------

test('the runner imports nothing from outside its own folder', () => {
  const allowed = new Set(['yaml', 'playwright-core']);
  const files = walk(path.join(ROOT, 'flowguard')).filter((file) => /\.(ts|mjs)$/.test(file) && !file.includes(`${path.sep}test${path.sep}`));
  assert.ok(files.length > 15);
  let seen = 0;
  for (const file of files) {
    const source = readFileSync(file, 'utf8');
    const specifiers = [
      ...source.matchAll(/^\s*(?:import|export)\b[^;'"]*?\bfrom\s+['"]([^'"]+)['"]/gm),
      ...source.matchAll(/^\s*import\s+['"]([^'"]+)['"]/gm),
      ...source.matchAll(/\b(?:import|require)\(\s*['"]([^'"]+)['"]\s*\)/g),
    ].map((match) => match[1]!);
    seen += specifiers.length;
    for (const specifier of specifiers) {
      if (specifier.startsWith('node:')) continue;
      if (specifier.startsWith('.')) {
        const target = path.resolve(path.dirname(file), specifier);
        assert.ok(target.startsWith(path.join(ROOT, 'flowguard') + path.sep), `${file} reaches outside the folder: ${specifier}`);
        assert.ok(existsSync(target), `${file} imports a file that does not exist: ${specifier}`);
        continue;
      }
      const name = specifier.startsWith('@') ? specifier.split('/').slice(0, 2).join('/') : specifier.split('/')[0]!;
      assert.ok(allowed.has(name), `${file} imports "${specifier}", which is not a dependency of the portable check`);
    }
  }
  assert.ok(seen > 60, `only ${seen} imports were recognised, so this test is not looking properly`);
});

test('the runner knows nothing about the demo app', () => {
  const files = walk(path.join(ROOT, 'flowguard', 'src')).concat(path.join(ROOT, 'flowguard', 'bin', 'flowguard.mjs'));
  for (const file of files) {
    const source = readFileSync(file, 'utf8');
    assert.doesNotMatch(source, /taskpilot|Teammate email|Project name|Create project|Website Redesign|4173|\/projects/i, `${file} mentions the demo app`);
  }
});

test('the runner cannot run scripts or commands from a journey', () => {
  // Journey steps reach the browser only through locators and assertions.
  const executor = read('flowguard/src/run/executor.ts');
  assert.doesNotMatch(executor, /addInitScript|exposeFunction|addScriptTag|setContent|child_process/);
  for (const match of executor.matchAll(/\.evaluate(?:All)?\(\s*([^,)]{0,60})/g)) {
    assert.doesNotMatch(match[1]!, /step\./, 'a journey value must never be evaluated as code');
  }
  // Only the server module starts processes, and only from the config.
  const spawners = walk(path.join(ROOT, 'flowguard', 'src')).filter((file) => /child_process/.test(readFileSync(file, 'utf8')));
  assert.deepEqual(spawners.map((file) => path.relative(ROOT, file).split(path.sep).join('/')), ['flowguard/src/run/server.ts']);
});

test('dependencies are pinned exactly and agree between the repository and the portable check', () => {
  const portable = json('flowguard/package.json');
  const root = json('package.json');
  for (const [where, pkg] of [['flowguard/package.json', portable], ['package.json', root]] as const) {
    for (const group of ['dependencies', 'devDependencies']) {
      for (const [name, version] of Object.entries<string>(pkg[group] ?? {})) {
        assert.match(version, /^\d+\.\d+\.\d+$/, `${where}: ${name} must be pinned to an exact version, found "${version}"`);
      }
    }
  }
  assert.deepEqual(Object.keys(portable.dependencies).sort(), ['playwright-core', 'yaml']);
  assert.equal(root.dependencies.yaml, portable.dependencies.yaml);
  assert.equal(root.devDependencies.typescript, portable.devDependencies.typescript);
  assert.equal(root.devDependencies['@types/node'], portable.devDependencies['@types/node']);
  assert.equal(root.dependencies['playwright-core'] ?? root.devDependencies['playwright-core'], undefined, 'the browser driver lives only in the portable check');
});

test('lockfiles exist, match their manifests and include Windows builds of native tools', () => {
  for (const dir of ['', 'flowguard/']) {
    const lock = json(`${dir}package-lock.json`);
    const pkg = json(`${dir}package.json`);
    assert.equal(lock.lockfileVersion, 3);
    assert.deepEqual(lock.packages[''].dependencies ?? {}, pkg.dependencies ?? {});
    assert.deepEqual(lock.packages[''].devDependencies ?? {}, pkg.devDependencies ?? {});
    const names = Object.keys(lock.packages);
    assert.ok(names.some((name) => /typescript-win32-x64$/.test(name)), `${dir}package-lock.json lacks the Windows TypeScript build`);
    for (const [name, entry] of Object.entries<any>(lock.packages)) {
      if (name === '' || entry.link) continue;
      assert.match(entry.resolved ?? '', /^https:\/\/registry\.npmjs\.org\//, `${name} is not fetched from the npm registry`);
      assert.match(entry.integrity ?? '', /^sha512-/, `${name} has no integrity hash`);
    }
  }
  const rootNames = Object.keys(json('package-lock.json').packages);
  assert.ok(rootNames.some((name) => /win32-x64/.test(name) && /rolldown/.test(name)), 'the root lockfile lacks the Windows bundler build');
});

// ---------------------------------------------------------------------------
// Journeys
// ---------------------------------------------------------------------------

const journeyFiles = [
  ...readdirSync(path.join(ROOT, 'journeys')).map((name) => `journeys/${name}`),
  ...readdirSync(path.join(ROOT, 'demo', 'second-app', 'journeys')).map((name) => `demo/second-app/journeys/${name}`),
].filter((name) => /\.ya?ml$/.test(name));

test('every journey in the repository is valid and in the format the Builder writes', () => {
  assert.equal(journeyFiles.length, 4);
  for (const file of journeyFiles) {
    const text = read(file);
    const result = parseJourney(text);
    assert.equal(result.ok, true, `${file}: ${JSON.stringify(result.issues)}`);
    assert.deepEqual(result.warnings, [], file);
    assert.equal(serializeJourney(result.journey!), text, `${file} is not in canonical form. Import it into the Builder and export it again.`);
    assert.equal(result.journey!.private, undefined, `${file} must not contain private notes`);
  }
});

test('the recovery journeys use the recovery assertion and only synthetic data', () => {
  for (const file of journeyFiles) {
    const journey = parseJourney(read(file)).journey!;
    for (const step of journey.steps) {
      if (step.action !== 'fill') continue;
      const email = /@/.test(step.value);
      if (email) assert.match(step.value, /@example(\.test)?$/, `${file}:${step.line} uses a non-reserved email domain`);
    }
  }
  const recovery = parseJourney(read('journeys/recover-from-invalid-teammate-email.yaml')).journey!;
  assert.deepEqual(recovery.steps.filter((step) => step.action === 'rememberFields').map((step) => (step as { fields: string[] }).fields), [
    ['Project name', 'Description', 'Due date'],
  ]);
  assert.ok(recovery.steps.some((step) => step.action === 'expectFieldsKept'));
  assert.deepEqual(recovery.viewports, ['desktop', 'mobile']);
});

test('the example config and example journey shipped with the check are valid', () => {
  const example = read('flowguard/examples/journeys/recover-from-invalid-email.yaml.example');
  assert.equal(parseJourney(example).ok, true);
  const config = json('flowguard/examples/flowguard.config.example.json');
  assert.equal(config.baseUrl, 'http://127.0.0.1:3000');
  assert.equal(typeof config.server.command, 'string');
});

// ---------------------------------------------------------------------------
// Chainguard Checks files: a local lint, not a substitute for chainctl
// ---------------------------------------------------------------------------

// Keys confirmed in the Chainguard Checks configuration reference and examples
// (see docs/platform-verification.md). Anything else fails here on purpose.
const TOP_KEYS = new Set(['version', 'environment', 'checks']);
const ENVIRONMENT_KEYS = new Set(['packages', 'vars']);
const CHECK_KEYS = new Set(['description', 'steps', 'cmd', 'script', 'shell', 'workdir', 'timeout', 'network', 'trigger', 'when', 'advisory']);
const STEP_KEYS = new Set(['name', 'cmd', 'script', 'shell', 'id']);
const VERIFIED_PACKAGES = new Set(['nodejs-22', 'npm', 'chromium']);

for (const file of ['.chainguard/ci.yaml', 'flowguard/chainguard-examples/flowguard.yaml']) {
  test(`${file} uses only documented keys, packages and hosts`, () => {
    const config = parseYaml(read(file)) as Record<string, any>;
    for (const key of Object.keys(config)) assert.ok(TOP_KEYS.has(key), `unknown top-level key "${key}"`);
    assert.equal(config.version, 1);
    for (const key of Object.keys(config.environment)) assert.ok(ENVIRONMENT_KEYS.has(key), `unknown environment key "${key}"`);
    for (const name of config.environment.packages) assert.ok(VERIFIED_PACKAGES.has(name), `package "${name}" was not verified`);
    assert.deepEqual(config.environment.vars, { FLOWGUARD_CHROMIUM_PATH: '/usr/bin/chromium' });

    const checks = Object.entries<Record<string, any>>(config.checks);
    assert.ok(checks.length >= 1);
    for (const [name, check] of checks) {
      assert.match(name, /^[a-z][a-z0-9-]*$/);
      for (const key of Object.keys(check)) assert.ok(CHECK_KEYS.has(key), `check "${name}" has unknown key "${key}"`);
      assert.equal(['cmd', 'script', 'steps'].filter((key) => key in check).length, 1, `check "${name}" needs exactly one of cmd, script, steps`);
      assert.ok(String(check.description).length <= 1024);
      assert.match(check.timeout, /^\d+(s|m|h)$/);
      assert.deepEqual(check.network, { egress: ['registry.npmjs.org'] }, `check "${name}" must reach only the npm registry`);
      for (const step of check.steps) {
        for (const key of Object.keys(step)) assert.ok(STEP_KEYS.has(key), `a step of "${name}" has unknown key "${key}"`);
        // "cmd" runs without a shell: a string is split on whitespace and shell syntax is refused.
        assert.match(step.cmd, /^[\w@./=:-]+( [\w@./=:-]+)*$/, `"${step.cmd}" contains shell syntax`);
      }
    }
  });
}

test('the repository check and the drop-in check run the same FlowGuard commands', () => {
  const commands = (file: string, check: string): string[] =>
    ((parseYaml(read(file)) as Record<string, any>).checks[check].steps as { cmd: string }[]).map((step) => step.cmd).filter((cmd) => /flowguard/.test(cmd));
  assert.deepEqual(commands('.chainguard/ci.yaml', 'journeys'), commands('flowguard/chainguard-examples/flowguard.yaml', 'journeys'));
  assert.deepEqual(commands('.chainguard/ci.yaml', 'journeys'), [
    'npm ci --omit=dev --prefix flowguard',
    'node flowguard/bin/flowguard.mjs doctor',
    'node flowguard/bin/flowguard.mjs run',
  ]);
});

test('no nested .chainguard folder exists that chainctl would also read', () => {
  const nested = walk(ROOT, new Set(['node_modules', 'dist', '.git', '.verify']))
    .filter((file) => file.includes(`${path.sep}.chainguard${path.sep}`))
    .map((file) => path.relative(ROOT, file).split(path.sep).join('/'));
  assert.deepEqual(nested, ['.chainguard/ci.yaml']);
});

// ---------------------------------------------------------------------------
// Hygiene
// ---------------------------------------------------------------------------

test('generated and private files are ignored by Git', () => {
  const ignore = read('.gitignore');
  for (const entry of ['node_modules/', 'dist/', 'flowguard-report/', '.verify/', '.env', '*.zip']) {
    assert.ok(ignore.split(/\r?\n/).includes(entry), `.gitignore is missing "${entry}"`);
  }
});

test('nothing in the repository loads fonts, scripts or styles from another site', () => {
  const sources = walk(path.join(ROOT, 'apps')).filter((file) => /\.(html|css|tsx?)$/.test(file));
  assert.ok(sources.length > 15);
  for (const file of sources) {
    const text = readFileSync(file, 'utf8');
    assert.doesNotMatch(text, /https?:\/\/(?!www\.w3\.org\/)[a-z0-9.-]+\.[a-z]{2,}/i, `${file} refers to an external URL`);
    assert.doesNotMatch(text, /@import\s+url|@font-face/i, `${file} loads a font or stylesheet`);
  }
});

test('documentation files that the README links to exist', () => {
  const readme = read('README.md');
  for (const match of readme.matchAll(/\]\((?!https?:|#)([^)#]+)(?:#[^)]*)?\)/g)) {
    const target = path.join(ROOT, match[1]!);
    assert.ok(existsSync(target) && (statSync(target).isFile() || statSync(target).isDirectory()), `README links to a missing file: ${match[1]}`);
  }
});
