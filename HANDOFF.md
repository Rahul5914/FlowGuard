# Original Linux handoff

**Update:** [Windows verification and demo instructions](docs/windows.md) supersede the
original notes below for Windows and local Chainguard validation.

What was built, what was actually observed to work, what was not, and what you
still have to do. Written on 2026-12-29.

## In one paragraph

FlowGuard is complete and runs end to end on a local Linux machine: the portable
check, the TaskPilot demo app, a second demo app, the Builder, a disclosed
planted regression, 160 automated tests and a 24-case verification script. The
recovery example works: with the planted regression the happy path still passes
and the recovery journey fails on the lost-field assertion with the journey file
and line; with the regression reverted, the same journeys pass. **Nothing has
run on Chainguard or Firedrill yet, and nothing has run on Windows.** Those are
the open items, with exact steps below.

## Commands

The same in PowerShell and in a Linux or macOS shell. Run them in the `FlowGuard` folder.

```powershell
npm ci                # demo app and Builder toolchain (root package-lock.json)
npm run setup         # flowguard/ dependencies from its own lockfile, Chromium download, doctor
npm run flowguard     # the check: builds and starts TaskPilot, runs 5 journey runs, stops it

npm run demo:regress  # apply the planted regression (demo only)
npm run flowguard     # expect exit 1, three FAIL blocks
npm run demo:fix      # revert it
npm run flowguard     # expect exit 0, same journeys digest
npm run demo:status   # must say FIXED before you commit, package or verify

npm run builder:dev   # Builder at http://127.0.0.1:5174
npm run taskpilot:dev # demo app at http://127.0.0.1:5173
npm test              # 160 tests
npm run test:unit     # the ones that need no browser
npm run typecheck     # four TypeScript projects
npm run verify        # the proof run, writes .verify/results.md
npm run package       # writes FlowGuard.zip
```

In PowerShell, check an exit code with `$LASTEXITCODE`. In bash, `echo $?`.

Directly, without npm:

```powershell
node flowguard/bin/flowguard.mjs run
node flowguard/bin/flowguard.mjs run --grep "Recover from an invalid teammate email"
node flowguard/bin/flowguard.mjs validate
node flowguard/bin/flowguard.mjs doctor
node flowguard/bin/flowguard.mjs help
```

## Verified (observed on the build machine)

Environment: Linux x64, Node.js 22.24.0, npm 10.9.9, playwright-core 1.63.0
driving Chromium 159.0.8154.112.

| What | Result |
|---|---|
| `npm run verify` | 22 passed, 0 failed, 2 not run. Full table: [docs/verification-results.md](docs/verification-results.md) |
| Tests of the portable check (`flowguard/test`) | 110 passed, 0 failed |
| Repository tests (`tests/`) | 50 passed, 0 failed |
| Type check | 4 of 4 projects pass |
| Production builds | TaskPilot and the Builder build |
| Clean install | `npm ci` in the root and in `flowguard/`, both from lockfiles regenerated from scratch |
| Fresh extract of the ZIP | Extracted to a path containing spaces, then `npm ci`, `npm run setup`, `npm run flowguard`, the red and green demo flow, `npm test` and `npm run verify`. Results in "Smoke test of the archive" below |
| Empty journeys folder | Exit 0 with a skip message; the app and the browser are not started (trap-tested) |
| Invalid YAML, unsupported step | Exit 2 with `file:line:column` and the reason |
| Happy path | Passes on the fixed app and on the planted regression, as a journey and as an ordinary scripted test |
| Recovery journey | Exit 1 on the planted regression, at `journeys/recover-from-invalid-teammate-email.yaml:19`, fields "Project name" and "Description"; exit 0 on the fixed app with the identical journeys digest |
| Mobile and desktop | All five runs pass on the fixed app (390x844 and 1280x800) |
| Builder round trip | A journey exported from the Builder UI runs in the real command line and imports back byte for byte |
| Second app | In a clean temporary folder with no `node_modules` above it, with only the copied `flowguard/` folder: passes; with its own planted bug: exit 1 |
| Egress guard | Requests, redirects and other local ports are refused; a second local server received 0 requests |
| Other browser mode | The check's browser tests also pass with an explicitly given full Chromium binary (`FLOWGUARD_CHROMIUM_PATH`), which is how it runs in Chainguard |
| Other Node.js version | The check's tests also pass on Node.js 24.24.0 |
| The check's own commands | The four commands of the `journeys` check, read from `.chainguard/ci.yaml` and run locally in order without a shell, in a clean copy with the variables a Checks VM sets: all exit 0 and the run ends with the summary block. This is an emulation on a local machine, **not** a Chainguard run (verification case F0) |
| Known vulnerabilities | `npm install` reported 0 for both lockfiles on the build date |
| UI | Both apps were looked at in screenshots at 390 px and at desktop width; tests assert no sideways scrolling and a name on every control |

