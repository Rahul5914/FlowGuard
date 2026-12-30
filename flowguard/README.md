# FlowGuard, the portable check

Replays user journeys in a real browser against your local test server and fails
when a user cannot recover from a mistake without losing valid work.

This folder is the whole check. It has its own `package.json` and lockfile, two
runtime dependencies (`playwright-core` and `yaml`), and imports nothing from
outside itself. Copy it into a repository and it works there.

## Requirements

- Node.js 22.18 or newer. The runner executes its TypeScript sources directly
  with Node's built-in type stripping, so there is no build step. Because of
  that, this folder must not live inside a `node_modules` folder.
- A Chromium or Chrome browser. Either the build that `playwright-core`
  downloads, or one you point at with `FLOWGUARD_CHROMIUM_PATH`.
- An app that can be started locally and uses labels on its form fields.

## Install in a repository

This is not zero setup: steps 3 and 4 are yours to do.

```bash
# 1. Copy this folder to the root of your repository (leave node_modules behind).
cp -r flowguard /path/to/your/repo/flowguard
cd /path/to/your/repo

# 2. Install its two pinned dependencies from its own lockfile.
npm ci --omit=dev --prefix flowguard

# 3. Tell it where your app runs and how to start it.
node flowguard/bin/flowguard.mjs init --base-url http://127.0.0.1:3000 --start "npm start"

# 4. Write a journey: copy journeys/recover-from-invalid-email.yaml.example to a
#    name ending in .yaml and replace the labels with the ones in your app.

# 5. Get a browser (once per machine), check the machine, run.
npm run browser:install --prefix flowguard
node flowguard/bin/flowguard.mjs doctor
node flowguard/bin/flowguard.mjs run
```

On Windows, replace step 1 with (robocopy reports success with exit code 1):

```powershell
robocopy flowguard C:\path\to\your\repo\flowguard /E /XD node_modules flowguard-report
```

Add `flowguard-report/` to your `.gitignore`. To run on pull requests, see
[chainguard-examples/README.md](chainguard-examples/README.md).

Until a `.yaml` journey exists, `run` prints a skip message, exits 0, and starts
neither your app nor a browser. It does not even need `npm ci` at that point.

## Configuration

`flowguard.config.json`, in the folder you run the check from (or `--config`).
Paths are relative to the file. Unknown keys are an error. A complete example
is in [examples/flowguard.config.example.json](examples/flowguard.config.example.json).

| Key | Default | Meaning |
|---|---|---|
| `baseUrl` | none | Origin of the app under test, for example `http://127.0.0.1:3000`. Scheme, host and port only. Must be `localhost`, `127.x.x.x`, `[::1]` or `*.localhost`. |
| `journeys` | `journeys` | Folder with journey files. Read recursively. Every `.yaml` and `.yml` file is a journey. |
| `server.command` | none | Shell command that starts your app. Without it, the app must already be running. |
| `server.cwd` | `.` | Working folder for the command. |
| `server.readyPath` | `/` | Path that answers (any status below 500) once the app is ready. |
| `server.startTimeoutMs` | `120000` | How long to wait for the app. |
| `server.env` | `{}` | Extra environment variables for the command. |
| `allowedOrigins` | `[]` | Other local origins the page may talk to, for example a local API on another port. |
| `allowNonLocalOrigins` | `false` | Set to `true` only if you really mean to test a remote site. |
| `report.dir` | `flowguard-report` | Where `report.json`, `summary.md` and screenshots go. |
| `report.screenshots` | `on-failure` | Or `off`. |
| `report.maskFields` | `false` | Paint over every form field in screenshots. |
| `timeouts.stepMs` | `5000` | Longest wait for one step. |
| `timeouts.journeyMs` | `60000` | Longest time for one journey in one viewport. |
| `timeouts.settleMs` | `250` | How long remembered fields must stay unchanged for `expectFieldsKept` to pass. |

The start command lives in this file (or in your own CI script), never in a
journey. The config is reviewed like `package.json`. Journey files are data.

FlowGuard starts the app, polls `readyPath` until it answers, runs the journeys,
and stops the whole process tree. If something already answers on the origin
before it starts the app, it refuses to run, so a stale server is never tested
by accident. Pass `--no-server` to test a server you started yourself.

## Journey files

```yaml
flowguard: 1                 # format version, required
journey: Recover from an invalid email          # required
goal: Sign up, fixing a mistyped email without retyping the name.   # required
viewports: [ desktop, mobile ]                  # optional, default [ desktop ]
finding:                                        # optional, public
  observed: After submitting a mistyped email, the name field was empty again.
  expected: Only the email needs fixing.
steps:                                          # required, the first step must be "visit"
  - visit: /signup
  - fill: { label: Full name, value: Sam Rivera }
  - fill: { label: Email, value: sam.rivera@example }
  - rememberFields: [ Full name ]
  - click: { role: button, name: Create account }
  - expectText: Enter a valid email address
  - expectFieldsKept
```

