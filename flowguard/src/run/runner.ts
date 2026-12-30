// The "run" command: find journeys, start the app, drive the browser, report.

import path from 'node:path';

import { loadConfig } from '../config.ts';
import type { Config } from '../config.ts';
import { resolveViewport } from '../journey/steps.ts';
import type { ViewportSpec } from '../journey/steps.ts';
import { chainguardLines, insideChainguardChecks, repositoryRoot } from '../report/chainguard.ts';
import { printInfra, printIssues, printResult, printSummary } from '../report/console.ts';
import type { Output } from '../report/console.ts';
import { finalize, infraEntry, newReport } from '../report/model.ts';
import { prepareReportDir, writeReport } from '../report/write.ts';
import { settleWithin } from '../util/async.ts';
import { InfraError, errorMessage } from '../util/errors.ts';
import { displayPath, plural, slug } from '../util/text.ts';
import { TOOL_VERSION } from '../version.ts';
import { launchBrowser } from './browser.ts';
import type { LaunchedBrowser } from './browser.ts';
import { findJourneyFiles, journeysDigest, parseJourneyFiles } from './discover.ts';
import { startEgressGuard } from './egress.ts';
import type { EgressGuard } from './egress.ts';
import { runJourney } from './executor.ts';
import { probe, startServer } from './server.ts';
import type { RunningServer } from './server.ts';

export interface RunCommandOptions {
  cwd: string;
  out: Output;
  configPath?: string;
  baseUrl?: string;
  journeysDir?: string;
  reportDir?: string;
  /** Only run journeys whose name contains this text. */
  grep?: string;
  noServer: boolean;
  headed: boolean;
  chromiumPath?: string;
  annotations: 'auto' | 'chainguard' | 'off';
  /** How this process was started, to print a rerun command. */
  invocation: string;
}

