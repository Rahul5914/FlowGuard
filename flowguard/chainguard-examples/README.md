# Adding FlowGuard to Chainguard Checks

`flowguard.yaml` in this folder is a complete check file with its own
environment. Adding it never requires editing a check you already have.

Status: the file follows the public Chainguard Checks documentation
(configuration reference and the "Browser tests with Playwright" example). Run
`chainctl checks validate .` in your repository after copying it. That command
works offline and reports problems with line numbers.

## Pick the case that matches your repository

A repository uses either the directory layout (`.chainguard/ci/*.yaml`) or a
single file (`.chainguard/ci.yaml`), never both.

**No Checks config yet, or you use the directory layout**

```bash
mkdir -p .chainguard/ci
cp flowguard/chainguard-examples/flowguard.yaml .chainguard/ci/flowguard.yaml
```

```powershell
New-Item -ItemType Directory -Force .chainguard/ci | Out-Null
Copy-Item flowguard/chainguard-examples/flowguard.yaml .chainguard/ci/flowguard.yaml
```

**You already have a single `.chainguard/ci.yaml`**

Leave it as it is and put the file next to it. Chainguard Checks reads other
top-level `.yaml` files in `.chainguard/` as check files.

```bash
cp flowguard/chainguard-examples/flowguard.yaml .chainguard/flowguard.yaml
```

```powershell
Copy-Item flowguard/chainguard-examples/flowguard.yaml .chainguard/flowguard.yaml
```

Then, in both cases:

```bash
chainctl checks validate .
chainctl checks explain .     # prints how Checks reads your configuration
```

The check appears on pull requests as `presubmit / flowguard / journeys`.

## Merging by hand instead

If you would rather keep everything in your existing `ci.yaml`, add one entry
under `checks:` and make sure the environment has the three packages. Do not
replace your file with ours.

```yaml
environment:
  packages: [your-existing-packages, nodejs-22, npm, chromium]   # add the last three
  vars:
    FLOWGUARD_CHROMIUM_PATH: /usr/bin/chromium                   # add this
checks:
  # ...your existing checks stay untouched...
  flowguard:
    steps:
      - name: install the app
        cmd: npm ci
      - name: install flowguard
        cmd: npm ci --omit=dev --prefix flowguard
      - name: check the browser
        cmd: node flowguard/bin/flowguard.mjs doctor
      - name: run the journeys
        cmd: node flowguard/bin/flowguard.mjs run
    timeout: 15m
    network:
      egress: [registry.npmjs.org]
```

## What to change

- **The install step.** `npm ci` assumes a Node.js app with a lockfile at the
  repository root. Use whatever installs and builds your app. `cmd` runs without
  a shell, so pipes and `&&` need `script:` instead.
- **Packages.** Add what your app needs to build and start. Package names are
  Wolfi package names; check that they exist before you rely on them.
- **`workdir`.** If your app and `flowguard.config.json` live in a subfolder, add
  `workdir: that/folder` to the check and copy the `flowguard/` folder there.
- **Egress.** `registry.npmjs.org` is needed for `npm ci`. Add hosts only if your
  app's build needs them. The browser does not need any: it only talks to your
  local test server, which runs in the same VM on `127.0.0.1`.
- **Timeout.** 15 minutes is generous. Lower it once you know your numbers.

## What the check needs from the platform

| Need | Why | Source |
|---|---|---|
| `nodejs-22` (22.18 or newer), `npm` | FlowGuard runs its TypeScript directly with Node's type stripping | Checks docs use these package names |
| `chromium` at `/usr/bin/chromium` | The browser. Playwright's own download targets other Linux distributions | Checks docs, "Browser tests with Playwright" |
| Egress to `registry.npmjs.org` | `npm ci` | Checks docs |
| Loopback inside the VM | App and browser talk over `127.0.0.1` | Checks docs: connections to `127.0.0.1` stay inside the VM |

FlowGuard starts Chromium through Playwright, which passes `--no-sandbox`
by default. Checks run commands as `root`, and Chromium refuses to start as
root with its sandbox on. The VM is the isolation boundary here.

## Output on a pull request

Inside a Checks VM (detected through the `CG_DEADLINE` or
`CHAINGUARD_BASE_REVISION` variables) FlowGuard also prints:

- one `::error file=...,line=...,title=...::...` line per failed journey, which
  Checks shows as an annotation on the journey file, and
- a Markdown summary between `::sandbox-summary::` and `::end-sandbox-summary::`.

Use `--annotations chainguard` to force this on, or `--annotations off` to turn
it off. The syntax is taken from the Checks configuration reference. How it
renders on a real pull request has not been observed yet.
