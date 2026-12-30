// The Builder's working copy of a journey, and its conversion to and from the
// journey format that the FlowGuard CLI reads.

import {
  ACTIONS,
  DEFAULT_SNAPSHOT_NAME,
  VIEWPORT_PRESETS,
  paramsOf,
  parseJourney,
  serializeJourney,
} from '../../../flowguard/src/journey/index.ts';
import type { Action, Issue, Journey, Step } from '../../../flowguard/src/journey/index.ts';
import exampleYaml from '../../../journeys/recover-from-invalid-teammate-email.yaml?raw';

export interface DraftStep {
  /** Stable key for the editor. Not part of the journey. */
  id: string;
  action: Action;
  /** Text arguments by name. Lists are kept as one entry per line. */
  args: Record<string, string>;
}

export interface Draft {
  name: string;
  goal: string;
  viewports: string[];
  observed: string;
  expected: string;
  steps: DraftStep[];
}

/** Kept apart from the draft: never exported unless the user asks, never stored beyond the tab. */
export interface PrivateFields {
  replay: string;
  notes: string;
}

export const PRESET_VIEWPORTS = Object.keys(VIEWPORT_PRESETS);

let counter = 0;
export function newStepId(): string {
  counter += 1;
  return `s${counter}`;
}

export function emptyDraft(): Draft {
  return { name: '', goal: '', viewports: ['desktop'], observed: '', expected: '', steps: [] };
}

export function newStep(action: Action): DraftStep {
  const args: Record<string, string> = {};
  for (const [name, spec] of Object.entries(paramsOf(action))) {
    args[name] = spec.kind === 'enum' && spec.required ? (spec.options?.[0] ?? '') : '';
  }
  if (action === 'visit' || action === 'expectPath') args.path = '/';
  return { id: newStepId(), action, args };
}

/** Changing the action keeps arguments that mean the same thing in the new action. */
export function changeAction(step: DraftStep, action: Action): DraftStep {
  const next = newStep(action);
  for (const name of Object.keys(next.args)) {
    const previous = step.args[name];
    const spec = paramsOf(action)[name];
    if (previous === undefined || previous === '') continue;
    if (spec?.kind === 'enum' && !spec.options?.includes(previous)) continue;
    next.args[name] = previous;
  }
  return { ...next, id: step.id };
}

function splitList(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');
}

export function draftToJourney(draft: Draft, privateFields: PrivateFields): Journey {
  const steps = draft.steps.map((step) => {
    const out: Record<string, unknown> = { action: step.action };
    for (const [name, spec] of Object.entries(paramsOf(step.action))) {
      const raw = step.args[name] ?? '';
      if (spec.kind === 'list') {
        const items = splitList(raw);
        if (items.length > 0 || spec.required) out[name] = items;
      } else if (spec.required || raw.trim() !== '') {
        out[name] = raw;
      }
    }
    return out as unknown as Step;
  });

  const journey: Journey = { name: draft.name, goal: draft.goal, viewports: draft.viewports, steps };
  if (draft.observed.trim() !== '' || draft.expected.trim() !== '') {
    journey.finding = { observed: draft.observed, expected: draft.expected };
  }
  if (privateFields.replay.trim() !== '' || privateFields.notes.trim() !== '') {
    journey.private = { replay: privateFields.replay, notes: privateFields.notes };
  }
  return journey;
}

export function journeyToDraft(journey: Journey): { draft: Draft; privateFields: PrivateFields } {
  const steps: DraftStep[] = journey.steps.map((step) => {
    const values = step as unknown as Record<string, unknown>;
    const args: Record<string, string> = {};
    for (const name of Object.keys(paramsOf(step.action))) {
      const value = values[name];
      args[name] = Array.isArray(value) ? value.join('\n') : typeof value === 'string' ? value : '';
    }
    return { id: newStepId(), action: step.action, args };
  });
  return {
    draft: {
      name: journey.name,
      goal: journey.goal,
      viewports: [...journey.viewports],
      observed: journey.finding?.observed ?? '',
      expected: journey.finding?.expected ?? '',
      steps,
    },
    privateFields: { replay: journey.private?.replay ?? '', notes: journey.private?.notes ?? '' },
  };
}

export interface Rendered {
  yaml: string;
  ok: boolean;
  issues: Issue[];
  /** Line of each step in the YAML text, by step id. */
  stepLines: Map<string, number>;
  /** Issues that belong to a step, by step id. */
  stepIssues: Map<string, Issue[]>;
  /** Issues that are not about one step. */
  generalIssues: Issue[];
}

/**
 * Produces the YAML and validates it with the same parser the CLI uses. The
 * serializer writes exactly one line per step, which is what lets a problem be
 * traced back to the step card that caused it.
 */
