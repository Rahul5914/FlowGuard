// Strict parser for journey files.
//
// It walks the YAML syntax tree itself instead of converting to plain objects,
// so every problem can be reported with the real line and column in the file.
// Pure module: used by the CLI and by the Builder's live validation.

import { LineCounter, isAlias, isMap, isScalar, isSeq, parseDocument, visit } from 'yaml';
import type { Node, Scalar, YAMLMap } from 'yaml';

import {
  DEFAULT_SNAPSHOT_NAME,
  DEFAULT_VIEWPORTS,
  FORMAT_VERSION,
  LIMITS,
  ACTIONS,
  isAction,
  isAssertion,
  paramsOf,
  primaryOf,
  resolveViewport,
} from './steps.ts';
import type { Action, Finding, ParamDef, ParsedJourney, ParsedStep, PrivateNotes } from './steps.ts';

export interface Issue {
  line: number;
  col: number;
  message: string;
  /** How to fix it, when FlowGuard can tell. */
  hint?: string;
}

export interface ParseResult {
  ok: boolean;
  journey?: ParsedJourney;
  /** Problems that make the file unusable. */
  issues: Issue[];
  /** Things worth knowing that do not stop a run. */
  warnings: Issue[];
}

const TOP_LEVEL_KEYS = ['flowguard', 'journey', 'goal', 'viewports', 'finding', 'private', 'steps'] as const;
const FINDING_KEYS = ['observed', 'expected'] as const;
const PRIVATE_KEYS = ['replay', 'notes'] as const;
const TEST_ORIGIN = 'http://flowguard.invalid';

