// Single source of truth for the journey vocabulary.
//
// The parser, the serializer, the JSON Schema, the runner and the Builder UI all
// read this table, so a step cannot be valid in one place and unknown in another.
// This module is pure (no Node.js or browser APIs) so the Builder can import it.

export const FORMAT_VERSION = 1;

export const CLICK_ROLES = [
  'button',
  'link',
  'checkbox',
  'radio',
  'switch',
  'tab',
  'menuitem',
  'option',
  'combobox',
] as const;
export type ClickRole = (typeof CLICK_ROLES)[number];

export const PRESS_KEYS = [
  'Enter',
  'Tab',
  'Shift+Tab',
  'Escape',
  'Space',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Backspace',
  'Delete',
  'Home',
  'End',
] as const;
export type PressKey = (typeof PRESS_KEYS)[number];

export const DEFAULT_SNAPSHOT_NAME = 'default';

/** Arguments of every step, keyed by action name. */
export interface StepArgs {
  visit: { path: string };
  fill: { label: string; value: string };
  select: { label: string; option: string };
  check: { label: string };
  uncheck: { label: string };
  click: { role: ClickRole; name: string };
  press: { key: PressKey; label?: string };
  expectText: { text: string };
  expectNoText: { text: string };
  expectValue: { label: string; value: string };
  expectFocused: { label: string };
  expectPath: { path: string };
  rememberFields: { fields: string[]; as?: string };
  expectFieldsKept: { as?: string };
}

export type Action = keyof StepArgs;

export type Step = { [K in Action]: { action: K } & StepArgs[K] }[Action];

/** A step read from a file: it knows the line it was written on. */
export type ParsedStep = Step & { line: number };

export type ParamKind = 'text' | 'path' | 'enum' | 'list';

export interface ParamDef {
  kind: ParamKind;
  /** Short label for forms and messages. */
  label: string;
  help: string;
  required: boolean;
  /** Allowed values when kind is "enum". */
  options?: readonly string[];
  /** For "text": an explicitly empty string is a meaningful value. */
  allowEmpty?: boolean;
  maxLength?: number;
  /** For "list": the largest number of entries. */
  maxItems?: number;
  /**
   * The value is user input (or mirrors it). FlowGuard never prints it in logs,
   * reports or annotations.
   */
  redact?: boolean;
  placeholder?: string;
}

export type StepGroup = 'action' | 'assert' | 'recovery';

export interface StepDef<A extends Action = Action> {
  title: string;
  group: StepGroup;
  /** One sentence for documentation and the Builder. */
  summary: string;
  /** Parameter that may be written directly after the action name. */
  primary?: keyof StepArgs[A] & string;
  params: { [P in keyof Required<StepArgs[A]>]: ParamDef };
}

const LABEL_HELP = 'Accessible label of the field, exactly as a user sees or hears it.';

