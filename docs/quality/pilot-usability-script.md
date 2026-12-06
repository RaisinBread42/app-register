# Pilot usability review ([48])

**Run by people, not by an agent** (issue #67). This page is the script and the checklist. Obsidian runs the sessions with 5 representative IT users (AC2). Failures and errors are filed as issues and fixed (AC3). The paid-pilot checklist below is signed off by a person (AC4).

The north-star test (spec §2): a first-time IT manager locates the highest-priority item, understands why it matters, and takes the correct next action without training.

## Setting up a session

- UAT, a fresh workspace, signed in as a Member. For Journey D, an Admin sets up notifications first.
- Load the demo data for Journeys A and C (Settings › Data, or the first-run screen). Remove it before Journey B, so the participant adds a real-looking app to an empty workspace. Use fictional names only.
- Each participant is an IT manager or admin at a small company who has never seen App Register. Say nothing about where things are.
- Record the screen and time each task from the first click. Note every hesitation, wrong turn and question.
- Think aloud: ask the participant to say what they expect before they click.

## Tasks and success criteria

| Journey | Task, as said to the participant | Success | Time limit |
| --- | --- | --- | --- |
| **A. Daily check-in** | "You've just come in. Find the most important thing to deal with today and do what you'd normally do about it." | They open the top item from the Overview, can say which app it affects and why it matters, and acknowledge or assign it. Back on the Overview, the item shows as handled | **Under 60 seconds** |
| **B. Add an application** | "Add the HR system your company uses, Fabrikam People. You own it, and it's critical." | The app exists with name, kind, criticality and owner; they notice the setup checklist; nothing claims a health score | **Under 2 minutes** |
| **C. Triage a notice** | "One of your apps has a security advisory. Find out what it is and decide what to do." | They find the source link, the version and why it matched, then choose an action (assign, snooze with a reason, or mark handled with evidence) that fits what they found | No limit; note the time |
| **D. Renewal deadline** | "Your Ledgerline contract renews on 1 March and needs 60 days' notice. Make sure you won't miss the cancellation date." | They record the contract and say the cancellation deadline App Register worked out, in their own time zone. Then they record a decision | No limit; note the time |
| **E. First run** | (Fresh workspace, nothing loaded.) "This is new to you. Get it ready to use." | They can say in one sentence what App Register does, and choose to add an app, import CSV or load demo data. They do not read an empty inventory as "all healthy" | No limit |

**First-time success** (AC1): the participant finds the top item and acts on it, with no help, in Journey A.

## Afterwards (5 minutes)

1. "What did you expect to happen that didn't?"
2. "Was anything on the screen that you didn't trust?" (scores, coverage, "healthy")
3. "Would you use this instead of what you use now? Why or why not?"
4. Single Ease Question for each journey: "How easy was that?" from 1 (very hard) to 7 (very easy).

## Recording results

For each participant and journey, record:
- success or failure;
- time;
- ease (1–7);
- every error or wrong turn, each with a short description and a screenshot.

File each major failure (a task not done, or done wrongly without the participant noticing) as an issue labelled `pilot-review`, with the participant number but never their name.

## Paid-pilot readiness checklist (AC4, signed off by a person)

- [ ] 5 sessions run; at least 4 of 5 succeed at Journey A in under 60 seconds and at Journey B in under 2 minutes.
- [ ] Every major failure is fixed, or deferred with a reason the product owner accepts.
- [ ] Release blockers (`docs/quality/release-blockers.md`) are all clear, including the items that need a person:
  - the screen-reader spot check (`docs/quality/accessibility.md`);
  - the alert on a failed daily run (`docs/operations.md`).
- [ ] `infra/main.bicep` re-applied in UAT, so the daily job syncs, sends digests and applies retention, with `credentialsKey` set.
- [ ] Email provider approved and configured (D7); until then reminders stay in the sink.
- [ ] Retention periods (D10, D17), [140]'s decision that approved CIMA inspection reports keep the names they hold (C10), and the lawful basis for owner names and emails confirmed by whoever is responsible for data protection.
- [ ] PROD environment approved (CLAUDE.md: UAT only until then).

Signed off by: ____________________   Date: __________
