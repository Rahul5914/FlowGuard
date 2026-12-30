// Turns a journey back into YAML text.
//
// The output is deterministic: the same journey always gives the same text, and
// parsing that text gives the same journey. The Builder relies on this for its
// export/import round trip, and the tests assert it.

import { Document, isMap, isSeq } from 'yaml';
import type { YAMLMap, YAMLSeq } from 'yaml';

import { DEFAULT_VIEWPORTS, FORMAT_VERSION, paramsOf, primaryOf } from './steps.ts';
import type { Journey, Step } from './steps.ts';

export interface SerializeOptions {
  /**
   * Write the "private" block (replay reference and notes) into the file.
   * Off by default so private details do not end up in a public repository.
   */
  includePrivate?: boolean;
}

export const FILE_HEADER = ' FlowGuard journey. Check it with: node flowguard/bin/flowguard.mjs validate';

export function serializeJourney(journey: Journey, options: SerializeOptions = {}): string {
  const data: Record<string, unknown> = {
    flowguard: FORMAT_VERSION,
    journey: journey.name,
    goal: journey.goal,
  };

  const viewports = journey.viewports.length > 0 ? journey.viewports : DEFAULT_VIEWPORTS;
  data.viewports = [...viewports];

  const finding = pruneEmpty({ observed: journey.finding?.observed, expected: journey.finding?.expected });
  if (finding) data.finding = finding;

  if (options.includePrivate) {
    const notes = pruneEmpty({ replay: journey.private?.replay, notes: journey.private?.notes });
    if (notes) data.private = notes;
  }

  data.steps = journey.steps.map(stepToYaml);

  const doc = new Document(data, { version: '1.2' });
  doc.commentBefore = FILE_HEADER;

  const root = doc.contents;
  if (isMap(root)) {
    setFlow(root.get('viewports', true));
    const steps = root.get('steps', true);
    if (isSeq(steps)) {
      for (const item of steps.items) {
        if (!isMap(item)) continue;
        for (const pair of (item as YAMLMap).items) {
          setFlow(pair.value);
          if (isMap(pair.value)) for (const inner of pair.value.items) setFlow(inner.value);
        }
      }
    }
  }

  return doc.toString({ lineWidth: 0, indent: 2, flowCollectionPadding: true });
}

function stepToYaml(step: Step): unknown {
  const { action } = step;
  const values = step as unknown as Record<string, unknown>;
  const args: Record<string, unknown> = {};
  for (const param of Object.keys(paramsOf(action))) {
    const value = values[param];
    if (value === undefined) continue;
    args[param] = Array.isArray(value) ? [...value] : value;
  }

  const names = Object.keys(args);
  if (names.length === 0) return action;
  const primary = primaryOf(action);
  if (primary && names.length === 1 && names[0] === primary) return { [action]: args[primary] };
  return { [action]: args };
}

function setFlow(node: unknown): void {
  if (isMap(node) || isSeq(node)) (node as YAMLMap | YAMLSeq).flow = true;
}

function pruneEmpty<T extends Record<string, string | undefined>>(value: T): Partial<T> | undefined {
  const out: Record<string, string> = {};
  for (const [key, text] of Object.entries(value)) {
    if (typeof text === 'string' && text.trim() !== '') out[key] = text;
  }
  return Object.keys(out).length > 0 ? (out as Partial<T>) : undefined;
}

/** A file name for a journey: lowercase words joined by hyphens. */
export function journeyFileName(name: string): string {
  const slug = name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '');
  return `${slug || 'journey'}.yaml`;
}
