// Runs one journey in one viewport, in a fresh browser context.
//
// Waiting is always for something observable (an element, a value, a path) with
// a bounded timeout. There are no fixed sleeps and no retries of a failed step.

import type { Browser, BrowserContext, Locator, Page } from 'playwright-core';

import { DEFAULT_SNAPSHOT_NAME, STEP_DEFS, describeStep } from '../journey/steps.ts';
import type { Action, ParsedJourney, ParsedStep, ViewportSpec } from '../journey/steps.ts';
import { settleWithin, sleep } from '../util/async.ts';
import { errorMessage } from '../util/errors.ts';
import { oneLine, truncate } from '../util/text.ts';
import type { BlockedHost, ContextGuard, EgressGuard } from './egress.ts';
import { StepFailure, diagnose } from './failure.ts';
import type { Diagnosis, FieldChange } from './failure.ts';

export type StepStatus = 'passed' | 'failed' | 'not_run';

export interface StepResult {
  /** 1-based position in the journey. */
  index: number;
  /** Line in the journey file. */
  line: number;
  action: Action;
  summary: string;
  status: StepStatus;
  durationMs: number;
}

export interface FailureReport extends Diagnosis {
  step: StepResult;
  /** Path of the page when the step failed. Query strings are left out. */
  pagePath: string;
  /** File name of the screenshot inside the report folder, if one was taken. */
  screenshot?: string;
  /** Why no screenshot exists, if taking one failed. */
  screenshotError?: string;
  /** Uncaught errors the page threw during the journey (first few, shortened). */
  pageErrors: string[];
}

export interface RunResult {
  journey: string;
  goal: string;
  /** Journey file, as shown to the user. */
  file: string;
  viewport: ViewportSpec;
  status: 'passed' | 'failed' | 'error';
  durationMs: number;
  steps: StepResult[];
  failure?: FailureReport;
  /** Set when status is "error": the browser itself broke, not the app. */
  error?: string;
  /** Requests to other origins that were blocked during this run. */
  blockedHosts: BlockedHost[];
}

export interface RunOptions {
  browser: Browser;
  guard: EgressGuard;
  origin: string;
  journey: ParsedJourney;
  file: string;
  viewport: ViewportSpec;
  timeouts: { stepMs: number; journeyMs: number; settleMs: number };
  /** Absolute path for a failure screenshot, or undefined to take none. */
  screenshotPath?: string;
  screenshotName?: string;
  maskFields: boolean;
}

interface FieldState {
  kind: 'value' | 'checked' | 'unsupported';
  value: string;
}

interface Snapshot {
  line: number;
  fields: Map<string, FieldState>;
}

class Budget {
  private readonly deadline: number;
  readonly total: number;
  private readonly started = Date.now();
  constructor(ms: number) {
    this.total = Math.max(0, ms);
    this.deadline = this.started + this.total;
  }
  left(): number {
    return Math.max(1, this.deadline - Date.now());
  }
  expired(): boolean {
    return Date.now() >= this.deadline;
  }
  spent(): number {
    return Date.now() - this.started;
  }
}

const POLL_MS = 50;
const BROWSER_GONE = /Target page, context or browser has been closed|Browser has been closed|Target closed|browser has disconnected/i;

