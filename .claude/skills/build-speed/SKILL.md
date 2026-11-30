---
name: build-speed
description: "Keep the feedback loop fast: time budgets for the local gate, CI and the deploy, how to measure them, when to tell the user, and the fixes that pay most. Use at project setup, whenever a gate, CI run or deploy feels slow, when a PR's timings are over budget, and before adding a test suite, a CI job or a review step."
---

# Build speed

A pipeline gets slow one reasonable addition at a time: another test suite, another review, another CI job. Each
change then waits on all of them, and small changes cost as much as big ones. This skill keeps the loop inside a
budget, and makes going over it visible the moment it happens.

## Budgets

Defaults. A project can set its own in `CLAUDE.md`; the user decides.

| Step | Budget |
| --- | --- |
| A changed file's own checks (lint, type check, its tests) | 1 min |
| Local gate (`bash scripts/gate.sh`) | 3 min |
| CI on a PR (wall clock, the slowest job) | 4 min |
| Push to deployed on UAT (CI, merge, deploy) | 7 min |

## The rule

1. **Measure.** Every PR states the local gate time and the CI wall time in its Gate section. After a merge, note how
   long the deploy took.
2. **Tell the user.** When a step is over budget by 20% or more, or got slower two PRs in a row, say so in the same
   message: the step, the measured time, the budget, and the fix you propose. Do not wait to be asked.
3. **Fix it first.** An over-budget pipeline is a bug. Fix it in its own small PR before the next feature, unless the
   user says otherwise.
4. **Never buy speed with less checking.** No skipped, weakened, quarantined or deleted tests or checks. Speed comes
   from not repeating work and from doing it in parallel.

## Fixes, highest payoff first

1. **Parallel CI.** Split independent work into jobs that run at once (checks, unit tests, e2e), and shard the long
   ones (`vitest --shard=N/3`, `playwright test --shard=N/3`, `pytest -n` or a split plugin). Each e2e shard gets its own
   database and seed.
2. **Don't repeat work.** The full e2e suite runs in CI, not also locally: locally, run only the e2e files the change
   touches. Skip a gate that already passed on the identical tree (`scripts/tree-fingerprint.sh`). One gate at a time
   (the gate's lock), so two runs never race and fail each other.
3. **Fast test databases.** Never replay every migration for every test. Migrate once per file or worker and copy a
   template per test (PGlite `dumpDataDir`/`loadDataDir`, Postgres `CREATE DATABASE … TEMPLATE`, a copied SQLite
   file). Migrate in a hook, not inside the first test's time limit. Close databases so memory stays flat.
4. **Cache.** Dependencies (the setup action's cache), the framework's build cache (for example `.next/cache`), browser
   binaries, and Docker layers for the deploy image.
5. **Overlap the waits.** Open the PR as a draft as soon as the gate passes, so CI runs while the adversarial review
   runs. Never run them one after another.
6. **Small PRs.** One feature or screen per PR. A bundled PR waits for its slowest part, then pays for integration and
   conflicts.
7. **Agents.** Building agents work at medium effort with a tight brief; keep high effort for review. Heavy local
   steps (build, e2e) go through one machine-wide lock, so parallel agents don't starve each other.
8. **Screenshot baselines.** When a UI change moves a baseline, take CI's own render from the failing run and commit
   it with the code fixes, so the change costs one extra CI round at most.
9. **Deploy.** Build the image once, cache its dependency layers, keep the smoke test short.

## Measuring

- Local: `time bash scripts/gate.sh`. Peak memory: sample `free -m` every 2 s during the run.
- CI: `gh api repos/{owner}/{repo}/actions/runs/{run_id}/jobs` gives each job's and step's start and end; the
  slowest step of the slowest job is the target.
- Deploy: the same, for the deploy workflow's run.
- Before and after a fix, measure the same thing on the same machine, alone (no other build running).

## Gotchas

- Closing an in-memory test database while a request a test started is still querying can hang the worker. Close
  each test's databases one test later.
- A faster set-up can raise memory: databases left to garbage collection pile up until the kernel kills workers.
  Check peak memory after any test-infrastructure change.
- Sharded e2e: a file that relies on data an earlier file created breaks when the two land in different shards. Each
  shard seeds its own data.
- Renaming CI jobs can break required status checks. Check branch protection before renaming.

Last verified: 2026-11-30 on App Register (Next.js, Vitest with PGlite, Playwright, GitHub Actions, Azure Container
Apps): local gate 9–13 → 5.8 min, CI 12 → 4 min.
