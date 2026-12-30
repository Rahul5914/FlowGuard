// Loads and strictly validates flowguard.config.json.
//
// The config is the only place that names an origin or a command. It lives in the
// repository next to package.json and is reviewed like any other build script.
// Journey files can express neither, so a journey cannot run a command or send
// the browser to another site.

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { InfraError, errorMessage } from './util/errors.ts';

export const DEFAULT_CONFIG_FILE = 'flowguard.config.json';

export interface ServerConfig {
  /** Shell command that starts the app under test. */
  command: string;
  /** Absolute working directory for the command. */
  cwd: string;
  /** Path that answers once the app is ready. */
  readyPath: string;
  startTimeoutMs: number;
  env: Record<string, string>;
}

export interface Config {
  /** Absolute path of the config file, if one was found. */
  file: string | undefined;
  /** Directory that relative paths are resolved from. */
  baseDir: string;
  /** Origin of the app under test, for example http://127.0.0.1:3000. */
  origin: string | undefined;
  /** Additional origins the page may talk to (for example a local API). */
  allowedOrigins: string[];
  allowNonLocalOrigins: boolean;
  journeysDir: string;
  server: ServerConfig | undefined;
  report: { dir: string; screenshots: 'on-failure' | 'off'; maskFields: boolean };
  timeouts: { stepMs: number; journeyMs: number; settleMs: number };
}

export interface ConfigOverrides {
  configPath?: string;
  baseUrl?: string;
  journeysDir?: string;
  reportDir?: string;
}

const TOP_KEYS = [
  '$schema',
  '$comment',
  'baseUrl',
  'journeys',
  'allowedOrigins',
  'allowNonLocalOrigins',
  'server',
  'report',
  'timeouts',
] as const;
const SERVER_KEYS = ['command', 'cwd', 'readyPath', 'startTimeoutMs', 'env'] as const;
const REPORT_KEYS = ['dir', 'screenshots', 'maskFields'] as const;
const TIMEOUT_KEYS = ['stepMs', 'journeyMs', 'settleMs'] as const;

export const DEFAULTS = {
  journeys: 'journeys',
  reportDir: 'flowguard-report',
  stepMs: 5_000,
  journeyMs: 60_000,
  settleMs: 250,
  startTimeoutMs: 120_000,
} as const;