export async function runJourney(options: RunOptions): Promise<RunResult> {
  const { browser, guard, journey, viewport, timeouts } = options;
  const started = Date.now();
  const steps: StepResult[] = journey.steps.map((step, i) => ({
    index: i + 1,
    line: step.line,
    action: step.action,
    summary: describeStep(step),
    status: 'not_run',
    durationMs: 0,
  }));
  const result: RunResult = {
    journey: journey.name,
    goal: journey.goal,
    file: options.file,
    viewport,
    status: 'passed',
    durationMs: 0,
    steps,
    blockedHosts: [],
  };

  let context: BrowserContext | undefined;
  let requests: ContextGuard | undefined;
  try {
    context = await browser.newContext({
      viewport: { width: viewport.width, height: viewport.height },
      ...(viewport.mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}),
      // Fixed surroundings, so a journey behaves the same on every machine.
      locale: 'en-US',
      timezoneId: 'UTC',
      colorScheme: 'light',
      reducedMotion: 'reduce',
      // A service worker could answer requests without the request filter seeing them.
      serviceWorkers: 'block',
      acceptDownloads: false,
    });
    requests = await guard.protect(context);
    context.setDefaultTimeout(timeouts.stepMs);
    context.setDefaultNavigationTimeout(timeouts.stepMs);

    const page = await context.newPage();
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => {
      if (pageErrors.length < 3) pageErrors.push(truncate(oneLine(error.message), 200));
    });

    const journeyBudget = new Budget(timeouts.journeyMs);
    const snapshots = new Map<string, Snapshot>();
    const run = new JourneyRun(page, guard, requests, options.origin, snapshots, timeouts.settleMs);

    for (let i = 0; i < journey.steps.length; i++) {
      const step = journey.steps[i]!;
      const record = steps[i]!;
      const stepStarted = Date.now();
      const stepMark = requests.mark();
      let diagnosis: Diagnosis | undefined;

      try {
        if (journeyBudget.expired()) throw new StepFailure(diagnose.journeyTimeout(timeouts.journeyMs));
        const budget = new Budget(Math.min(timeouts.stepMs, journeyBudget.left()));
        const previous = i > 0 ? `line ${journey.steps[i - 1]!.line}, ${steps[i - 1]!.summary}` : undefined;
        await run.execute(step, budget, previous);
        run.assertOnTestOrigin(stepMark);
      } catch (error) {
        if (BROWSER_GONE.test(errorMessage(error)) && !(error instanceof StepFailure)) throw error;
        diagnosis = error instanceof StepFailure ? error.diagnosis : diagnose.unexpected(firstLine(error));
      }

      record.durationMs = Date.now() - stepStarted;
      if (!diagnosis) {
        record.status = 'passed';
        continue;
      }

      record.status = 'failed';
      result.status = 'failed';
      const failure: FailureReport = { ...diagnosis, step: record, pagePath: pagePathOf(page), pageErrors };
      if (options.screenshotPath && options.screenshotName) {
        try {
          await page.screenshot({
            path: options.screenshotPath,
            fullPage: true,
            animations: 'disabled',
            timeout: 5_000,
            ...(options.maskFields
              ? { mask: [page.locator('input, textarea, select, [contenteditable]')], maskColor: '#3b3b3b' }
              : {}),
          });
          failure.screenshot = options.screenshotName;
        } catch (error) {
          // A missing picture must never replace the real reason for the failure.
          failure.screenshotError = truncate(firstLine(error), 200);
        }
      }
      result.failure = failure;
      break;
    }
  } catch (error) {
    result.status = 'error';
    result.error = truncate(firstLine(error), 300);
  } finally {
    if (context) await settleWithin(context.close(), 5_000);
    result.blockedHosts = requests?.all() ?? [];
    result.durationMs = Date.now() - started;
  }
  return result;
}

/**
 * Knows whether the page is in the middle of loading another document.
 *
 * A click can start a full page load (a classic form post). Until the new
 * document has arrived, the old one is still there and still answers questions,
 * so an assertion could pass against a page the user is about to leave. Every
 * step therefore waits for a pending load of the main document first.
 */
class NavigationWatch {
  private pending = false;

  constructor(page: Page) {
    const isMainDocument = (request: { isNavigationRequest(): boolean; frame(): unknown }): boolean => {
      try {
        return request.isNavigationRequest() && request.frame() === page.mainFrame();
      } catch {
        return false;
      }
    };
    page.on('request', (request) => {
      if (isMainDocument(request)) this.pending = true;
    });
    // The new document is parsed: its fields can be read.
    page.on('domcontentloaded', () => {
      this.pending = false;
    });
    page.on('requestfailed', (request) => {
      if (isMainDocument(request)) this.pending = false;
    });
    // Answers that never become a document.
    page.on('response', (response) => {
      if (isMainDocument(response.request()) && (response.status() === 204 || response.status() === 205)) this.pending = false;
    });
    page.on('download', () => {
      this.pending = false;
    });
  }

  async settle(budget: Budget): Promise<void> {
    while (this.pending && !budget.expired()) await sleep(20);
  }
}

class JourneyRun {
  private readonly page: Page;
  private readonly guard: EgressGuard;
  private readonly requests: ContextGuard;
  private readonly origin: string;
  private readonly snapshots: Map<string, Snapshot>;
  private readonly settleMs: number;
  private readonly navigation: NavigationWatch;

