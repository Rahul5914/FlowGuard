// Human-readable output. Plain ASCII markers so it reads the same in every
// terminal and CI log, and can be searched with grep.

import type { Issue } from '../journey/parse.ts';
import type { RunResult } from '../run/executor.ts';
import type { InfraError } from '../util/errors.ts';
import { formatDuration, plural } from '../util/text.ts';
import { EXIT } from '../version.ts';
import type { Report } from './model.ts';

export interface Output {
  line(text?: string): void;
}

export const stdout: Output = {
  line(text = '') {
    process.stdout.write(`${text}\n`);
  },
};

const INDENT = '      ';

export function printIssues(out: Output, file: string, issues: Issue[], level: 'ERROR' | 'WARN'): void {
  for (const issue of issues) {
    out.line(`${level.padEnd(5)} ${file}:${issue.line}:${issue.col}  ${issue.message}`);
    if (issue.hint) out.line(`${INDENT}Hint      ${issue.hint}`);
  }
}

export function printInfra(out: Output, error: InfraError, showDetails = true): void {
  out.line(`ERROR ${error.message}`);
  if (showDetails) for (const detail of error.details) out.line(`${INDENT}${detail}`);
  if (error.hint) out.line(`${INDENT}Hint      ${error.hint}`);
  out.line(`${INDENT}Kind      infrastructure, not a product regression (exit ${EXIT.infrastructure})`);
}

export function printResult(out: Output, result: RunResult, reportDirDisplay: string): void {
  const where = `[${result.viewport.name} ${result.viewport.width}x${result.viewport.height}]`;
  if (result.status === 'passed') {
    out.line(`PASS  ${result.journey}  ${where}  ${plural(result.steps.length, 'step')}  ${formatDuration(result.durationMs)}`);
  } else if (result.status === 'error') {
    out.line(`ERROR ${result.journey}  ${where}`);
    out.line(`${INDENT}The browser stopped working during this journey: ${result.error ?? 'unknown reason'}`);
    out.line(`${INDENT}Kind      infrastructure, not a product regression`);
  } else if (result.failure) {
    const f = result.failure;
    out.line(`FAIL  ${result.journey}  ${where}  step ${f.step.index} of ${result.steps.length}`);
    out.line(`${INDENT}${result.file}:${f.step.line}  ${f.step.action}  (${f.step.summary})`);
    out.line(`${INDENT}${f.title}`);
    out.line(`${INDENT}Expected  ${f.expected}`);
    out.line(`${INDENT}Observed  ${f.observed}`);
    out.line(`${INDENT}Hint      ${f.hint}`);
    out.line(`${INDENT}Page      ${f.pagePath}`);
    for (const error of f.pageErrors) out.line(`${INDENT}PageError ${error}`);
    if (f.screenshot) out.line(`${INDENT}Evidence  ${reportDirDisplay}/${f.screenshot}`);
    else if (f.screenshotError) out.line(`${INDENT}Evidence  no screenshot (${f.screenshotError})`);
    out.line(`${INDENT}Kind      product regression`);
  }
  if (result.blockedHosts.length > 0) {
    const list = result.blockedHosts.map((entry) => `${entry.host} (${entry.count})`).join(', ');
    out.line(`${INDENT}Blocked   requests to other origins: ${list}`);
  }
}

export function printSummary(out: Output, report: Report, reportDirDisplay: string | undefined): void {
  const { runs, passed, failed, errors } = report.summary;
  out.line('');
  if (runs > 0) {
    out.line(
      `Summary: ${plural(runs, 'run')}, ${passed} passed, ${failed} failed` + (errors > 0 ? `, ${errors} could not run` : '') + '.',
    );
  }
  if (report.browserBlockedHosts.length > 0) {
    const hosts = report.browserBlockedHosts.map((entry) => `${entry.host} (${entry.count})`).join(', ');
    out.line(`Note:    the browser itself, not a page, tried to contact ${hosts}. Refused by the egress guard.`);
  }
  if (reportDirDisplay) out.line(`Report:  ${reportDirDisplay}/report.json and ${reportDirDisplay}/summary.md`);
  if (report.reproduce && report.outcome === 'failed') out.line(`Rerun:   ${report.reproduce}`);
  switch (report.outcome) {
    case 'passed':
      out.line(`Result:  PASSED (exit ${report.exitCode})`);
      break;
    case 'skipped':
      out.line(`Result:  SKIPPED, nothing to check (exit ${report.exitCode})`);
      break;
    case 'failed':
      out.line(`Result:  FAILED, product regression (exit ${report.exitCode})`);
      break;
    case 'error':
      out.line(`Result:  COULD NOT RUN, infrastructure problem (exit ${report.exitCode})`);
      break;
  }
}
