# CIMA test report ([107])

The last CIMA issue's test run: the commands, what passed, what is still a gap, and how far the CIMA sources were verified. Fictional data only. Run on 6 December 2026 in the cloud development container (a shared virtual machine), on the [107] branch.

App Register keeps an entity's own records for the CIMA cybersecurity Rule and Statement of Guidance. It does not claim that any entity meets them, and this report is about the product's tests, not about any entity.

## Commands and results

| What | Command | Result |
| --- | --- | --- |
| Unit tests this issue touches or depends on (21 files: the seed, demo load and removal, legal entities, providers, restore check, migration fixture, traceability, personal data and the copy guard, schema, API spec, shell, [105] proposals and controls) | `npx vitest run <files> --maxWorkers=2` | 20 files passed, 1 skipped (`onboarding.pg.adversarial.test.ts` needs a Postgres URL); 215 tests passed, 3 skipped |
| Unit tests after the review fixes (every CIMA API and service test file, the CIMA seed, traceability, personal data and the copy guard: 20 files) | `npx vitest run <files> --maxWorkers=2` | 20 files passed; 285 tests passed |
| Unit tests after the adversarial review fixes (29 files: every CIMA API and service test file, both seeds, traceability, the assessment cycle, personal data and the copy guard, the schema and its migrations, the S04 fixture, demo load and removal in the services and the API with their adversarial tests, legal entities) | `npx vitest run <files> --maxWorkers=2` | 29 files passed; 384 tests passed |
| Type check | `npm run typecheck` | Passes |
| Lint | `npm run lint` | 0 errors; 6 warnings, all in files this issue does not touch |
| Magic strings | `bash scripts/magic-strings.sh` | 2 findings, both fine: a JavaScript `typeof` result in `scripts/cima-perf.ts` and a JSON Schema type in `openapi.ts` |
| E2E: CI shard 2 (every CIMA file, the journey and the [105] proposals) and the Governance tabs, after a fresh build | `bash scripts/e2e.sh <files>` on a throwaway Postgres 16.15 | 19 passed in 3.9 minutes; the journey took 34 s. `cima-evidence.e2e.ts` ran with main's fix that loads the pack by its full name (#253) |
| E2E: the journey after the review fixes, after a fresh build | `bash scripts/e2e.sh e2e/cima-journey.e2e.ts` on a throwaway Postgres 16.15 | Passed in 35 s, including the new check that "No contract" clears once the contract is recorded |
| E2E: the journey after the adversarial review fixes, every field and option matched by its full name, after a fresh build | `bash scripts/e2e.sh e2e/cima-journey.e2e.ts` on a throwaway Postgres 16.15 | Passed in 34 s |
| E2E: CI shard 6 and the journey, before [105] merged | `bash scripts/e2e.sh <files>` | 69 passed |
| S05 drill | `pg_dump`, `pg_restore`, `scripts/cima-restore-check.ts` on both | Passed: no problems, the same fingerprint, every row compared the same (below) |
| S04 drill | migrate to `0040`, add a fixture, migrate to `0055`, compare | Passed: every pre-CIMA row kept with its id (below) |
| S07 | `npx tsx scripts/cima-perf.ts` | After the fixes, three runs (the third after the adversarial review fixes): every list met its target (the slowest, the evidence vault, at 574, 528 and 593 ms p95) and the report job took 18.6 s, 18.4 s and 20.0 s. Three earlier runs missed; numbers, causes and fixes in [performance.md](../../quality/performance.md) |
| The guards of the scripts that write fictional data | `npx tsx scripts/cima-perf.ts` and `npm run db:seed` on a throwaway cluster | The perf script refused a database not named for it, and one named for it that `db:seed` had filled. `db:seed` refused a database holding a workspace it did not make |

The local gate (`bash scripts/gate.sh`) was not run on the branch: this issue was built in a batch, CI is the check, and the full gate runs on main after the batch.

## Every spec test, and where it is tested

[spec-tests.csv](spec-tests.csv) maps each of T01–T13 and S01–S07 to its unit tests, e2e files and on-demand scripts. `src/lib/cima/traceability.test.ts` fails if a spec test is missing, if a listed file does not exist, or if a listed unit test file does not name its id in an `it(` or `test(` title (a mention in a comment or another string does not count). An e2e file passes if it names the id or its issue anywhere: the tab e2e files of the earlier CIMA issues do not put ids in their titles.

