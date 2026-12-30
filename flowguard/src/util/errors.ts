/**
 * Something stopped FlowGuard from running journeys at all. It says nothing
 * about the app under test, so it is reported separately and exits with 2.
 */
export class InfraError extends Error {
  readonly kind: InfraKind;
  readonly hint: string | undefined;
  readonly details: string[];

  constructor(kind: InfraKind, message: string, options: { hint?: string; details?: string[] } = {}) {
    super(message);
    this.name = 'InfraError';
    this.kind = kind;
    this.hint = options.hint;
    this.details = options.details ?? [];
  }
}

export type InfraKind =
  | 'usage'
  | 'config'
  | 'journey_file'
  | 'dependencies'
  | 'browser'
  | 'server'
  | 'report'
  | 'internal';

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