export function parseJourney(text: string): ParseResult {
  const issues: Issue[] = [];
  const warnings: Issue[] = [];
  const fail = (): ParseResult => ({ ok: false, issues: sortIssues(issues), warnings: sortIssues(warnings) });

  if (text.length > LIMITS.fileChars) {
    issues.push({
      line: 1,
      col: 1,
      message: `The file is larger than ${LIMITS.fileChars / 1024} KiB. Journey files are meant to be small and readable.`,
    });
    return fail();
  }

  const lines = new LineCounter();
  const doc = parseDocument(text, {
    lineCounter: lines,
    prettyErrors: false,
    strict: true,
    uniqueKeys: true,
    schema: 'core',
    version: '1.2',
    merge: false,
  });

  const at = (node: Node | null | undefined): { line: number; col: number } => {
    const offset = node?.range?.[0];
    if (offset === undefined) return { line: 1, col: 1 };
    const pos = lines.linePos(offset);
    return { line: pos.line, col: pos.col };
  };
  const problem = (node: Node | null | undefined, message: string, hint?: string): void => {
    issues.push(hint ? { ...at(node), message, hint } : { ...at(node), message });
  };

  // Only the first syntax error is reported: the ones after it are usually echoes of it.
  const syntaxError = doc.errors[0];
  if (syntaxError) {
    const pos = lines.linePos(syntaxError.pos[0]);
    const hint = yamlHint(syntaxError.message, pos.line);
    issues.push({ line: pos.line, col: pos.col, message: `Invalid YAML: ${syntaxError.message}`, ...(hint ? { hint } : {}) });
    return fail();
  }

  // Anchors, aliases and custom tags make a test harder to read and are a known
  // way to build very large documents from small files. Journeys do not need them.
  visit(doc, {
    Alias(_key, node) {
      problem(node, 'YAML aliases (*name) are not supported in journeys.', 'Write the value out again.');
    },
    Node(_key, node) {
      if (isAlias(node)) return;
      if (node.anchor) problem(node, 'YAML anchors (&name) are not supported in journeys.', 'Remove the anchor.');
      // The parser only sets "tag" when the document spelled one out.
      if (node.tag) problem(node, `YAML tags (${node.tag}) are not supported in journeys.`, 'Remove the tag.');
    },
  });
  if (issues.length > 0) return fail();

  const root = doc.contents;
  if (!isMap(root)) {
    problem(root, 'A journey file must be a YAML mapping with the keys flowguard, journey, goal and steps.');
    return fail();
  }

  const top = readMap(root, TOP_LEVEL_KEYS, 'journey file', problem);

  // flowguard: 1
  const version = top.get('flowguard');
  if (!version) {
    problem(root, 'Missing "flowguard: 1". It tells the runner which journey format this file uses.');
  } else if (!isScalar(version.value) || version.value.value !== FORMAT_VERSION) {
    problem(version.value, `Unsupported journey format. This runner reads "flowguard: ${FORMAT_VERSION}".`);
  }

  const name = requiredText(top.get('journey'), root, 'journey', 'a short name for the journey', LIMITS.name, problem);
  const goal = requiredText(
    top.get('goal'),
    root,
    'goal',
    'what the user is trying to achieve, in plain words',
    LIMITS.goal,
    problem,
  );

  // viewports
  let viewports = [...DEFAULT_VIEWPORTS];
  const viewportsEntry = top.get('viewports');
  if (viewportsEntry) {
    const node = viewportsEntry.value;
    if (!isSeq(node) || node.items.length === 0) {
      problem(node ?? viewportsEntry.key, '"viewports" must be a non-empty list, for example [desktop, mobile].');
    } else {
      viewports = [];
      for (const item of node.items as Node[]) {
        const value = scalarText(item);
        if (value === undefined || value === '') {
          problem(item, 'A viewport must be a name such as desktop or mobile, or a size such as 1440x900.');
          continue;
        }
        const resolved = resolveViewport(value);
        if (typeof resolved === 'string') problem(item, resolved);
        else if (viewports.includes(value)) problem(item, `Viewport "${value}" is listed twice.`);
        else viewports.push(value);
      }
      if (viewports.length > LIMITS.viewports) {
        problem(node, `A journey can list at most ${LIMITS.viewports} viewports.`);
      }
    }
  }

  // finding
  let finding: Finding | undefined;
  const findingEntry = top.get('finding');
  if (findingEntry) {
    if (!isMap(findingEntry.value)) {
      problem(findingEntry.value ?? findingEntry.key, '"finding" must be a mapping with "observed" and "expected".');
    } else {
      const entries = readMap(findingEntry.value, FINDING_KEYS, '"finding"', problem);
      finding = {};
      for (const key of FINDING_KEYS) {
        const entry = entries.get(key);
        if (!entry) continue;
        const value = optionalText(entry.value, `finding.${key}`, LIMITS.findingText, problem);
        if (value !== undefined) finding[key] = value;
      }
    }
  }

  // private
  let privateNotes: PrivateNotes | undefined;
  const privateEntry = top.get('private');
  if (privateEntry) {
    if (!isMap(privateEntry.value)) {
      problem(privateEntry.value ?? privateEntry.key, '"private" must be a mapping with "replay" and/or "notes".');
    } else {
      const entries = readMap(privateEntry.value, PRIVATE_KEYS, '"private"', problem);
      privateNotes = {};
      for (const key of PRIVATE_KEYS) {
        const entry = entries.get(key);
        if (!entry) continue;
        const value = optionalText(entry.value, `private.${key}`, LIMITS.privateText, problem);
        if (value !== undefined) privateNotes[key] = value;
      }
      warnings.push({
        ...at(privateEntry.key),
        message:
          'This file contains a "private" block. The runner ignores it and never prints it, but it is stored in the file.',
        hint: 'Remove it before committing to a public repository.',
      });
    }
  }

  // steps
  const steps: ParsedStep[] = [];
  const stepsEntry = top.get('steps');
  if (!stepsEntry) {
    problem(root, 'Missing "steps". A journey needs at least one step.');
  } else if (!isSeq(stepsEntry.value) || stepsEntry.value.items.length === 0) {
    problem(stepsEntry.value ?? stepsEntry.key, '"steps" must be a non-empty list.');
  } else {
    const items = stepsEntry.value.items as Node[];
    if (items.length > LIMITS.steps) {
      problem(stepsEntry.value, `A journey can have at most ${LIMITS.steps} steps (found ${items.length}).`);
    }
    const before = issues.length;
    for (const item of items) {
      const step = readStep(item, at, problem);
      if (step) steps.push(step);
    }
    // Ordering rules only make sense once every step could be read.
    if (issues.length === before) checkStepOrder(steps, issues, warnings);
  }

  if (issues.length > 0 || name === undefined || goal === undefined) return fail();

  const journey: ParsedJourney = { name, goal, viewports, steps };
  if (finding && (finding.observed !== undefined || finding.expected !== undefined)) journey.finding = finding;
  if (privateNotes && (privateNotes.replay !== undefined || privateNotes.notes !== undefined)) {
    journey.private = privateNotes;
  }
  return { ok: true, journey, issues: [], warnings: sortIssues(warnings) };
}

// ---------------------------------------------------------------------------
// Steps
// ---------------------------------------------------------------------------

type Report = (node: Node | null | undefined, message: string, hint?: string) => void;
type Locate = (node: Node | null | undefined) => { line: number; col: number };

