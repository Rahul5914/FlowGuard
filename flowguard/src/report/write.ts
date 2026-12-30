// Writes report.json and summary.md into the report folder.

import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { InfraError, errorMessage } from '../util/errors.ts';
import { renderMarkdown } from './markdown.ts';
import type { Report } from './model.ts';

export const REPORT_FILE = 'report.json';
export const SUMMARY_FILE = 'summary.md';
const MARKER = '.flowguard-report';

/**
 * Creates the report folder and removes results of an earlier run, so stale
 * evidence is never mistaken for fresh evidence. Only folders that FlowGuard
 * created itself (they contain a marker file) are cleaned.
 */
export function prepareReportDir(dir: string): void {
  try {
    if (existsSync(dir)) {
      if (existsSync(path.join(dir, MARKER))) {
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
          if (!entry.isFile()) continue;
          if (entry.name === REPORT_FILE || entry.name === SUMMARY_FILE || entry.name.endsWith('.png')) {
            rmSync(path.join(dir, entry.name), { force: true });
          }
        }
      }
    } else {
      mkdirSync(dir, { recursive: true });
    }
    writeFileSync(
      path.join(dir, MARKER),
      'This folder holds local FlowGuard results. Screenshots may show whatever was on screen. Do not commit it.\n',
    );
  } catch (error) {
    throw new InfraError('report', `The report folder could not be prepared: ${dir}`, { details: [errorMessage(error)] });
  }
}

export function writeReport(dir: string, report: Report): void {
  writeFileSync(path.join(dir, REPORT_FILE), `${JSON.stringify(report, null, 2)}\n`);
  writeFileSync(path.join(dir, SUMMARY_FILE), `${renderMarkdown(report)}\n`);
}
