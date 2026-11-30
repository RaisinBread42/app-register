# Build speed

The budget and the rule live in `CLAUDE.md` (Workflow) and the `build-speed` skill. This page is the record: what
was measured, what was changed, and what is still over budget.

## Budgets (product owner, 30 Nov 2026)

| Step | Budget | Measured 30 Nov 2026 | Status |
| --- | --- | --- | --- |
| Local gate (`bash scripts/gate.sh`) | 3 min | 5.8 min (peak memory 4.2 GB of 16) | Over |
| CI on a PR, wall clock | 4 min | 4.0 min | At the limit |
| Deploy to UAT after merge | (part of push to UAT) | 3.8 min, of which the image build 3.3 | |
| Push to deployed on UAT | 7 min | about 8 min | Over |

Over budget by 20% or more, or slower two PRs in a row: tell the product owner with the numbers, and fix it before
the next feature.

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

## Still over budget: next fixes, by payoff

1. **Push to UAT (about 8 min, budget 7):** the deploy rebuilds the image from scratch in Azure Container Registry
   (3.3 min). Build it in the deploy job with Docker layer caching (`docker/build-push-action` with the GitHub
   Actions cache) and push to the registry, so the dependency install is reused. Expected: deploy about 2 min.
2. **Local gate (5.8 min, budget 3):** the gate runs every unit test on a 4-CPU machine. Options for the product
   owner to choose:
   - Locally, run lint, type check and only the tests related to the changed files (`vitest related`), and leave the
     full suite to CI's three shards.
   - Keep the full suite locally and make the slowest files faster. The PDF and governance suites take the longest.
3. **CI (4.0 min, at budget):** the e2e shards take the longest. A fourth shard, or caching the Playwright browser
   install, buys about 30–60 s.