function readStep(item: Node, at: Locate, problem: Report): ParsedStep | undefined {
  const line = at(item).line;

  // A bare word, for steps that need no arguments: "- expectFieldsKept"
  if (isScalar(item)) {
    const action = scalarText(item);
    if (action === undefined || action === '') {
      problem(item, 'Empty step. Each step names one action, for example "- visit: /".');
      return undefined;
    }
    if (!isAction(action)) {
      problem(item, `Unknown step "${action}".`, unknownStepHint(action));
      return undefined;
    }
    return buildStep(action, new Map(), item, line, problem);
  }

  if (!isMap(item)) {
    problem(item, 'A step must be an action name with its arguments, for example "- fill: { label: Email, value: a@b.test }".');
    return undefined;
  }
  if (item.items.length !== 1) {
    problem(
      item,
      `A step must contain exactly one action, but this one has ${item.items.length} keys.`,
      'Start each action on its own "- " line.',
    );
    return undefined;
  }

  const pair = item.items[0]!;
  const keyNode = pair.key as Node | null;
  const action = scalarText(keyNode);
  if (action === undefined || action === '') {
    problem(keyNode ?? item, 'A step must start with an action name.');
    return undefined;
  }
  if (!isAction(action)) {
    problem(keyNode, `Unknown step "${action}".`, unknownStepHint(action));
    return undefined;
  }

  const params = paramsOf(action);
  const primary = primaryOf(action);
  const valueNode = pair.value as Node | null;
  const args = new Map<string, Node>();
  let argsValid = true;

  if (valueNode === null || (isScalar(valueNode) && valueNode.value === null)) {
    // "- expectFieldsKept:" with nothing after the colon.
  } else if (isMap(valueNode)) {
    const known = Object.keys(params);
    for (const argPair of valueNode.items) {
      const argKeyNode = argPair.key as Node | null;
      const argName = scalarText(argKeyNode);
      if (argName === undefined || !known.includes(argName)) {
        problem(
          argKeyNode ?? valueNode,
          `"${action}" has no argument "${argName ?? ''}".`,
          `Arguments of ${action}: ${known.join(', ')}.${suggestion(argName, known)}`,
        );
        argsValid = false;
        continue;
      }
      const argValue = argPair.value as Node | null;
      if (argValue === null) {
        problem(argKeyNode, `"${action}.${argName}" has no value.`, paramsOf(action)[argName]?.help);
        argsValid = false;
        continue;
      }
      args.set(argName, argValue);
    }
  } else if (primary) {
    args.set(primary, valueNode);
  } else {
    problem(
      valueNode,
      `"${action}" needs named arguments: ${Object.keys(params).join(', ')}.`,
      `Write it as "- ${action}: { ${Object.keys(params)
        .map((k) => `${k}: ...`)
        .join(', ')} }".`,
    );
    return undefined;
  }

  const step = buildStep(action, args, keyNode ?? item, line, problem);
  return argsValid ? step : undefined;
}

function buildStep(
  action: Action,
  args: Map<string, Node>,
  where: Node,
  line: number,
  problem: Report,
): ParsedStep | undefined {
  const values: Record<string, string | string[]> = {};
  let valid = true;

  for (const [param, spec] of Object.entries(paramsOf(action))) {
    const node = args.get(param);
    if (node === undefined) {
      if (spec.required) {
        problem(where, `"${action}" is missing "${param}" (${spec.label.toLowerCase()}).`, spec.help);
        valid = false;
      }
      continue;
    }
    const value = readParam(action, param, spec, node, problem);
    if (value === undefined) valid = false;
    else values[param] = value;
  }

  if (!valid) return undefined;
  return { action, line, ...values } as unknown as ParsedStep;
}

