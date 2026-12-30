#!/usr/bin/env node
// Builds FlowGuard.zip with a single FlowGuard/ root.
//
//   npm run package                      writes ./FlowGuard.zip
//   node scripts/package.mjs --out DIR   writes DIR/FlowGuard.zip
//
// Source, lockfiles, dotfiles, docs and the demo patch go in. Dependencies,
// builds, caches, reports, recordings, secrets and browser binaries stay out.
// After writing, the archive is read back and checked.

import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { patchState } from './lib/patch.mjs';
import { ROOT } from './lib/run.mjs';
import { createZip, readZip } from './lib/zip.mjs';

const ROOT_NAME = 'FlowGuard';
const EXCLUDED_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'coverage', '.verify', 'flowguard-report', 'recordings', 'replays', 'private', '.cache', '.vite', '.idea', '.vscode', 'ms-playwright']);
const EXCLUDED_FILES = [/^\.env(\..*)?$/, /\.zip$/i, /\.log$/i, /\.har$/i, /^\.DS_Store$/, /^Thumbs\.db$/i, /\.tsbuildinfo$/];
const KEPT_DOTENV = new Set(['.env.example']);
const REQUIRED = [
  'README.md',
  'HANDOFF.md',
  'package.json',
  'package-lock.json',
  '.gitignore',
  '.gitattributes',
  '.chainguard/ci.yaml',
  'flowguard.config.json',
  'flowguard/package.json',
  'flowguard/package-lock.json',
  'flowguard/bin/flowguard.mjs',
  'flowguard/README.md',
  'flowguard/chainguard-examples/flowguard.yaml',
  'journeys/recover-from-invalid-teammate-email.yaml',
  'demo/regression/lost-input-on-invalid-email.patch',
  'demo/second-app/server.mjs',
  'apps/taskpilot/src/features/useProjectForm.ts',
  'apps/builder/src/App.tsx',
  'docs/firedrill.md',
  'docs/demo-script.md',
  'scripts/verify.mjs',
  'tests/builder.test.ts',
];

function collect(dir, prefix = '') {
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      if (!EXCLUDED_DIRS.has(entry.name)) files.push(...collect(path.join(dir, entry.name), relative));
    } else if (entry.isFile()) {
      if (KEPT_DOTENV.has(entry.name) || !EXCLUDED_FILES.some((pattern) => pattern.test(entry.name))) files.push(relative);
    }
  }
  return files;
}

const outIndex = process.argv.indexOf('--out');
const outDir = outIndex > 0 && process.argv[outIndex + 1] ? path.resolve(process.argv[outIndex + 1]) : ROOT;

const state = patchState(readFileSync(path.join(ROOT, 'demo', 'regression', 'lost-input-on-invalid-email.patch'), 'utf8'), { root: ROOT });
if (state !== 'original') {
  console.error('Refusing to package: the planted regression is applied (or the form source was edited). Run "npm run demo:fix" first.');
  process.exit(2);
}

const files = collect(ROOT);
const missing = REQUIRED.filter((name) => !files.includes(name));
if (missing.length > 0) {
  console.error(`Refusing to package: required files are missing:\n  ${missing.join('\n  ')}`);
  process.exit(2);
}

const entries = files.map((name) => {
  const absolute = path.join(ROOT, ...name.split('/'));
  const data = readFileSync(absolute);
  const executable = data.subarray(0, 2).toString() === '#!' || (statSync(absolute).mode & 0o111) !== 0;
  return { name: `${ROOT_NAME}/${name}`, data, mode: executable ? 0o755 : 0o644 };
});

mkdirSync(outDir, { recursive: true });
const target = path.join(outDir, `${ROOT_NAME}.zip`);
const zip = createZip(entries);
writeFileSync(target, zip);

// Read it back: every entry must be intact, under the single root, and allowed.
const check = readZip(readFileSync(target));
const problems = [];
if (check.length !== entries.length) problems.push(`expected ${entries.length} entries, found ${check.length}`);
for (const entry of check) {
  if (!entry.name.startsWith(`${ROOT_NAME}/`)) problems.push(`outside the root: ${entry.name}`);
  if (/(^|\/)(node_modules|\.git|dist|\.verify|flowguard-report)\//.test(entry.name)) problems.push(`must not be packaged: ${entry.name}`);
  if (/(^|\/)\.env($|\.)/.test(entry.name) && !entry.name.endsWith('.env.example')) problems.push(`secret file: ${entry.name}`);
}
if (problems.length > 0) {
  console.error(`The archive failed its own check:\n  ${problems.join('\n  ')}`);
  process.exit(1);
}

const dotfiles = check.filter((entry) => entry.name.split('/').some((part) => part.startsWith('.'))).map((entry) => entry.name);
const bytes = entries.reduce((sum, entry) => sum + entry.data.length, 0);
console.log(`Wrote ${target}`);
console.log(`  ${check.length} files, ${(bytes / 1024).toFixed(0)} KiB unpacked, ${(zip.length / 1024).toFixed(0)} KiB packed, single root "${ROOT_NAME}/"`);
console.log(`  dotfiles included: ${dotfiles.map((name) => name.slice(ROOT_NAME.length + 1)).join(', ')}`);
console.log('  excluded: node_modules, .git, dist, .verify, flowguard-report, .env*, *.zip, recordings, browser binaries');
