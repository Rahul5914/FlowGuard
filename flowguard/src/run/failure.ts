// What a failed step looks like to a reader: what was expected, what was seen,
// and where to look. None of these texts ever contain a value that was typed
// into or read from a field.

import { formatDuration, plural, quoteList } from '../util/text.ts';

export type FailureKind =
  | 'fields_lost'
  | 'field_not_found'
  | 'control_not_found'
  | 'ambiguous_target'
  | 'not_actionable'
  | 'unsupported_field'
  | 'option_not_found'
  | 'text_not_visible'
  | 'text_still_visible'
  | 'value_mismatch'
  | 'focus_mismatch'
  | 'path_mismatch'
  | 'navigation_failed'
  | 'left_test_origin'
  | 'journey_timeout'
  | 'unexpected';

export type FieldChangeKind = 'became_empty' | 'changed' | 'unticked' | 'ticked' | 'missing';

export interface FieldChange {
  label: string;
  change: FieldChangeKind;
}

export interface Diagnosis {
  kind: FailureKind;
  /** A short headline. */
  title: string;
  expected: string;
  observed: string;
  /** Where to look and what usually causes this. Never a guess at a source line. */
  hint: string;
  /** For fields_lost: which fields, and how they changed. */
  fields?: FieldChange[];
}

/** Thrown by a step to stop the journey with a diagnosis. */
export class StepFailure extends Error {
  readonly diagnosis: Diagnosis;
  constructor(diagnosis: Diagnosis) {
    super(diagnosis.title);
    this.name = 'StepFailure';
    this.diagnosis = diagnosis;
  }
}

const CHANGE_WORDS: Record<FieldChangeKind, string> = {
  became_empty: 'became empty',
  changed: 'holds a different value',
  unticked: 'was unticked',
  ticked: 'was ticked',
  missing: 'is no longer on the page',
};

export function describeChange(change: FieldChange): string {
  return `"${change.label}" ${CHANGE_WORDS[change.change]}`;
}

