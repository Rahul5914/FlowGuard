// Command line entry point.

import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { loadConfig } from './config.ts';
import { doctorCommand } from './doctor.ts';
import { initCommand } from './init.ts';
import { printInfra, printIssues, stdout } from './report/console.ts';
import type { Output } from './report/console.ts';
import { findJourneyFiles, journeysDigest, parseJourneyFiles } from './run/discover.ts';
import type { JourneyFile } from './run/discover.ts';
import { runCommand } from './run/runner.ts';
import { InfraError, errorMessage } from './util/errors.ts';
import { displayPath, plural } from './util/text.ts';
import { EXIT, TOOL_VERSION } from './version.ts';

const HELP = `FlowGuard ${TOOL_VERSION}: replay user journeys and check that users can recover from mistakes.

Usage
  flowguard run       Run every journey against the local test app.
  flowguard validate  Check journey files without starting a browser.
  flowguard doctor    Check that this machine can run journeys (browser, fonts, egress guard).
  flowguard init      Write a starter flowguard.config.json and an example journey.
  flowguard schema    Print the JSON Schema of journey files (--write updates schema/journey.schema.json).

Options for run
  --config <file>       Config file (default: ./flowguard.config.json)
  --journeys <dir>      Folder with journey files (default: from config, else ./journeys)
  --base-url <origin>   Origin of the app under test, for example http://127.0.0.1:3000
  --grep <text>         Only run journeys whose name contains this text
  --no-server           Do not start the app; test a server that is already running
  --report-dir <dir>    Where report.json, summary.md and screenshots go
  --chromium <path>     Chromium or Chrome executable (or set FLOWGUARD_CHROMIUM_PATH)
  --headed              Show the browser window
  --annotations <mode>  auto (default), chainguard, or off

Options for validate
  flowguard validate [files or folders...] [--config <file>]

Options for init
  --base-url <origin>   Default http://127.0.0.1:3000
  --start "<command>"   Command that starts your app
  --force               Overwrite an existing config

Exit codes
  0  every journey passed, or no journeys are configured
  1  a journey failed: the app under test misbehaved (product regression)
  2  FlowGuard could not run: invalid config or journey file, missing browser, app did not start
`;

function invocation(cwd: string): string {
  const script = process.argv[1] ? displayPath(path.resolve(process.argv[1]), cwd) : 'flowguard/bin/flowguard.mjs';
  return `node ${/\s/.test(script) ? JSON.stringify(script) : script} run`;
}

export async function main(argv: string[], out: Output = stdout, cwd: string = process.cwd()): Promise<number> {
  const [command, ...rest] = argv;

  try {
    switch (command) {
      case undefined:
      case 'help':
      case '--help':
      case '-h':
        out.line(HELP);
        return EXIT.ok;

      case '--version':
      case '-v':
      case 'version':
        out.line(TOOL_VERSION);
        return EXIT.ok;

      case 'run': {
        const { values } = parse(rest, {
          config: { type: 'string' },
          journeys: { type: 'string' },
          'base-url': { type: 'string' },
          grep: { type: 'string' },
          'no-server': { type: 'boolean', default: false },
          'report-dir': { type: 'string' },
          chromium: { type: 'string' },
          headed: { type: 'boolean', default: false },
          annotations: { type: 'string', default: 'auto' },
        });
        const annotations = values.annotations;
        if (annotations !== 'auto' && annotations !== 'chainguard' && annotations !== 'off') {
          throw new InfraError('usage', `--annotations must be auto, chainguard or off (got "${String(annotations)}").`);
        }
        return await runCommand({
          cwd,
          out,
          noServer: values['no-server'] === true,
          headed: values.headed === true,
          annotations,
          invocation: invocation(cwd),
          ...(typeof values.config === 'string' ? { configPath: values.config } : {}),
          ...(typeof values.journeys === 'string' ? { journeysDir: values.journeys } : {}),
          ...(typeof values['base-url'] === 'string' ? { baseUrl: values['base-url'] } : {}),
          ...(typeof values.grep === 'string' ? { grep: values.grep } : {}),
          ...(typeof values['report-dir'] === 'string' ? { reportDir: values['report-dir'] } : {}),
          ...(typeof values.chromium === 'string' ? { chromiumPath: values.chromium } : {}),
        });
      }

      case 'validate': {
        const { values, positionals } = parse(rest, { config: { type: 'string' } }, true);
        return await validateCommand(out, cwd, positionals, typeof values.config === 'string' ? values.config : undefined);
      }

      case 'doctor': {
        const { values } = parse(rest, { chromium: { type: 'string' } });
        return await doctorCommand(out, typeof values.chromium === 'string' ? values.chromium : undefined);
      }

      case 'init': {
        const { values } = parse(rest, {
          'base-url': { type: 'string' },
          start: { type: 'string' },
          force: { type: 'boolean', default: false },
        });
        return initCommand({
          cwd,
          out,
          force: values.force === true,
          ...(typeof values['base-url'] === 'string' ? { baseUrl: values['base-url'] } : {}),
          ...(typeof values.start === 'string' ? { startCommand: values.start } : {}),
        });
      }

      case 'schema': {
        const { values } = parse(rest, { write: { type: 'boolean', default: false } });
        const { journeyJsonSchema } = await import('./journey/schema.ts');
        const text = `${JSON.stringify(journeyJsonSchema(), null, 2)}\n`;
        if (values.write === true) {
          const target = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'schema', 'journey.schema.json');
          mkdirSync(path.dirname(target), { recursive: true });
          writeFileSync(target, text);
          out.line(`Wrote ${displayPath(target, cwd)}`);
        } else {
          out.line(text.trimEnd());
        }
        return EXIT.ok;
      }

      default:
        throw new InfraError('usage', `Unknown command "${command}".`, { hint: 'Run "flowguard help" to see the commands.' });
    }
  } catch (error) {
    const infra =
      error instanceof InfraError ? error : new InfraError('internal', `Unexpected error: ${errorMessage(error)}`);
    printInfra(out, infra);
    return EXIT.infrastructure;
  }
}

