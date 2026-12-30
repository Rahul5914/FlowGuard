#!/usr/bin/env node
// Switches the disclosed, planted regression in the TaskPilot demo app on and off.
//
//   node scripts/regression.mjs apply    introduce the regression (for a demo branch)
//   node scripts/regression.mjs revert   remove it again
//   node scripts/regression.mjs status   say which state the app is in
//
// The same change can be made with Git:
//   git apply demo/regression/lost-input-on-invalid-email.patch
//   git apply -R demo/regression/lost-input-on-invalid-email.patch

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { applyPatch, patchState } from './lib/patch.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const PATCH_FILE = path.join(ROOT, 'demo', 'regression', 'lost-input-on-invalid-email.patch');
export const readRegressionPatch = () => readFileSync(PATCH_FILE, 'utf8');

function main(command) {
  const patch = readRegressionPatch();
  const state = patchState(patch, { root: ROOT });
  const describe = { original: 'FIXED (the shipped default)', patched: 'REGRESSION APPLIED (demo only)', unknown: 'UNKNOWN' };

  if (state === 'unknown') {
    console.error('TaskPilot: apps/taskpilot/src/features/useProjectForm.ts matches neither the fixed nor the regressed version.');
    console.error('It was edited by hand. Restore it (for example with "git checkout -- apps/taskpilot") and try again.');
    return 2;
  }

  switch (command) {
    case 'status':
      console.log(`TaskPilot: ${describe[state]}`);
      return 0;
    case 'apply':
      if (state === 'patched') {
        console.log('TaskPilot: the planted regression is already applied. Nothing changed.');
        return 0;
      }
      applyPatch(patch, { root: ROOT });
      console.log('TaskPilot: planted regression APPLIED to apps/taskpilot/src/features/useProjectForm.ts');
      console.log('  A rejected submission now clears the project name and the description.');
      console.log('  This is for demonstrations only. Undo it with: npm run demo:fix');
      return 0;
    case 'revert':
      if (state === 'original') {
        console.log('TaskPilot: already the fixed version. Nothing changed.');
        return 0;
      }
      applyPatch(patch, { root: ROOT, reverse: true });
      console.log('TaskPilot: planted regression REMOVED. The app is the fixed, shipped version again.');
      return 0;
    default:
      console.error('Usage: node scripts/regression.mjs apply | revert | status');
      return 2;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main(process.argv[2]);
  } catch (error) {
    console.error(`TaskPilot: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 2;
  }
}