export const diagnose = {
  fieldsLost(remembered: string[], rememberedAtLine: number, changes: FieldChange[]): Diagnosis {
    const kept = remembered.filter((label) => !changes.some((change) => change.label === label));
    return {
      kind: 'fields_lost',
      title: 'Valid input was lost while recovering from a mistake',
      expected: `Every field remembered at line ${rememberedAtLine} still holds what the user entered: ${quoteList(remembered)}.`,
      observed:
        `${changes.length} of ${plural(remembered.length, 'remembered field')} changed: ${changes.map(describeChange).join('; ')}.` +
        (kept.length > 0 ? ` Still intact: ${quoteList(kept)}.` : ''),
      hint:
        'Something reset or re-created these fields while the app handled the mistake. Look at the code that runs when a submission is rejected: ' +
        'a state reset or form.reset() that belongs after a successful save, a component that is re-mounted (for example a changing React key), ' +
        'or a server-rendered form that does not send the submitted values back. Keep the input until the save succeeds.',
      fields: changes,
    };
  },

  fieldNotFound(label: string, pagePath: string, waitedMs: number, available: string[]): Diagnosis {
    return {
      kind: 'field_not_found',
      title: `No field labelled "${label}"`,
      expected: `A field labelled "${label}" is on the page.`,
      observed:
        `No field with that label appeared within ${formatDuration(waitedMs)} on ${pagePath}.` +
        (available.length > 0
          ? ` Labelled fields on the page: ${quoteList(available)}.`
          : ' No labelled fields were found on the page.'),
      hint:
        'Labels are matched exactly. If the label changed on purpose, update the journey. ' +
        'Otherwise the field lost its accessible label, or the page that holds it did not render.',
    };
  },

  controlNotFound(role: string, name: string, pagePath: string, waitedMs: number, available: string[]): Diagnosis {
    return {
      kind: 'control_not_found',
      title: `No ${role} named "${name}"`,
      expected: `A ${role} with the accessible name "${name}" is on the page.`,
      observed:
        `No such ${role} appeared within ${formatDuration(waitedMs)} on ${pagePath}.` +
        (available.length > 0 ? ` Controls with that role on the page: ${quoteList(available)}.` : ` The page has no ${role} at all.`),
      hint:
        'Names are matched exactly. If the control was renamed on purpose, update the journey. ' +
        'Otherwise it is missing, or it has no accessible name (for example an icon button without a label).',
    };
  },

  ambiguous(what: string, count: number): Diagnosis {
    return {
      kind: 'ambiguous_target',
      title: `More than one ${what}`,
      expected: `Exactly one ${what}.`,
      observed: `${count} elements match. FlowGuard will not guess which one a user means.`,
      hint: 'Give each control a unique accessible name. People using a screen reader cannot tell identical names apart either.',
    };
  },

  notActionable(what: string, reason: string, waitedMs: number): Diagnosis {
    return {
      kind: 'not_actionable',
      title: `The ${what} cannot be used`,
      expected: `The ${what} can be used.`,
      observed: `It is on the page but ${reason} (waited ${formatDuration(waitedMs)}).`,
      hint: 'A user is stuck at this point too. Check what should enable or reveal the control after the previous step.',
    };
  },

  unsupportedField(label: string, wanted: string, suggestion: string): Diagnosis {
    return {
      kind: 'unsupported_field',
      title: `"${label}" is not ${wanted}`,
      expected: `The field labelled "${label}" is ${wanted}.`,
      observed: 'The element with that label is a different kind of control.',
      hint: suggestion,
    };
  },

  optionNotFound(label: string, option: string, available: string[]): Diagnosis {
    return {
      kind: 'option_not_found',
      title: `"${label}" has no option "${option}"`,
      expected: `The select labelled "${label}" offers the option "${option}".`,
      observed:
        'That option is not offered.' + (available.length > 0 ? ` Options offered: ${quoteList(available)}.` : ' It offers no options.'),
      hint: 'Options are matched by their visible text. Update the journey or restore the option.',
    };
  },

  textNotVisible(text: string, pagePath: string, waitedMs: number, presentButHidden: boolean, previous: string | undefined): Diagnosis {
    return {
      kind: 'text_not_visible',
      title: `Expected text did not appear`,
      expected: `The text "${text}" is visible.`,
      observed: presentButHidden
        ? `The text is in the page on ${pagePath} but hidden from view (waited ${formatDuration(waitedMs)}).`
        : `It did not appear within ${formatDuration(waitedMs)} on ${pagePath}.`,
      hint:
        (previous ? `The step before this one was: ${previous}. Check that it leads to this text. ` : '') +
        'If the wording changed on purpose, update the journey.',
    };
  },

  textStillVisible(text: string, pagePath: string, waitedMs: number): Diagnosis {
    return {
      kind: 'text_still_visible',
      title: 'Text that should be gone is still visible',
      expected: `The text "${text}" is not visible.`,
      observed: `It was still visible after ${formatDuration(waitedMs)} on ${pagePath}.`,
      hint: 'If this is an error message, check that it is cleared once the user corrects the input.',
    };
  },

  valueMismatch(label: string, state: 'empty' | 'different', waitedMs: number): Diagnosis {
    return {
      kind: 'value_mismatch',
      title: `"${label}" does not hold the expected value`,
      expected: `The field labelled "${label}" holds the value written in the journey.`,
      observed:
        (state === 'empty' ? 'The field is empty' : 'The field holds a different value') +
        ` (waited ${formatDuration(waitedMs)}). Values are not printed.`,
      hint: 'Check what writes to this field between the previous step and this one.',
    };
  },

  focusMismatch(label: string, focusedOn: string, waitedMs: number): Diagnosis {
    return {
      kind: 'focus_mismatch',
      title: `Keyboard focus is not on "${label}"`,
      expected: `Keyboard focus is on the field labelled "${label}".`,
      observed: `Focus is on ${focusedOn} (waited ${formatDuration(waitedMs)}).`,
      hint: 'After a rejected submission, move focus to the first field that needs attention so keyboard and screen reader users can continue.',
    };
  },

  pathMismatch(expected: string, actual: string, waitedMs: number): Diagnosis {
    return {
      kind: 'path_mismatch',
      title: 'The page is not where the journey expects',
      expected: `The path is ${expected}.`,
      observed: `The path is ${actual} (waited ${formatDuration(waitedMs)}).`,
      hint: 'Check the navigation that should follow the previous step.',
    };
  },

  navigationFailed(path: string, reason: string): Diagnosis {
    return {
      kind: 'navigation_failed',
      title: `Could not open ${path}`,
      expected: `${path} opens on the test origin.`,
      observed: reason,
      hint: 'Open the same path in your browser against the local test server. If the route moved, update the journey.',
    };
  },

  leftTestOrigin(where: string, blockedHosts: string[]): Diagnosis {
    return {
      kind: 'left_test_origin',
      title: 'The app left the test origin',
      expected: 'The journey stays on the configured test origin.',
      observed:
        `The page tried to go to ${where}, which FlowGuard blocks.` +
        (blockedHosts.length > 0 ? ` Blocked: ${blockedHosts.join(', ')}.` : ''),
      hint:
        'FlowGuard only talks to the local test server. If this journey really needs another local service, add it to "allowedOrigins" in the config. ' +
        'External sign-in or payment pages need a local stand-in for tests.',
    };
  },

  journeyTimeout(limitMs: number): Diagnosis {
    return {
      kind: 'journey_timeout',
      title: 'The journey ran out of time',
      expected: `The whole journey finishes within ${formatDuration(limitMs)}.`,
      observed: 'The time limit was reached before this step could run.',
      hint: 'Look for the slow step in the timings above, or raise "timeouts.journeyMs" in the config if the app is simply slow here.',
    };
  },

  unexpected(message: string): Diagnosis {
    return {
      kind: 'unexpected',
      title: 'The step failed in an unexpected way',
      expected: 'The step completes.',
      observed: message,
      hint: 'This is the browser\'s own error message. If it looks like a FlowGuard defect, please report it with the journey file.',
    };
  },
};
