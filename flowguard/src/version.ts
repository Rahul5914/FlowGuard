export const TOOL_NAME = 'flowguard';
export const TOOL_VERSION = '0.1.0';
export const REPORT_SCHEMA_VERSION = 1;

/** Exit codes. They mirror "passed / a check failed / the checks could not run". */
export const EXIT = {
  /** Every journey passed, or there was nothing to check. */
  ok: 0,
  /** At least one journey failed: the app under test misbehaved. */
  regression: 1,
  /** FlowGuard could not do its job: bad config, bad journey file, no browser, no server. */
  infrastructure: 2,
} as const;
