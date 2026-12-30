// JSON Schema for journey files, generated from the step table so it cannot
// drift from the parser. Editors that understand JSON Schema for YAML can use
// schema/journey.schema.json for completion; the runner itself always uses the
// strict parser, which also reports line numbers and ordering mistakes.

import { ACTIONS, FORMAT_VERSION, LIMITS, STEP_DEFS, VIEWPORT_PRESETS, paramsOf, primaryOf } from './steps.ts';
import type { ParamDef } from './steps.ts';

type Schema = Record<string, unknown>;

function paramSchema(spec: ParamDef): Schema {
  const description = spec.help;
  switch (spec.kind) {
    case 'enum':
      return { description, enum: [...(spec.options ?? [])] };
    case 'list':
      return {
        description,
        type: 'array',
        minItems: 1,
        ...(spec.maxItems ? { maxItems: spec.maxItems } : {}),
        uniqueItems: true,
        items: { type: 'string', minLength: 1, ...(spec.maxLength ? { maxLength: spec.maxLength } : {}) },
      };
    case 'path':
      return { description, type: 'string', pattern: '^/(?!/)', ...(spec.maxLength ? { maxLength: spec.maxLength } : {}) };
    case 'text':
      return {
        description,
        type: ['string', 'number', 'boolean'],
        ...(spec.allowEmpty ? {} : { minLength: 1 }),
        ...(spec.maxLength ? { maxLength: spec.maxLength } : {}),
      };
  }
}

export function journeyJsonSchema(): Schema {
  const bare: string[] = [];
  const stepForms: Schema[] = [];

  for (const action of ACTIONS) {
    const def = STEP_DEFS[action];
    const params = paramsOf(action);
    const primary = primaryOf(action);
    const properties: Record<string, Schema> = {};
    const required: string[] = [];
    for (const [name, spec] of Object.entries(params)) {
      properties[name] = paramSchema(spec);
      if (spec.required) required.push(name);
    }

    const forms: Schema[] = [
      { type: 'object', additionalProperties: false, properties, ...(required.length > 0 ? { required } : {}) },
    ];
    const othersOptional = required.every((name) => name === primary);
    if (primary && othersOptional) forms.unshift(paramSchema(params[primary]!));
    if (required.length === 0) {
      forms.push({ type: 'null' });
      bare.push(action);
    }

    stepForms.push({
      title: def.title,
      type: 'object',
      additionalProperties: false,
      required: [action],
      properties: { [action]: { description: def.summary, ...(forms.length === 1 ? forms[0] : { anyOf: forms }) } },
    });
  }

  if (bare.length > 0) stepForms.push({ title: 'Step without arguments', enum: bare });

  const text = (description: string, maxLength: number): Schema => ({ description, type: 'string', maxLength });

  return {
    $schema: 'http://json-schema.org/draft-07/schema#',
    $id: 'https://flowguard.invalid/schema/journey.schema.json',
    title: 'FlowGuard journey',
    description:
      'A user journey that FlowGuard replays in a real browser. Generated from src/journey/steps.ts; do not edit by hand.',
    type: 'object',
    additionalProperties: false,
    required: ['flowguard', 'journey', 'goal', 'steps'],
    properties: {
      flowguard: { description: 'Journey format version.', const: FORMAT_VERSION },
      journey: { ...text('Short name of the journey.', LIMITS.name), minLength: 1 },
      goal: { ...text('What the user is trying to achieve, in plain words.', LIMITS.goal), minLength: 1 },
      viewports: {
        description: `Screen sizes to run on: ${Object.keys(VIEWPORT_PRESETS).join(', ')}, or WIDTHxHEIGHT such as 1440x900.`,
        type: 'array',
        minItems: 1,
        maxItems: LIMITS.viewports,
        uniqueItems: true,
        items: { type: 'string', pattern: `^(${Object.keys(VIEWPORT_PRESETS).join('|')}|[1-9][0-9]{2,3}x[1-9][0-9]{2,3})$` },
      },
      finding: {
        description: 'Public summary of what was seen in the session that led to this journey.',
        type: 'object',
        additionalProperties: false,
        properties: {
          observed: text('What went wrong.', LIMITS.findingText),
          expected: text('What a user should have been able to do instead.', LIMITS.findingText),
        },
      },
      private: {
        description: 'Ignored by the runner and never printed. Remove before committing to a public repository.',
        type: 'object',
        additionalProperties: false,
        properties: {
          replay: text('Private reference to the session replay.', LIMITS.privateText),
          notes: text('Private notes.', LIMITS.privateText),
        },
      },
      steps: {
        description: 'What the user does and what must be true, in order. The first step must be "visit".',
        type: 'array',
        minItems: 1,
        maxItems: LIMITS.steps,
        items: { anyOf: stepForms },
      },
    },
  };
}
