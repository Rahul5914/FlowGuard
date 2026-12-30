// Shared helpers for the repository-level tests. These tests drive the built
// demo app and Builder in a real browser, using the browser launcher of the
// portable check so the repository needs no second copy of Playwright.

import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { launchBrowser } from '../flowguard/src/run/browser.ts';
import type { Browser } from '../flowguard/src/run/browser.ts';
import { startServer } from '../flowguard/src/run/server.ts';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const FLOWGUARD_BIN = path.join(ROOT, 'flowguard', 'bin', 'flowguard.mjs');
const VITE_BIN = path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');

export function tempDir(prefix = 'flowguard repo test '): { dir: string; cleanup: () => void } {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix));
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

export async function freePort(): Promise<number> {
  const server = http.createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const { port } = server.address() as AddressInfo;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return port;
}

export interface Served {
  origin: string;
  stop: () => Promise<void>;
}

/**
 * Builds an app folder and serves the result with "vite preview". Building every
 * time costs a fraction of a second and rules out testing a stale build, for
 * example one made while the planted regression was applied.
 */
export async function servePreview(appDir: string): Promise<Served> {
  const build = await run(process.execPath, [VITE_BIN, 'build', appDir, '--logLevel', 'warn'], ROOT);
  if (build.code !== 0 || !existsSync(path.join(appDir, 'dist', 'index.html'))) {
    throw new Error(`Building ${appDir} failed:\n${build.output}`);
  }
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  const server = await startServer(
    {
      command: `"${process.execPath}" "${VITE_BIN}" preview "${appDir}" --host 127.0.0.1 --port ${port} --strictPort`,
      cwd: ROOT,
      readyPath: '/',
      startTimeoutMs: 30_000,
      env: {},
    },
    origin,
    () => {},
  );
  return { origin, stop: () => server.stop() };
}

export async function openBrowser(): Promise<Browser> {
  return (await launchBrowser()).browser;
}

export interface CliResult {
  code: number;
  output: string;
}

export function flowguard(args: string[], cwd: string, env: Record<string, string> = {}): Promise<CliResult> {
  return run(process.execPath, [FLOWGUARD_BIN, ...args], cwd, env);
}

export function run(command: string, args: string[], cwd: string, env: Record<string, string> = {}): Promise<CliResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, env: { ...process.env, ...env } });
    let output = '';
    child.stdout.on('data', (chunk: Buffer) => (output += chunk.toString()));
    child.stderr.on('data', (chunk: Buffer) => (output += chunk.toString()));
    child.on('error', reject);
    child.on('close', (code) => resolve({ code: code ?? -1, output }));
  });
}

/** Form controls on the page that have no accessible name. An empty list is the goal. */
export const UNNAMED_CONTROLS = `(() => {
  const missing = [];
  for (const el of document.querySelectorAll('input, select, textarea, button, a[href]')) {
    if (el instanceof HTMLInputElement && el.type === 'hidden') continue;
    const labelled =
      (el.labels && el.labels.length > 0) ||
      (el.getAttribute('aria-label') ?? '').trim() !== '' ||
      (el.getAttribute('aria-labelledby') ?? '').trim() !== '' ||
      ((el.tagName === 'BUTTON' || el.tagName === 'A') && (el.textContent ?? '').trim() !== '');
    if (!labelled) missing.push(el.outerHTML.slice(0, 120));
  }
  return missing;
})()`;

export const HORIZONTAL_OVERFLOW = 'document.documentElement.scrollWidth - window.innerWidth';
