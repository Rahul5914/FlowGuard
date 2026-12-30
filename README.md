# FlowGuard

**A Chainguard Check that fails a pull request when users can no longer recover from a mistake without losing their work.**

**[Watch the 2:52 demo narrated by Rahul on YouTube](https://youtu.be/nS7sE_bZ2U8)** · [Failed PR check at 1:02](https://youtu.be/nS7sE_bZ2U8?t=62) · [Fix and passing run at 1:38](https://youtu.be/nS7sE_bZ2U8?t=98) · [Firedrill test at 2:04](https://youtu.be/nS7sE_bZ2U8?t=124)

Happy-path tests fill in a form correctly and see it save. Real users mistype an
email, get an error, fix it, and expect everything else they typed to still be
there. When a change breaks that, the happy-path suite stays green.

FlowGuard closes that gap with one assertion and a small workflow around it:

1. Watch a session replay where a user got stuck (from Firedrill or anywhere else).
2. Write down what happened in the **Builder**, a local web page.
3. Export a short, readable **journey** file.
4. The **portable check** replays it in a real browser on every pull request and
   says, with the journey file and line, which fields were lost.

Built for Checkmate, track 02 "Keep Your Agent in Check", with the Firedrill side
track in mind. A coding agent that "fixes" a form and keeps the happy path green
is exactly who this catches, and the failure message is written so the agent can
repair it without a human.

**[Live demo](https://flowguard-rahul5914.vercel.app/) · [Try the form](https://flowguard-rahul5914.vercel.app/projects/new) · [Open Builder](https://flowguard-rahul5914.vercel.app/builder/) · [PR #1](https://github.com/Rahul5914/FlowGuard/pull/1)**

## What the hosted check caught

We deliberately cleared two fields on a rejected submission. Both happy paths still passed.
On desktop and mobile, [line 19](journeys/recover-from-invalid-teammate-email.yaml#L19)
reported that Project name and Description became empty. The keyboard journey caught it too.

| Chainguard run | Browser journeys | Date recovery | Unit suite |
| --- | --- | --- | --- |
| [Planted reset · 77ed6d5](https://github.com/Rahul5914/FlowGuard/runs/163202543848) | 2 passed, 3 failed | Passed | Failed |
| [Fixed · 9e39b1a](https://github.com/Rahul5914/FlowGuard/runs/163202951169) | 5 passed | Passed | Passed |

The unit suite also detected the applied demo patch. The [fix](https://github.com/Rahul5914/FlowGuard/commit/9e39b1a7801a32b97ed08ef42ed722869412e3a1)
removed three lines from the form. Both hosted runs used identical journey files
(`sha256:32a7730a61b1abaab71314f2d62f78b7e8f8b242f2fff61b6b58e08a0d632921`).

[Chainguard failure](https://chainbox-console.chainguard.app/org/a78b8957ae290e46a192855f2151a65148fbf1ff/runs/e81a5c7d-52b5-473f-b8bf-2ae54c09c4fa) · [Chainguard pass](https://chainbox-console.chainguard.app/org/a78b8957ae290e46a192855f2151a65148fbf1ff/runs/570300f8-ffbd-45e2-846b-e2ec699c97ae) · [Journey job](https://github.com/Rahul5914/FlowGuard/runs/163203131209) · [Windows](docs/windows.md) · [Linux](docs/verification-results.md)

### What Firedrill found

In a separate test of the normal app, a simulated laptop user paused to interpret
the date. We added a written date directly below the input. Both simulated users
finished both runs. This small comparison does not establish a speed improvement.

[First report](https://app.firedrill.run/simulations/e4a6e54f-e545-43b3-9b97-ac5d644ce1b0/results) · [Replay at 0:22](https://app.firedrill.run/simulations/e4a6e54f-e545-43b3-9b97-ac5d644ce1b0?tab=sessions) · [Repeat report](https://app.firedrill.run/simulations/0072d410-cd20-4d2c-9bed-7af95803fe50/results) · [Replay at 0:15](https://app.firedrill.run/simulations/0072d410-cd20-4d2c-9bed-7af95803fe50?tab=sessions) · [Comparison notes](docs/firedrill-date.md)

Run links may require GitHub, Chainguard or Firedrill workspace access.

## Quick start (about 5 minutes)

You need Node.js 22.18 or newer and npm. The same commands work in Windows
PowerShell and in a Linux or macOS shell, from any folder, including one with
spaces in its path.

```powershell
npm ci              # the demo app and the Builder
npm run setup       # the check's own pinned dependencies, its Chromium build, then a self-check
npm run flowguard   # builds and starts the demo app, runs every journey, stops the app
```

Expected: five `PASS` lines and `Result:  PASSED (exit 0)`.

Now see it catch something. This applies the [planted regression](#the-planted-regression)
to the demo app, runs the same check, and reverts only the application change:

```powershell
npm run demo:regress
npm run flowguard   # FAIL, exit 1: "Project name" and "Description" became empty
npm run demo:fix
npm run flowguard   # PASS again, with the same journeys digest
```

The other commands:

```powershell
npm run builder:dev      # the Builder at http://127.0.0.1:5174
npm run taskpilot:dev    # the demo app at http://127.0.0.1:5173
npm test                 # all automated tests (about a minute)
npm run verify           # the full proof run with real exit codes (about a minute and a half)
```

`npm run setup` downloads Chromium from `cdn.playwright.dev`. If that host is
blocked, set `FLOWGUARD_CHROMIUM_PATH` to an installed Chrome or Chromium and
run it again.

## What a failure looks like

This is real output from `npm run flowguard` with the planted regression applied.
Two of the three failing runs are cut where marked; they fail in the same way.

```text
FlowGuard 0.1.0
Journeys: journeys (3 files, digest sha256:32a7730a61b1)
Origin:   http://127.0.0.1:4173
Starting app: npm run taskpilot:serve
App is ready at http://127.0.0.1:4173
Browser:  Chromium 159.0.8154.112 (playwright-managed, playwright-core 1.63.0)

PASS  Create a project (happy path)  [desktop 1280x800]  10 steps  272 ms
PASS  Create a project (happy path)  [mobile 390x844]  10 steps  206 ms
[... FAIL  Create a project with the keyboard only  [desktop 1280x800]  step 10 of 17 ...]
FAIL  Recover from an invalid teammate email  [desktop 1280x800]  step 9 of 16
      journeys/recover-from-invalid-teammate-email.yaml:19  expectFieldsKept  (expect remembered fields were kept)
      Valid input was lost while recovering from a mistake
      Expected  Every field remembered at line 16 still holds what the user entered: "Project name", "Description", "Due date".
      Observed  2 of 3 remembered fields changed: "Project name" became empty; "Description" became empty. Still intact: "Due date".
      Hint      Something reset or re-created these fields while the app handled the mistake. Look at the code that runs when a submission is rejected: a state reset or form.reset() that belongs after a successful save, a component that is re-mounted (for example a changing React key), or a server-rendered form that does not send the submitted values back. Keep the input until the save succeeds.
      Page      /projects/new
      Evidence  flowguard-report/recover-from-invalid-teammate-email--desktop.png
      Kind      product regression
[... FAIL  Recover from an invalid teammate email  [mobile 390x844]  step 9 of 16 ...]

Summary: 5 runs, 2 passed, 3 failed.
Report:  flowguard-report/report.json and flowguard-report/summary.md
Rerun:   node flowguard/bin/flowguard.mjs run --grep "Create a project with the keyboard only"
Result:  FAILED, product regression (exit 1)
```

Note what it does and does not say. It names the journey file and the real line
in it. It names the fields, never their values. It does not guess at a line in
your source code. The happy path passes on the broken app, which is the point.

## An example journey

[`journeys/recover-from-invalid-teammate-email.yaml`](journeys/recover-from-invalid-teammate-email.yaml),
as the Builder exports it:

```yaml
flowguard: 1
journey: Recover from an invalid teammate email
goal: Create a project and add a teammate. After mistyping the teammate's email, fix only the email and finish, without retyping anything else.
viewports: [ desktop, mobile ]
finding:
  observed: After submitting a mistyped teammate email, the project name and description were empty again. Correcting only the email was not enough to finish.
  expected: The form points at the email, keeps everything else the user typed, and saves once the email is corrected.
steps:
  - visit: /projects/new
  - fill: { label: Project name, value: Website Redesign }
  - fill: { label: Description, value: Refresh the marketing site before the spring launch. }
  - fill: { label: Due date, value: 2027-03-15 }
  - fill: { label: Teammate email, value: priya.shah@example }
  - rememberFields: [ Project name, Description, Due date ]
  - click: { role: button, name: Create project }
  - expectText: Enter a valid email address
  - expectFieldsKept
  - expectFocused: Teammate email
  - fill: { label: Teammate email, value: priya.shah@example.test }
  - click: { role: button, name: Create project }
  - expectText: Project saved
  - expectText: Website Redesign
  - expectText: priya.shah@example.test
  - expectText: Invite pending
```

`rememberFields` takes a snapshot of the named fields, in memory only, just
before the mistake. `expectFieldsKept` compares them after the app has shown its
error. All fourteen step types are listed in [flowguard/README.md](flowguard/README.md#steps).

## How it fits together

```mermaid
flowchart LR
  replay["Session replay<br/>Firedrill or any other"] -- "a person watches it" --> builder["Builder<br/>local web page"]
  builder -- "export" --> journeys["journeys/*.yaml<br/>reviewed like code"]
  journeys --> runner["flowguard run<br/>the portable check"]
  config["flowguard.config.json<br/>test origin, start command"] --> runner
  runner -- "starts, waits for, stops" --> app["your app<br/>on 127.0.0.1"]
  runner -- "drives" --> browser["Chromium<br/>fenced to the test origin"]
  browser --> app
  runner --> report["report.json, summary.md<br/>screenshot on failure"]
  runner -- "exit 0, 1 or 2<br/>and annotations" --> checks["Chainguard Checks<br/>on every pull request"]
  report -- "open locally" --> builder
```

| Part | Where | What it is |
|---|---|---|
| Portable check | [`flowguard/`](flowguard/) | The runner. One folder with its own `package.json` and lockfile. Imports nothing from the rest of this repository. |
| Journeys | [`journeys/`](journeys/) | Three journeys for the demo app: happy path, recovery, keyboard only. |
| Config | [`flowguard.config.json`](flowguard.config.json) | The test origin and the command that starts the app. |
| Checks config | [`.chainguard/ci.yaml`](.chainguard/ci.yaml) | Runs the check on pull requests. |
| Builder | [`apps/builder/`](apps/builder/) | Write, validate, export and import journeys. Read a `report.json`. |
| TaskPilot | [`apps/taskpilot/`](apps/taskpilot/) | The demo app: a project creation flow with local storage. |
| Second app | [`demo/second-app/`](demo/second-app/) | A different app (server-rendered, other labels, other port) used to prove portability. |
| Planted regression | [`demo/regression/`](demo/regression/) | One small patch for demonstrations. Not applied in the shipped app. |

The Builder validates with the same parser the command line uses, so a journey
that is valid in one is valid in the other. A test exports a journey from the
Builder, runs the file with the real command line, imports it back and compares.

## Use it in your repository

The check is one folder. The short version:

```bash
cp -r flowguard /path/to/your/repo/flowguard        # 1. copy the folder (not its node_modules)
cd /path/to/your/repo
npm ci --omit=dev --prefix flowguard                # 2. two dependencies: playwright-core and yaml
node flowguard/bin/flowguard.mjs init --base-url http://127.0.0.1:3000 --start "npm start"   # 3. where your app runs
npm run browser:install --prefix flowguard          # 4. a browser, once per machine
node flowguard/bin/flowguard.mjs doctor             #    can this machine run journeys?
node flowguard/bin/flowguard.mjs run                # 5. passes with a skip until you add a journey
mkdir -p .chainguard/ci && cp flowguard/chainguard-examples/flowguard.yaml .chainguard/ci/flowguard.yaml   # 6. on pull requests
```

This is not zero setup. You have to tell FlowGuard where your app runs and how
to start it (`flowguard.config.json`), and you have to write at least one journey
with the labels of your own app. Until a journey exists the check passes with an
explicit skip message and starts neither your app nor a browser.

Full instructions, the config reference, every step type, and how to add the
check to a repository that already has Chainguard Checks config are in
[flowguard/README.md](flowguard/README.md) and
[flowguard/chainguard-examples/README.md](flowguard/chainguard-examples/README.md).

## Dependencies and network permissions

| | What | Why |
|---|---|---|
| Runtime of the check | `playwright-core` 1.63.0, `yaml` 2.9.1 | Browser automation and YAML parsing. Both pinned exactly, with a lockfile. Nothing else. |
| This repository | `react`, `react-dom`, `vite`, `@vitejs/plugin-react`, `typescript` | The demo app and the Builder. Not needed by the check. |
| Chainguard packages | `nodejs-22`, `npm`, `chromium` | The package names the Checks docs use for browser tests. |
| Check egress | `registry.npmjs.org` | `npm ci`. The only host in `network.egress`. |
| Local setup egress | `registry.npmjs.org`, `cdn.playwright.dev` | `npm ci`, and the Chromium download in `npm run setup`. |
| The browser | The configured test origin only | See below. |

No database, account, API key, paid model, analytics or external font is used.

**The browser cannot leave your test server.** A journey can only name a path.
The origin comes from the config and must be on this machine unless the config
opts out. Chromium is started behind a local proxy that refuses everything, with
only the exact test `host:port` bypassing it, which also stops redirects and
WebSockets. Requests to other origins are blocked and listed in the report by
host name. Journeys cannot run scripts or shell commands: there is no step for it.

## The planted regression

**Disclosure: the bug in the demo is planted on purpose.** It is not a discovery,
and it is not Firedrill evidence.

[`demo/regression/lost-input-on-invalid-email.patch`](demo/regression/lost-input-on-invalid-email.patch)
adds three lines to TaskPilot's submit handler so that every submit attempt clears
the project name and description before the validation result is looked at.
Submitting an invalid teammate email then wipes two valid fields, and correcting
only the email is no longer enough to finish. The happy path still passes. The
shipped app does not contain the patch, and a test fails if it ever does.

To show it on a real pull request, without ever touching the check:

```bash
git checkout -b demo/lost-input-regression
npm run demo:regress        # or: git apply demo/regression/lost-input-on-invalid-email.patch
git commit -am "demo: planted regression (disclosed), clears details on a rejected submit"
git push -u origin demo/lost-input-regression     # open the PR: the journeys check fails

npm run demo:fix            # or: git apply -R demo/regression/lost-input-on-invalid-email.patch
git commit -am "fix: keep project details when a submission is rejected"
git push                    # same PR, same check, same journeys: it passes
```

The second app has its own disclosed planted bug, switched on with
`REPAIR_SHOP_BUG=drop-values`. See [demo/second-app/README.md](demo/second-app/README.md).

## Best-save pull request checklist

For a red-then-green pull request that holds up to scrutiny:

- [ ] The failing commit and the passing commit show the **same journeys digest**
      in the check log (`Journeys: ... digest sha256:...`).
- [ ] Between red and green, nothing changed under `journeys/`, `flowguard/`,
      `.chainguard/` or `flowguard.config.json`. Only application code changed.
- [ ] The check was not rerun to get green. FlowGuard never retries a journey.
- [ ] The check is not `advisory`, has no `|| true`, and its timeout was not raised to hide a problem.
- [ ] The failure names the journey file, the line, and the affected fields.
- [ ] If the problem was planted, the pull request description and the README say so.
- [ ] No screenshot, replay link or private note is committed or pasted into the pull request.
- [ ] The PR link, the two commit IDs and the two digests are recorded in
      [docs/firedrill-evidence-template.md](docs/firedrill-evidence-template.md) or your notes.

## Firedrill

[docs/firedrill.md](docs/firedrill.md) is a protocol for the side track: one goal,
two or three AI users on desktop and mobile, the fixed app, authentic replays, a
journey for whatever really stopped them, the fix, and a second run of the same
goal. It comes with a blank [evidence template](docs/firedrill-evidence-template.md).
Read the [matched Firedrill runs](docs/firedrill-date.md) for the date-entry
finding, the inline confirmation and the two-device retest.

## Troubleshooting

| Symptom | What to do |
|---|---|
| `No Chromium browser was found` | Run `npm run setup`, or set `FLOWGUARD_CHROMIUM_PATH` to a Chrome or Chromium executable. |
| `Chromium could not be started` | A browser was found but did not start. Run `node flowguard/bin/flowguard.mjs doctor`. On Debian or Ubuntu, `node flowguard/node_modules/playwright-core/cli.js install-deps chromium` installs the missing system libraries. |
| `Something is already answering at http://127.0.0.1:4173` | Another server uses the port. Stop it, or pass `--no-server` to test the one you started. |
| `The app did not become ready` | The start command failed or is slow. The last lines of its output are printed. Run it by hand, then adjust `server.readyPath` or `server.startTimeoutMs`. |
| `No field labelled "..."` | Labels are matched exactly. The message lists the labels that are on the page. |
| `"expectFieldsKept" must come directly after an expect step` | Add an `expectText` for the error message first, so the comparison waits for the app. |
| A journey passes locally and fails in the check | Compare the Chromium versions in the two logs. The check uses the distribution's Chromium, not Playwright's build. |
| `FlowGuard needs Node.js 22.18 or newer` | The runner executes its TypeScript directly with Node's type stripping. Upgrade Node.js. |

## Limitations

- **Chromium only.** No Firefox or WebKit.
- **No replay ingestion.** A person watches the replay and writes the steps.
  The Builder helps with that and does not read any replay format.
- **Accessible names only.** Fields are found by label and controls by role and
  name. An app without labels cannot be tested until it has them.
- **One origin.** Journeys that leave the test origin (external sign-in, payment
  pages) fail by design. Extra local origins can be allowed in the config.
- **Form fields.** The recovery assertion compares inputs, textareas, selects,
  checkboxes, radio buttons, switches and contenteditable elements. It does not
  compare custom canvas editors or uploaded file contents.
- **Screenshots are not redacted by default.** They are local, ignored by Git,
  and show whatever was on screen. Use synthetic data, or set `report.maskFields`.
- **Values in journey files are public.** Use made-up data only.
- **Windows.** The local proof used installed Chrome. See [Windows instructions](docs/windows.md).
- **Imports drop comments.** Importing a hand-written journey into the Builder
  keeps its content and loses its YAML comments.

## Authors and licence

Team Random · [Rahul Kumar](https://github.com/Rahul5914) and [Rima Roy](https://github.com/rima-123)

Released under the [MIT License](LICENSE).

This project did not start from one of the Chainguard examples. The check file
follows the pattern of the "Browser tests with Playwright" example in the
Chainguard Checks docs. Sources are listed in
[docs/platform-verification.md](docs/platform-verification.md).

More: [demo script](docs/demo-script.md), [blog outline](docs/blog-outline.md),
[handoff](HANDOFF.md).
