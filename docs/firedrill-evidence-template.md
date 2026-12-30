# Firedrill evidence

Blank template. Fill it in from real runs only. Leave a field empty if you do
not have it, and never estimate a number.

Keep the filled-in copy outside the repository if it contains links or IDs you
do not want public. Use made-up data in every example you paste.

## Summary

| | |
|---|---|
| App under test | |
| Commit tested in run 1 | |
| Goal, word for word | |
| Test data supplied to the AI users | |
| "Done when" | |
| Person who ran it | |

## Run 1 (before the fix)

| | |
|---|---|
| Date and time (with time zone) | |
| Firedrill simulation ID(s) | |
| URL tested (local tunnel, preview, ...) | |
| App commit ID | |
| Number of AI users | |
| Devices or screen sizes | |
| Audience or personas (saved audience name) | |
| Completed | of |
| Gave up | of |
| Got stuck or ran out of steps | of |
| Report link (who can open it?) | |

### Sessions

| AI user | Device | Outcome | Where it went wrong (replay timestamp) | What they did just before | What the screen showed |
|---|---|---|---|---|---|
| | | | | | |
| | | | | | |
| | | | | | |

### The obstacle

| | |
|---|---|
| Observed behaviour, in one or two sentences | |
| How many of the AI users hit it | of |
| On which devices | |
| Replay link and timestamp | |
| Why it is a problem for a real user | |
| Was it found by the AI users, unprompted? | yes / no |

If no obstacle was found, write that here, with the goals that were tried:

## The journey

| | |
|---|---|
| Journey file | `journeys/` |
| Line of the failing step | |
| Commit where it fails | |
| Failure message (Expected / Observed) | |
| Journeys digest in the failing run | `sha256:` |

## The fix

| | |
|---|---|
| Pull request | |
| What changed in the application, in one or two sentences | |
| Commit where the check passes | |
| Journeys digest in the passing run (must equal the one above) | `sha256:` |
| Files changed under `journeys/`, `flowguard/`, `.chainguard/` between the two commits | none |
| Was the check rerun to get green? | no |

## Run 2 (after the fix)

| | |
|---|---|
| Date and time (with time zone) | |
| Firedrill simulation ID(s) | |
| URL tested | |
| App commit ID | |
| Same goal text and test data as run 1? | yes / no |
| Same AI users and devices as run 1? | yes / no |
| State reset before the run? How? | |
| Completed | of |
| Gave up | of |
| Got stuck or ran out of steps | of |
| Did the original obstacle appear again? | |
| Anything new that appeared | |
| Report link (who can open it?) | |

## What we can and cannot say

- Sample size: __ AI users in run 1, __ in run 2. This is too small for any
  statistical claim, and AI users are not real users.
- What the runs show:
- What they do not show:
- Differences between the two runs other than the fix (time, AI user behaviour, URL):