Viewports: `desktop` (1280x800), `tablet` (820x1180, touch), `mobile` (390x844,
touch, mobile layout), or a size such as `1440x900`. A journey runs once per
viewport, each time in a fresh browser context with empty storage.

The parser is strict. Unknown keys, unknown steps, anchors, aliases, tags,
several documents in one file and files over 256 KiB are errors, reported with
line and column. [schema/journey.schema.json](schema/journey.schema.json) gives
editors completion; it is generated from the same table the parser uses.

An optional `private:` block (`replay`, `notes`) is accepted, ignored and never
printed. The runner warns when it sees one. The Builder leaves it out of exports
unless you ask for it.

### Steps

Fields are found by their accessible label, controls by ARIA role and accessible
name. Both are matched exactly. That is the same information a screen reader
user gets, and it does not break when class names or markup change.

| Step | Example | What it does |
|---|---|---|
| `visit` | `- visit: /projects/new` | Opens a path on the test origin. Only a path: a journey cannot name another site. |
| `fill` | `- fill: { label: Email, value: a@b.test }` | Replaces the content of a text field. `value: ""` clears it. |
| `select` | `- select: { label: Plan, option: Professional }` | Chooses an option of a `<select>` by its visible text. |
| `check` | `- check: Send me updates` | Ticks a checkbox, radio button or switch. |
| `uncheck` | `- uncheck: Send me updates` | Unticks a checkbox or switch. |
| `click` | `- click: { role: button, name: Save }` | Clicks a control. Roles: button, link, checkbox, radio, switch, tab, menuitem, option, combobox. |
| `press` | `- press: Enter` or `- press: { key: Enter, label: Email }` | Presses a key on the focused element, or in a field. Keys: Enter, Tab, Shift+Tab, Escape, Space, the arrow keys, Backspace, Delete, Home, End. |
| `expectText` | `- expectText: Project saved` | Passes when the text is visible. Matches part of a longer text, ignoring case. |
| `expectNoText` | `- expectNoText: Enter a valid email` | Passes when the text is not visible. |
| `expectValue` | `- expectValue: { label: Email, value: a@b.test }` | Passes when the field holds exactly this value. For checkboxes use `checked` or `unchecked`. |
| `expectFocused` | `- expectFocused: Email` | Passes when keyboard focus is on that field. |
| `expectPath` | `- expectPath: /projects` | Passes when the address shows this path. Query and hash are ignored. |
| `rememberFields` | `- rememberFields: [ Full name, Plan ]` | Remembers what these fields hold, in memory only. Put it just before the mistake. |
| `expectFieldsKept` | `- expectFieldsKept` | **The recovery assertion.** Passes when every remembered field still holds the same value. |

There is no step that runs JavaScript, a shell command or an arbitrary URL, and
none that sleeps.

### The recovery assertion

```yaml
  - rememberFields: [ Project name, Description, Due date ]   # just before the mistake
  - click: { role: button, name: Create project }             # the submission that is rejected
  - expectText: Enter a valid email address                   # what the user sees
  - expectFieldsKept                                          # nothing else was lost
```

- `expectFieldsKept` must come directly after an `expect...` step. That step
  proves the app has finished handling the submission, so the comparison does
  not race it. The parser enforces this.
- Text fields, textareas, selects, checkboxes, radio buttons, switches and
  contenteditable elements are compared.
- After the first comparison succeeds, the fields are watched for
  `timeouts.settleMs` more, so a reset that lands a moment later is caught too.
- Classic form posts work as well. Every step first waits for a page load that
  is under way, so the comparison is made on the page the server sent back, not
  on the one it replaces. The one case this cannot cover: an app that starts
  loading the new page later than `timeouts.settleMs` after a message that was
  already on screen. Assert something only the new page shows in that case.
- A failure lists each affected field as "became empty", "holds a different
  value", "was unticked", "was ticked" or "is no longer on the page".
- Values stay in the runner's memory. They are never printed, written to the
  report or sent anywhere.
- To remember more than one set of fields in a journey, name them:
  `- rememberFields: { fields: [ Street ], as: address }` and `- expectFieldsKept: address`.

## Commands

```text
node flowguard/bin/flowguard.mjs run        run every journey
node flowguard/bin/flowguard.mjs validate   check journey files without a browser
node flowguard/bin/flowguard.mjs doctor     check that this machine can run journeys
node flowguard/bin/flowguard.mjs init       write a starter config and an example journey
node flowguard/bin/flowguard.mjs schema     print the JSON Schema of journey files
node flowguard/bin/flowguard.mjs help       all options
```