Two defects were found and fixed during this review, both with a test that fails
without the fix:

1. A full Chromium binary contacts a Google account service on start. The egress
   guard refused it, but the report blamed it on a journey. It is now reported
   once per run as the browser's own traffic.
2. For server-rendered forms that submit a moment after the click, the recovery
   assertion could look at the old page and pass. Every step now waits for a
   page load that is under way.

## Not verified

| What | Why not | How to close it |
|---|---|---|
| `chainctl checks validate .` | `chainctl` could not be downloaded on the build machine | Install `chainctl`, run it in the repository root, fix what it reports. `npm run verify` picks it up automatically when it is on the PATH (case F1) |
| The checks in a Chainguard microVM | No account, no pull request | Steps in the next section |
| Package versions in Wolfi (`nodejs-22` at 22.18 or newer, the `chromium` version, fonts) | The package index was not reachable | The `doctor` step of the check prints the Node.js and Chromium versions and tests text rendering. Read its output on the first run |
| How annotations and the summary look on a pull request | Needs a real run | Look at the failed check on the demo pull request |
| Windows | The build machine was Linux | Run the quick start and `npm run verify` in PowerShell. The scripts avoid shell syntax, start npm through its JavaScript entry point, and stop the app with `taskkill`, but none of that was executed on Windows |
| The Chromium download in `npm run setup` | `cdn.playwright.dev` was not reachable; a preinstalled build was used | Run `npm run setup` on your machine. If the host is blocked, set `FLOWGUARD_CHROMIUM_PATH` |
| playwright-core 1.63.0 with its own Chromium 153.0.8010.12 | Only Chromium 159 was available | Same as above; `doctor` and `npm test` tell you |
| Firedrill | No account was used and no credits were spent | [docs/firedrill.md](docs/firedrill.md) |
| macOS | Not tried | Run the quick start |

The Chainguard and Firedrill facts used here were read from public documentation
through a summarising fetch tool. Sources, and which facts rest on them, are in
[docs/platform-verification.md](docs/platform-verification.md).

## What you have to do

### Before the hackathon window

1. **Read the full rules about work done before the event.** The Checkmate page
   says existing projects are allowed only with significant changes made during
   hackathon week (28 to 31 January 2027) and must be declared at submission.
   This repository was prepared in December 2026. Decide with the organisers'
   rules in front of you how to handle that. This is your decision, not something
   this repository can settle.
2. **Choose a licence and add `LICENSE`.** An open source licence is required
   for every entry. Add author names to the README.
3. **Sign up.** Everyone on the team needs Chainguard Checks access and a
   WeMakeDevs registration. Checks is in beta; the docs name `chainctl develop init`
   or the account team as the way in.
4. Run the quick start on your own machine, on Windows if that is what you use.

### Chainguard

```bash
# in a public github.com repository that contains these files
chainctl checks validate .          # must pass; fix .chainguard/ci.yaml if it does not
chainctl checks explain .           # compare with what you expect
git push                            # then connect the repository to Chainguard Checks
```

Then open a first pull request with any small change and read the log of
`presubmit / ci / journeys`:

- the `check the browser` step should end with `Result:  READY`,
- the `run the journeys` step should end with `Result:  PASSED (exit 0)`.

If `doctor` reports a problem, it is an infrastructure problem with a hint
(Node.js too old, browser does not start, no fonts). Fix the environment in
`.chainguard/ci.yaml`, not the check. Then do the demo pull request from the
README ("The planted regression") and record both commit IDs and the digest.

### Firedrill

Follow [docs/firedrill.md](docs/firedrill.md) against the normal app, and fill in
[docs/firedrill-evidence-template.md](docs/firedrill-evidence-template.md) from
real runs only.

### Submission

Record the video with [docs/demo-script.md](docs/demo-script.md), write the post
from [docs/blog-outline.md](docs/blog-outline.md), and replace every placeholder.
Nothing was published, pushed or submitted for you.

## Missing evidence (placeholders to replace)

