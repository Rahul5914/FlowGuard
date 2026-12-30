// Annotations and a summary for Chainguard Checks.
//
// The syntax follows the Chainguard Checks configuration reference: lines of the
// form "::error file=PATH,line=N,title=TITLE::MESSAGE" become annotations on the
// pull request diff, and Markdown between "::sandbox-summary::" and
// "::end-sandbox-summary::" becomes the check's summary. Checks shows at most 50
// annotations and reads only the last 1 MiB of the log, so these lines are
// printed last and kept few.

import { existsSync } from 'node:fs';
import path from 'node:path';

import { oneLine, truncate } from '../util/text.ts';
import { headline, renderMarkdown } from './markdown.ts';
import type { Report } from './model.ts';

const MAX_ANNOTATIONS = 20;

/** True when the process looks like it is running inside a Chainguard Checks VM. */
export function insideChainguardChecks(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.CG_DEADLINE !== undefined || env.CHAINGUARD_BASE_REVISION !== undefined;
}

/** Nearest folder at or above "from" that contains .git, or "from" itself. */
export function repositoryRoot(from: string): string {
  let current = path.resolve(from);
  for (;;) {
    if (existsSync(path.join(current, '.git'))) return current;
    const parent = path.dirname(current);
    if (parent === current) return path.resolve(from);
    current = parent;
  }
}

function property(value: string): string {
  return oneLine(value).replace(/[,:]/g, ' ').replace(/\s+/g, ' ').trim();
}

function message(value: string): string {
  return truncate(oneLine(value).replace(/::/g, ': :'), 900);
}

export interface AnnotationInput {
  report: Report;
  /** Absolute path of each journey file, by the display path used in the report. */
  absolutePaths: Map<string, string>;
  /** Journey files that could not be parsed. */
  fileProblems: { path: string; line: number; message: string }[];
  repoRoot: string;
}

export function chainguardLines(input: AnnotationInput): string[] {
  const { report, repoRoot } = input;
  const relative = (absolute: string): string => path.relative(repoRoot, absolute).split(path.sep).join('/');
  const lines: string[] = [];

  for (const problem of input.fileProblems.slice(0, MAX_ANNOTATIONS)) {
    lines.push(
      `::error file=${property(relative(problem.path))},line=${problem.line},title=FlowGuard journey file is invalid::${message(problem.message)}`,
    );
  }

  for (const result of report.results) {
    if (lines.length >= MAX_ANNOTATIONS) break;
    if (result.status !== 'failed' || !result.failure) continue;
    const absolute = input.absolutePaths.get(result.file);
    const file = absolute ? relative(absolute) : result.file;
    const f = result.failure;
    lines.push(
      `::error file=${property(file)},line=${f.step.line},title=${property(`FlowGuard ${f.title}`)}::` +
        message(`${result.journey} (${result.viewport.name}). Expected: ${f.expected} Observed: ${f.observed} Hint: ${f.hint}`),
    );
  }

  if (report.outcome === 'skipped' && report.infrastructure.length === 0) {
    lines.push('::sandbox-summary::', `### ${headline(report)}`, '::end-sandbox-summary::');
  } else {
    lines.push('::sandbox-summary::', renderMarkdown(report).trimEnd(), '::end-sandbox-summary::');
  }
  return lines;
}
