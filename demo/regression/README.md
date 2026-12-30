# The planted regression

`lost-input-on-invalid-email.patch` is a demonstration aid. It is **not applied**
in the shipped app, it is **not a discovery**, and it is **not Firedrill evidence**.

It adds three lines to `apps/taskpilot/src/features/useProjectForm.ts`. With them,
every submit attempt clears the project name and the description before the
validation result is looked at:

- submitting an invalid teammate email wipes two valid fields,
- correcting only the email is then not enough to finish,
- the happy path still passes, because the project is saved from the values that
  were validated just before the reset.

| | npm | Git |
|---|---|---|
| Apply | `npm run demo:regress` | `git apply demo/regression/lost-input-on-invalid-email.patch` |
| Revert | `npm run demo:fix` | `git apply -R demo/regression/lost-input-on-invalid-email.patch` |
| Which state am I in? | `npm run demo:status` | `git status` |

Both ways make the same change; a test checks that. The npm scripts also work
without Git and refuse to touch the file if it was edited by hand.

The patch changes application code only. It never touches `journeys/`,
`flowguard/` or `.chainguard/`. `npm run package` and `npm run verify` refuse to
run while it is applied.