| Placeholder | Where it is used |
|---|---|
| `<REPO_URL>` | demo script, blog outline |
| `<PR_URL>`, `<RED_SHA>`, `<GREEN_SHA>`, `<DIGEST>` | demo script, blog outline, evidence template |
| `<VIDEO_URL>` | blog outline |
| Firedrill simulation IDs, replay links, counts | evidence template |
| Authors, licence | README |
| "What surprised us in the microVM" | blog outline, section 4 |

## Known issues and rough edges

- **`.chainguard/ci.yaml` is unvalidated.** It uses only keys found in the docs
  and passes a local lint, which is not the same as `chainctl`.
- **playwright-core is pinned to 1.63.0**, not the newest release (1.66.1 on the
  build date), because 1.63.0 is the version whose browser path was available to
  test with. Bump it in `flowguard/package.json`, run `npm install` in
  `flowguard/`, then `npm run setup` and `npm test`.
- **The Chromium in Chainguard is the distribution's**, not Playwright's build.
  Small differences are possible. The run log prints the browser version.
- **Some Chromium builds contact their own services** (seen: an account service
  on start). The egress guard refuses it and the run prints a `Note:` line.
- **TypeScript 7.1.2 and Vite 8.4.6** are recent major versions. They worked
  here; older editors may not understand every compiler option.
- **Importing a hand-written journey into the Builder drops its comments.**
- **Screenshots are not redacted** unless `report.maskFields` is set.
- **`npm run verify` needs the npm registry** for case E1 (it installs the
  copied check from its lockfile in a temporary folder).
- **The Builder's example is the repository's own journey**, loaded at build
  time, so the Builder needs the `journeys/` folder to build.
- A journey step waits at most `timeouts.stepMs` (5 s by default). A slow first
  page load of a development server can need more.

## Decisions made for you

Change them if you disagree; each is one place in the code.

| Decision | Reason |
|---|---|
| Node.js 22.18 or newer, no build step for the check | The runner executes its TypeScript with Node's type stripping, so "copy the folder" is the whole installation |
| The config is JSON and holds the start command; journeys are YAML and hold no commands | A journey file stays pure data |
| Exit codes 0, 1, 2 | Passed or nothing to check; product regression; could not run |
| No retries, ever | A flaky pass would undermine the red-then-green story |
| `expectFieldsKept` must follow an `expect...` step | Makes the comparison wait for the app instead of sleeping |
| Labels and names are matched exactly | No guessing; the failure message lists what is on the page |
| Field values never appear in output | Journeys may be run against realistic data one day |
| The origin must be on this machine unless the config opts out | The check cannot be pointed at someone else's site by a journey |
| Chromium only | One browser, pinned, with the distribution's package in Chainguard |

## Smoke test of the archive

`FlowGuard.zip` was built with `npm run package`, checked with two independent
ZIP readers, extracted into a new folder whose path contains spaces, and used
from there with nothing but the documented commands.

| Step in the extracted copy | Observed |
|---|---|
| Archive contents | 112 files, one root folder `FlowGuard/`, dotfiles present, no `node_modules`, `dist`, `.git`, reports, `.env` or binaries; all checksums valid |
| `npm ci` | 29 packages added |
| `npm run setup` | `flowguard/` installed from its lockfile; doctor: READY (the browser download was skipped, see "Not verified") |
| `npm run flowguard` | 5 runs passed, exit 0 |
| `npm run demo:regress`, `npm run flowguard` | 2 passed, 3 failed, exit 1 |
| `npm run demo:fix`, `npm run flowguard` | 5 passed, exit 0, the same digest `sha256:32a7730a61b1` as the failing run |
| `npm test` | 160 passed, 0 failed |
| `npm run verify` | 22 passed, 0 failed, 2 not run |

## Where things are

| Path | Contents |
|---|---|
| `flowguard/` | The portable check: `bin/`, `src/`, `test/`, `schema/`, `examples/`, `chainguard-examples/`, its own `package.json` and lockfile |
| `journeys/` | The three journeys of this repository |
| `flowguard.config.json` | This repository's FlowGuard config |
| `.chainguard/ci.yaml` | This repository's Chainguard Checks config (unvalidated) |
| `apps/taskpilot/` | Demo app |
| `apps/builder/` | Builder |
| `demo/regression/` | The planted regression patch and its README |
| `demo/second-app/` | The second app, its config and journey |
| `tests/` | Repository tests |
| `scripts/` | `setup`, `typecheck`, `test`, `regression`, `verify`, `package` |
| `docs/` | Firedrill protocol and evidence template, demo script, blog outline, platform sources, verification results |