export const STEP_DEFS: { [K in Action]: StepDef<K> } = {
  visit: {
    title: 'Visit a page',
    group: 'action',
    summary: 'Open a path on the configured test origin.',
    primary: 'path',
    params: {
      path: {
        kind: 'path',
        label: 'Path',
        help: 'Path on the test origin. Must start with "/". The origin itself comes from the config, never from a journey.',
        required: true,
        maxLength: 2000,
        placeholder: '/signup',
      },
    },
  },
  fill: {
    title: 'Fill a field',
    group: 'action',
    summary: 'Type a value into the field with this label, replacing what was there.',
    params: {
      label: { kind: 'text', label: 'Field label', help: LABEL_HELP, required: true, maxLength: 200 },
      value: {
        kind: 'text',
        label: 'Value',
        help: 'Synthetic test data only. Use "" to clear the field.',
        required: true,
        allowEmpty: true,
        maxLength: 5000,
        redact: true,
      },
    },
  },
  select: {
    title: 'Choose an option',
    group: 'action',
    summary: 'Choose an option, by its visible text, in the select with this label.',
    params: {
      label: { kind: 'text', label: 'Field label', help: LABEL_HELP, required: true, maxLength: 200 },
      option: {
        kind: 'text',
        label: 'Option',
        help: 'Visible text of the option to choose.',
        required: true,
        maxLength: 500,
      },
    },
  },
  check: {
    title: 'Tick a checkbox',
    group: 'action',
    summary: 'Tick the checkbox, radio button or switch with this label.',
    primary: 'label',
    params: {
      label: { kind: 'text', label: 'Field label', help: LABEL_HELP, required: true, maxLength: 200 },
    },
  },
  uncheck: {
    title: 'Untick a checkbox',
    group: 'action',
    summary: 'Untick the checkbox or switch with this label.',
    primary: 'label',
    params: {
      label: { kind: 'text', label: 'Field label', help: LABEL_HELP, required: true, maxLength: 200 },
    },
  },
  click: {
    title: 'Click a control',
    group: 'action',
    summary: 'Click the control with this ARIA role and accessible name.',
    params: {
      role: {
        kind: 'enum',
        label: 'Role',
        help: 'ARIA role of the control.',
        required: true,
        options: CLICK_ROLES,
      },
      name: {
        kind: 'text',
        label: 'Accessible name',
        help: 'Accessible name of the control, usually its visible text.',
        required: true,
        maxLength: 200,
      },
    },
  },
  press: {
    title: 'Press a key',
    group: 'action',
    summary: 'Press a key in the field with this label, or on the focused element when no label is given.',
    primary: 'key',
    params: {
      key: { kind: 'enum', label: 'Key', help: 'Key to press.', required: true, options: PRESS_KEYS },
      label: {
        kind: 'text',
        label: 'Field label',
        help: 'Optional. Focus this field first. Leave empty to press the key wherever focus already is.',
        required: false,
        maxLength: 200,
      },
    },
  },
  expectText: {
    title: 'Expect visible text',
    group: 'assert',
    summary: 'Pass when this text is visible. Matches part of a longer text and ignores letter case.',
    primary: 'text',
    params: {
      text: { kind: 'text', label: 'Text', help: 'Text a user should be able to see.', required: true, maxLength: 500 },
    },
  },
  expectNoText: {
    title: 'Expect text to be gone',
    group: 'assert',
    summary: 'Pass when this text is not visible (anymore).',
    primary: 'text',
    params: {
      text: { kind: 'text', label: 'Text', help: 'Text a user should not see.', required: true, maxLength: 500 },
    },
  },
  expectValue: {
    title: 'Expect a field value',
    group: 'assert',
    summary: 'Pass when the field with this label holds exactly this value.',
    params: {
      label: { kind: 'text', label: 'Field label', help: LABEL_HELP, required: true, maxLength: 200 },
      value: {
        kind: 'text',
        label: 'Value',
        help: 'Expected value. Use "" for an empty field.',
        required: true,
        allowEmpty: true,
        maxLength: 5000,
        redact: true,
      },
    },
  },
  expectFocused: {
    title: 'Expect keyboard focus',
    group: 'assert',
    summary: 'Pass when keyboard focus is on the field with this label.',
    primary: 'label',
    params: {
      label: { kind: 'text', label: 'Field label', help: LABEL_HELP, required: true, maxLength: 200 },
    },
  },
  expectPath: {
    title: 'Expect a page path',
    group: 'assert',
    summary: 'Pass when the address bar shows this path on the test origin (query and hash are ignored).',
    primary: 'path',
    params: {
      path: {
        kind: 'path',
        label: 'Path',
        help: 'Expected path. Must start with "/".',
        required: true,
        maxLength: 2000,
        placeholder: '/welcome',
      },
    },
  },
  rememberFields: {
    title: 'Remember field values',
    group: 'recovery',
    summary:
      'Remember what these fields hold right now, in memory only. Place it just before the user makes the mistake.',
    primary: 'fields',
    params: {
      fields: {
        kind: 'list',
        label: 'Field labels',
        help: 'Labels of the fields whose valid input must survive the mistake.',
        required: true,
        maxLength: 200,
        maxItems: 30,
      },
      as: {
        kind: 'text',
        label: 'Snapshot name',
        help: 'Optional. Only needed when one journey remembers fields more than once.',
        required: false,
        maxLength: 60,
      },
    },
  },
  expectFieldsKept: {
    title: 'Expect fields were kept',
    group: 'recovery',
    summary:
      'The recovery assertion. Pass when every remembered field still holds the same value. Reports the names of lost fields, never their values.',
    primary: 'as',
    params: {
      as: {
        kind: 'text',
        label: 'Snapshot name',
        help: 'Optional. The snapshot to compare with. Defaults to the unnamed snapshot.',
        required: false,
        maxLength: 60,
      },
    },
  },
};