export function loadConfig(cwd: string, overrides: ConfigOverrides = {}): Config {
  let file: string | undefined;
  if (overrides.configPath) {
    file = path.resolve(cwd, overrides.configPath);
    if (!existsSync(file)) {
      throw new InfraError('config', `Config file not found: ${file}`, {
        hint: 'Check the --config path, or run "flowguard init" to create one.',
      });
    }
  } else {
    const candidate = path.join(cwd, DEFAULT_CONFIG_FILE);
    if (existsSync(candidate)) file = candidate;
  }

  let raw: Record<string, unknown> = {};
  if (file) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    } catch (error) {
      throw new InfraError('config', `${file} is not valid JSON: ${errorMessage(error)}`);
    }
    if (!isRecord(parsed)) throw new InfraError('config', `${file} must contain a JSON object.`);
    raw = parsed;
  }

  const baseDir = file ? path.dirname(file) : cwd;
  const problems: string[] = [];
  const unknownKeys = (value: Record<string, unknown>, allowed: readonly string[], where: string): void => {
    for (const key of Object.keys(value)) {
      if (!allowed.includes(key)) problems.push(`Unknown key "${key}" in ${where}. Allowed: ${allowed.join(', ')}.`);
    }
  };
  unknownKeys(raw, TOP_KEYS, 'the config');

  const allowNonLocalOrigins = readBoolean(raw.allowNonLocalOrigins, 'allowNonLocalOrigins', false, problems);

  const baseUrlInput = overrides.baseUrl ?? raw.baseUrl;
  let origin: string | undefined;
  if (baseUrlInput !== undefined) {
    const result = parseOrigin(baseUrlInput, allowNonLocalOrigins);
    if (typeof result === 'string') origin = result;
    else problems.push(`baseUrl: ${result.problem}`);
  }

  const allowedOrigins: string[] = [];
  if (raw.allowedOrigins !== undefined) {
    if (!Array.isArray(raw.allowedOrigins)) {
      problems.push('allowedOrigins must be a list of origins such as "http://127.0.0.1:8000".');
    } else {
      for (const entry of raw.allowedOrigins) {
        const result = parseOrigin(entry, allowNonLocalOrigins);
        if (typeof result === 'string') {
          if (!allowedOrigins.includes(result)) allowedOrigins.push(result);
        } else {
          problems.push(`allowedOrigins: ${result.problem}`);
        }
      }
    }
  }

  const journeysInput = overrides.journeysDir ?? raw.journeys ?? DEFAULTS.journeys;
  let journeysDir = path.resolve(baseDir, DEFAULTS.journeys);
  if (typeof journeysInput !== 'string' || journeysInput.trim() === '') {
    problems.push('journeys must be the path of the folder that holds your journey files.');
  } else {
    journeysDir = path.resolve(overrides.journeysDir ? cwd : baseDir, journeysInput);
  }

  let server: ServerConfig | undefined;
  if (raw.server !== undefined) {
    if (!isRecord(raw.server)) {
      problems.push('server must be an object with at least a "command".');
    } else {
      unknownKeys(raw.server, SERVER_KEYS, 'server');
      const command = raw.server.command;
      if (typeof command !== 'string' || command.trim() === '') {
        problems.push('server.command must be the command that starts your app, for example "npm run preview".');
      }
      const cwdInput = raw.server.cwd ?? '.';
      if (typeof cwdInput !== 'string') problems.push('server.cwd must be a folder path.');
      const readyPath = raw.server.readyPath ?? '/';
      if (typeof readyPath !== 'string' || !readyPath.startsWith('/') || readyPath.startsWith('//')) {
        problems.push('server.readyPath must be a path that starts with "/".');
      }
      const startTimeoutMs = readInteger(
        raw.server.startTimeoutMs,
        'server.startTimeoutMs',
        DEFAULTS.startTimeoutMs,
        1_000,
        600_000,
        problems,
      );
      const env: Record<string, string> = {};
      if (raw.server.env !== undefined) {
        if (!isRecord(raw.server.env)) {
          problems.push('server.env must be an object of text values.');
        } else {
          for (const [key, value] of Object.entries(raw.server.env)) {
            if (typeof value !== 'string') problems.push(`server.env.${key} must be text.`);
            else env[key] = value;
          }
        }
      }
      if (typeof command === 'string' && typeof cwdInput === 'string' && typeof readyPath === 'string') {
        server = { command: command.trim(), cwd: path.resolve(baseDir, cwdInput), readyPath, startTimeoutMs, env };
      }
    }
  }

  const report: Config['report'] = {
    dir: path.resolve(baseDir, DEFAULTS.reportDir),
    screenshots: 'on-failure',
    maskFields: false,
  };
  if (raw.report !== undefined) {
    if (!isRecord(raw.report)) {
      problems.push('report must be an object.');
    } else {
      unknownKeys(raw.report, REPORT_KEYS, 'report');
      if (raw.report.dir !== undefined) {
        if (typeof raw.report.dir !== 'string' || raw.report.dir.trim() === '') problems.push('report.dir must be a folder path.');
        else report.dir = path.resolve(baseDir, raw.report.dir);
      }
      if (raw.report.screenshots !== undefined) {
        if (raw.report.screenshots === 'on-failure' || raw.report.screenshots === 'off') {
          report.screenshots = raw.report.screenshots;
        } else {
          problems.push('report.screenshots must be "on-failure" or "off".');
        }
      }
      report.maskFields = readBoolean(raw.report.maskFields, 'report.maskFields', false, problems);
    }
  }
  if (overrides.reportDir) report.dir = path.resolve(cwd, overrides.reportDir);

  const timeouts: Config['timeouts'] = {
    stepMs: DEFAULTS.stepMs,
    journeyMs: DEFAULTS.journeyMs,
    settleMs: DEFAULTS.settleMs,
  };
  if (raw.timeouts !== undefined) {
    if (!isRecord(raw.timeouts)) {
      problems.push('timeouts must be an object.');
    } else {
      unknownKeys(raw.timeouts, TIMEOUT_KEYS, 'timeouts');
      timeouts.stepMs = readInteger(raw.timeouts.stepMs, 'timeouts.stepMs', DEFAULTS.stepMs, 500, 60_000, problems);
      timeouts.journeyMs = readInteger(
        raw.timeouts.journeyMs,
        'timeouts.journeyMs',
        DEFAULTS.journeyMs,
        1_000,
        600_000,
        problems,
      );
      timeouts.settleMs = readInteger(raw.timeouts.settleMs, 'timeouts.settleMs', DEFAULTS.settleMs, 0, 5_000, problems);
    }
  }

  if (problems.length > 0) {
    throw new InfraError('config', `Invalid configuration${file ? ` in ${file}` : ''}.`, { details: problems });
  }

  return { file, baseDir, origin, allowedOrigins, allowNonLocalOrigins, journeysDir, server, report, timeouts };
}

/**
 * Accepts an origin such as http://127.0.0.1:3000. Anything that is not on this
 * machine is refused unless the config explicitly opts in.
 */
export function parseOrigin(input: unknown, allowNonLocal: boolean): string | { problem: string } {
  if (typeof input !== 'string' || input.trim() === '') {
    return { problem: 'expected an origin such as "http://127.0.0.1:3000".' };
  }
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return { problem: `"${input}" is not a URL. Expected an origin such as "http://127.0.0.1:3000".` };
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { problem: `"${input}" must start with http:// or https://.` };
  }
  if (url.username !== '' || url.password !== '') {
    return { problem: 'credentials in the URL are not allowed.' };
  }
  if ((url.pathname !== '/' && url.pathname !== '') || url.search !== '' || url.hash !== '') {
    return {
      problem: `"${input}" must be an origin only (scheme, host and port). Put paths in the journey's "visit" steps.`,
    };
  }
  if (!allowNonLocal && !isLoopbackHost(url.hostname)) {
    return {
      problem:
        `"${url.host}" is not on this machine. FlowGuard only drives a local test server by default. ` +
        'Use localhost or 127.0.0.1, or set "allowNonLocalOrigins": true if you really mean to test a remote site.',
    };
  }
  return url.origin;
}

export function isLoopbackHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.localhost')) return true;
  if (host === '[::1]' || host === '::1') return true;
  return /^127(?:\.\d{1,3}){3}$/.test(host);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readBoolean(value: unknown, name: string, fallback: boolean, problems: string[]): boolean {
  if (value === undefined) return fallback;
  if (typeof value === 'boolean') return value;
  problems.push(`${name} must be true or false.`);
  return fallback;
}

function readInteger(
  value: unknown,
  name: string,
  fallback: number,
  min: number,
  max: number,
  problems: string[],
): number {
  if (value === undefined) return fallback;
  if (typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max) return value;
  problems.push(`${name} must be a whole number from ${min} to ${max}.`);
  return fallback;
}
