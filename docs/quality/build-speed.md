# Build speed

The budget and the rule live in `CLAUDE.md` (Workflow) and the `build-speed` skill. This page is the record: what
was measured, what was changed, and what is still over budget.

## Budgets (product owner, 30 Nov 2026)

| Step | Budget | Measured 30 Nov 2026 | Status |
| --- | --- | --- | --- |
| Local gate (`bash scripts/gate.sh`) | 3 min | 42 s with no test-affecting change; about 5 min when a file most tests import changes (5 Dec, changed tests only, 4 workers) | Within for most changes |
| CI on a PR, wall clock | 4 min | 4.0 min (5–6 min by 5 Dec; 3.7 min after [108]) | Within |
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

## Still over budget: next fixes, by payoff

1. **Push to UAT (about 8 min, budget 7):** the deploy rebuilds the image from scratch in Azure Container Registry
   (3.3 min). Build it in the deploy job with Docker layer caching (`docker/build-push-action` with the GitHub
   Actions cache) and push to the registry, so the dependency install is reused. Expected: deploy about 2 min.
2. **Local gate (done 5 Dec 2026, the product owner's call):** the full suite on a 12-CPU Windows machine took
   6.5 min and failed: with 11 workers each file's database setup ran out of time, so tests failed or were skipped.
   The gate now runs lint, type check and only the tests affected by changes since `origin/main`
   (`vitest run --changed origin/main`) on at most 4 workers, as on CI. CI's four unit shards still run the full suite
   on every PR. The Stop hook also skips the gate when only docs, Markdown, `data/` or `.claude/launch.json` changed.
   `.gitattributes` keeps `*.mjs` and `*.sh` at LF, because a CRLF checkout broke the deploy-report script's `#!` line.
   Next: a change to a widely imported file still runs about 100 test files (about 5 min); the slowest are the page
   renders and the PDF and governance suites.
3. **CI (3.7 min, within budget since [108]):** when it creeps back, look first at the slowest e2e shard: a shard
   whose tests outweigh its 1.5 min of setup is worth splitting; one that does not is not.