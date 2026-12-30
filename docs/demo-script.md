# Three-minute demo script

Target length: 3:00. Record at 1280x720 or larger, with the terminal font big
enough to read on a phone. Everything shown must be real: real commands, real
output, a real pull request. Use the placeholders below until those exist.

**Disclosure that must be said and shown in the video:** the bug is planted on
purpose with `demo/regression/lost-input-on-invalid-email.patch`. It is not a
discovery and it is not Firedrill evidence. Put the same sentence in the video
description.

## Before recording

- [ ] `npm ci`, `npm run setup` and `npm run verify` pass on the recording machine.
- [ ] `npm run demo:status` says `FIXED (the shipped default)`.
- [ ] The pull request exists: `<PR_URL>` with the red commit `<RED_SHA>` and the
      green commit `<GREEN_SHA>` (see "Prepare the pull request" at the end).
- [ ] Browser zoom 125%, notifications off, bookmarks bar hidden.
- [ ] Two terminal tabs open in the repository root. The Builder is running
      (`npm run builder:dev`). TaskPilot is not running (FlowGuard starts it).

## Script

| Time | On screen | Say |
|---|---|---|
| 0:00 to 0:20 | TaskPilot, "New project". Type a name and a description, a mistyped email, press Create. The error appears and the fields are still filled. | "Tests fill in forms correctly. Users do not. They mistype an email, get an error, fix it, and expect the rest of what they typed to still be there. Nobody tests that, so nobody notices when it breaks." |
| 0:20 to 0:40 | Terminal: `git apply demo/regression/lost-input-on-invalid-email.patch`, then `git diff --stat`. Show the three added lines. | "Here is a change of the kind a coding agent makes while tidying a submit handler. I am planting it on purpose for this demo; the patch is in the repository and the README says so. Three lines." |
| 0:40 to 1:00 | TaskPilot again (rebuilt). Happy path: everything valid, Create, "Project saved". | "The happy path still works. Every ordinary test stays green." |
| 1:00 to 1:20 | Same form, mistyped email, Create. Name and description are empty. Fix the email, Create: "Enter a project name". | "But make one mistake and your work is gone. Fixing the email is no longer enough." |
| 1:20 to 1:50 | The pull request `<PR_URL>`, red commit. Open the failed check `presubmit / ci / journeys`. Scroll to the FAIL block. Highlight file and line, "Project name became empty; Description became empty", and the journeys digest. | "FlowGuard is a Chainguard Check. It replays this journey in a real browser in a microVM and fails the pull request. It names the journey file and line, and the fields that were lost, never their values. And it explains where to look, clearly enough for an agent to fix it." |
| 1:50 to 2:15 | The Builder. The example journey: point at the bracket from "Remember field values" to "Expect fields were kept", then at the YAML. Click Export. | "The journey is a small file a person can read. You write it in this Builder from a session replay: what the user did, what must survive the mistake. Same parser as the check, so what exports is what runs." |
| 2:15 to 2:35 | Terminal: `git apply -R demo/regression/lost-input-on-invalid-email.patch`, commit, push. The pull request, green commit: the same check passes. Show the same digest. | "The fix touches application code only. Same check, same journeys, same digest: it went green because the app changed, not the test." |
| 2:35 to 2:50 | Terminal in another repository: `ls`, then `node flowguard/bin/flowguard.mjs run` against the second app, passing. | "It is one folder with two dependencies. Copy it into another repository, point it at your app, write a journey. Here it is on a completely different app." |
| 2:50 to 3:00 | README, top. | "FlowGuard. Keep the path back from a mistake working. Open source, link below." |

## If there is Firedrill evidence

Replace 2:35 to 2:50 with the two Firedrill runs: the replay at the moment the
AI user got stuck (run 1), then the same goal completing (run 2), with the real
counts read out, for example "two of three finished before, three of three
after". Only do this with authentic runs against the normal app. Never present
the planted regression as something Firedrill found.

## Prepare the pull request

```bash
git checkout -b demo/lost-input-regression
npm run demo:regress
git commit -am "demo: planted regression (disclosed), clears details on a rejected submit"
git push -u origin demo/lost-input-regression
# open the pull request, wait for the red check, note <RED_SHA>

npm run demo:fix
git commit -am "fix: keep project details when a submission is rejected"
git push
# wait for the green check, note <GREEN_SHA>
```

Pull request description, to paste:

> This pull request demonstrates FlowGuard. The first commit applies a
> **planted regression** (`demo/regression/lost-input-on-invalid-email.patch`):
> a rejected submission clears the project name and description. The second
> commit reverts only that application change. No file under `journeys/`,
> `flowguard/` or `.chainguard/` changes in this pull request, and the check was
> not rerun. Journeys digest on both commits: `sha256:<DIGEST>`.

## Video description

> FlowGuard: a Chainguard Check that fails a pull request when users can no
> longer recover from a mistake without losing their work. The regression shown
> is planted on purpose for the demo and disclosed in the README.
> Repository: `<REPO_URL>`. Pull request shown: `<PR_URL>`.
