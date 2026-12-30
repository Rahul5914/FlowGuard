// The parts of a FlowGuard report.json that the viewer shows. The report is
// checked at runtime because it is a file the user picked, not something we built.

export interface ReportStep {
  index: number;
  line: number;
  action: string;
  summary: string;
  status: 'passed' | 'failed' | 'not_run';
  durationMs: number;
}

export interface ReportFailure {
  kind: string;
  title: string;
  expected: string;
  observed: string;
  hint: string;
  fields?: { label: string; change: string }[];
  step: ReportStep;
  pagePath: string;
  screenshot?: string;
  screenshotError?: string;
  pageErrors: string[];
}

export interface ReportRun {
  journey: string;
  goal: string;
  file: string;
  viewport: { name: string; width: number; height: number };
  status: 'passed' | 'failed' | 'error';
  durationMs: number;
  steps: ReportStep[];
  failure?: ReportFailure;
  error?: string;
  blockedHosts: { host: string; count: number }[];
}

export interface ReportView {
  tool: string;
  version: string;
  schemaVersion: number;
  outcome: 'passed' | 'failed' | 'skipped' | 'error';
  exitCode: number;
  startedAt: string;
  durationMs: number;
  origin: string | null;
  journeys: { dir: string; files: number; digest: string | null };
  browser: { version: string; source: string; playwright: string } | null;
  summary: { runs: number; passed: number; failed: number; errors: number };
  results: ReportRun[];
  /** Hosts the browser itself, not a page, tried to contact. Absent in reports of older versions. */
  browserBlockedHosts?: { host: string; count: number }[];
  infrastructure: { kind: string; message: string; hint?: string; details: string[] }[];
  notes: string[];
  reproduce: string | null;
}

export function readReport(text: string): { ok: true; report: ReportView } | { ok: false; reason: string } {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, reason: 'The file is not valid JSON.' };
  }
  if (typeof data !== 'object' || data === null) return { ok: false, reason: 'The file does not contain a report.' };
  const report = data as Partial<ReportView>;
  if (report.tool !== 'flowguard') return { ok: false, reason: 'This JSON file was not written by FlowGuard.' };
  if (report.schemaVersion !== 1) {
    return { ok: false, reason: `This report uses format ${String(report.schemaVersion)}. This viewer reads format 1.` };
  }
  if (!Array.isArray(report.results) || !Array.isArray(report.infrastructure) || typeof report.summary !== 'object' || report.summary === null) {
    return { ok: false, reason: 'The report is incomplete.' };
  }
  return { ok: true, report: report as ReportView };
}

const CHANGE_WORDS: Record<string, string> = {
  became_empty: 'became empty',
  changed: 'holds a different value',
  unticked: 'was unticked',
  ticked: 'was ticked',
  missing: 'is no longer on the page',
};

export function describeChange(change: { label: string; change: string }): string {
  return `“${change.label}” ${CHANGE_WORDS[change.change] ?? change.change}`;
}

export function formatDuration(ms: number): string {
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;
}

/** A plain-text brief of the first failure, written so a coding agent can act on it. */
export function agentBrief(report: ReportView, run: ReportRun): string {
  const failure = run.failure;
  if (!failure) return '';
  const lines = [
    `A FlowGuard journey failed. Fix the application so the journey passes. Do not edit the journey file, the FlowGuard config or the check.`,
    '',
    `Journey: ${run.journey} (${run.viewport.name}, ${run.viewport.width}x${run.viewport.height})`,
    `User goal: ${run.goal}`,
    `Failing step: ${run.file}:${failure.step.line} (step ${failure.step.index} of ${run.steps.length}, ${failure.step.action}: ${failure.step.summary})`,
    `Page: ${failure.pagePath}`,
    '',
    `Expected: ${failure.expected}`,
    `Observed: ${failure.observed}`,
    `Where to look: ${failure.hint}`,
  ];
  if (failure.pageErrors.length > 0) lines.push(`Errors thrown by the page: ${failure.pageErrors.join(' / ')}`);
  lines.push('', 'What the user did before it broke:');
  for (const step of run.steps) {
    if (step.status === 'not_run') break;
    lines.push(`${step.index}. ${step.summary}${step.status === 'failed' ? '  <-- failed here' : ''}`);
  }
  if (report.reproduce) lines.push('', `Check your fix with: ${report.reproduce}`);
  return lines.join('\n');
}
