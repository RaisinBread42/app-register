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
- It refuses a database that is not on this machine, one whose name does not hold `perf` or `throwaway`, and one that holds anything but its own earlier runs (another workspace, or an app, person or legal entity in the default one).
- In a workspace of its own, it records the volume through the same services the routes use. Each application is an asset of one legal entity; each provider relies on two applications and has one arrangement (every fifth material); each evidence record is a link with one control and one asset.
- Each list the CIMA screens load is timed 30 times after 2 warm-up runs, as the service call plus turning its answer into JSON. The network and drawing the page are not included.
- No CIMA list is paginated, so each list is measured in full: stricter than the spec's "paginated list". Every list meets its target in full, so none needed paging.
- The report job is: generate a snapshot of the nine reports, approve it (the nine PDFs are drawn and stored), and build its inspection bundle.

### Results

Three runs on 6 December 2026, on the [107] branch after the fixes below (the third also after the review fixes, which changed `evidenceViews` to group with a plain loop), in the cloud development container: Node 22.23.5, PostgreSQL 16.15 on the same machine, 4 × Intel Xeon @ 2.30 GHz, 16 GiB memory. It is a shared virtual machine, so expect some spread between runs. Recording the volume took 131 s, 132 s and 125 s.

| List | p50 | p95 | max | Target: p95 under 2,000 ms |
| --- | --- | --- | --- | --- |
| Applications list (1,000 apps) | 42 / 45 / 41 ms | 64 / 68 / 59 ms | 77 / 81 / 74 ms | Met |
| CIMA Assets register (1,000 assets) | 26 / 30 / 28 ms | 40 / 41 / 36 ms | 41 / 50 / 36 ms | Met |
| CIMA Providers register (500 providers) | 45 / 37 / 31 ms | 52 / 56 / 55 ms | 52 / 57 / 56 ms | Met |
| CIMA Evidence vault (10,000 records) | 458 / 455 / 427 ms | 574 / 528 / 593 ms | 597 / 546 / 598 ms | Met |
| CIMA Controls (118 controls, 10,000 evidence links) | 47 / 52 / 53 ms | 54 / 63 / 64 ms | 70 / 72 / 66 ms | Met |
| CIMA Reports tab (nine report summaries) | 124 / 137 / 120 ms | 150 / 174 / 156 ms | 158 / 178 / 173 ms | Met |

| Report job step | Time | Target: within 60,000 ms |
| --- | --- | --- |
| Generate the snapshot (nine reports, frozen CSVs) | 1,792 / 1,649 / 1,789 ms | |
| Approve it (nine PDFs drawn and stored) | 16,538 / 16,520 / 17,986 ms | |
| Build its inspection bundle (ZIP) | 224 / 255 / 236 ms | |
| Total | 18,554 / 18,425 / 20,011 ms | Met |

Every target is met, and the targets are as the spec set them.

### Before the fixes

Three earlier runs the same day, in the same container (the third after [105] merged), missed two list targets, and the report job failed. The other four lists met their target, with p95 between 36 and 63 ms.

| Measure | p95 in each run | Target |
| --- | --- | --- |
| CIMA Evidence vault (10,000 records) | 5,871 / 6,078 / 6,413 ms | Missed |
| CIMA Reports tab (nine report summaries) | 6,487 / 6,810 / 6,597 ms | Missed |
| Report job | Failed at generate in every run, with Postgres's `MAX_PARAMETERS_EXCEEDED`, so approval and the bundle never ran | Missed |

### What was wrong, and the fixes

1. **The evidence vault was quadratic.** `evidenceViews` (`src/lib/services/cima-evidence.ts`) loads every evidence record of the entity with its versions, control links, asset links and retention measures. That part is quick. It then matched them to their record by scanning every list once per record (`versions.filter(...)` and the like inside `items.map`): about 400 million comparisons at 10,000 records. **Fix:** each list is grouped by record id once, in one plain loop that keeps the query's order (`byEvidenceId`), and each record looks up its own rows. That is linear, and the vault's answer is the same, so its tests are unchanged.
2. **The Reports tab built all nine reports in full just to count them**, including the evidence vault and every CSV. **Fix:** `reportCounts` (`src/lib/services/cima-reports.ts`) builds each report's rows without the evidence vault and without a CSV, then counts the rows and the rows with gaps. It uses the same row builders as the reports, and no count or gap depends on evidence, so the counts cannot drift from the CSVs; a unit test compares every count with its report's CSV. Previews, downloads and snapshots still build the full report.
3. **The report job failed outright.** `generateSnapshot` (`src/lib/services/cima-report-snapshots.ts`) recorded the evidence versions a snapshot cites in one multi-row insert of 7 columns each. 10,000 citations need 70,000 parameters, over the 65,534 one Postgres statement can take, so any snapshot citing more than 9,362 versions failed. **Fix:** the citations are inserted `REPORT_CITATION_BATCH` (1,000) at a time, inside the snapshot's transaction, so a snapshot is still written whole or not at all. A unit test lowers the batch to 2, checks that several inserts give one complete snapshot, and that a failure in a later batch leaves no snapshot and no citation.

Approving the snapshot is now most of the report job: drawing and storing the nine PDFs takes about 16.5 s of the 18.5 s.
