// Keeps the browser on the configured test origin.
//
// Two layers, so that a mistake in one does not open the network:
//
//  1. Chromium is started with a proxy that refuses everything, and only the
//     exact allowed host:port pairs bypass it. This is enforced by the browser's
//     network stack, so it also covers redirects, WebSockets, IP literals and
//     the browser's own background traffic.
//  2. A request filter in every browser context aborts requests to other origins
//     at the first hop.
//
// What a page asked for is recorded per browser context, so it can be attributed
// to a journey. What only the proxy saw is the browser's own traffic (update and
// account services of some Chromium builds); it is refused all the same and
// reported once per run, apart from the journeys.
//
// Only host names are recorded. Paths and query strings can carry user data.

import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { BrowserContext } from 'playwright-core';

export interface BlockedHost {
  host: string;
  count: number;
}

/** Requests to other origins made by the pages of one browser context. */
export interface ContextGuard {
  /** Number of blocked requests so far. Use with since(). */
  mark(): number;
  /** Hosts blocked after a mark, most frequent first. */
  since(mark: number): BlockedHost[];
  all(): BlockedHost[];
}

export interface EgressGuard {
  /** Value for Playwright's launch option "proxy". */
  readonly proxy: { server: string; bypass: string };
  readonly allowedOrigins: readonly string[];
  isAllowed(url: string): boolean;
  /** Installs the request filter on a context and starts recording for it. */
  protect(context: BrowserContext): Promise<ContextGuard>;
  /** How many requests the proxy refused in total. */
  refusedByProxy(): number;
  /** Hosts the proxy refused that no page asked for: the browser's own background traffic. */
  browserInitiated(): BlockedHost[];
  close(): Promise<void>;
}

const NETWORK_PROTOCOLS = new Set(['http:', 'https:', 'ws:', 'wss:']);

/** host:port for a proxy bypass rule. The port is always explicit. */
export function bypassRule(origin: string): string {
  const url = new URL(origin);
  const port = url.port || (url.protocol === 'https:' ? '443' : '80');
  return `${url.hostname}:${port}`;
}

/** Compares origins the way the bypass rule does: scheme-insensitive host and port. */
function hostAndPort(url: URL): string {
  const secure = url.protocol === 'https:' || url.protocol === 'wss:';
  return `${url.hostname}:${url.port || (secure ? '443' : '80')}`;
}

/** A label for a host: the port is shown only when it is not the usual one. */
export function hostLabel(target: string): string {
  try {
    if (target.includes('://')) return new URL(target).host;
    // CONNECT requests name "host:port".
    const url = new URL(`http://${target}`);
    return url.port === '443' || url.port === '' ? url.hostname : url.host;
  } catch {
    return target;
  }
}

function tally(hosts: string[]): BlockedHost[] {
  const counts = new Map<string, number>();
  for (const host of hosts) counts.set(host, (counts.get(host) ?? 0) + 1);
  return [...counts.entries()]
    .map(([host, count]) => ({ host, count }))
    .sort((a, b) => b.count - a.count || a.host.localeCompare(b.host));
}

export async function startEgressGuard(allowedOrigins: string[]): Promise<EgressGuard> {
  const allowed = new Set(allowedOrigins.map((origin) => hostAndPort(new URL(origin))));
  const refused: string[] = [];
  const askedByPages = new Set<string>();

  const server = http.createServer((request, response) => {
    refused.push(hostLabel(request.url ?? 'unknown'));
    response.writeHead(403, { 'content-type': 'text/plain; charset=utf-8', connection: 'close' });
    response.end('Blocked by the FlowGuard egress guard: this address is not the configured test origin.\n');
  });
  server.on('connect', (request, socket) => {
    refused.push(hostLabel(request.url ?? 'unknown'));
    socket.on('error', () => {});
    socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
  });
  server.on('clientError', (_error, socket) => {
    socket.destroy();
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const { port } = server.address() as AddressInfo;

  const isAllowed = (raw: string): boolean => {
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      return false;
    }
    if (!NETWORK_PROTOCOLS.has(url.protocol)) return true; // data:, blob:, about: never leave the machine
    return allowed.has(hostAndPort(url));
  };

  return {
    proxy: {
      server: `http://127.0.0.1:${port}`,
      // "<-loopback>" removes Chromium's implicit rule that localhost skips the
      // proxy, so other local ports are refused as well.
      bypass: ['<-loopback>', ...allowedOrigins.map(bypassRule)].join(','),
    },
    allowedOrigins,
    isAllowed,
    async protect(context) {
      const blocked: string[] = [];
      const note = (url: string): void => {
        if (isAllowed(url)) return;
        const host = hostLabel(url);
        blocked.push(host);
        askedByPages.add(host);
      };
      // Fires for every request a page issues, including each hop of a redirect.
      context.on('request', (request) => note(request.url()));
      context.on('page', (page) => page.on('websocket', (socket) => note(socket.url())));
      await context.route('**/*', async (route) => {
        if (isAllowed(route.request().url())) await route.fallback();
        else await route.abort('blockedbyclient');
      });
      return {
        mark: () => blocked.length,
        since: (mark) => tally(blocked.slice(mark)),
        all: () => tally(blocked),
      };
    },
    refusedByProxy: () => refused.length,
    browserInitiated: () => tally(refused.filter((host) => !askedByPages.has(host))),
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
