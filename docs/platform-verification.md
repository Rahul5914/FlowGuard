# Platform facts: sources and what was checked

FlowGuard's Chainguard and Firedrill integration was written from public
documentation. This file records where each fact comes from, so a reader can
tell a verified fact from an assumption.

**How these pages were read.** On 2026-12-29, through a web fetch tool that
returns a summary of each page (some from copies stored on 2026-12-26 to
2026-12-29), plus a `git clone` of the examples repository. Exact wording and
details may differ on the live pages. Re-read the links before relying on a detail.

**What was not possible where this was built.** `chainctl` could not be
downloaded (`dl.enforce.dev` was not reachable), the Wolfi package index could
not be read (`packages.wolfi.dev`), no container runtime was available, and no
Chainguard or Firedrill account was used. So nothing here was executed on
either platform.

## Chainguard Checks

| Fact FlowGuard relies on | Source | Status |
|---|---|---|
| Checks are configured in `.chainguard/ci.yaml`, or one file per group in `.chainguard/ci/`. A repository uses one layout, not both. | [Configuration reference](https://www.chainguard.dev/docs/chainguard/checks/configuration), [examples repository](https://github.com/erikaheidi/checks-examples) `CLAUDE.md` | Read |
| In the single-file layout, other top-level `.yaml` files in `.chainguard/` are read as check files. This is what makes the drop-in `flowguard.yaml` a safe addition. | Configuration reference; examples repository, `lint/README.md` | Read |
| `validate` and `explain` also read nested `.chainguard/` folders in single-file layouts. FlowGuard therefore keeps its example in `chainguard-examples/`, not in a nested `.chainguard/`. | [Run checks](https://www.chainguard.dev/docs/chainguard/checks/run-checks) | Read |
| Top-level keys: `version` (must be `1`), `environment`, `checks` (others exist; unknown keys are refused). | Configuration reference | Read |
| `environment.packages` and `environment.vars`. Packages are Wolfi package names. | Configuration reference | Read |
| Check keys used here: `description`, `steps`, `timeout`, `network.egress`. Step keys: `name`, `cmd`. | Configuration reference; examples repository (`monorepo/go-node/.chainguard/ci/web.yaml`) | Read |
| A string `cmd` runs without a shell and is split on whitespace; shell syntax is refused. | Configuration reference | Read |
| The repository is checked out at `/work`. Commands run as `root` by default. | Configuration reference | Read |
| No network unless a check lists hosts under `network.egress`. | [Overview](https://www.chainguard.dev/docs/chainguard/checks), configuration reference | Read |
| Packages `nodejs-22`, `npm`, `chromium`; Chromium is at `/usr/bin/chromium`; Playwright's own browser downloads target other distributions, so use `executablePath`. | [Examples](https://www.chainguard.dev/docs/chainguard/checks/examples), "Browser tests with Playwright" | Read |
| Tests can reach a server started in the same VM at `127.0.0.1` without an egress entry. | Examples page; [services page](https://www.chainguard.dev/docs/chainguard/checks/variations-services-caches) | Read |
| Egress needed for `npm ci`: `registry.npmjs.org`. | Examples page | Read |
| HTTPS to allowed hosts is intercepted with a per-VM certificate authority; `NODE_EXTRA_CA_CERTS` and similar variables are set. | Overview, configuration reference | Read |
| Built-in variables `CG_DEADLINE` and `CHAINGUARD_BASE_REVISION`. FlowGuard uses their presence to detect a Checks VM. | Configuration reference | Read |
| Annotations: `::error file=...,line=...,title=...::message`. Summary: Markdown between `::sandbox-summary::` and `::end-sandbox-summary::`. At most 50 annotations; only the last 1 MiB of the log is read. | Configuration reference; examples repository `CLAUDE.md` | Read |
| Check names on a pull request: `presubmit / ci / CHECK` (single file), `presubmit / FILE / CHECK` (directory layout). | Configuration reference; examples repository | Read |
| `chainctl checks validate .` works offline, needs no account, and reports line-numbered errors. `chainctl checks explain` prints the resolved config. | Overview, run-checks page, examples repository | Read |
| The VM has only BusyBox, GNU tar and the listed packages. `/tmp` is in memory. Default size 2 vCPU, 8 GB. | [Troubleshooting](https://www.chainguard.dev/docs/chainguard/checks/troubleshooting), configuration reference | Read |
| Checks is in beta and works with github.com repositories only. | Overview | Read |

Examples repository commit read: `02108a17a488c68fdd505f641320cc9b279923a2` (2026-12-14).

### Not verified

| Open question | Why it matters | How to close it |
|---|---|---|
| Do `.chainguard/ci.yaml` and `flowguard/chainguard-examples/flowguard.yaml` validate? | A local lint (`tests/repo.test.ts`) only checks them against the keys listed above. | `chainctl checks validate .` |
| Does the `journeys` check pass in a microVM? | Nothing was run there. | Open a pull request. |
| Is Wolfi's `nodejs-22` at 22.18 or newer? | The runner needs Node's type stripping. | The first step of the check prints the Node version (`doctor`). If it is older, use a newer Node package. |
| Which Chromium version does Wolfi ship, and does it work with `playwright-core` 1.63.0? | Playwright 1.63.0 is built for Chromium 153. Locally it drove Chromium 159 without problems. | `doctor` prints the version and fails with an infrastructure message if the browser does not start. |
| Does the `chromium` package bring fonts? | Without fonts, text has no size and visibility checks are meaningless. | `doctor` checks text rendering and names the fix. |
| How do the annotation and summary lines render on a pull request? | The syntax is from the docs; the rendering was not seen. | Look at the failed check on the demo pull request. |
| Does Chromium start as `root` in the VM? | Playwright passes `--no-sandbox` by default (checked in its source), which is what running as root needs. | `doctor`. |

## Firedrill

| Fact used in docs/firedrill.md | Source | Status |
|---|---|---|
| Side track requirements: one clear goal, a real problem with a session replay, the fix and a second run. Judged separately. A Check and a main-track entry are still needed. | [Checkmate page](https://www.wemakedevs.org/hackathons/checkmate) | Read |
| CLI package `@firedrill-run/cli`, Node.js 22 or newer. Commands `login`, `run <url> "<question>"`, `credits --users --max-steps`, `tunnel <port>`, `rerun <id>`, `report <id> --out report.pdf`. Flags `--users` (1 to 20), `--screen phone\|tablet\|laptop\|WxH`, `--max-steps`, `--json`. | [CLI reference](https://docs.firedrill.run/cli/reference.md), [hackathon guide](https://firedrill.run/hacker-docs) | Read |
| `run` against localhost opens a tunnel and prints a watch link. | [Local development](https://docs.firedrill.run/simulations/localhost.md) | Read |
| Results: "Watch from" a finding's timestamp; "Run again" with the same AI users; "Compared with" an earlier run; share links with access levels; Export PDF. | [Session replays and findings](https://docs.firedrill.run/results/reports.md), hackathon guide | Read |
| Per AI user, "Device" changes the screen size; an audience can be saved and reused; test data can be uploaded as context. | [AI users and personas](https://docs.firedrill.run/simulations/audiences.md) | Read |
| Start with two or three AI users and one clear question; report actual counts; only test apps you own, with test data. | Hackathon guide | Read |

Not verified: any Firedrill run. No account was used and no credits were spent.

## Checkmate rules that affect this repository

From the [Checkmate page](https://www.wemakedevs.org/hackathons/checkmate), as read on 2026-12-29:

- Scorecard: useful to others 30, easy to reuse 20 (finalists are copied into a
  repository they have never run in), well built 20, original idea 20, clear demo 10.
- A "best save" that only passed because it was rerun, or was changed to let the
  problem through, does not count. Planting a problem on purpose is allowed if
  the README says so.
- The project must be in a public github.com repository with an open source licence.
- Existing projects are allowed only with significant changes made during
  hackathon week (28 to 31 January 2027), and this must be stated at submission.
  **This repository was prepared before that window. Read the full rules and
  decide how to handle that before submitting.** See HANDOFF.md.
- Mention in the README if you started from one of the examples.

## Local tools

| Tool | Version observed on 2026-12-29 |
|---|---|
| Node.js | 22.24.0 (also 24.24.0 for a type-stripping smoke test) |
| npm | 10.9.9 |
| playwright-core | 1.63.0 (latest on npm at the time: 1.66.1) |
| Chromium | 159.0.8154.112, a build preinstalled on the build machine at the path where Playwright 1.63.0 looks for its own Chromium 153.0.8010.12. Playwright's own download was not reachable. |
| TypeScript | 7.1.2 |
| Vite | 8.4.6 |
| React | 19.3.1 |
| yaml | 2.9.1 |

Playwright's download locations, from `playwright-core install --dry-run chromium`:
`cdn.playwright.dev`, with `playwright.download.prss.microsoft.com` as a fallback
for some files.