| Spec test | Status | Where |
| --- | --- | --- |
| T01–T12 | covered | Each feature's API and service tests, its tab's e2e file, and for T01–T05, T09, T10 and T12 also the journey (`e2e/cima-journey.e2e.ts`) |
| T13 | covered | [105]: `src/app/api/cima-proposals.test.ts`, `src/lib/cima/proposals-2026.test.ts` and `e2e/cima-proposals.e2e.ts`. The demo seed loads both preview packs; every preview control is in [traceability-proposals.csv](traceability-proposals.csv) |
| S01 tenant isolation | covered | Every CIMA API test file; the demo seed adds a second tenant to test against |
| S02 roles | covered | Every CIMA API test file; the journey's independent reviewer cannot record and approves what someone else recorded |
| S03 hostile input | covered | Assets, evidence and providers API tests |
| S04 migration on existing data | covered | `src/lib/db/cima-migration-fixture.test.ts` (a database migrated to `0040` by a journal cut there, then `0041`–`0055`), and the Postgres drill below |
| S05 restore | covered | `src/lib/services/cima-restore-check.test.ts`, `scripts/cima-restore-check.ts`, and the Postgres drill below |
| S06 concurrency | covered | Calendar API tests |
| S07 performance | covered, on demand | `scripts/cima-perf.ts`; numbers in [performance.md](../../quality/performance.md). `src/app/api/cima-reports.test.ts` checks that a snapshot citing more versions than one insert holds is written in batches in one transaction, and that the Reports tab's counts match each report's CSV |

## The journey (AC2)

`e2e/cima-journey.e2e.ts` walks one new workspace through the whole inspection journey:
1. An Admin adds an independent reviewer's account and the legal entity, and gives the reviewer their role.
2. The CIMA pack is loaded, its source mapping reviewed, and version 1 published. The Overview shows 0% and the controls still to decide.
3. Two applications are imported from a CSV. The critical one without recovery objectives shows as a gap.
4. A provider the portal relies on gets a material arrangement, which shows "No contract, Due diligence not complete". A contract covering it is added, and its notice deadline comes first on Contracts. Back on Providers, "No contract" has cleared and due diligence is still a gap.
5. A risk is scored 4 × 5 = 20. With no approved tolerance, that is a gap.
6. Evidence is added as a link and as a synthetic file. The file waits for its malware scan.
7. The reviewer signs in, has no "Add evidence", and reviews the link.
8. The Admin previews the board pack (a draft) and generates a snapshot. The reviewer approves it.
9. The approved snapshot's ZIP verifies against its manifest. The file still waiting for its scan is named as not usable, not attached.
10. An incident found yesterday, potentially material, says "Notify now".
11. The approved snapshot's ZIP, downloaded again, has exactly the same manifest. The current export has the incident.
12. No page on the way shows a readiness claim, and the final Overview passes axe.

## Drills on Postgres 16 (S04, S05)

