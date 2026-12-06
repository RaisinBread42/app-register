# Performance budgets ([47])

Spec §11 Performance: "Measure real page interactions; set budgets before launch; avoid loading all detail data on Overview."

## Budgets

| Measure | Budget | Why |
| --- | --- | --- |
| Server response (request to first byte) | ≤ 1,000 ms | A page starts at once. Overview and Applications stream a loading state first ([38]) |
| Largest Contentful Paint | ≤ 2,500 ms | Google's "good" threshold for LCP |
| Opening a notice (click in the inbox → its drawer shows) | ≤ 1,000 ms | The daily triage interaction (Journey A, C) |

The page budgets apply to the Overview, Applications and Notices, the screens of the daily check-in (Journey A). `e2e/zzzzzz-performance.e2e.ts` enforces every budget on every pull request.
- It runs on the seeded demo data against the production build (`next start`).
- Each page loads twice and the second load is measured, so a cold database connection doesn't count.
- The largest paint is read once the network is idle and the page has settled. It is the last entry the browser reports, so a smaller early paint such as the side navigation's never stands in for the page.
- CI writes the numbers to `e2e-artifacts/performance.json`.

## Results

Two runs on 29 November 2026, on the [47] branch, in the cloud development container. That is a shared virtual machine, so expect a little slower in CI, and the paint varies by a few hundred milliseconds between runs. The production build and Postgres 16 ran locally, with the seeded demo data.

| Page | Server response | Largest Contentful Paint |
| --- | --- | --- |
| Overview | 80 ms / 122 ms | 464 ms / 264 ms |
| Applications | 69 ms / 101 ms | 144 ms / 468 ms |
| Notices | 87 ms / 137 ms | 460 ms / 224 ms |

Opening a notice from the inbox took 123 ms and 272 ms.

Everything is well inside its budget. The seeded data is small (about a dozen applications), so these numbers say little about a portfolio of hundreds. Before a paid pilot, measure again with that many applications in UAT ([48] checklist). The page that grows fastest with portfolio size is the Overview, which works out every application's health.

## What keeps pages light

- The Applications list never sends notice text, match reasons or assignees to the browser (`zzz-catalog.adversarial.e2e.ts` ADV23-E10).
- An application's page loads at most 50 score changes ([45]) and 50 activity events.
- Pages stream a loading state first, so the browser draws something before the data arrives.

## CIMA at scale: S07 ([107])

The CIMA handoff's S07 sets two product targets (not regulatory thresholds) for a portfolio of 1,000 applications, 500 providers and 10,000 evidence records: a list answers with a p95 under 2 seconds, and the report job finishes within 60 seconds.

**How it is measured.** `scripts/cima-perf.ts`, on demand and never in CI, so CI stays inside its 4-minute budget (the operator guide has the commands).
- It refuses a database that is not on this machine.
- In a workspace of its own, it records the volume through the same services the routes use. Each application is an asset of one legal entity; each provider relies on two applications and has one arrangement (every fifth material); each evidence record is a link with one control and one asset.
- Each list the CIMA screens load is timed 30 times after 2 warm-up runs, as the service call plus turning its answer into JSON. The network and drawing the page are not included.
- No CIMA list is paginated, so each list is measured in full: stricter than the spec's "paginated list".
- The report job is: generate a snapshot of the nine reports, approve it (the nine PDFs are drawn and stored), and build its inspection bundle.

### Results

Three runs on 6 December 2026, on the [107] branch, in the cloud development container: Node 22.23.5, PostgreSQL 16.15 on the same machine, 4 × Intel Xeon @ 2.30 GHz, 16 GiB memory. The third ran after [105] (the preview packs) merged. It is a shared virtual machine, so expect some spread between runs. Recording the volume took 106 s, 119 s and 121 s.

| List | p50 | p95 | max | Target: p95 under 2,000 ms |
| --- | --- | --- | --- | --- |
| Applications list (1,000 apps) | 40 / 42 / 42 ms | 52 / 62 / 63 ms | 58 / 64 / 66 ms | Met |
| CIMA Assets register (1,000 assets) | 27 / 41 / 32 ms | 36 / 43 / 45 ms | 59 / 46 / 46 ms | Met |
| CIMA Providers register (500 providers) | 32 / 38 / 33 ms | 49 / 55 / 48 ms | 55 / 56 / 50 ms | Met |
| CIMA Evidence vault (10,000 records) | 4,814 / 4,985 / 5,120 ms | **5,871 / 6,078 / 6,413 ms** | 6,090 / 6,584 / 7,374 ms | **Missed** |
| CIMA Controls (118 controls, 10,000 evidence links) | 40 / 41 / 44 ms | 54 / 55 / 60 ms | 68 / 56 / 69 ms | Met |
| CIMA Reports tab (nine report summaries) | 5,465 / 5,585 / 5,594 ms | **6,487 / 6,810 / 6,597 ms** | 6,958 / 7,732 / 6,624 ms | **Missed** |

| Report job | Result | Target: within 60,000 ms |
| --- | --- | --- |
| Generate the snapshot | **Fails** in every run, after 6,759 ms (second run) and 6,031 ms (third), with Postgres's `MAX_PARAMETERS_EXCEEDED`, so approval and the bundle never run | **Missed** |

Two targets are missed, and the targets stay as they are.

### Why

1. **The evidence vault (and everything built on it).** `evidenceViews` in `src/lib/services/cima-evidence.ts` loads every evidence record of the entity with its versions, control links, asset links and retention measures. That part is quick. It then matches them up by scanning the whole list of versions, links and measures once per record (`versions.filter(...)` and the like inside `items.map`). With 10,000 records that is about 400 million comparisons, which is where the 5 to 6 seconds go. Each of those four queries also sends all 10,000 record ids back as parameters.
2. **The Reports tab** builds all nine reports in full only to count their rows and gaps (`reportSummaries` calls `currentReports`). The reports read the evidence vault through `listEvidence`, so they inherit cause 1.
3. **The report job fails outright.** `generateSnapshot` (`src/lib/services/cima-report-snapshots.ts`) records the evidence versions the snapshot cites in one multi-row insert of 7 columns each. 10,000 citations need 70,000 parameters, over the 65,534 a single Postgres statement can take. Any snapshot that cites more than 9,362 evidence versions fails the same way, and nothing is half-written (it runs in one transaction). The failure is observable (an error answer, and an error line in the log with the Postgres code) and retryable (generate again), but at this volume a retry fails the same way.

### What would fix it (not done in [107])

- Match versions, links and measures to their record through a map keyed by record id, built once: linear instead of quadratic.
- Insert the snapshot's citations in batches, as the restore check reads in batches.
- Give the Reports tab counts that do not build every report in full, and page the evidence vault.

Once those are in, run `scripts/cima-perf.ts` again and replace these results.
