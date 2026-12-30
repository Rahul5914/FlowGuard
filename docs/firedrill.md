# Firedrill protocol

How to use Firedrill's AI users to find a real obstacle in the app, turn it into
a FlowGuard journey, fix it, and show with a second run that the fix worked.

**Honesty rules for this document and for anything written from it**

- The planted regression in `demo/regression/` is a demonstration aid. It is
  **never** Firedrill evidence and must never be described as something the AI
  users found. Run Firedrill against the normal, shipped app.
- Report what happened, with counts: "2 of 3 AI users finished". Do not
  generalise to real users and do not claim statistical significance from a
  handful of sessions.
- If the AI users find nothing, say so, and try another realistic goal. A clean
  run is a result.
- No Firedrill session has been run for this repository yet. Every result table
  below is a blank template.

Commands and screen names in this document come from the Firedrill docs as read
on 2026-12-29 (see [platform-verification.md](platform-verification.md)). They
were not executed while preparing this repository. Check `npx @firedrill-run/cli --help`
for the current options.

## What the side track asks for

1. One clear goal for the AI users.
2. A real problem they hit, visible in a session replay.
3. Your fix, and a second run of the same goal showing the outcome.

A Check and a main-track entry are still required. FlowGuard is the Check: the
journey you write from the replay is what keeps the problem from coming back.

## Before you start

- A Firedrill account with credits. The hackathon page describes an event code
  entered under Settings, Billing. Do not put the code, API keys or account
  details in the repository.
- Node.js 22 or newer.
- Only test apps you own, with made-up data. TaskPilot sends no email and stores
  everything in the browser, so there is nothing to stop before.
- Decide where screenshots and replay links will live. Not in Git.

## Run 1: find something real

### 1. Start the normal app

```powershell
npm run demo:status      # must say: FIXED (the shipped default)
npm run taskpilot:serve  # http://127.0.0.1:4173
```

### 2. Give one goal, not instructions

Do not tell the AI users which buttons to click. A goal that fits this app:

> Create a project named Website Redesign with a description and a due date, add
> the teammate using the supplied test email, and confirm that the project was
> saved with that teammate.

Supply the test data as context (in the web app: Context, Upload; or in the goal text):

```text
Project name:   Website Redesign
Description:    Refresh the marketing site before the spring launch.
Due date:       15 March 2027
Teammate email: priya.shah@example.test
```

"Done when": the page confirms the project is saved and shows the teammate as
pending. Reaching the form is not enough.

### 3. Start small, on desktop and on a phone

Two or three AI users, at least one on a phone-sized screen. From a terminal,
with the app running locally (the CLI opens a tunnel to it and prints a watch link):

```bash
npx @firedrill-run/cli login
npx @firedrill-run/cli credits --users 3 --max-steps 20      # cost estimate first
npx @firedrill-run/cli run http://127.0.0.1:4173 "Create a project named Website Redesign with a description and a due date, add the teammate using the supplied test email, and confirm that the project was saved with that teammate." --users 2
npx @firedrill-run/cli run http://127.0.0.1:4173 "<the same goal>" --users 1 --screen phone
```

Or use the web app: per AI user, Details, Device changes the screen size. Save
the AI users as an audience so run 2 can use the same ones.

Write down the simulation ID of every run straight away.

### 4. Review the replays

In Results, open each finding and use "Watch from" to jump to the moment. For
every session note:

- did the AI user complete the goal, give up, or get stuck
- the timestamp where the trouble starts
- what they did just before, and what the screen showed after
- whether it happened on desktop, phone or both

Look especially at what happens after a mistake: an invalid email, a missing
field, a past date. That is where happy-path tests are blind.

**If nothing stops them:** record that (it is a fair result for the shipped app),
and try another realistic goal. Do not reach for the planted regression. Ideas:

- "Start a project, leave the page, come back and finish it."
- "Create two projects for the same teammate."
- "Create a project using only the keyboard."
- "You made a typo in the teammate's email. Fix it and finish."
- "Find out which teammates are still pending."
- A persona with Access set to keyboard only or screen reader.

### 5. Turn the obstacle into a failing journey

```powershell
npm run builder:dev      # http://127.0.0.1:5174
```

1. "Start empty". Fill in the journey name, the goal as you gave it, the
   viewport it happened on, the observed problem and the expected recovery.
2. Put the replay link and the timestamp in the private fields. They stay out
   of the export by default.
3. Re-create what the AI user did as steps. Use the labels and button names
   visible in the replay.
4. If input was lost after an error: add "Remember field values" before the
   step that goes wrong, an "Expect visible text" for the message, then "Expect
   fields were kept".
5. Export the file into `journeys/`.

Prove that it fails for the right reason, on the app as it is:

```powershell
npm run flowguard        # must FAIL on your new journey, at the step you saw in the replay
```

If it passes, the journey does not capture the problem yet. Do not continue
until it fails on the current app. Commit the journey together with the failing
state (or note the commit ID it fails on).

### 6. Fix the app, not the journey

Change application code only. Then:

```powershell
npm run flowguard        # must PASS, with the same journeys digest as the failing run
```

The digest in the log (`digest sha256:...`) is the proof that the tests did not
change between red and green.

## Run 2: same goal, comparable conditions

- **Fresh state.** A new browser profile per AI user, or "Reset demo data" in
  the app's footer. TaskPilot keeps data in the browser, so leftovers from run 1
  would change the task.
- **Same goal text, same test data, same AI users and devices.** In the web app,
  "Run again" repeats the task with the same AI users, and "Compared with"
  selects the earlier run. From the terminal: `npx @firedrill-run/cli rerun <id>`.
- **Same URL shape.** If run 1 used a local tunnel, keep using one
  (`npx @firedrill-run/cli tunnel 4173` keeps a URL alive across reruns).
- Record the new simulation ID, the completion counts, and whether the original
  finding still appears.

Then fill in [firedrill-evidence-template.md](firedrill-evidence-template.md).

## What to submit

- The goal, word for word.
- Run 1: counts, the finding, the replay link with its timestamp.
- The journey file and the pull request where the check goes from red to green,
  with both commit IDs and the journeys digest.
- Run 2: counts, and whether the finding is gone.
- A PDF export of each report (More, Export PDF, or
  `npx @firedrill-run/cli report <id> --out report.pdf`) kept outside the repository.

Before sharing a replay with "Anyone with the link", watch it once more: anyone
with the link sees the screenshots without signing in.

## Privacy

- Synthetic data only, in the app, in the goal and in journeys. `example.test`
  addresses cannot belong to anyone.
- Replay links, run IDs you do not intend to publish, screenshots and exported
  PDFs stay out of Git. `.gitignore` already covers `replays/`, `recordings/`
  and `private/`.
- Share replay links with judges deliberately, not by committing them.
- The Builder's private fields are for the replay reference. They are left out
  of exported journeys unless you tick the box.
