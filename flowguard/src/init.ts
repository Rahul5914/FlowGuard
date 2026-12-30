// "flowguard init": writes a starter config and an example journey into a repository.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { DEFAULT_CONFIG_FILE, parseOrigin } from './config.ts';
import type { Output } from './report/console.ts';
import { InfraError } from './util/errors.ts';
import { EXIT } from './version.ts';

const EXAMPLE_FILE = 'recover-from-invalid-email.yaml.example';

/** The example journey shipped in this folder's examples/, so there is one copy of it. */
function readExample(): string {
  const file = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'examples', 'journeys', EXAMPLE_FILE);
  try {
    return readFileSync(file, 'utf8');
  } catch {
    throw new InfraError('internal', `The example journey is missing from the flowguard folder: ${file}`, {
      hint: 'Copy the whole flowguard folder, including examples/.',
    });
  }
}

export interface InitOptions {
  cwd: string;
  out: Output;
  baseUrl?: string;
  startCommand?: string;
  force: boolean;
}

export function initCommand(options: InitOptions): number {
  const { cwd, out } = options;
  const baseUrl = options.baseUrl ?? 'http://127.0.0.1:3000';
  const origin = parseOrigin(baseUrl, false);
  if (typeof origin !== 'string') throw new InfraError('usage', `--base-url: ${origin.problem}`);

  const configFile = path.join(cwd, DEFAULT_CONFIG_FILE);
  const journeysDir = path.join(cwd, 'journeys');
  const exampleFile = path.join(journeysDir, EXAMPLE_FILE);
  const example = readExample();

  if (existsSync(configFile) && !options.force) {
    throw new InfraError('usage', `${DEFAULT_CONFIG_FILE} already exists.`, { hint: 'Pass --force to overwrite it.' });
  }

  const config: Record<string, unknown> = {
    $comment: 'FlowGuard configuration. Paths are relative to this file. See flowguard/README.md.',
    baseUrl: origin,
    journeys: 'journeys',
  };
  if (options.startCommand) {
    config.server = { command: options.startCommand, cwd: '.', readyPath: '/', startTimeoutMs: 120000 };
  }
  config.report = { dir: 'flowguard-report', screenshots: 'on-failure' };

  writeFileSync(configFile, `${JSON.stringify(config, null, 2)}\n`);
  mkdirSync(journeysDir, { recursive: true });
  if (!existsSync(exampleFile) || options.force) writeFileSync(exampleFile, example);

  out.line(`Wrote ${DEFAULT_CONFIG_FILE}`);
  out.line(`Wrote journeys/${EXAMPLE_FILE}`);
  out.line('');
  out.line('Next steps:');
  if (!options.startCommand) {
    out.line(`  1. Add "server": { "command": "<how you start your app>" } to ${DEFAULT_CONFIG_FILE}, or start the app yourself.`);
  } else {
    out.line(`  1. Check that "${options.startCommand}" serves ${origin}.`);
  }
  out.line('  2. Copy the example to a file ending in .yaml and replace the labels with the ones in your app.');
  out.line('  3. Add "flowguard-report/" to .gitignore.');
  out.line('  4. Run: node flowguard/bin/flowguard.mjs run');
  out.line('');
  out.line('Until a .yaml journey exists, "run" passes with a skip message.');
  return EXIT.ok;
}
