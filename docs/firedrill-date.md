# TaskPilot • Checking a due date after an email error

Two simulated users tested the [live project form](https://flowguard-rahul5914.vercel.app/projects/new) twice. Both runs used the normal app. The separate, intentionally planted lost-fields example on the landing page was never used for this test.

## Goal

Save Website Redesign with a description, a due date of 15 March 2027 and a pending teammate. The plan specified an incomplete teammate email first, then a correction. Email rejection was expected. Date confusion was an independent observation.

## What changed

In the [first run](https://app.firedrill.run/simulations/e4a6e54f-e545-43b3-9b97-ac5d644ce1b0/results), Thandiwe paused at 0:22 to interpret the month-first input. At 0:27 she checked the long date in the sidebar. On a phone that summary sits below the submit button. Firedrill flagged date order as friction for one of two users. Neither user lost data.

Commit 8f51840 adds guidance above the native date picker and shows the date in words immediately underneath. The input references the confirmation through aria-describedby. The two new browser tests failed against bc44a99 and passed after the change. They cover 390 px and 1280 px, including an ambiguous date, email rejection and clearing the date.

## Matched rerun

| AI user | Device | Original | After | Steps in both |
| --- | --- | --- | --- | --- |
| Rohan | Phone, 390 × 844 | 42 s | 33 s | 8 |
| Thandiwe | Laptop, 1280 × 800 | 69 s | 51 s | 9 |

Both users saved the right project and confirmed the pending invitation in both runs. In the [second replay](https://app.firedrill.run/simulations/0072d410-cd20-4d2c-9bed-7af95803fe50?tab=sessions), Thandiwe entered the date at 0:15 and moved to email at 0:17. The original hesitation was absent from her recorded observations. Two simulated sessions per version cannot establish a speed improvement or generalize to real users.

The [comparison report](https://app.firedrill.run/simulations/0072d410-cd20-4d2c-9bed-7af95803fe50/results) confirmed the date in words was visible. The native month-first input remained an observation. The change helps people verify what they entered without altering their browser’s date format.

For the demo, open the first laptop session at 0:22, show the inline confirmation on a phone, then open the second laptop session at 0:15. Replay access may require the owner’s Firedrill workspace.
