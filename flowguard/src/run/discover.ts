// Finds journey files and reads them.

import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';

import type { Issue } from '../journey/parse.ts';
import type { ParsedJourney } from '../journey/steps.ts';
import { InfraError, errorMessage } from '../util/errors.ts';

export interface JourneyFile {
  /** Absolute path. */
  path: string;
  /** Path relative to the journeys folder, with forward slashes. */
  relative: string;
  text: string;
}

export interface LoadedJourney {
  file: JourneyFile;
  journey: ParsedJourney;
  warnings: Issue[];
}

export interface FileProblem {
  file: JourneyFile;
  issues: Issue[];
}

const SKIP_DIRS = new Set(['node_modules']);

/** All *.yaml and *.yml files under a folder, in a stable order. A missing folder gives an empty list. */
export function findJourneyFiles(dir: string): JourneyFile[] {
  if (!existsSync(dir)) return [];
  if (!statSync(dir).isDirectory()) {
    throw new InfraError('config', `The journeys path is not a folder: ${dir}`);
  }
  const found: JourneyFile[] = [];
  const walk = (current: string): void => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) walk(full);
      } else if (entry.isFile() && /\.ya?ml$/i.test(entry.name)) {
        found.push({ path: full, relative: path.relative(dir, full).split(path.sep).join('/'), text: readText(full) });
      }
    }
  };
  walk(dir);
  return found.sort((a, b) => (a.relative < b.relative ? -1 : a.relative > b.relative ? 1 : 0));
}

function readText(file: string): string {
  try {
    return readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
  } catch (error) {
    throw new InfraError('journey_file', `Could not read ${file}: ${errorMessage(error)}`);
  }
}

/**
 * A fingerprint of the journey files. Two runs with the same digest ran exactly
 * the same tests, which is how a reviewer can tell that a check went from red to
 * green because the app changed and not because the test did.
 * Line endings are normalised so Windows and Linux checkouts agree.
 */
export function journeysDigest(files: JourneyFile[]): string {
  const hash = createHash('sha256');
  for (const file of files) {
    hash.update(file.relative);
    hash.update('\0');
    hash.update(file.text.replace(/\r\n?/g, '\n'));
    hash.update('\0');
  }
  return hash.digest('hex');
}

export async function parseJourneyFiles(files: JourneyFile[]): Promise<{ loaded: LoadedJourney[]; problems: FileProblem[] }> {
  let parseJourney: typeof import('../journey/parse.ts').parseJourney;
  try {
    ({ parseJourney } = await import('../journey/parse.ts'));
  } catch (error) {
    throw new InfraError('dependencies', 'The "yaml" package is not installed.', {
      hint: 'Run "npm ci" inside the flowguard folder (the one that contains this runner\'s package.json).',
      details: [errorMessage(error).split('\n')[0] ?? ''],
    });
  }
  const loaded: LoadedJourney[] = [];
  const problems: FileProblem[] = [];
  for (const file of files) {
    const result = parseJourney(file.text);
    if (result.ok && result.journey) loaded.push({ file, journey: result.journey, warnings: result.warnings });
    else problems.push({ file, issues: result.issues });
  }
  return { loaded, problems };
}