type OptionSpec = Record<string, { type: 'string' | 'boolean'; default?: string | boolean }>;

function parse(args: string[], options: OptionSpec, allowPositionals = false) {
  try {
    return parseArgs({ args, options, allowPositionals, strict: true });
  } catch (error) {
    throw new InfraError('usage', errorMessage(error), { hint: 'Run "flowguard help" to see the options.' });
  }
}

async function validateCommand(out: Output, cwd: string, targets: string[], configPath: string | undefined): Promise<number> {
  out.line(`FlowGuard ${TOOL_VERSION} validate`);
  let files: JourneyFile[] = [];
  // Only a whole journeys folder has a digest that can be compared with "run".
  let digest: string | undefined;

  if (targets.length === 0) {
    const config = loadConfig(cwd, configPath ? { configPath } : {});
    files = findJourneyFiles(config.journeysDir);
    const label = displayPath(config.journeysDir, cwd);
    if (files.length === 0) {
      out.line(`SKIP  No .yaml files in ${label}. Nothing to validate.`);
      return EXIT.ok;
    }
    digest = journeysDigest(files);
    files = files.map((file) => ({ ...file, relative: `${label}/${file.relative}` }));
  } else {
    for (const target of targets) {
      const absolute = path.resolve(cwd, target);
      if (!existsSync(absolute)) throw new InfraError('usage', `Not found: ${target}`);
      if (statSync(absolute).isDirectory()) {
        const shown = displayPath(absolute, cwd);
        files.push(...findJourneyFiles(absolute).map((file) => ({ ...file, relative: `${shown}/${file.relative}` })));
      } else {
        files.push({ path: absolute, relative: displayPath(absolute, cwd), text: readFileSync(absolute, 'utf8').replace(/^\uFEFF/, '') });
      }
    }
    if (files.length === 0) {
      out.line('SKIP  No .yaml files found in the given paths. Nothing to validate.');
      return EXIT.ok;
    }
  }

  const { loaded, problems } = await parseJourneyFiles(files);
  for (const item of loaded) {
    out.line(`OK    ${item.file.relative}  "${item.journey.name}"  ${plural(item.journey.steps.length, 'step')}  [${item.journey.viewports.join(', ')}]`);
    printIssues(out, item.file.relative, item.warnings, 'WARN');
  }
  for (const problem of problems) printIssues(out, problem.file.relative, problem.issues, 'ERROR');

  out.line('');
  if (problems.length > 0) {
    const count = problems.reduce((sum, problem) => sum + problem.issues.length, 0);
    out.line(`Result:  INVALID, ${plural(count, 'problem')} in ${plural(problems.length, 'file')} (exit ${EXIT.infrastructure})`);
    return EXIT.infrastructure;
  }
  out.line(`Result:  VALID, ${plural(loaded.length, 'journey file')}${digest ? `, digest sha256:${digest.slice(0, 12)}` : ''} (exit ${EXIT.ok})`);
  return EXIT.ok;
}
