// Process helpers shared by the repository scripts. Everything is started
// without a shell and with the working directory passed separately, so paths
// that contain spaces need no quoting on any platform.

import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const FLOWGUARD_DIR = path.join(ROOT, 'flowguard');
export const FLOWGUARD_BIN = path.join(FLOWGUARD_DIR, 'bin', 'flowguard.mjs');
export const VITE_BIN = path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
export const TSC_BIN = path.join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc');

/**
 * Runs a program and resolves with its exit code and combined output.
 * @param {string} command
 * @param {string[]} args
 * @param {{ cwd?: string, env?: Record<string, string>, echo?: boolean, shell?: boolean }} [options]
 * @returns {Promise<{ code: number, output: string }>}
 */
export function run(command, args, options = {}) {
  return new Promise((resolve) => {
    let output = '';
    const child = spawn(command, args, {
      cwd: options.cwd ?? ROOT,
      env: { ...process.env, ...options.env },
      shell: options.shell ?? false,
      windowsHide: true,
    });
    const onData = (chunk) => {
      output += chunk.toString();
      if (options.echo) process.stdout.write(chunk);
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.on('error', (error) => resolve({ code: 127, output: `${output}\n${error.message}` }));
    child.on('close', (code) => resolve({ code: code ?? 1, output }));
  });
}

/** Runs a Node.js script with the Node.js that is running this script. */
export function node(args, options = {}) {
  return run(process.execPath, args, options);
}

/**
 * How to start npm without a shell. npm is a .cmd file on Windows, which Node.js
 * refuses to spawn directly, so this runs npm's JavaScript entry point instead.
 */
function npmInvocation() {
  const candidates = [
    process.env.npm_execpath,
    path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    path.join(path.dirname(process.execPath), '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  ];
  for (const candidate of candidates) {
    if (candidate && /npm-cli\.(js|cjs|mjs)$/.test(candidate) && existsSync(candidate)) {
      return { command: process.execPath, prefix: [candidate], shell: false };
    }
  }
  // Last resort: let the shell find npm. Arguments used by these scripts contain no spaces.
  return { command: 'npm', prefix: [], shell: process.platform === 'win32' };
}

export function npm(args, options = {}) {
  const { command, prefix, shell } = npmInvocation();
  return run(command, [...prefix, ...args], { ...options, shell });
}

export function requireNode() {
  const [major = 0, minor = 0] = process.versions.node.split('.').map(Number);
  if (major < 22 || (major === 22 && minor < 18)) {
    console.error(`This repository needs Node.js 22.18 or newer (found ${process.versions.node}).`);
    process.exit(2);
  }
}

export function heading(text) {
  console.log(`\n== ${text}`);
}