export function render(draft: Draft, privateFields: PrivateFields, includePrivate: boolean): Rendered {
  const yaml = serializeJourney(draftToJourney(draft, privateFields), { includePrivate });
  const result = parseJourney(yaml);
  const lines = yaml.split('\n');
  const stepsHeader = lines.findIndex((line) => line === 'steps:');
  const stepLines = new Map<string, number>();
  draft.steps.forEach((step, index) => stepLines.set(step.id, stepsHeader + 2 + index));

  const issues: Issue[] = [...result.issues];
  if (draft.viewports.length === 0) {
    // The file format falls back to desktop, but an editor with nothing ticked should say so.
    const line = lines.findIndex((text) => text.startsWith('viewports:')) + 1;
    issues.push({ line: Math.max(1, line), col: 1, message: 'Choose at least one viewport to run on.' });
  }
  if (draft.steps.length === 0 && !issues.some((issue) => /steps/.test(issue.message))) {
    issues.push({ line: Math.max(1, stepsHeader + 1), col: 1, message: 'A journey needs at least one step.' });
  }

  const stepIssues = new Map<string, Issue[]>();
  const generalIssues: Issue[] = [];
  for (const issue of issues) {
    const owner = draft.steps.find((step) => stepLines.get(step.id) === issue.line);
    if (owner) stepIssues.set(owner.id, [...(stepIssues.get(owner.id) ?? []), issue]);
    else generalIssues.push(issue);
  }
  return { yaml, ok: result.ok && issues.length === 0, issues, stepLines, stepIssues, generalIssues };
}

/** Which steps sit inside a remember ... kept span, for the guard bracket in the editor. */
export type GuardRole = 'start' | 'inside' | 'end' | undefined;

export function guardRoles(steps: DraftStep[]): GuardRole[] {
  const roles: GuardRole[] = steps.map(() => undefined);
  const open = new Map<string, number>();
  steps.forEach((step, index) => {
    const name = step.args.as?.trim() || DEFAULT_SNAPSHOT_NAME;
    if (step.action === 'rememberFields') open.set(name, index);
    if (step.action === 'expectFieldsKept') {
      const start = open.get(name);
      if (start === undefined) return;
      roles[start] = 'start';
      for (let i = start + 1; i < index; i++) roles[i] ??= 'inside';
      roles[index] = 'end';
    }
  });
  return roles;
}

export function importYaml(text: string): { ok: true; draft: Draft; privateFields: PrivateFields } | { ok: false; issues: Issue[] } {
  const result = parseJourney(text);
  if (!result.ok || !result.journey) return { ok: false, issues: result.issues };
  return { ok: true, ...journeyToDraft(result.journey) };
}

export function exampleDraft(): { draft: Draft; privateFields: PrivateFields } {
  const imported = importYaml(exampleYaml);
  if (!imported.ok) throw new Error('The bundled example journey is not valid.');
  return { draft: imported.draft, privateFields: imported.privateFields };
}

// ---------------------------------------------------------------------------
// Local persistence
// ---------------------------------------------------------------------------

const DRAFT_KEY = 'flowguard.builder.draft.v1';
const PRIVATE_KEY = 'flowguard.builder.private.v1';

function isDraft(value: unknown): value is Draft {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.name === 'string' &&
    typeof v.goal === 'string' &&
    typeof v.observed === 'string' &&
    typeof v.expected === 'string' &&
    Array.isArray(v.viewports) &&
    v.viewports.every((item) => typeof item === 'string') &&
    Array.isArray(v.steps) &&
    v.steps.every((step) => {
      if (typeof step !== 'object' || step === null) return false;
      const s = step as Record<string, unknown>;
      return typeof s.action === 'string' && ACTIONS.includes(s.action as Action) && typeof s.args === 'object' && s.args !== null;
    })
  );
}

/** The public part of the draft survives reloads. */
export function loadStoredDraft(): Draft | undefined {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(DRAFT_KEY) ?? 'null');
    if (!isDraft(parsed)) return undefined;
    return { ...parsed, steps: parsed.steps.map((step) => ({ ...step, id: newStepId() })) };
  } catch {
    return undefined;
  }
}

export function storeDraft(draft: Draft): void {
  try {
    window.localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // Storage is a convenience. The Builder works without it.
  }
}

/** Private fields only live as long as the browser tab. */
export function loadStoredPrivate(): PrivateFields {
  try {
    const parsed = JSON.parse(window.sessionStorage.getItem(PRIVATE_KEY) ?? 'null') as Partial<PrivateFields> | null;
    return { replay: typeof parsed?.replay === 'string' ? parsed.replay : '', notes: typeof parsed?.notes === 'string' ? parsed.notes : '' };
  } catch {
    return { replay: '', notes: '' };
  }
}

export function storePrivate(fields: PrivateFields): void {
  try {
    if (fields.replay === '' && fields.notes === '') window.sessionStorage.removeItem(PRIVATE_KEY);
    else window.sessionStorage.setItem(PRIVATE_KEY, JSON.stringify(fields));
  } catch {
    // See above.
  }
}

export function clearStored(): void {
  try {
    window.localStorage.removeItem(DRAFT_KEY);
    window.sessionStorage.removeItem(PRIVATE_KEY);
  } catch {
    // See above.
  }
}