export async function runCommand(options: RunCommandOptions): Promise<number> {
  const { out, cwd } = options;
  const startedAt = new Date();
  const report = newReport(startedAt);
  const annotate = options.annotations === 'chainguard' || (options.annotations === 'auto' && insideChainguardChecks());
  const absolutePaths = new Map<string, string>();
  const fileProblems: { path: string; line: number; message: string }[] = [];

  let config: Config | undefined;
  let reportDirReady = false;
  let server: RunningServer | undefined;
  let guard: EgressGuard | undefined;
  let launched: LaunchedBrowser | undefined;

  const cleanup = async (): Promise<void> => {
    const browser = launched?.browser;
    launched = undefined;
    if (browser) await settleWithin(browser.close(), 5_000);
    const g = guard;
    guard = undefined;
    if (g) {
      report.browserBlockedHosts = g.browserInitiated();
      await g.close().catch(() => {});
    }
    const s = server;
    server = undefined;
    if (s) await s.stop().catch(() => {});
  };
  const onSignal = (signal: NodeJS.Signals): void => {
    out.line(`\nInterrupted (${signal}). Stopping the browser and the app...`);
    void cleanup().finally(() => process.exit(signal === 'SIGINT' ? 130 : 143));
  };
  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);

  try {
    config = loadConfig(cwd, {
      ...(options.configPath ? { configPath: options.configPath } : {}),
      ...(options.baseUrl ? { baseUrl: options.baseUrl } : {}),
      ...(options.journeysDir ? { journeysDir: options.journeysDir } : {}),
      ...(options.reportDir ? { reportDir: options.reportDir } : {}),
    });
    const journeysDisplay = displayPath(config.journeysDir, cwd);
    report.journeys.dir = journeysDisplay;
    report.origin = config.origin ?? null;

    out.line(`FlowGuard ${TOOL_VERSION}`);

    // 1. Nothing to check is a pass, decided before any dependency, app or browser is touched.
    const files = findJourneyFiles(config.journeysDir);
    if (files.length === 0) {
      out.line(`SKIP  No journeys configured: no .yaml files in ${journeysDisplay}. The app and the browser were not started.`);
      out.line('      Add a journey file to that folder (see flowguard/README.md) to turn this check on.');
      finalize(report, startedAt);
      if (annotate) for (const line of chainguardLines({ report, absolutePaths, fileProblems, repoRoot: repositoryRoot(cwd) })) out.line(line);
      printSummary(out, report, undefined);
      return report.exitCode;
    }

    // 2. Every file must be valid before anything runs.
    report.journeys.files = files.length;
    report.journeys.digest = journeysDigest(files);
    out.line(`Journeys: ${journeysDisplay} (${plural(files.length, 'file')}, digest sha256:${report.journeys.digest.slice(0, 12)})`);
    const { loaded, problems } = await parseJourneyFiles(files);
    for (const item of loaded) {
      const shown = `${journeysDisplay}/${item.file.relative}`;
      absolutePaths.set(shown, item.file.path);
      if (item.warnings.length > 0) printIssues(out, shown, item.warnings, 'WARN');
      for (const warning of item.warnings) report.notes.push(`${shown}:${warning.line} ${warning.message}`);
    }
    if (problems.length > 0) {
      const count = problems.reduce((sum, problem) => sum + problem.issues.length, 0);
      for (const problem of problems) {
        const shown = `${journeysDisplay}/${problem.file.relative}`;
        printIssues(out, shown, problem.issues, 'ERROR');
        for (const issue of problem.issues) {
          fileProblems.push({ path: problem.file.path, line: issue.line, message: issue.hint ? `${issue.message} ${issue.hint}` : issue.message });
        }
      }
      throw new InfraError('journey_file', `${plural(count, 'problem')} in ${plural(problems.length, 'journey file')}. No journey was run.`, {
        hint: 'Fix the lines listed above. "flowguard validate" checks the files again without starting a browser.',
        details: problems.flatMap((problem) =>
          problem.issues.map((issue) => `${journeysDisplay}/${problem.file.relative}:${issue.line}:${issue.col} ${issue.message}`),
        ),
      });
    }

    let selected = loaded;
    if (options.grep) {
      const needle = options.grep.toLowerCase();
      selected = loaded.filter((item) => item.journey.name.toLowerCase().includes(needle));
      if (selected.length === 0) {
        throw new InfraError('usage', `--grep "${options.grep}" matches no journey.`, {
          details: [`Journeys: ${loaded.map((item) => `"${item.journey.name}"`).join(', ')}`],
        });
      }
      out.line(`Filter:   --grep "${options.grep}" selects ${plural(selected.length, 'journey')} of ${loaded.length}`);
    }

    if (!config.origin) {
      throw new InfraError('config', 'Journeys were found, but no test origin is configured.', {
        hint: 'Set "baseUrl" in flowguard.config.json (for example "http://127.0.0.1:3000"), or pass --base-url.',
      });
    }
    const origin = config.origin;
    out.line(`Origin:   ${origin}${config.allowedOrigins.length > 0 ? ` (also allowed: ${config.allowedOrigins.join(', ')})` : ''}`);

    prepareReportDir(config.report.dir);
    reportDirReady = true;

    // 3. The app.
    if (config.server && !options.noServer) {
      server = await startServer(config.server, origin, (line) => out.line(line));
    } else {
      const reachable = await probe(new URL(config.server?.readyPath ?? '/', origin).toString(), 3_000);
      if (!reachable.ok) {
        throw new InfraError('server', `Nothing healthy is answering at ${origin}.`, {
          hint: options.noServer
            ? 'You passed --no-server, so start the app yourself first.'
            : 'Start the app first, or add "server": { "command": "..." } to flowguard.config.json so FlowGuard starts it.',
          details: [reachable.status ? `It answered with HTTP ${reachable.status}.` : `Connection failed: ${reachable.error ?? 'no answer'}.`],
        });
      }
    }

    // 4. The browser, fenced in to the test origin.
    guard = await startEgressGuard([origin, ...config.allowedOrigins]);
    launched = await launchBrowser({
      ...(options.chromiumPath ? { executablePath: options.chromiumPath } : {}),
      headed: options.headed,
      proxy: guard.proxy,
    });
    report.browser = { name: 'chromium', version: launched.version, source: launched.source, playwright: launched.playwrightVersion };
    out.line(`Browser:  Chromium ${launched.version} (${launched.source}, playwright-core ${launched.playwrightVersion})`);
    out.line('');

    // 5. Journeys, one at a time, each in a fresh browser context. No retries.
    const reportDirDisplay = displayPath(config.report.dir, cwd);
    const usedNames = new Set<string>();
    for (const item of selected) {
      const shown = `${journeysDisplay}/${item.file.relative}`;
      for (const name of item.journey.viewports) {
        const viewport = resolveViewport(name) as ViewportSpec;
        let screenshotName: string | undefined;
        if (config.report.screenshots === 'on-failure') {
          const base = `${slug(item.file.relative.replace(/\.ya?ml$/i, ''))}--${slug(viewport.name, 20)}`;
          screenshotName = `${base}.png`;
          for (let n = 2; usedNames.has(screenshotName); n++) screenshotName = `${base}-${n}.png`;
          usedNames.add(screenshotName);
        }
        const result = await runJourney({
          browser: launched.browser,
          guard,
          origin,
          journey: item.journey,
          file: shown,
          viewport,
          timeouts: config.timeouts,
          maskFields: config.report.maskFields,
          ...(screenshotName ? { screenshotName, screenshotPath: path.join(config.report.dir, screenshotName) } : {}),
        });
        report.results.push(result);
        printResult(out, result, reportDirDisplay);
        if (result.status === 'failed' && !report.reproduce) {
          report.reproduce = `${options.invocation} --grep ${JSON.stringify(item.journey.name)}`;
        }
        if (result.status === 'error' && !launched.browser.isConnected()) {
          throw new InfraError('browser', 'The browser stopped working, so the remaining journeys were not run.', {
            details: [result.error ?? 'The browser process is gone.'],
          });
        }
      }
    }
  } catch (error) {
    const infra =
      error instanceof InfraError
        ? error
        : new InfraError('internal', `Unexpected error: ${errorMessage(error)}`, {
            details: error instanceof Error && error.stack ? error.stack.split('\n').slice(1, 6).map((line) => line.trim()) : [],
          });
    report.infrastructure.push(infraEntry(infra));
    out.line('');
    // Problems in journey files were already listed line by line above.
    printInfra(out, infra, infra.kind !== 'journey_file');
  } finally {
    process.removeListener('SIGINT', onSignal);
    process.removeListener('SIGTERM', onSignal);
    await cleanup();
  }

  finalize(report, startedAt);
  let reportDirDisplay: string | undefined;
  if (config && reportDirReady) {
    try {
      writeReport(config.report.dir, report);
      reportDirDisplay = displayPath(config.report.dir, cwd);
    } catch (error) {
      out.line(`WARN  The report files could not be written: ${errorMessage(error)}`);
    }
  }
  printSummary(out, report, reportDirDisplay);
  if (annotate) {
    for (const line of chainguardLines({ report, absolutePaths, fileProblems, repoRoot: repositoryRoot(cwd) })) out.line(line);
  }
  return report.exitCode;
}