Useful options of `run`: `--grep <text>` (only journeys whose name contains the
text), `--base-url`, `--journeys`, `--no-server`, `--report-dir`, `--chromium`,
`--headed`, `--annotations auto|chainguard|off`.

### Exit codes

| Code | Meaning |
|---|---|
| 0 | Every journey passed, or no journeys are configured (explicit skip). |
| 1 | A journey failed. The app under test misbehaved: a product regression. |
| 2 | FlowGuard could not do its job: invalid config, invalid journey file, missing dependency or browser, the app did not start. Says nothing about the app. |

If both happen in one run, 2 wins: a verdict would be a guess. A failed journey
is never retried.

### Output

- **Terminal.** One `PASS`, `FAIL`, `ERROR` or `SKIP` line per run. A failure
  shows the journey file and line, the failing step, Expected, Observed, a
  repair hint, the page path and the screenshot file.
- **`report.json`.** Everything above, machine-readable, plus timings per step,
  blocked hosts and the journeys digest.
- **`summary.md`.** A short brief of the first failure, with the steps the user
  took before it broke and the command to rerun only that journey. Written for
  a person or a coding agent.
- **Screenshot** of the page when a step failed. If taking it fails, the report
  says why and the original failure is still reported.
- **Journeys digest.** A SHA-256 over the journey files, printed on every run.
  The same digest on a failing and a passing commit shows the tests were not
  changed in between.

## For coding agents

When this check fails on a change you made:

1. Read `flowguard-report/summary.md`. It names the journey file and line, what
   was expected, what was observed, which fields were affected, and what the
   user did before it broke.
2. Fix the application code. The hint says where this kind of problem usually
   comes from; it does not know your source files.
3. Run only the failing journey again with the `Rerun:` command from the output.
4. Do not edit the journey files, `flowguard.config.json`, this folder or the
   check configuration to get a pass, and do not rerun until it passes by
   chance. The journeys digest printed on every run shows whether the tests
   changed.

Exit code 2 is not a verdict about your change: it means the check could not
run (bad config, journey file, browser or app start). The message says which.

## Browser

FlowGuard looks for a browser in this order:

1. `--chromium <path>`, `FLOWGUARD_CHROMIUM_PATH`, or `CHROMIUM_PATH`.
2. The Chromium build pinned by this `playwright-core` version, installed with
   `npm run browser:install` (downloads from `cdn.playwright.dev`).
3. On Linux, a system Chromium or Chrome in a well-known location.

Nothing is downloaded during a run. A missing or broken browser is exit 2 with
instructions, never a pass. `doctor` starts the browser and checks, in a few
seconds, that it reaches a local page, lays out text (fonts are present), finds
a field by its label, and cannot reach a second local server standing in for
"somewhere else".

`playwright-core` is pinned to 1.63.0, whose own Chromium build is 153.0.8010.12.
With another Chromium the run still works in our tests (the test machine had
Chromium 159), but small behaviour differences are possible. The log prints the
browser version on every run.

## Security and privacy

- **One origin.** A journey can only name a path. The origin comes from the
  config and has to be on this machine unless the config opts out.
- **No way out for the browser.** Chromium is started behind a local proxy that
  refuses every request, and only the exact `host:port` of the allowed origins
  bypasses it. That covers redirects, WebSockets, IP literals and other local
  ports. A request filter additionally aborts cross-origin requests at the first
  hop. Blocked hosts are listed in the report, by host name only. Requests
  that no page asked for (some Chromium builds contact their own update or
  account services) are refused in the same way and listed apart from the journeys.
- **Leaving the origin fails the journey.** If the page navigates somewhere
  else, the step fails with "The app left the test origin".
- **No code from journeys.** No step evaluates a value from a journey as code,
  and only the config can start a process.
- **Field values are never printed.** Not in the terminal, the report, the
  summary or the annotations. Step descriptions say `fill "Email"`, not what was
  typed. Page paths are printed without query strings.
- **Limits.** Screenshots show whatever was on screen and are not redacted
  unless `report.maskFields` is on. They stay in the local report folder; keep
  that folder out of Git and out of uploads. Texts you write in a journey
  (`expectText`, labels, option names) are printed. Uncaught page errors are
  printed, shortened. Use synthetic data.
- **Sandbox.** Chromium is started through Playwright, which passes
  `--no-sandbox` by default. Run untrusted pages inside a VM or container.

## Tests of this folder

```bash
npm ci --prefix flowguard        # includes TypeScript for the type check
npm test --prefix flowguard      # journey format, config, exit codes, real-browser runs, egress guard
npm run typecheck --prefix flowguard
```

The tests use a small fixture app in `test/fixtures/`. They do not need the
rest of the repository this folder came from.
