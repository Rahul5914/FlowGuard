// The machine-readable result of a run. Field values never appear in it.

import type { BrowserSource } from '../run/browser.ts';
import type { BlockedHost } from '../run/egress.ts';
import type { RunResult } from '../run/executor.ts';
import type { InfraError } from '../util/errors.ts';
import { EXIT, REPORT_SCHEMA_VERSION, TOOL_NAME, TOOL_VERSION } from '../version.ts';

export type Outcome = 'passed' | 'failed' | 'skipped' | 'error';

export interface InfraEntry {
  kind: string;
  message: string;
  hint?: string;
  details: string[];
}

export interface Report {
  tool: typeof TOOL_NAME;
  version: string;
  schemaVersion: number;
  outcome: Outcome;
  exitCode: number;
  startedAt: string;
  durationMs: number;
  /** Origin of the app under test. */
  origin: string | null;
  journeys: {
    /** Folder the journeys were read from, as shown to the user. */
    dir: string;
    files: number;
    /** sha256 over the journey files. Equal digests mean the same tests ran. */
    digest: string | null;
  };
  browser: { name: 'chromium'; version: string; source: BrowserSource; playwright: string } | null;
  summary: { runs: number; passed: number; failed: number; errors: number };
  results: RunResult[];
  /**
   * Hosts the browser itself tried to contact (not a page): background services of
   * some Chromium builds. Refused like everything else, and listed for transparency.
   */
  browserBlockedHosts: BlockedHost[];
  /** Reasons FlowGuard could not do its job. Not statements about the app. */
  infrastructure: InfraEntry[];
  notes: string[];
  /** How to run only the failing journey again. */
  reproduce: string | null;
}

export function newReport(startedAt: Date): Report {
  return {
    tool: TOOL_NAME,
    version: TOOL_VERSION,
    schemaVersion: REPORT_SCHEMA_VERSION,
    outcome: 'skipped',
    exitCode: EXIT.ok,
    startedAt: startedAt.toISOString(),
    durationMs: 0,
    origin: null,
    journeys: { dir: '', files: 0, digest: null },
    browser: null,
    summary: { runs: 0, passed: 0, failed: 0, errors: 0 },
    results: [],
    browserBlockedHosts: [],
    infrastructure: [],
    notes: [],
    reproduce: null,
  };
}

export function infraEntry(error: InfraError): InfraEntry {
  return {
    kind: error.kind,
    message: error.message,
    ...(error.hint ? { hint: error.hint } : {}),
    details: error.details,
  };
}

/** Sets summary, outcome and exit code from the collected results. */
export function finalize(report: Report, startedAt: Date): Report {
  const runs = report.results.length;
  const passed = report.results.filter((r) => r.status === 'passed').length;
  const failed = report.results.filter((r) => r.status === 'failed').length;
  const errors = report.results.filter((r) => r.status === 'error').length;
  report.summary = { runs, passed, failed, errors };
  report.durationMs = Date.now() - startedAt.getTime();

  if (report.infrastructure.length > 0 || errors > 0) {
    // "Could not check" outranks everything: a red or green verdict would be a guess.
    report.outcome = 'error';
    report.exitCode = EXIT.infrastructure;
  } else if (failed > 0) {
    report.outcome = 'failed';
    report.exitCode = EXIT.regression;
  } else if (runs === 0) {
    report.outcome = 'skipped';
    report.exitCode = EXIT.ok;
  } else {
    report.outcome = 'passed';
    report.exitCode = EXIT.ok;
  }
  return report;
}

export function firstFailure(report: Report): RunResult | undefined {
  return report.results.find((result) => result.status === 'failed' && result.failure);
}
