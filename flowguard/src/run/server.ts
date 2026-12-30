// Starts the app under test, waits until it answers, and stops it again.
//
// Readiness is decided by polling the app over HTTP, never by sleeping. The whole
// process tree is stopped at the end, on every platform, so a run leaves nothing
// behind.

import { spawn, spawnSync } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import http from 'node:http';
import https from 'node:https';

import type { ServerConfig } from '../config.ts';
import { InfraError } from '../util/errors.ts';
import { truncate } from '../util/text.ts';

export interface RunningServer {
  /** Stops the process tree. Safe to call more than once. */
  stop(): Promise<void>;
}

const POLL_INTERVAL_MS = 150;
const PROBE_TIMEOUT_MS = 2_000;
const LOG_TAIL_LINES = 25;

/** One HTTP request to see whether something answers. Any HTTP status counts. */
export function probe(url: string, timeoutMs = PROBE_TIMEOUT_MS): Promise<{ ok: boolean; status?: number; error?: string }> {
  return new Promise((resolve) => {
    const client = url.startsWith('https:') ? https : http;
    const request = client.get(url, { timeout: timeoutMs, headers: { accept: '*/*' } }, (response) => {
      response.resume();
      const status = response.statusCode ?? 0;
      // A server error means "something is there but not healthy yet".
      resolve({ ok: status > 0 && status < 500, status });
    });
    request.on('timeout', () => request.destroy(new Error('timed out')));
    request.on('error', (error) => resolve({ ok: false, error: error.message }));
  });
}

export async function waitUntilReady(
  url: string,
  timeoutMs: number,
  stillAlive: () => string | undefined,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let last = 'no response yet';
  for (;;) {
    const died = stillAlive();
    if (died) throw new Error(died);
    const result = await probe(url, Math.min(PROBE_TIMEOUT_MS, Math.max(250, deadline - Date.now())));
    if (result.ok) return;
    last = result.status ? `HTTP ${result.status}` : (result.error ?? last);
    if (Date.now() + POLL_INTERVAL_MS >= deadline) {
      throw new Error(`no healthy answer from ${url} within ${Math.round(timeoutMs / 1000)} s (last: ${last})`);
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
  }
}

export async function startServer(config: ServerConfig, origin: string, log: (line: string) => void): Promise<RunningServer> {
  const readyUrl = new URL(config.readyPath, origin).toString();

  const before = await probe(readyUrl, 1_000);
  if (before.ok) {
    throw new InfraError('server', `Something is already answering at ${origin} before the app was started.`, {
      hint:
        'Stop the other process so the check tests the code in this checkout, ' +
        'or pass --no-server to deliberately test a server you started yourself.',
    });
  }

  log(`Starting app: ${config.command}`);
  const tail: string[] = [];
  const remember = (chunk: Buffer): void => {
    for (const line of chunk.toString('utf8').split(/\r?\n/)) {
      if (line.trim() === '') continue;
      tail.push(truncate(line, 300));
      if (tail.length > LOG_TAIL_LINES) tail.shift();
    }
  };

  let child: ChildProcess;
  try {
    child = spawn(config.command, {
      cwd: config.cwd,
      shell: true,
      // Its own process group on POSIX, so the whole tree can be stopped.
      detached: process.platform !== 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, ...config.env },
      windowsHide: true,
    });
  } catch (error) {
    throw new InfraError('server', `The app could not be started: ${(error as Error).message}`, {
      hint: `Check "server.command" and "server.cwd" (${config.cwd}) in the FlowGuard config.`,
    });
  }
  child.stdout?.on('data', remember);
  child.stderr?.on('data', remember);

  let exit: { code: number | null; signal: NodeJS.Signals | null } | undefined;
  let spawnError: Error | undefined;
  child.on('exit', (code, signal) => {
    exit = { code, signal };
  });
  child.on('error', (error) => {
    spawnError = error;
  });

  const server: RunningServer = { stop: () => stopTree(child, () => exit !== undefined, readyUrl) };

  try {
    await waitUntilReady(readyUrl, config.startTimeoutMs, () => {
      if (spawnError) return `the command could not be run: ${spawnError.message}`;
      if (exit) return `the command exited early (${exit.signal ?? `exit code ${exit.code}`})`;
      return undefined;
    });
  } catch (error) {
    await server.stop();
    throw new InfraError('server', `The app did not become ready: ${(error as Error).message}.`, {
      hint:
        `Run "${config.command}" yourself in ${config.cwd} and make sure it serves ${readyUrl}. ` +
        'Adjust server.readyPath or server.startTimeoutMs if the app needs longer.',
      details: tail.length > 0 ? ['Last output of the command:', ...tail.map((line) => `  ${line}`)] : ['The command printed nothing.'],
    });
  }
  log(`App is ready at ${origin}`);
  return server;
}

async function stopTree(child: ChildProcess, hasExited: () => boolean, readyUrl: string): Promise<void> {
  if (child.pid === undefined) return;
  const pid = child.pid;

  // The shell that ran the command can exit before the server it started does,
  // so "stopped" means: the process is gone and the port no longer answers.
  const stopped = async (): Promise<boolean> => hasExited() && !(await probe(readyUrl, 500)).ok;

  if (process.platform === 'win32') {
    // /T takes the whole tree, /F does not wait for a console window to agree.
    spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
  } else {
    signalGroup(pid, 'SIGTERM');
  }
  if (await waitFor(stopped, 4_000)) return;

  if (process.platform !== 'win32') signalGroup(pid, 'SIGKILL');
  await waitFor(stopped, 3_000);
}

function signalGroup(pid: number, signal: NodeJS.Signals): void {
  try {
    process.kill(-pid, signal);
  } catch {
    try {
      process.kill(pid, signal);
    } catch {
      // Already gone.
    }
  }
}

async function waitFor(condition: () => Promise<boolean>, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await condition()) return true;
    await new Promise((resolve) => setTimeout(resolve, 75));
  }
  return condition();
}
