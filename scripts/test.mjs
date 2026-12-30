#!/usr/bin/env node
// Runs the automated tests.
//
//   node scripts/test.mjs         everything, including the tests that drive a browser
//   node scripts/test.mjs unit    only the tests that need no browser

import { existsSync } from 'node:fs';
import path from 'node:path';

import { FLOWGUARD_DIR, ROOT, heading, node, requireNode } from './lib/run.mjs';

requireNode();

if (!existsSync(path.join(FLOWGUARD_DIR, 'node_modules', 'yaml'))) {
  console.error('The portable check is not installed yet. Run "npm run setup" first.');
  process.exit(2);
}

const unitOnly = process.argv[2] === 'unit';
const suites = unitOnly
  ? [
      { name: 'portable check: journey format and config', cwd: FLOWGUARD_DIR, files: ['test/journey.test.ts', 'test/config.test.ts'] },
      { name: 'repository: patch tooling and guarantees', cwd: ROOT, files: ['tests/regression-patch.test.ts', 'tests/repo.test.ts'] },
    ]
  : [
      { name: 'portable check (flowguard/test)', cwd: FLOWGUARD_DIR, files: ['test/**/*.test.ts'] },
      { name: 'repository: demo app, Builder, patch tooling (tests/)', cwd: ROOT, files: ['tests/**/*.test.ts'] },
    ];

let failed = 0;
for (const suite of suites) {
  heading(suite.name);
  // One file at a time: the browser tests start servers and browsers of their own.
  const result = await node(['--test', '--test-concurrency=1', '--test-reporter=spec', ...suite.files], { cwd: suite.cwd, echo: true });
  if (result.code !== 0) failed += 1;
}

console.log(failed === 0 ? '\nAll test suites passed.' : `\n${failed} test suite(s) FAILED.`);
process.exit(failed === 0 ? 0 : 1);
