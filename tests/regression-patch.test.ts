// The planted regression is a disclosed demo aid. These tests make sure it can
// be switched on and off exactly, and that the repository ships the fixed app.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

// @ts-expect-error plain JavaScript helper without type declarations
import { applyPatch, parsePatch, patchState } from '../scripts/lib/patch.mjs';
import { ROOT, run, tempDir } from './helpers.ts';

const PATCH_PATH = path.join(ROOT, 'demo', 'regression', 'lost-input-on-invalid-email.patch');
const TARGET = 'apps/taskpilot/src/features/useProjectForm.ts';
const patch = readFileSync(PATCH_PATH, 'utf8');

function copyTarget(dir: string, eol = '\n'): string {
  const file = path.join(dir, TARGET);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, readFileSync(path.join(ROOT, TARGET), 'utf8').replace(/\r?\n/g, eol));
  return file;
}

test('the repository ships the fixed app, not the planted regression', () => {
  assert.equal(patchState(patch, { root: ROOT }), 'original');
  assert.doesNotMatch(readFileSync(path.join(ROOT, TARGET), 'utf8'), /Start the next project from a clean slate/);
});

test('the patch is one small, readable hunk in one application file', () => {
  const files = parsePatch(patch);
  assert.equal(files.length, 1);
  assert.equal(files[0].file, TARGET);
  assert.equal(files[0].hunks.length, 1);
  const added = files[0].hunks[0].after.length - files[0].hunks[0].before.length;
  assert.equal(added, 3);
  assert.match(patch, /^# PLANTED REGRESSION, FOR DEMONSTRATION ONLY/);
  assert.doesNotMatch(patch, /journeys\/|flowguard\/|\.chainguard/, 'the patch must not touch tests or the check');
});

for (const [name, eol] of [['LF', '\n'], ['CRLF', '\r\n']] as const) {
  test(`apply then revert restores the file byte for byte (${name} line endings)`, () => {
    const work = tempDir();
    try {
      const file = copyTarget(work.dir, eol);
      const original = readFileSync(file, 'utf8');
      assert.equal(patchState(patch, { root: work.dir }), 'original');

      applyPatch(patch, { root: work.dir });
      assert.equal(patchState(patch, { root: work.dir }), 'patched');
      const regressed = readFileSync(file, 'utf8');
      assert.match(regressed, /updateValues\(\{ \.\.\.values, name: '', description: '' \}\);/);
      assert.equal(regressed.includes('\r\n'), eol === '\r\n', 'line endings are preserved');
      assert.throws(() => applyPatch(patch, { root: work.dir }), /found 0 times/, 'applying twice is refused');

      applyPatch(patch, { root: work.dir, reverse: true });
      assert.equal(readFileSync(file, 'utf8'), original);
      assert.equal(patchState(patch, { root: work.dir }), 'original');
    } finally {
      work.cleanup();
    }
  });
}

test('a file that was edited by hand is left alone', () => {
  const work = tempDir();
  try {
    const file = copyTarget(work.dir);
    const edited = readFileSync(file, 'utf8').replace('setAttempts((count) => count + 1);', 'setAttempts((count) => count + 2);');
    writeFileSync(file, edited);
    assert.equal(patchState(patch, { root: work.dir }), 'unknown');
    assert.throws(() => applyPatch(patch, { root: work.dir }), /nothing was changed/);
    assert.equal(readFileSync(file, 'utf8'), edited);
  } finally {
    work.cleanup();
  }
});

test('the patch can be applied to a copy of the app in another folder', () => {
  const work = tempDir();
  try {
    const copy = path.join(work.dir, 'taskpilot copy');
    cpSync(path.join(ROOT, 'apps', 'taskpilot', 'src'), path.join(copy, 'src'), { recursive: true });
    applyPatch(patch, { root: work.dir, map: { 'apps/taskpilot': copy } });
    assert.equal(patchState(patch, { root: work.dir, map: { 'apps/taskpilot': copy } }), 'patched');
    assert.equal(patchState(patch, { root: ROOT }), 'original', 'the real app is untouched');
  } finally {
    work.cleanup();
  }
});

test('the npm scripts report and switch the state of a repository copy', async () => {
  const work = tempDir();
  try {
    copyTarget(work.dir);
    cpSync(path.join(ROOT, 'scripts'), path.join(work.dir, 'scripts'), { recursive: true });
    cpSync(path.join(ROOT, 'demo', 'regression'), path.join(work.dir, 'demo', 'regression'), { recursive: true });
    const script = path.join(work.dir, 'scripts', 'regression.mjs');
    const call = (command: string) => run(process.execPath, [script, command], work.dir);

    assert.match((await call('status')).output, /FIXED \(the shipped default\)/);
    const applied = await call('apply');
    assert.equal(applied.code, 0, applied.output);
    assert.match((await call('status')).output, /REGRESSION APPLIED \(demo only\)/);
    assert.match((await call('apply')).output, /already applied/);
    assert.equal((await call('revert')).code, 0);
    assert.match((await call('revert')).output, /already the fixed version/);
    assert.equal(readFileSync(path.join(work.dir, TARGET), 'utf8'), readFileSync(path.join(ROOT, TARGET), 'utf8'));
    assert.equal((await call('nonsense')).code, 2);
  } finally {
    work.cleanup();
  }
});

const git = spawnSync('git', ['--version'], { encoding: 'utf8' });
test('git apply accepts the same patch, forwards and backwards', { skip: git.status === 0 ? false : 'git is not installed' }, () => {
  const work = tempDir();
  try {
    const file = copyTarget(work.dir);
    const original = readFileSync(file, 'utf8');
    // This temporary folder lacks the repository's LF policy. Do not let
    // a Windows user's global autocrlf rewrite the fixture during git apply.
    const gitApply = (...args: string[]) => spawnSync('git', ['-c', 'core.autocrlf=false', 'apply', ...args, PATCH_PATH], { cwd: work.dir, encoding: 'utf8' });

    assert.equal(gitApply('--check').status, 0);
    assert.equal(gitApply().status, 0);
    assert.equal(patchState(patch, { root: work.dir }), 'patched', 'git and the npm script make the same change');
    assert.equal(gitApply('-R').status, 0);
    assert.equal(readFileSync(file, 'utf8'), original);
  } finally {
    work.cleanup();
  }
});
