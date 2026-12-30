# Blog post outline

Working title: **Your tests never make mistakes. Your users do.**

Alternative: "The check that makes a typo on purpose".

Audience: developers who ship forms and let coding agents touch them. About
1,200 words. Every command and output in the post must be copied from a real
run; use the placeholders until then.

## 1. The bug nobody has a test for (about 150 words)

- A form, a mistyped email, an error message, and an empty form.
- Why it survives: the happy-path test fills everything in correctly, so the
  code that runs after a rejected submission is never executed by a test.
- Why it matters more now: an agent asked to "clean up the submit handler" keeps
  the tests green. Green is all it was asked for.

## 2. One assertion (about 200 words)

- `rememberFields` before the mistake, `expectFieldsKept` after the error.
- Show the 16-line journey.
- What it reports: the field names, never the values. The journey file and
  line, never a guess at a source line.
- Screenshot of the failure output from `<PR_URL>`.

## 3. From a session replay to a regression test (about 200 words)

- Watching a replay of an AI user getting stuck is where the journey comes from.
- The Builder: what happened, what was expected, the steps, a live preview.
- No magic: a person watches and writes. Why that is the honest scope.
- Private notes and replay links stay out of the exported file.

## 4. Making it a Chainguard Check (about 250 words)

- Three packages (`nodejs-22`, `npm`, `chromium`), one egress host.
- The app and the browser share a microVM and talk over `127.0.0.1`.
- Using the distribution's Chromium instead of Playwright's download, and what
  `doctor` checks before any journey runs.
- Annotations on the journey file and a summary on the check.
- What surprised us in the microVM: `<fill in from the first real run>`.

## 5. Keeping the browser on a leash (about 150 words)

- A journey can only name a path.
- A proxy that refuses everything, with one exception: the test origin.
- Why a request filter alone is not enough (redirects).

## 6. Red, then green, and why you can believe it (about 150 words)

- The planted regression, said plainly: three lines, on purpose.
- The journeys digest: same digest on the red and the green commit.
- No retries. Exit 1 for a regression, exit 2 for "could not run".

## 7. What it does not do (about 100 words)

- Chromium only. One origin. Labels required. No replay ingestion.
- Screenshots are local and unredacted by default.

## 8. Try it (about 50 words)

- The four quick-start commands.
- Copying the folder into your own repository.
- Links: `<REPO_URL>`, `<PR_URL>`, `<VIDEO_URL>`.

## Assets to collect before writing

- [ ] Screenshot of the failed check on the pull request
- [ ] Screenshot of the Builder with the bracket visible
- [ ] The failure block as text
- [ ] The two digests
- [ ] If available: authentic Firedrill counts for run 1 and run 2, stated as counts
