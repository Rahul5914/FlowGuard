// A short Markdown brief of a run. It is written to summary.md next to the JSON
// report and reused as the check summary in Chainguard Checks. It is meant to be
// enough for a person, or a coding agent, to start fixing the problem.

import { describeChange } from '../run/failure.ts';
import { formatDuration, plural } from '../util/text.ts';
import type { Report } from './model.ts';
import { firstFailure } from './model.ts';

function cell(text: string): string {
  return text.replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ');
}

export function headline(report: Report): string {
  const { runs, passed, failed, errors } = report.summary;
  switch (report.outcome) {
    case 'skipped':
      return 'FlowGuard: skipped, no journeys configured';
    case 'passed':
      return `FlowGuard: all ${plural(runs, 'journey run')} passed`;
    case 'failed':
      return `FlowGuard: ${failed} of ${plural(runs, 'journey run')} failed`;
    case 'error':
      return runs > 0
        ? `FlowGuard could not finish: ${passed} passed, ${failed} failed, ${errors} could not run`
        : 'FlowGuard could not run';
  }
}

export function renderMarkdown(report: Report): string {
  const out: string[] = [`## ${headline(report)}`, ''];

  if (report.infrastructure.length > 0) {
    out.push('### Infrastructure problem (not a statement about the app)', '');
    for (const entry of report.infrastructure) {
      out.push(`- **${cell(entry.message)}**`);
      for (const detail of entry.details) out.push(`  - ${cell(detail)}`);
      if (entry.hint) out.push(`  - Fix: ${cell(entry.hint)}`);
    }
    out.push('');
  }

  const failed = firstFailure(report);
  if (failed?.failure) {
    const f = failed.failure;
    out.push(
      `### First broken step: \`${failed.file}:${f.step.line}\``,
      '',
      `**${cell(f.title)}**`,
      '',
      '| | |',
      '|---|---|',
      `| Journey | ${cell(failed.journey)} (${failed.viewport.name}, ${failed.viewport.width}x${failed.viewport.height}) |`,
      `| User goal | ${cell(failed.goal)} |`,
      `| Step | ${f.step.index} of ${failed.steps.length}: \`${f.step.action}\`, ${cell(f.step.summary)} |`,
      `| Expected | ${cell(f.expected)} |`,
      `| Observed | ${cell(f.observed)} |`,
      `| Repair hint | ${cell(f.hint)} |`,
      `| Page | \`${cell(f.pagePath)}\` |`,
    );
    if (f.fields && f.fields.length > 0) out.push(`| Affected fields | ${cell(f.fields.map(describeChange).join('; '))} |`);
    if (f.pageErrors.length > 0) out.push(`| Page errors | ${cell(f.pageErrors.join(' / '))} |`);
    if (f.screenshot) out.push(`| Screenshot | \`${f.screenshot}\` (kept in the local report folder) |`);
    out.push('', 'What the user did before it broke:', '');
    for (const step of failed.steps) {
      if (step.status === 'not_run') break;
      out.push(`${step.index}. ${step.status === 'failed' ? '**FAILED** ' : ''}${cell(step.summary)} (line ${step.line})`);
    }
    out.push('');
    if (report.reproduce) out.push('Run only this journey again:', '', '```', report.reproduce, '```', '');
  }

  if (report.results.length > 0) {
    out.push('### All runs', '', '| Result | Journey | Viewport | Steps | Time |', '|---|---|---|---|---|');
    for (const result of report.results) {
      const done = result.steps.filter((step) => step.status === 'passed').length;
      out.push(
        `| ${result.status === 'passed' ? 'pass' : result.status === 'failed' ? '**FAIL**' : '**ERROR**'} | ${cell(result.journey)} | ${result.viewport.name} | ${done}/${result.steps.length} | ${formatDuration(result.durationMs)} |`,
      );
    }
    out.push('');
  }

  const blocked = new Map<string, number>();
  for (const result of report.results) {
    for (const entry of result.blockedHosts) blocked.set(entry.host, (blocked.get(entry.host) ?? 0) + entry.count);
  }
  if (blocked.size > 0) {
    out.push(
      `Requests to other origins were blocked: ${[...blocked.entries()].map(([host, count]) => `${host} (${count})`).join(', ')}.`,
      '',
    );
  }

  if (report.browserBlockedHosts.length > 0) {
    out.push(
      `The browser itself, not a page, tried to contact ${report.browserBlockedHosts.map((entry) => `${entry.host} (${entry.count})`).join(', ')}. The egress guard refused it.`,
      '',
    );
  }

  for (const note of report.notes) out.push(`Note: ${note}`, '');

  if (report.journeys.digest) {
    out.push(
      `Journeys digest: \`sha256:${report.journeys.digest}\` (${plural(report.journeys.files, 'file')}). The same digest on a failing and a passing commit means the tests were not changed in between.`,
      '',
    );
  }
  return out.join('\n');
}