  constructor(page: Page, guard: EgressGuard, requests: ContextGuard, origin: string, snapshots: Map<string, Snapshot>, settleMs: number) {
    this.page = page;
    this.navigation = new NavigationWatch(page);
    this.guard = guard;
    this.requests = requests;
    this.origin = origin;
    this.snapshots = snapshots;
    this.settleMs = settleMs;
  }

  async execute(step: ParsedStep, budget: Budget, previous: string | undefined): Promise<void> {
    // Never act on, or judge, a document that is on its way out.
    await this.navigation.settle(budget);
    await this.perform(step, budget, previous);
    if (STEP_DEFS[step.action].group === 'action' && step.action !== 'visit') {
      // One round trip to the page, so that a load started by this action has
      // been reported before the next step looks at the page.
      await this.page.evaluate(() => undefined).catch(() => {});
      await this.navigation.settle(budget);
    }
  }

  private async perform(step: ParsedStep, budget: Budget, previous: string | undefined): Promise<void> {
    const { page } = this;
    switch (step.action) {
      case 'visit':
        return this.visit(step.path, budget);

      case 'fill': {
        const field = await this.field(step.label, budget);
        return this.act(`field "${step.label}"`, budget, () => field.fill(step.value, { timeout: budget.left() }), {
          label: step.label,
          wanted: 'a text field',
          suggestion: 'Use "select" for a dropdown, and "check" or "uncheck" for a checkbox.',
        });
      }

      case 'select': {
        const field = await this.field(step.label, budget);
        try {
          await field.selectOption({ label: step.option }, { timeout: budget.left() });
        } catch (error) {
          const message = errorMessage(error);
          if (/not a <select>|Element is not a/i.test(message)) {
            throw new StepFailure(
              diagnose.unsupportedField(step.label, 'a dropdown (<select>)', 'Use "fill" for a text field, or "click" for a custom listbox.'),
            );
          }
          if (isTimeout(error)) {
            const available = await safely(
              () =>
                field.evaluate((element) =>
                  element instanceof HTMLSelectElement
                    ? Array.from(element.options, (option) => (option.textContent ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean)
                    : [],
                ),
              [] as string[],
            );
            if (!available.includes(step.option)) {
              throw new StepFailure(diagnose.optionNotFound(step.label, step.option, available.slice(0, 15)));
            }
            throw new StepFailure(diagnose.notActionable(`select "${step.label}"`, actionabilityReason(message), budget.spent()));
          }
          throw error;
        }
        return;
      }

      case 'check':
      case 'uncheck': {
        const field = await this.field(step.label, budget);
        const wanted = step.action === 'check';
        return this.act(`control "${step.label}"`, budget, () => field.setChecked(wanted, { timeout: budget.left() }), {
          label: step.label,
          wanted: 'a checkbox, radio button or switch',
          suggestion: 'Use "fill" for a text field, or "click" for a button.',
        });
      }

      case 'click': {
        const control = await this.one(
          page.getByRole(step.role, { name: step.name, exact: true }),
          budget,
          `${step.role} named "${step.name}"`,
          async () =>
            diagnose.controlNotFound(step.role, step.name, pagePathOf(page), budget.spent(), await this.namesWithRole(step.role)),
        );
        return this.act(`${step.role} "${step.name}"`, budget, () => control.click({ timeout: budget.left() }));
      }

      case 'press': {
        if (step.label === undefined) {
          await page.keyboard.press(step.key);
          return;
        }
        const field = await this.field(step.label, budget);
        return this.act(`field "${step.label}"`, budget, () => field.press(step.key, { timeout: budget.left() }));
      }

      case 'expectText': {
        const visible = page.getByText(step.text).filter({ visible: true }).first();
        try {
          await visible.waitFor({ state: 'visible', timeout: budget.left() });
        } catch (error) {
          if (!isTimeout(error)) throw error;
          const present = await safely(() => page.getByText(step.text).count(), 0);
          throw new StepFailure(diagnose.textNotVisible(step.text, pagePathOf(page), budget.spent(), present > 0, previous));
        }
        return;
      }

      case 'expectNoText': {
        const gone = await this.poll(
          async () => (await page.getByText(step.text).filter({ visible: true }).count()) === 0,
          (value) => value,
          budget,
        );
        if (!gone.ok) throw new StepFailure(diagnose.textStillVisible(step.text, pagePathOf(page), budget.spent()));
        return;
      }

      case 'expectValue': {
        const field = await this.field(step.label, budget);
        const outcome = await this.poll(
          () => readField(field),
          (state) => matchesExpectedValue(state, step.value),
          budget,
        );
        if (!outcome.ok) {
          const empty = outcome.last.kind !== 'unsupported' && outcome.last.value === '';
          throw new StepFailure(diagnose.valueMismatch(step.label, empty ? 'empty' : 'different', budget.spent()));
        }
        return;
      }

      case 'expectFocused': {
        const field = await this.field(step.label, budget);
        const outcome = await this.poll(
          () => field.evaluate((element) => element === document.activeElement),
          (focused) => focused,
          budget,
        );
        if (!outcome.ok) {
          const focusedOn = await safely(() => page.evaluate(describeActiveElement), 'an unknown element');
          throw new StepFailure(diagnose.focusMismatch(step.label, focusedOn, budget.spent()));
        }
        return;
      }

      case 'expectPath': {
        const expected = new URL(step.path, this.origin).pathname;
        const outcome = await this.poll(
          async () => pagePathOf(page),
          (actual) => actual === expected,
          budget,
        );
        if (!outcome.ok) throw new StepFailure(diagnose.pathMismatch(expected, outcome.last, budget.spent()));
        return;
      }

      case 'rememberFields': {
        const fields = new Map<string, FieldState>();
        for (const label of step.fields) {
          const field = await this.field(label, budget);
          const state = await readField(field);
          if (state.kind === 'unsupported') {
            throw new StepFailure(
              diagnose.unsupportedField(label, 'a form field whose value can be read', 'Remember text fields, dropdowns, checkboxes and radio buttons.'),
            );
          }
          fields.set(label, state);
        }
        this.snapshots.set(step.as ?? DEFAULT_SNAPSHOT_NAME, { line: step.line, fields });
        return;
      }

      case 'expectFieldsKept':
        return this.expectFieldsKept(step.as ?? DEFAULT_SNAPSHOT_NAME, budget);
    }
  }

  /** Fails the step when the page has left the configured origin. */
  assertOnTestOrigin(stepMark: number): void {
    const url = this.page.url();
    if (url === '' || url === 'about:blank') return;
    const blocked = this.requests.since(stepMark).map((entry) => entry.host);
    if (url.startsWith('chrome-error://')) {
      throw new StepFailure(diagnose.leftTestOrigin(blocked[0] ?? 'an address that could not be loaded', blocked));
    }
    if (!this.guard.isAllowed(url)) {
      throw new StepFailure(diagnose.leftTestOrigin(safeHost(url), blocked));
    }
  }

  private async visit(path: string, budget: Budget): Promise<void> {
    const target = new URL(path, this.origin).toString();
    let status: number | undefined;
    try {
      const response = await this.page.goto(target, { waitUntil: 'load', timeout: budget.left() });
      status = response?.status();
    } catch (error) {
      const message = errorMessage(error);
      const netError = /net::[A-Z_]+/.exec(message)?.[0];
      const reason = isTimeout(error)
        ? `The page did not finish loading within ${Math.round(budget.total / 100) / 10} s.`
        : netError
          ? `The browser could not load it (${netError}).`
          : truncate(firstLine(error), 200);
      throw new StepFailure(diagnose.navigationFailed(path, reason));
    }
    // A redirect may have carried the page somewhere else; say that, not "HTTP 403".
    if (!this.guard.isAllowed(this.page.url())) return;
    if (status !== undefined && status >= 400) {
      throw new StepFailure(diagnose.navigationFailed(path, `The server answered with HTTP ${status}.`));
    }
  }

  private async expectFieldsKept(name: string, budget: Budget): Promise<void> {
    const snapshot = this.snapshots.get(name);
    if (!snapshot) {
      // The parser rejects this, so it can only happen when a remember step was skipped.
      throw new StepFailure(diagnose.unexpected(`No fields were remembered${name === DEFAULT_SNAPSHOT_NAME ? '' : ` as "${name}"`}.`));
    }
    const labels = [...snapshot.fields.keys()];

    const compare = async (): Promise<FieldChange[]> => {
      const changes: FieldChange[] = [];
      for (const [label, before] of snapshot.fields) {
        const locator = this.page.getByLabel(label, { exact: true });
        const count = await locator.count();
        if (count !== 1) {
          changes.push({ label, change: 'missing' });
          continue;
        }
        const after = await readField(locator);
        if (after.kind === before.kind && after.value === before.value) continue;
        if (before.kind === 'checked') changes.push({ label, change: after.value === '1' ? 'ticked' : 'unticked' });
        else changes.push({ label, change: after.value === '' ? 'became_empty' : 'changed' });
      }
      return changes;
    };

    // The previous step proved the app has reacted. Fields that are being
    // re-rendered get the step's time budget to come back before they count as missing.
    // A deferred form post can replace the DOM during the stability window
    // too. Apply the same bounded retry to every read, not just the first.
    const compareReady = async (): Promise<FieldChange[]> => {
      let current = await compare();
      while (current.some(change => change.change === 'missing') && !budget.expired()) {
        await sleep(POLL_MS);
        await this.navigation.settle(budget);
        current = await compare();
      }
      return current;
    };
    let changes = await compareReady();
    if (changes.length > 0) throw new StepFailure(diagnose.fieldsLost(labels, snapshot.line, changes));

    // "Nothing changed" has to hold for a moment, or a reset that lands one
    // frame later would slip through.
    const settle = new Budget(Math.min(this.settleMs, budget.left()));
    while (this.settleMs > 0 && !settle.expired()) {
      await sleep(POLL_MS);
      // If the page started loading another document in the meantime (a form that
      // submits a moment after the click), judge that document, not the one it replaces.
      await this.navigation.settle(budget);
      changes = await compareReady();
      if (changes.length > 0) throw new StepFailure(diagnose.fieldsLost(labels, snapshot.line, changes));
    }
  }

  private field(label: string, budget: Budget): Promise<Locator> {
    return this.one(this.page.getByLabel(label, { exact: true }), budget, `field labelled "${label}"`, async () =>
      diagnose.fieldNotFound(label, pagePathOf(this.page), budget.spent(), await this.fieldLabels()),
    );
  }

  /** Waits for exactly one matching element. */
  private async one(locator: Locator, budget: Budget, what: string, missing: () => Promise<Diagnosis>): Promise<Locator> {
    try {
      await locator.first().waitFor({ state: 'attached', timeout: budget.left() });
    } catch (error) {
      if (!isTimeout(error)) throw error;
      throw new StepFailure(await missing());
    }
    const count = await locator.count();
    if (count > 1) throw new StepFailure(diagnose.ambiguous(what, count));
    return locator;
  }

  private async act(
    what: string,
    budget: Budget,
    action: () => Promise<unknown>,
    wrongKind?: { label: string; wanted: string; suggestion: string },
  ): Promise<void> {
    try {
      await action();
    } catch (error) {
      const message = errorMessage(error);
      if (isTimeout(error)) {
        throw new StepFailure(diagnose.notActionable(what, actionabilityReason(message), budget.spent()));
      }
      if (wrongKind && /Element is not an? |Not a checkbox or radio button|cannot be filled/i.test(message)) {
        throw new StepFailure(diagnose.unsupportedField(wrongKind.label, wrongKind.wanted, wrongKind.suggestion));
      }
      throw error;
    }
  }

  private async poll<T>(read: () => Promise<T>, ok: (value: T) => boolean, budget: Budget): Promise<{ ok: boolean; last: T }> {
    for (;;) {
      const last = await read();
      if (ok(last)) return { ok: true, last };
      if (budget.expired()) return { ok: false, last };
      await sleep(Math.min(POLL_MS, budget.left()));
    }
  }

  /** Labels of visible form fields, to help repair a journey. Interface text only, never values. */
  private fieldLabels(): Promise<string[]> {
    return safely(
      () =>
        this.page.evaluate(() => {
          const found = new Set<string>();
          const selector =
            'input, textarea, select, [contenteditable=""], [contenteditable="true"], [role="textbox"], [role="combobox"], [role="checkbox"], [role="switch"], [role="radio"]';
          for (const element of Array.from(document.querySelectorAll<HTMLElement>(selector))) {
            if (element instanceof HTMLInputElement && ['hidden', 'submit', 'button', 'reset', 'image'].includes(element.type)) continue;
            const box = element.getBoundingClientRect();
            if (box.width === 0 && box.height === 0) continue;
            let label = '';
            const labels = (element as HTMLInputElement).labels;
            if (labels && labels.length > 0) label = Array.from(labels, (node) => node.textContent ?? '').join(' ');
            if (!label) label = element.getAttribute('aria-label') ?? '';
            if (!label) {
              const ids = element.getAttribute('aria-labelledby');
              if (ids) label = ids.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' ');
            }
            label = label.replace(/\s+/g, ' ').trim();
            if (label) found.add(label.slice(0, 80));
          }
          return Array.from(found).slice(0, 15);
        }),
      [] as string[],
    );
  }

