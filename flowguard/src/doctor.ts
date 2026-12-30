// "flowguard doctor": proves, step by step, that this machine can run journeys.
//
// It is meant to be the first thing a CI check runs, so that a missing browser
// library or font shows up as a clear infrastructure message instead of a
// confusing journey failure later.

import http from 'node:http';
import type { AddressInfo } from 'node:net';

import type { Output } from './report/console.ts';
import { launchBrowser } from './run/browser.ts';
import { startEgressGuard } from './run/egress.ts';
import { InfraError, errorMessage } from './util/errors.ts';
import { EXIT, TOOL_VERSION } from './version.ts';

const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>FlowGuard doctor</title></head>
<body><main><h1 id="probe">FlowGuard doctor</h1><label for="f">Probe field</label><input id="f" value="ok"></main></body></html>`;

export async function doctorCommand(out: Output, chromiumPath: string | undefined): Promise<number> {
  out.line(`FlowGuard ${TOOL_VERSION} doctor`);
  let failures = 0;
  const pass = (name: string, detail: string): void => out.line(`OK    ${name}: ${detail}`);
  const fail = (name: string, detail: string, hint?: string): void => {
    failures += 1;
    out.line(`ERROR ${name}: ${detail}`);
    if (hint) out.line(`      Hint      ${hint}`);
  };

  pass('Node.js', `${process.version} on ${process.platform} ${process.arch}`);

  try {
    await import('yaml');
    pass('Dependency "yaml"', 'installed');
  } catch {
    fail('Dependency "yaml"', 'not installed', 'Run "npm ci" inside the flowguard folder.');
  }

  // A page on this machine, like the app under test will be, and a second local
  // server that stands in for "somewhere else". If the second one ever receives
  // a request, the egress guard has a hole.
  let outsideHits = 0;
  const outside = http.createServer((_request, response) => {
    outsideHits += 1;
    response.writeHead(200, { 'content-type': 'text/plain', 'access-control-allow-origin': '*' });
    response.end('outside');
  });
  await new Promise<void>((resolve) => outside.listen(0, '127.0.0.1', () => resolve()));
  const outsideOrigin = `http://127.0.0.1:${(outside.address() as AddressInfo).port}`;

  const server = http.createServer((request, response) => {
    if (request.url === '/leave') {
      response.writeHead(302, { location: `${outsideOrigin}/` });
      response.end();
      return;
    }
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    response.end(PAGE);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const guard = await startEgressGuard([origin]);

  try {
    const launched = await launchBrowser({ ...(chromiumPath ? { executablePath: chromiumPath } : {}), proxy: guard.proxy });
    pass('Browser', `Chromium ${launched.version} started (${launched.source}, ${launched.origin}, playwright-core ${launched.playwrightVersion})`);
    try {
      const context = await launched.browser.newContext({ serviceWorkers: 'block' });
      const requests = await guard.protect(context);
      const page = await context.newPage();

      const response = await page.goto(`${origin}/`, { timeout: 15_000 });
      if (response?.status() === 200) pass('Loopback', `the browser reached a page served on ${origin}`);
      else fail('Loopback', `the browser got HTTP ${response?.status() ?? 'no response'} from ${origin}`);

      const box = await page.locator('#probe').boundingBox();
      const textWidth = await page.locator('#probe').evaluate((element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        return range.getBoundingClientRect().width;
      });
      if (box && box.height > 0 && textWidth > 0) {
        pass('Text rendering', `text is laid out (${Math.round(textWidth)} px wide), so visibility checks are meaningful`);
      } else {
        fail(
          'Text rendering',
          'text has no size, which usually means the machine has no usable fonts',
          'Install a font package. In Chainguard Checks, add one to environment.packages.',
        );
      }

      const field = page.getByLabel('Probe field', { exact: true });
      if ((await field.count()) === 1 && (await field.inputValue()) === 'ok') pass('Accessible locators', 'a field was found by its label');
      else fail('Accessible locators', 'a labelled field could not be found');

      const refusedBefore = guard.refusedByProxy();
      await page.evaluate(async (url) => {
        try {
          await fetch(url, { mode: 'no-cors' });
        } catch {
          // Expected: the request is refused.
        }
      }, `${outsideOrigin}/`);
      await page.goto(`${origin}/leave`, { timeout: 15_000 }).catch(() => undefined);
      // The direct request is stopped by the request filter, the redirect by the proxy.
      const attempts = requests.all().reduce((sum, entry) => sum + entry.count, 0);
      const refused = guard.refusedByProxy() - refusedBefore;
      if (outsideHits === 0 && attempts >= 2 && refused >= 1) {
        pass('Egress guard', `a direct request and a redirect to another local server were both refused (${attempts} attempts, 0 delivered)`);
      } else {
        fail(
          'Egress guard',
          `${outsideHits} request(s) reached a server outside the test origin (${attempts} attempts seen, ${refused} refused by the proxy)`,
          'Please report this. Do not point FlowGuard at pages you do not trust until it is fixed.',
        );
      }
      await context.close();
    } finally {
      await launched.browser.close().catch(() => {});
    }
  } catch (error) {
    if (error instanceof InfraError) {
      fail('Browser', error.message, error.hint);
      for (const detail of error.details) out.line(`      ${detail}`);
    } else {
      fail('Browser', errorMessage(error));
    }
  } finally {
    await guard.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await new Promise<void>((resolve) => outside.close(() => resolve()));
  }

  out.line('');
  if (failures === 0) {
    out.line(`Result:  READY (exit ${EXIT.ok})`);
    return EXIT.ok;
  }
  out.line(`Result:  NOT READY, ${failures} infrastructure problem(s) (exit ${EXIT.infrastructure})`);
  return EXIT.infrastructure;
}
