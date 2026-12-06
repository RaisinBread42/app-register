# Review lessons

Mistakes the adversarial reviews caught more than once, written as rules to check while planning. The
`implement-feature` skill (step 3) asks every plan to say how each rule that applies is met, so the first attempt
gets them right and the review finds less. Add a rule when a review catches a kind of mistake the list does not
cover; say where it came from.

## Jobs that share a time limit

The daily read, the health refresh and any other job that serves every workspace in one call with a deadline.

1. **Write the scheduling rule first, then the code.** Before building, state in the plan: what runs first, how
   much of the call each step may use, the order of workspaces and of items, and what is recorded when a step is cut
   short. Then check, in words, that: every workspace is reached; the default workspace is read each night ([110]);
   every item is eventually tried; and no steady state makes the job fail every night. [143] took five review rounds
   because each fix moved the starvation somewhere else.
2. **Give each new step a fixed share of the call** (as `DAILY_JOB_DEPENDENCY_SHARE_MS` does), so one workspace's
   work never uses up the call others need. [143]
3. **Order by "never done" only.** Work never tried can put a workspace first; work tried and failed must not, or a
   workspace full of failures goes first for ever. [143]
4. **Retry failures on a backoff, not every night**, and again when the thing that blocked them changes (a token
   added). [143]
5. **Record an attempt only when work was actually sent.** Recording before the first call lets a deadline mark it
   tried without trying; never recording a cut-short attempt keeps it first for ever. [143]
6. **Run new steps before the step that can use up the call**, or they never run in a workspace too big for one call.
   [143]
7. **Test with the [110] cases:** a workspace too big for one call, plus items that always fail, over several nights
   of a call and its retry, asserting the default workspace is read each night.
8. **Two review rounds on the same area means split it out.** If a second round still finds problems in the same
   part (here, scheduling inside the shared call), ship the rest of the change and move that part to its own issue,
   designed first. [143] went five rounds before the daily-read linking moved to [146].

## Work that runs after the response

9. **Never block the response on outside calls.** Save, answer, then do the slow part (`void` the follow-up, with its
   own deadline and its own catch). [143]
10. **Re-check under a lock before writing.** By the time the follow-up writes, the record may have changed or been
   done by another path (Check now, a second save). Lock the row, re-read, and do nothing when the change no longer
   applies or is already done. [143]
11. **Every path that saves the field starts the same follow-up:** create, edit and CSV import. [143]

## State kept in memory

12. **The production build can load a module more than once** (a route and `src/instrumentation.ts` each get a copy).
    A limit or cache that must hold for the whole server lives on `globalThis`. A unit test sees one copy, so test it
    by importing the module twice (`vi.resetModules()`). [142]
13. **Tests reset that state after each test**, or the suite depends on test order (check with
    `--sequence.shuffle`). [142]
14. **Use a value read from outside at the time it was read.** A reading used after an `await` can be compared with
    newer state another path wrote meanwhile. [142]

## Stored secrets and outside answers

15. **Any failure to open a stored secret means "cannot use it", never a thrown error** that stops the whole
    workspace's job. Tokens added before a key change are the usual case. [143]
16. **Unknown is a gap, never a pass.** An answer the code cannot use (a version that is not exact, a host it does not
    know) is counted as not known, so nothing reads as "nothing to do". [130]

## Tests and parallel work

17. **No hard-coded call counts.** A count of outside calls goes stale when another change adds a call (a lockfile
    read). Use a named constant from the code, or assert behaviour. [143] after [132]
18. **Migration numbers can clash with another session's PR.** Merge `origin/main` right before generating, and
    regenerate with `npm run db:generate` (never rename by hand) if the number is taken before you merge. [143]

## Words on screen

19. **Status text offers only what the page offers.** No "link it with another token" when the page has no way to do
    that; say what is wrong and link to where it is fixed. [143]