  private namesWithRole(role: Parameters<Page['getByRole']>[0]): Promise<string[]> {
    return safely(
      () =>
        this.page.getByRole(role).evaluateAll((elements) =>
          Array.from(
            new Set(
              elements
                .map((element) =>
                  (element.getAttribute('aria-label') || element.textContent || (element as HTMLInputElement).value || '')
                    .replace(/\s+/g, ' ')
                    .trim()
                    .slice(0, 80),
                )
                .filter(Boolean),
            ),
          ).slice(0, 15),
        ),
      [] as string[],
    );
  }
}

/** Reads what a field holds. The result stays inside this process. */
async function readField(locator: Locator): Promise<FieldState> {
  return locator.evaluate((element): { kind: 'value' | 'checked' | 'unsupported'; value: string } => {
    if (element instanceof HTMLInputElement) {
      const type = element.type.toLowerCase();
      if (type === 'checkbox' || type === 'radio') return { kind: 'checked', value: element.checked ? '1' : '0' };
      if (type === 'file') return { kind: 'value', value: String(element.files?.length ?? 0) };
      return { kind: 'value', value: element.value };
    }
    if (element instanceof HTMLTextAreaElement) return { kind: 'value', value: element.value };
    if (element instanceof HTMLSelectElement) {
      return { kind: 'value', value: Array.from(element.selectedOptions, (option) => option.value).join('\u0000') };
    }
    const checked = element.getAttribute('aria-checked');
    if (checked !== null) return { kind: 'checked', value: checked === 'true' ? '1' : '0' };
    if (element instanceof HTMLElement && element.isContentEditable) return { kind: 'value', value: element.textContent ?? '' };
    return { kind: 'unsupported', value: '' };
  });
}