export const ACTIONS = Object.keys(STEP_DEFS) as Action[];

/** Parameter definitions of an action as a plain record, for generic code. */
export function paramsOf(action: Action): Record<string, ParamDef> {
  return STEP_DEFS[action].params as Record<string, ParamDef>;
}

/** The parameter that may be written directly after the action name, if any. */
export function primaryOf(action: Action): string | undefined {
  return STEP_DEFS[action].primary;
}

export function isAction(name: string): name is Action {
  return Object.hasOwn(STEP_DEFS, name);
}

/** Steps that prove the app has reacted, which makes the next read deterministic. */
export function isAssertion(action: Action): boolean {
  return STEP_DEFS[action].group === 'assert';
}

// ---------------------------------------------------------------------------
// Viewports
// ---------------------------------------------------------------------------

export interface ViewportSpec {
  /** Name as written in the journey: a preset or WIDTHxHEIGHT. */
  name: string;
  width: number;
  height: number;
  /** Emulate a touch device with a mobile layout viewport. */
  mobile: boolean;
}

export const VIEWPORT_PRESETS: Record<string, Omit<ViewportSpec, 'name'>> = {
  desktop: { width: 1280, height: 800, mobile: false },
  tablet: { width: 820, height: 1180, mobile: true },
  mobile: { width: 390, height: 844, mobile: true },
};

export const DEFAULT_VIEWPORTS = ['desktop'];

const CUSTOM_VIEWPORT = /^([1-9]\d{2,3})x([1-9]\d{2,3})$/;

/** Returns the viewport for a name, or a reason why the name is not usable. */
export function resolveViewport(name: string): ViewportSpec | string {
  const preset = VIEWPORT_PRESETS[name];
  if (preset) return { name, ...preset };
  const match = CUSTOM_VIEWPORT.exec(name);
  if (!match) {
    return `Unknown viewport "${name}". Use ${Object.keys(VIEWPORT_PRESETS).join(', ')} or a size such as 1440x900.`;
  }
  const width = Number(match[1]);
  const height = Number(match[2]);
  if (width < 320 || width > 3840 || height < 320 || height > 2160) {
    return `Viewport "${name}" is out of range. Width must be 320 to 3840 and height 320 to 2160.`;
  }
  return { name, width, height, mobile: false };
}

// ---------------------------------------------------------------------------
// Journey model
// ---------------------------------------------------------------------------

export interface Finding {
  /** What went wrong in the session, in plain words. */
  observed?: string;
  /** What a user should have been able to do instead. */
  expected?: string;
}

/** Never read by the runner and never printed. Kept out of exports by default. */
export interface PrivateNotes {
  replay?: string;
  notes?: string;
}

export interface Journey<S extends Step = Step> {
  name: string;
  goal: string;
  viewports: string[];
  finding?: Finding;
  private?: PrivateNotes;
  steps: S[];
}

export type ParsedJourney = Journey<ParsedStep>;

export const LIMITS = {
  fileChars: 256 * 1024,
  name: 120,
  goal: 600,
  findingText: 1000,
  privateText: 2000,
  steps: 200,
  viewports: 6,
} as const;

/**
 * Describes a step for logs and reports. Values typed into or read from fields
 * are deliberately left out.
 */
export function describeStep(step: Step): string {
  switch (step.action) {
    case 'visit':
      return `visit ${step.path}`;
    case 'fill':
      return `fill "${step.label}"`;
    case 'select':
      return `choose "${step.option}" in "${step.label}"`;
    case 'check':
      return `tick "${step.label}"`;
    case 'uncheck':
      return `untick "${step.label}"`;
    case 'click':
      return `click ${step.role} "${step.name}"`;
    case 'press':
      return step.label ? `press ${step.key} in "${step.label}"` : `press ${step.key}`;
    case 'expectText':
      return `expect text "${step.text}"`;
    case 'expectNoText':
      return `expect no text "${step.text}"`;
    case 'expectValue':
      return `expect the value of "${step.label}"`;
    case 'expectFocused':
      return `expect focus on "${step.label}"`;
    case 'expectPath':
      return `expect path ${step.path}`;
    case 'rememberFields':
      return `remember ${step.fields.map((f) => `"${f}"`).join(', ')}`;
    case 'expectFieldsKept':
      return 'expect remembered fields were kept';
  }
}
