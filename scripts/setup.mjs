#!/usr/bin/env node
// One-time setup after "npm ci":
//   1. install the portable check's own pinned dependencies (flowguard/package-lock.json)
//   2. download the Chromium build that this playwright-core version drives
//   3. run "flowguard doctor" to prove the browser really works here

import { existsSync } from 'node:fs';
import path from 'node:path';

import { FLOWGUARD_BIN, FLOWGUARD_DIR, ROOT, heading, node, npm, requireNode } from './lib/run.mjs';

requireNode();

if (!existsSync(path.join(ROOT, 'node_modules', 'vite'))) {
  console.error('Run "npm ci" in the repository root first.');
  process.exit(2);
}

heading('Installing the portable check (flowguard/package-lock.json)');
const install = await npm(['ci', '--no-audit', '--no-fund'], { cwd: FLOWGUARD_DIR, echo: true });
if (install.code !== 0) {
  console.error('\nInstalling flowguard/ failed. See the npm output above.');
  process.exit(2);
}

heading('Browser');
const explicit = process.env.FLOWGUARD_CHROMIUM_PATH || process.env.CHROMIUM_PATH;
if (explicit) {
  console.log(`Using the Chromium at ${explicit} (from the environment). Nothing is downloaded.`);
} else if (process.env.PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD) {
  console.log('PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD is set, so no browser is downloaded. The doctor step below shows whether one is already available.');
} else {
  console.log('Downloading the Chromium build pinned by playwright-core (from cdn.playwright.dev) ...');
  const cli = path.join(FLOWGUARD_DIR, 'node_modules', 'playwright-core', 'cli.js');
  const browser = await node([cli, 'install', 'chromium'], { cwd: FLOWGUARD_DIR, echo: true });
  if (browser.code !== 0) {
    console.error('\nThe browser download failed. If this machine cannot reach cdn.playwright.dev, set FLOWGUARD_CHROMIUM_PATH');
    console.error('to an installed Chrome or Chromium executable and run "npm run setup" again.');
    process.exit(2);
  }
}

heading('Checking that journeys can run on this machine');
const doctor = await node([FLOWGUARD_BIN, 'doctor'], { cwd: ROOT, echo: true });
if (doctor.code !== 0) process.exit(doctor.code);

console.log('\nSetup is complete. Next: npm run flowguard');