function readParam(
  action: Action,
  param: string,
  spec: ParamDef,
  node: Node,
  problem: Report,
): string | string[] | undefined {
  const what = `"${action}.${param}"`;

  if (spec.kind === 'list') {
    if (!isSeq(node) || node.items.length === 0) {
      problem(node, `${what} must be a non-empty list of field labels, for example [Full name, Address].`);
      return undefined;
    }
    const out: string[] = [];
    for (const item of node.items as Node[]) {
      const value = scalarText(item);
      if (value === undefined || value.trim() === '') {
        problem(item, `${what} contains an empty entry.`);
        return undefined;
      }
      if (spec.maxLength && value.length > spec.maxLength) {
        problem(item, `An entry of ${what} is longer than ${spec.maxLength} characters.`);
        return undefined;
      }
      if (out.includes(value)) {
        problem(item, `${what} lists "${value}" twice.`);
        return undefined;
      }
      out.push(value);
    }
    if (spec.maxItems && out.length > spec.maxItems) {
      problem(node, `${what} can list at most ${spec.maxItems} entries.`);
      return undefined;
    }
    return out;
  }

  if (!isScalar(node)) {
    problem(node, `${what} must be a single value, not a list or a mapping.`);
    return undefined;
  }
  const value = scalarText(node);
  if (value === undefined) {
    problem(
      node,
      `${what} has no value.`,
      spec.allowEmpty ? 'Write "" (two double quotes) for an intentionally empty value.' : spec.help,
    );
    return undefined;
  }
  if (value === '' && !spec.allowEmpty) {
    problem(node, `${what} must not be empty.`, spec.help);
    return undefined;
  }
  if (spec.maxLength && value.length > spec.maxLength) {
    problem(node, `${what} is longer than ${spec.maxLength} characters.`);
    return undefined;
  }

  if (spec.kind === 'enum') {
    const options = spec.options ?? [];
    if (!options.includes(value)) {
      problem(node, `${what} cannot be "${value}".`, `Use one of: ${options.join(', ')}.${suggestion(value, options)}`);
      return undefined;
    }
    return value;
  }

  if (spec.kind === 'path') {
    const reason = pathProblem(value);
    if (reason) {
      problem(node, `${what} is not a usable path: ${reason}`, spec.help);
      return undefined;
    }
    return value;
  }

  if (spec.kind === 'text' && !spec.allowEmpty && value.trim() === '') {
    problem(node, `${what} must not be blank.`, spec.help);
    return undefined;
  }
  return value;
}

/**
 * A journey may only name a path. The origin comes from the trusted config, so a
 * journey file can never point the browser at another site.
 */
export function pathProblem(path: string): string | undefined {
  if (!path.startsWith('/')) return 'it must start with "/". The origin comes from the config file.';
  if (/[\u0000-\u0020\u007f]/.test(path)) return 'it contains whitespace or control characters. Percent-encode them.';
  if (path.includes('\\')) return 'it contains a backslash.';
  let url: URL;
  try {
    url = new URL(path, TEST_ORIGIN);
  } catch {
    return 'it cannot be parsed as a URL path.';
  }
  if (url.origin !== TEST_ORIGIN) return 'it points at another origin.';
  return undefined;
}

