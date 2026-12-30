# Verification results

Produced by `npm run verify` on 2026-12-29T16:57:43.670Z (Linux 6.18.44-fc-v5796 x64, Node.js v22.24.0, Chromium 159.0.8154.112 started (playwright-managed, playwright-core browser cache, playwright-core 1.63.0)). Took 95 s.

**22 passed, 0 failed, 2 not run.** "Not run" means the case needs something this machine does not have. It is not a pass.

| ID | Case | Expected | Observed | Result |
|---|---|---|---|---|
| A1 | Type check of all four TypeScript projects | exit 0 for each | exit 0 for each | PASS |
| A2 | Production build of TaskPilot and the Builder | exit 0, exit 0 | exit 0, exit 0 | PASS |
| A3 | flowguard doctor: browser, fonts, loopback, egress guard | exit 0, READY | exit 0, Result:  READY (exit 0) | PASS |
| B1 | Tests of the portable check (flowguard/test), incl. real-browser tests | exit 0, 0 failed | exit 0, ℹ pass 110, ℹ fail 0 | PASS |
| B2 | Repository tests (tests/): demo app, Builder, patch tooling | exit 0, 0 failed | exit 0, ℹ pass 50, ℹ fail 0 | PASS |
| B3 | Builder export runs in the real CLI and imports back unchanged | the round-trip test passes | passed | PASS |
| C1 | Empty journeys folder passes, without starting the app or the browser | exit 0, SKIP message, no app, no browser | exit 0, SKIP message, no app, no browser | PASS |
| C2 | Invalid YAML fails with location and reason | exit 2, "journeys/broken.yaml:LINE:COL  Invalid YAML: ..." | exit 2, ERROR journeys/broken.yaml:7:3  Invalid YAML: Flow map in block collection must be sufficiently indented and end with a } | PASS |
| C3 | Unsupported operation fails with location and reason | exit 2, "journeys/unsupported.yaml:6:COL  Unknown step "runScript"." | exit 2, ERROR journeys/unsupported.yaml:6:5  Unknown step "runScript". | PASS |
| D1 | Happy-path journey on the fixed app | exit 0 | exit 0, Summary: 2 runs, 2 passed, 0 failed. | PASS |
| D2 | Happy-path journey on the planted regression (it cannot see the bug) | exit 0 | exit 0, Summary: 2 runs, 2 passed, 0 failed. | PASS |
| D3 | An ordinary scripted happy-path test on the planted regression | passes (exit 0) | exit 0, happy-path test passed | PASS |
| D4 | Recovery journey on the planted regression fails on the lost-field assertion | exit 1; desktop and mobile both fail at journeys/recover-from-invalid-teammate-email.yaml:19 (expectFieldsKept) with "Project name" and "Description" emptied | exit 1; 2 failing runs; fields_lost at line 19, fields_lost at line 19 | PASS |
| D5 | A screenshot and a JSON report are written for the failure | 2 screenshots, report.json with outcome "failed" | 2 screenshots, outcome "failed" | PASS |
| D6 | The same recovery journey passes on the fixed app, with unchanged test files | exit 0; same journeys digest as the failing run; files on disk unchanged | exit 0; digest identical (sha256:32a7730a61b1) | PASS |
| D7 | Every journey passes on the fixed app on desktop and on mobile | exit 0; all runs passed; viewports desktop and mobile | exit 0; 5/5 runs passed; viewports desktop and mobile | PASS |
| D8 | The documented command (npm run flowguard): FlowGuard builds, starts, tests and stops the app itself | exit 0; "App is ready"; PASSED | exit 0; app started by FlowGuard; Result:  PASSED (exit 0) | PASS |
| D9 | Chainguard annotation points at the journey file and line of the failure | "::error file=journeys/recover-from-invalid-teammate-email.yaml,line=19,..." and a summary block | ::error file=journeys/recover-from-invalid-teammate-email.yaml,line=19,title=FlowGuard Valid input was lost while recovering from a mistake::Recover from an invalid teammate email (desktop). Expected: Every field remembered at line 16 still holds what the user entered: "Project name", "Description", "Due date". Observed: 2 of 3 remembered fields changed: "Project name" became empty; "Description" became empty. Still intact: "Due date". Hint: Something reset or re-created these fields while the app handled the mistake. Look at the code that runs when a submission is rejected: a state reset or form.reset() that belongs after a successful save, a component that is re-mounted (for example a changing React key), or a server-rendered form that does not send the submitted values back. Keep the input until the save succeeds. | PASS |
| E1 | Clean install of the copied check in a temporary folder (path contains a space, no parent node_modules) | npm ci exit 0; installs exactly playwright-core and yaml; no node_modules above the folder | npm ci exit 0; installed: playwright-core, yaml; node_modules above: 0 | PASS |
| E2 | Second app (other labels, port 4310, server-rendered) passes with its own journey | exit 0; desktop and mobile pass | exit 0; Summary: 2 runs, 2 passed, 0 failed. | PASS |
| E3 | The same copied check catches the second app's own planted bug | exit 1; fields_lost on both viewports | exit 1; fields_lost, fields_lost | PASS |
| F0 | The commands of the journeys check, taken from .chainguard/ci.yaml and run locally in order without a shell (an emulation, not a Chainguard run) | 4 commands exit 0; the run ends with a Chainguard summary block | npm ci: exit 0; npm ci --omit=dev --prefix flowguard: exit 0; node flowguard/bin/flowguard.mjs doctor: exit 0; node flowguard/bin/flowguard.mjs run: exit 0; summary block printed; not applied: FLOWGUARD_CHROMIUM_PATH (no /usr/bin/chromium on this machine) | PASS |
| F1 | chainctl checks validate . | exit 0 | chainctl is not installed on this machine | NOT RUN |
| F2 | The checks run inside a Chainguard microVM on a pull request | journeys check passes on the fixed app and fails on the regression | cannot be run from a local machine | NOT RUN |
