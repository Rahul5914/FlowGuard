// Finds and starts Chromium.
//
// Order of preference:
//   1. An explicit executable: --chromium, FLOWGUARD_CHROMIUM_PATH, or CHROMIUM_PATH
//      (the variable the Chainguard Checks Playwright example sets).
//   2. The Chromium build that this playwright-core version downloads
//      ("npm run browser:install" in this folder).
//   3. A system Chromium in a well-known place on Linux.
//
// Nothing is downloaded here. A missing browser is an infrastructure failure
// with instructions, never a silent pass.

import { existsSync } from 'node:fs';
import type { Browser } from 'playwright-core';

import { InfraError, errorMessage } from '../util/errors.ts';
import { oneLine, truncate } from '../util/text.ts';

// Re-exported so code that drives a browser through this launcher does not need
// its own copy of playwright-core.
export type { Browser, BrowserContext, Download, Locator, Page } from 'playwright-core';

export type BrowserSource = 'explicit' | 'playwright-managed' | 'system';

export interface ResolvedBrowser {
  source: BrowserSource;
  /** Undefined for the Playwright-managed build, which Playwright locates itself. */
  executablePath: string | undefined;
  /** Where the choice came from, for the log. */
  origin: string;
}

export interface LaunchedBrowser extends ResolvedBrowser {
  browser: Browser;
  version: string;
  playwrightVersion: string;
}

const SYSTEM_CANDIDATES = [
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/lib/chromium/chromium',
  '/snap/bin/chromium',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
];

export interface BrowserOptions {
  /** From --chromium. */
  executablePath?: string;
  headed?: boolean;
  proxy?: { server: string; bypass: string };
}

type PlaywrightModule = typeof import('playwright-core');

export async function loadPlaywright(): Promise<PlaywrightModule> {
  try {
    return await import('playwright-core');
  } catch (error) {
    throw new InfraError('dependencies', 'The "playwright-core" package is not installed.', {
      hint: 'Run "npm ci" inside the flowguard folder (the one that contains this runner\'s package.json).',
      details: [oneLine(errorMessage(error))],
    });
  }
}

export function resolveBrowser(playwright: PlaywrightModule, options: BrowserOptions = {}): ResolvedBrowser {
  const explicit: [string | undefined, string][] = [
    [options.executablePath, '--chromium'],
    [process.env.FLOWGUARD_CHROMIUM_PATH, 'FLOWGUARD_CHROMIUM_PATH'],
    [process.env.CHROMIUM_PATH, 'CHROMIUM_PATH'],
  ];
  for (const [candidate, origin] of explicit) {
    if (!candidate) continue;
    if (!existsSync(candidate)) {
      throw new InfraError('browser', `${origin} points at "${candidate}", which does not exist.`, {
        hint: 'Set it to the Chromium or Chrome executable, or unset it to use the Playwright-managed browser.',
      });
    }
    return { source: 'explicit', executablePath: candidate, origin };
  }

  let managed: string | undefined;
  try {
    managed = playwright.chromium.executablePath();
  } catch {
    managed = undefined;
  }
  if (managed && existsSync(managed)) {
    return { source: 'playwright-managed', executablePath: undefined, origin: 'playwright-core browser cache' };
  }

  if (process.platform === 'linux') {
    const found = SYSTEM_CANDIDATES.find((candidate) => existsSync(candidate));
    if (found) return { source: 'system', executablePath: found, origin: 'system path' };
  }

  throw new InfraError('browser', 'No Chromium browser was found.', {
    hint:
      'Run "npm run browser:install" inside the flowguard folder to download the build pinned by playwright-core, ' +
      'or set FLOWGUARD_CHROMIUM_PATH to an installed Chromium or Chrome executable.',
    details: managed ? [`Looked for the Playwright-managed build at ${managed}`] : [],
  });
}

export async function launchBrowser(options: BrowserOptions = {}): Promise<LaunchedBrowser> {
  const playwright = await loadPlaywright();
  const resolved = resolveBrowser(playwright, options);
  const playwrightVersion = await readPlaywrightVersion();

  try {
    const browser = await playwright.chromium.launch({
      headless: !options.headed,
      ...(resolved.executablePath ? { executablePath: resolved.executablePath } : {}),
      ...(options.proxy ? { proxy: options.proxy } : {}),
      args: [
        // Nothing in a test run should phone home.
        '--disable-background-networking',
        '--disable-component-update',
        '--disable-domain-reliability',
        '--disable-sync',
        '--no-default-browser-check',
        '--no-first-run',
        '--no-pings',
        // Containers and small VMs often have a tiny /dev/shm; use the temp folder instead.
        ...(process.platform === 'linux' ? ['--disable-dev-shm-usage'] : []),
      ],
      timeout: 60_000,
    });
    return { ...resolved, browser, version: browser.version(), playwrightVersion };
  } catch (error) {
    const lines = errorMessage(error)
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== '' && !line.startsWith('╔') && !line.startsWith('║') && !line.startsWith('╚'))
      .slice(0, 8)
      .map((line) => truncate(line, 240));
    throw new InfraError(
      'browser',
      `Chromium could not be started (${resolved.executablePath ?? 'Playwright-managed build'}, from ${resolved.origin}).`,
      {
        hint:
          'A browser binary was found but did not start. On Debian or Ubuntu run "node node_modules/playwright-core/cli.js install-deps chromium" ' +
          'in the flowguard folder. In Chainguard Checks, list the "chromium" package and set FLOWGUARD_CHROMIUM_PATH=/usr/bin/chromium. ' +
          'Run "flowguard doctor" for a step-by-step check.',
        details: lines,
      },
    );
  }
}

async function readPlaywrightVersion(): Promise<string> {
  try {
    const { createRequire } = await import('node:module');
    const require = createRequire(import.meta.url);
    return (require('playwright-core/package.json') as { version: string }).version;
  } catch {
    return 'unknown';
  }
}