Both ran on a throwaway Postgres 16.15 cluster, made for the run and removed after it, under the heavy lock (the e2e scripts' pattern). The script is kept outside the repo; each step is below.

The last run was after the adversarial review fixes, with migration `0055` and the restore check that tells a missing file from one deleted past retention. The run before it, on the larger database of CI shard 2, passed the same way.

**S05: back up and restore the e2e database.** It held what `db:seed` and the journey had written: the CIMA demo in two workspaces, and the journey's workspace.
- `pg_dump -Fc` (819 KB) and `pg_restore --exit-on-error` into a new database took about 1 second.
- `scripts/cima-restore-check.ts` on both: 3 evidence files, 18 frozen report files (CSVs and PDFs) and 2 snapshot citations checked. No problems. The same fingerprint on both (`e18f2e72…e9af`).
- Every row of `apps` (20), `app_relationships` (0), `people` (11), `legal_entities` (7), `evidence_versions` (6), `cima_report_snapshots` (1), `cima_report_snapshot_files` (9) and `audit_events` (88) is the same in the copy (an MD5 of the sorted rows).
- The run before, on CI shard 2's database: 4 evidence files, 27 report files, 2 citations, and every row the same in the same 8 tables.

**S04: a register from before CIMA, migrated.**
- A new database was migrated to `0040_discovery` only (the first 41 migrations).
- It was given a fixture: a workspace, two people, a critical application with a backup owner, a second application, an archived one, and three relationships (to an app, to a data store, and from the archived app).
- Applying `0041`–`0055` took about a second. All 56 migrations are recorded.
- Every row of all 53 pre-CIMA tables, read with the columns they had before, is unchanged after: 9 fixture rows, same ids, and the 3 relationships still there.

## Coverage gaps

- **The preview packs cite only three draft clauses.** [105] quotes draft 18.1 and VASP draft 4.2 and 16.1, the clauses the sources hold word for word. Its other eight controls are candidate workflows with no clause, cadence or date, so [traceability-proposals.csv](traceability-proposals.csv) maps them to T13 only, as `pending`.
- **No CIMA list is paginated.** Only Governance history is (50 a page). S07 therefore measured each list in full, which is stricter than the spec's "paginated list", and every list met its target, so none was paginated.
- **S07 measures the server side:** the service call and turning its answer into JSON. It does not include the network or drawing the page. The page budgets of [47] (`e2e/zzzzzz-performance.e2e.ts`) cover drawing for the main pages, on the small demo data.
- **Re-applying the CIMA migrations after a full rollback of a used module is refused** (see [migration-notes.md](migration-notes.md)). The documented recovery is the backup restore, which is tested.
- **The rollback files keep five widened checks** (`apps_kind_allowed`, `audit_events_action_allowed`, `audit_events_subject_kind_allowed`, `idempotency_keys_resource_kind_allowed` and `idempotency_keys_counts_only_for_import`), so a rolled-back database has the tables and columns of `0040` but not its exact checks. The S04 test therefore builds its pre-CIMA register by migrating to `0040` itself, not by rolling back.
- **The journey runs in Chromium only**, as every e2e file does.

## Clause coverage (AC4)

- [traceability.csv](traceability.csv) maps all 118 clauses of the current Rule (`R1v2`, 46) and Statement of Guidance (`R2`, 72) to a feature and its tests.
  - 56 are covered by a workflow in the app and 17 by evidence only an outside party can give.
  - 39 are not applicable: they define terms, set scope or explain the instrument.
  - 6 are `pending`: they use obligation words in a definitions or scope section, so each entity decides, and the app shows them as still to decide.
- The 46 clauses of the earlier Rule upload (`R1`, `catalog-r1-handoff-link.csv`) map to the current text through [r1-supersession.csv](r1-supersession.csv).
  - R1 `6` became 5.1.3, and R1 `6.1.1` became 6.1.
  - R1 3.4 changed in substance: "Rule 5.4" became "Rule 6.3".
- No catalog clause is unmapped. `src/lib/cima/traceability.test.ts` fails on any clause of any `docs/research/cima/catalog-*.csv` that has no row, directly or through the supersession map.
- The 11 controls of the two [105] preview packs (7 in the draft for all regulated entities, 4 in the VASP draft) are in [traceability-proposals.csv](traceability-proposals.csv), each marked "Proposal, not in force". The same test fails if one is missing, or if a preview reference (`CIMA-R4…`) appears in the matrix of clauses in force.

## Source verification status

From [docs/research/cima/sources.md](../../research/cima/sources.md), retrieved 2026-12-05:
- **Verified:** all 164 catalog rows. Each clause text was found word for word in an independent second extraction of its PDF, footnotes included.
- **Current files:** the Rule file the five sector pages link to (`R1v2`) and the Statement of Guidance (`R2`). The Rule upload first handed over (`R1`) is kept for the record.
- **Not verified:**
  - The effective or commencement date of the Rule and the Statement of Guidance: neither document states one, so the catalogs leave it blank.
  - The "issued in 2020" history in the 2026 consultation papers.
  - Gazette publication, which is outside cima.ky.
- **Drafts, not in force:** the October 2026 consultation drafts (a consolidated cybersecurity and incident reporting Rule and Statement of Guidance, and a VASP supplement). Their comment period closed on 10 November 2026. No final text or commencement date had been published on 2026-12-05. They are not in the catalogs. [105] loads them only as preview packs, whose controls start `CIMA-R4`, never count in readiness and are never published, so nothing in the app treats them as in force.
- `obligation_type` in the catalogs is a first pass that a person still needs to review (sources.md lists the borderline rows).
