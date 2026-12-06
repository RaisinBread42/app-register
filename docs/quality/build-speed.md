# Build speed

The budget and the rule live in `CLAUDE.md` (Workflow) and the `build-speed` skill. This page is the record: what
was measured, what was changed, and what is still over budget.

## Budgets (product owner, 30 Nov 2026)

| Step | Budget | Measured 30 Nov 2026 | Status |
| --- | --- | --- | --- |
| Local gate (`bash scripts/gate.sh`) | 3 min | 42 s with no test-affecting change; about 5 min when a file most tests import changes (5 Dec, changed tests only, 4 workers) | Within for most changes |
| CI on a PR, wall clock | 4 min | 3.2 min after [114] (4.6 min while another PR's CI held the runners; 4.1–4.7 min before) | Within, when runners are free |
| Deploy to UAT after merge | (part of push to UAT) | 3.8 min, of which the image build 3.3 | |
| Push to deployed on UAT | 7 min | about 8 min | Over |
| An agent's code change, tests included (product owner, 6 Dec 2026) | 10 min | 15–25 min a round on [143] | Over |
| An agent's review of a change, tests included (product owner, 6 Dec 2026) | 10 min | 10–20 min a round on [143] | Over |

Over budget by 20% or more, or slower two PRs in a row: tell the product owner with the numbers, and fix it before
the next feature.

## Agent changes and reviews (6 Dec 2026)

Each build or review session finishes within 10 minutes, tests included:

- The builder runs only the test files its change touches, plus typecheck, lint and magic-strings. CI runs the
  rest, e2e included. The full gate runs on main once per batch.
- The reviewer reads the diff, not the whole codebase, and runs only the touched test files and its own proofs. It
  runs a production build or e2e only when a finding cannot be proved without one, and says so.
- Plans are checked against [review-lessons.md](review-lessons.md) first, so fewer review rounds are needed.
- After two review rounds on the same area, that area moves to its own issue (review lessons, rule 8).
- Fewer heavy jobs at once: tests share one lock (`heavy.lock`), so parallel agents queue behind each other. At
  most three agents run tests at the same time.

The flow, per change:

1. **Build.** One agent makes one small change from a brief that names the files and the closest existing pattern,
   runs the tests for what it touched, and fixes failures before handing over.
2. **Verify, in parallel.** Medium or High risk only, each in a fresh agent within 10 minutes. Agent A checks
   correctness against the acceptance criteria and the review lessons (`adversarial-tester`, on the diff). Agent B
   checks security and data rules (`security-compliance-check`), only when the change touches personal data, auth,
   tokens or a migration. CI runs integration and the changed e2e at the same time.
3. **Finish.** Fix the findings once, and merge on green CI. The full suite and e2e run on main once per batch.

## What was changed (30 Nov 2026, PRs #135, #139, #140)

- **Unit-test databases** ([76], #134): each test file migrates one PGlite database once and copies it per test
  (`dumpDataDir`/`loadDataDir`): about 1.5 s to 0.3 s per database. Each test's databases close one test later,
  because closing a PGlite under a query a test left running never returns. The migration runs in a per-file hook,
  not inside the first test's 5 s limit (`src/lib/db/test-db.ts`). Gate: 9–13 min to 5.8 min.
- **Gate skips an unchanged tree** ([75]): `scripts/tree-fingerprint.sh`; the Stop hook does not rerun a gate that
  passed on the same code.
- **One gate at a time:** `scripts/gate.sh` holds a lock; the Stop hook waits for a running gate (up to 400 s) and
  reuses its result. Two gates at once had been failing each other.
- **CI in parallel** (`.github/workflows/pr-checks.yml`): checks, unit tests (3 shards) and e2e (3 shards, each with
  its own database and seed) run at once, with the Next.js build cache. CI: 12 min to 4 min.
- **Ways of working:** the PR opens as a draft as soon as the gate passes, so CI and the adversarial review overlap;
  the full e2e suite runs in CI only; screenshot baselines come from CI's own render in the same push as the fixes;
  one PR per screen or feature; building agents at medium effort.

## What was changed (5 Dec 2026, [108], PR #193)

- **Why:** by 5 Dec CI took 5–6 min. On run 47531747354, e2e shard 1 ran 94 tests in 4.4 min (6.0 min for the whole
  job), and the unit shards took up to 4.2 min. Each e2e shard spends about 1.5 min on setup (npm ci, browser, migrate,
  seed, build), so more shards pay only while the tests outweigh that setup.
- **More shards:** unit tests 3 → 4, e2e 3 → 6, each e2e shard still with its own database and seed. Every test runs
  once: the PR's run counted the same 1,355 unit tests (1,327 passed, 28 skipped without their Postgres variable) and
  281 e2e tests as main.
- **Browser cache:** `~/.cache/ms-playwright`, keyed on the exact `@playwright/test` version in package-lock.json;
  with a hit, only the system packages are installed.
- **Retried install:** the browser install is tried up to 3 times, 15 s apart, when Ubuntu's package server fails.
- **Result:** CI 3.7 min (slowest jobs: e2e 3.6 min, unit 3.3 min). The cost is runner minutes: about 6 more per run,
  because each extra shard repeats the setup.

## What was changed (5 Dec 2026, [114])

- **Why:** CI took 4.1–4.7 min (first job start to last job end) on the five runs before this fix, and unit shard 1
  was the long pole on every one: 215–270 s, while the other unit shards took 122–223 s. Vitest's `--shard` splits by
  file count (a hash of each path), so the slow PGlite suites clustered: on run 47566458575 shard 1 held 628 s of test
  time and the other three 315–353 s. Playwright's `--shard` splits by test count, so the e2e shards held 71–120 s of
  tests each.
- **Shards of equal recorded run time:** `scripts/test-shards.mjs` lists each shard's files. It keeps the files in
  order and cuts the list where each shard's share of the recorded run time ends (`scripts/test-durations.json`,
  seconds per file). Each e2e shard is still a run of neighbouring files with its own database and seed, as with
  Playwright's split. A file not recorded yet counts as the average.
- **Every test file runs exactly once:** a step in the checks job asks Vitest (`vitest list`) and Playwright
  (`playwright test --list`) which files each shard's list picks, and fails unless together they are every test file,
  each exactly once. It names any file left out or run twice.
- **Estimates** (seconds of recorded run time per shard):

  | Suite | Recorded on | Before (`--shard`) | After |
  | --- | --- | --- | --- |
  | Unit, 4 shards | a local run, 5 Dec (4 CPUs) | 599, 451, 513, 431 | 494, 509, 486, 506 |
  | e2e, 6 shards | CI run 47566458575 | 106, 110, 96, 105, 120, 71 | 100, 104, 108, 100, 104, 94 |

  Scored with CI's own per-file times (run 47566458575) instead, the unit shards go from 628, 325, 353, 315 to 415, 423,
  368, 416 s. A unit job takes about 30 s of setup plus 0.4 s per second of tests (three workers), and an e2e job about
  80 s of setup plus its tests, so both should take about 3–3.3 min.
- **Six unit shards, not four:** CI's runners vary a lot in speed. On three runs, the same shard's files took 2.5 min on one
  runner and 4 min on another, so balancing four shards still left one near 4.8 min. Six shards of about 340 s of
  recorded work each (two CI runs' times, averaged) keep a slow runner's shard under the budget.
- **Local gate:** not changed by [114]. Since #208 it runs only the tests affected by changes since `origin/main`.
- **Result** (six unit shards, two runs):
  - Run 47581551047, with no other CI running: 3.2 min. Unit shards took 2.1–3.0 min, and e2e 2.8–3.2 min.
  - Run 47581901302: 4.6 min wall clock, while another PR's CI held the runners. Its jobs started up to 69 s late, and
    the longest took 3.7 min (e2e shard 1); the unit shards took 1.8–3.1 min.
  - The unit shards are no longer the long pole; e2e is. The cost is two more jobs per run (14 instead of 12).
  - When several PRs run CI at once, the plan's limit of concurrent jobs makes some wait for a runner. That wait
    counts against the 4-minute budget.

### Refreshing the recorded run times

When one shard runs about 30 s longer than the others, or after adding several slow test files, record the run
times again and commit `scripts/test-durations.json`:

- Unit: download the four `unit-durations-N` artifacts of a recent CI run, then
  `node scripts/test-shards.mjs record unit unit-durations-*/unit-durations.json`. Each unit job writes them with
  `scripts/unit-durations-reporter.mjs`, which counts the whole time a worker spends on each file (import, hooks and
  tests). Vitest's JSON report leaves out the import and the hooks, where each file migrates its PGlite database: about
  40% of the unit suite's time. Use CI's times, not a local run's: the first recording, from a local run, put 3.6 min
  of work on one CI shard and 2.2–2.8 min on the others.
- e2e: download the six `e2e-artifacts-N` artifacts of a recent CI run, then
  `node scripts/test-shards.mjs record e2e e2e-artifacts-*/report.json`.

## Batched local gate (6 Dec 2026, the product owner's call)

- **Why:** with several PRs and review rounds in flight, each change's local gate took 8–11 min (most touched files
  that many tests import), and only one gate runs at a time, so builders and reviewers queued behind it. CI already
  ran the full unit and e2e suites on every PR, in about 3.5 min (e2e on PRs is scoped since [126], below).
- **Rule** (`CLAUDE.md`, Workflow 4): a change on its own still runs `bash scripts/gate.sh` before its PR. When several
  are in flight, each PR merges on green CI and a clean review, and after every 3–4 merges, or at the end of the wave,
  `bash scripts/gate.sh --full` (lint, type check and the whole unit suite) runs on main, and so does the whole e2e
  suite (below). A failure there is fixed before the next merge.
- **Batch gate runs** (main sha, result, time; full unit suite on 4 workers, on a machine shared with 3–5 builders):

  | Gate | Main | Result | Time | Merges covered |
  |---|---|---|---|---|
  | 1 | e2af943 | passed | 11 min 12 s | — |
  | 2 | 0857f08 | passed after a rerun: 2 files' database setup ran out of its 10 s under load, and passed alone | 9 min 48 s | #210 #203 #216 #221 |
  | 3 | 31ea499 | passed | 8 min 51 s | #194 #217 #219 #229 |
  | 4 | c988cec | passed | 10 min 11 s | #233 #230 #224 #231 |
  | 5 | 7b5ecbf | passed | 10 min 18 s | #228 #235 #234 |

  Every run is over the 3-minute local budget, because the machine is shared with the builders. Next fix: see "Local
  gate" below.

## e2e on PRs: only the changed journeys (6 Dec 2026, the product owner's call, [126])

- **Rule:** a PR runs only the e2e files it adds or changes (a changed screenshot baseline counts as its file), dealt
  out across the six e2e shards; a shard with none of them skips its setup and passes. A PR that changes how the e2e
  suite runs (a support file in `e2e/`, `playwright.config.ts`, the dependencies, `pr-checks.yml`,
  `scripts/e2e-scope.sh` or `scripts/test-shards.mjs`) still runs all of it. `scripts/e2e-scope.sh` decides.
- **The whole suite** runs in CI on every push to main (each merge, with the unit tests and checks), next to the
  deploy; nothing waits for it. Each
  batch gate also checks the latest of those runs, and any failure is fixed before the next merge. ("PR checks" can
  also be started by hand on main, but this repo's agent integration may not start workflows, hence the push trigger.)
- **Why:** each e2e shard spends about 1.5 min on setup (npm ci, browser, build), so a PR that touches no journey
  paid about 4 min of runner time per shard for journeys it did not change. Unit tests still run in full on every PR.
- **Risk accepted:** a change that breaks a journey it did not touch reaches main and UAT, and shows up only in the
  next whole-suite run on main.

## The real-scan check on deploy ([139], 6 Dec 2026)

- **What it adds:** one step after the smoke test, "Prove a real ClamAV scan" (`scripts/uat-scanner-check.sh`). It makes
  one call to `GET /api/health/scanner`, which sends clamd two commands: VERSION, then INSTREAM of 68 bytes. The check
  times two parts apart, and the step logs both: "Waited N s for the scanner to start; the scan took M s".
- **The scan** (AC5's budget: under 15 s). The step warns above 15 s.
  - Measured before merge, against fakes on 127.0.0.1 (this machine cannot reach UAT's clamd): a few milliseconds.
  - On UAT, first deploy (6 Dec 2026, baf0467): 8 ms, from the check's own answer (`scanMs`, read from
    `GET /api/health/scanner` at 14:46 UTC); the step's log rounds it to 0 s. Within budget.
- **The wait for clamd to start** (no budget of its own).
  - A deploy of a new commit starts a new replica, and clamd opens its port only after loading its signatures. So the
    check usually waits for clamd first, for up to 90 s. A re-run on the same commit can reuse the running replica,
    where clamd is already up and the wait is near 0.
  - That wait is part of the deploy's time, not the scan's.
  - On UAT, first deploy (6 Dec 2026, baf0467): 1 s (`startupWaitMs` 1006). clamd was still loading when the step
    started and opened its port about 1 s later, so the step added about 1 s to the deploy.

## A dependency change reruns the whole unit suite ([132], 6 Dec 2026)

- [132] (PR #283) pinned js-yaml in package.json. Vitest's `--changed` reruns every test when package.json or the
  lockfile changes, so the local gate ran the full suite: 14.9 min (891 s, 295 files, 4 workers, this cloud container),
  against a 3 min budget. CI on the same commit: 8.0 min wall clock (17:13–17:21 UTC, all 13 jobs), against 4 min, while
  other PRs' CI shared the runners. Both are over budget; nothing was skipped or weakened.
- Cause: a dependency bump, which happens rarely; the PRs after it ([133]–[138]) change no dependency and return to
  the changed-tests gate. Next fix if it recurs: run the full suite only on CI for dependency-only changes.

## Still over budget: next fixes, by payoff

1. **Push to UAT (about 8 min, budget 7):** the deploy rebuilds the image from scratch in Azure Container Registry
   (3.3 min). Build it in the deploy job with Docker layer caching (`docker/build-push-action` with the GitHub
   Actions cache) and push to the registry, so the dependency install is reused. Expected: deploy about 2 min.
2. **Local gate (done 5 Dec 2026, the product owner's call):** the full suite on a 12-CPU Windows machine took
   6.5 min and failed: with 11 workers each file's database setup ran out of time, so tests failed or were skipped.
   The gate now runs lint, type check and only the tests affected by changes since `origin/main`
   (`vitest run --changed origin/main`) on at most 4 workers, as on CI. CI's six unit shards ([114]) still run the full suite
   on every PR. The Stop hook also skips the gate when only docs, Markdown, `data/` or `.claude/launch.json` changed.
   `.gitattributes` keeps `*.mjs` and `*.sh` at LF, because a CRLF checkout broke the deploy-report script's `#!` line.
   Next: a change to a widely imported file still runs about 100 test files (about 5 min); the slowest are the page
   renders and the PDF and governance suites.
3. **CI (3.2 min after [114]):** when it creeps back, first refresh the recorded run times (above), so the shards
   are even again. Then look at the slowest e2e shard: a shard whose tests outweigh its 1.5 min of setup is worth
   splitting; one that does not is not.