function matchesExpectedValue(state: FieldState, expected: string): boolean {
  if (state.kind === 'unsupported') return false;
  if (state.kind === 'checked') {
    const want = expected.trim().toLowerCase();
    return state.value === '1' ? want === 'checked' || want === 'true' : want === 'unchecked' || want === 'false';
  }
  return state.value === expected;
}

function describeActiveElement(): string {
  const element = document.activeElement;
  if (!element || element === document.body) return 'the page body (nothing in particular)';
  let label = '';
  const labels = (element as HTMLInputElement).labels;
  if (labels && labels.length > 0) label = Array.from(labels, (node) => node.textContent ?? '').join(' ');
  if (!label) label = element.getAttribute('aria-label') ?? '';
  if (!label && !(element instanceof HTMLInputElement) && !(element instanceof HTMLTextAreaElement)) {
    label = element.textContent ?? '';
  }
  label = label.replace(/\s+/g, ' ').trim().slice(0, 80);
  const tag = element.tagName.toLowerCase();
  return label ? `the ${tag} "${label}"` : `an unlabelled ${tag}`;
}

function actionabilityReason(message: string): string {
  if (/not enabled|is disabled/i.test(message)) return 'it is disabled';
  if (/intercepts pointer events/i.test(message)) return 'another element covers it';
  if (/not visible|is hidden/i.test(message)) return 'it is not visible';
  if (/not editable|readonly/i.test(message)) return 'it is read-only';
  if (/not stable/i.test(message)) return 'it keeps moving';
  if (/outside of the viewport/i.test(message)) return 'it cannot be scrolled into view';
  return 'it did not become ready to use';
}

function isTimeout(error: unknown): boolean {
  return error instanceof Error && (error.name === 'TimeoutError' || /Timeout \d+ms exceeded/.test(error.message));
}

function firstLine(error: unknown): string {
  return oneLine(errorMessage(error).split('\n')[0] ?? '');
}

/** Path of the current page. Query and fragment are dropped because they can hold user data. */
function pagePathOf(page: Page): string {
  try {
    const url = new URL(page.url());
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.pathname : page.url().split(/[?#]/)[0]!;
  } catch {
    return '(no page)';
  }
}

function safeHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return 'another address';
  }
}

/** Extra detail for a diagnosis. It must never throw or take long, so it cannot hide the real failure. */
async function safely<T>(read: () => Promise<T>, fallback: T): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      read(),
      new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(fallback), 1_500);
      }),
    ]);
  } catch {
    return fallback;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