function checkStepOrder(steps: ParsedStep[], issues: Issue[], warnings: Issue[]): void {
  const first = steps[0];
  if (first && first.action !== 'visit') {
    issues.push({
      line: first.line,
      col: 1,
      message: `The first step must be "visit", but it is "${first.action}".`,
      hint: 'Every journey runs in a fresh browser and has to open a page first, for example "- visit: /".',
    });
  }

  const remembered = new Map<string, { line: number; checked: boolean }>();
  steps.forEach((step, index) => {
    if (step.action === 'rememberFields') {
      remembered.set(step.as ?? DEFAULT_SNAPSHOT_NAME, { line: step.line, checked: false });
    }
    if (step.action === 'expectFieldsKept') {
      const name = step.as ?? DEFAULT_SNAPSHOT_NAME;
      const snapshot = remembered.get(name);
      if (!snapshot) {
        issues.push({
          line: step.line,
          col: 1,
          message:
            name === DEFAULT_SNAPSHOT_NAME
              ? '"expectFieldsKept" has nothing to compare with: no earlier "rememberFields" step.'
              : `"expectFieldsKept" refers to the snapshot "${name}", but no earlier "rememberFields" step uses "as: ${name}".`,
          hint: 'Add "- rememberFields: [Field label, ...]" just before the step where the user makes the mistake.',
        });
      } else {
        snapshot.checked = true;
      }
      const previous = steps[index - 1];
      if (snapshot && previous && !isAssertion(previous.action)) {
        issues.push({
          line: step.line,
          col: 1,
          message: `"expectFieldsKept" must come directly after an expect step, but it follows "${previous.action}".`,
          hint:
            'First assert what the user sees after the mistake, for example "- expectText: Enter a valid email address". ' +
            'That proves the app has finished handling the submission, so the comparison is not racing it.',
        });
      }
    }
  });

  for (const [name, snapshot] of remembered) {
    if (!snapshot.checked) {
      warnings.push({
        line: snapshot.line,
        col: 1,
        message:
          name === DEFAULT_SNAPSHOT_NAME
            ? 'These remembered fields are never checked.'
            : `The snapshot "${name}" is never checked.`,
        hint: 'Add "- expectFieldsKept" after the step that shows the error message.',
      });
    }
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

interface Entry {
  key: Node;
  value: Node | null;
}

function readMap<K extends string>(
  map: YAMLMap,
  allowed: readonly K[],
  where: string,
  problem: Report,
): Map<K, Entry> {
  const out = new Map<K, Entry>();
  for (const pair of map.items) {
    const keyNode = pair.key as Node | null;
    const key = scalarText(keyNode);
    if (key === undefined || !(allowed as readonly string[]).includes(key)) {
      problem(
        keyNode ?? map,
        `Unknown key "${key ?? ''}" in the ${where}.`,
        `Allowed keys: ${allowed.join(', ')}.${suggestion(key, allowed)}`,
      );
      continue;
    }
    out.set(key as K, { key: keyNode as Node, value: pair.value as Node | null });
  }
  return out;
}

function requiredText(
  entry: Entry | undefined,
  root: Node,
  key: string,
  meaning: string,
  max: number,
  problem: Report,
): string | undefined {
  if (!entry) {
    problem(root, `Missing "${key}": ${meaning}.`);
    return undefined;
  }
  const value = optionalText(entry.value, key, max, problem);
  if (value === undefined) return undefined;
  if (value.trim() === '') {
    problem(entry.value ?? entry.key, `"${key}" must not be empty: ${meaning}.`);
    return undefined;
  }
  return value;
}

function optionalText(node: Node | null, key: string, max: number, problem: Report): string | undefined {
  if (node === null) return undefined;
  if (!isScalar(node)) {
    problem(node, `"${key}" must be text, not a list or a mapping.`);
    return undefined;
  }
  if (node.value === null) return undefined;
  const value = scalarText(node);
  if (value === undefined) return undefined;
  if (value.length > max) {
    problem(node, `"${key}" is longer than ${max} characters.`);
    return undefined;
  }
  return value;
}

/**
 * Text of a scalar. Numbers and booleans are accepted as their written form, so
 * "value: 42" means the text "42". An empty (null) scalar gives undefined.
 */
function scalarText(node: Node | null | undefined): string | undefined {
  if (!node || !isScalar(node)) return undefined;
  const value = (node as Scalar).value;
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    const source = (node as Scalar).source;
    return typeof source === 'string' && source !== '' ? source : String(value);
  }
  return undefined;
}

function unknownStepHint(name: string): string {
  const colon = name.indexOf(':');
  if (colon > 0 && isAction(name.slice(0, colon))) {
    return `Put a space after the colon: "${name.slice(0, colon)}: ${name.slice(colon + 1)}".`;
  }
  return `Supported steps: ${ACTIONS.join(', ')}.${suggestion(name, ACTIONS)}`;
}

/** Plain-language help for the YAML mistakes people make most often in journey files. */
function yamlHint(message: string, line: number): string | undefined {
  if (/end with a [\]}]|Missing closing/.test(message)) {
    return `The parser noticed this on line ${line}, but the missing closing bracket, brace or quote is usually on the line before.`;
  }
  if (/Tabs are not allowed/.test(message)) return 'Indent with spaces, not tabs.';
  if (/Nested mappings are not allowed in compact mappings/.test(message)) {
    return 'Text that contains a colon followed by a space must be in quotes, for example "Error: try again".';
  }
  if (/implicit map key|Implicit keys|same column/i.test(message)) {
    return 'Check the indentation: every step starts with "- " at the same column, two spaces in from "steps:".';
  }
  if (/Map keys must be unique/.test(message)) return 'The same key is written twice. Keep one of them.';
  return undefined;
}

function suggestion(value: string | undefined, candidates: readonly string[]): string {
  if (!value) return '';
  let best: string | undefined;
  let bestDistance = Infinity;
  for (const candidate of candidates) {
    const d = distance(value.toLowerCase(), candidate.toLowerCase());
    if (d < bestDistance) {
      bestDistance = d;
      best = candidate;
    }
  }
  if (best === undefined || bestDistance === 0 || bestDistance > Math.max(2, Math.floor(best.length / 3))) return '';
  return ` Did you mean "${best}"?`;
}

function distance(a: string, b: string): number {
  const previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diagonal = previous[0]!;
    previous[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const above = previous[j]!;
      previous[j] = Math.min(above + 1, previous[j - 1]! + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1));
      diagonal = above;
    }
  }
  return previous[b.length]!;
}

function sortIssues(list: Issue[]): Issue[] {
  return [...list].sort((a, b) => a.line - b.line || a.col - b.col);
}
