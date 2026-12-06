# CIMA operator guide ([107])

How an operator loads the CIMA demo, backs up and checks a restore, measures performance, and regenerates the sample inspection bundle. It covers local and throwaway databases, and UAT only where a step says so. PROD is out of scope (CLAUDE.md).

App Register helps an entity keep its own records for the CIMA cybersecurity Rule and Statement of Guidance. It does not claim that an entity meets them, and nothing here is regulatory advice. The catalogs and their status are in [traceability.csv](traceability.csv) and [test-report.md](test-report.md).

## 1. The demo data

**What it holds.** Everything is fictional, and the one evidence file is a line of synthetic text (`src/lib/seed/cima-demo-seed.ts`).
- **Harbour Point Corporate Services Ltd**, a corporate services licensee:
  - two critical applications and one internal one;
  - Stratus Cloud Services Ltd as provider of a material outsourced service, with an incomplete contract;
  - an overdue annual assessment and a failed restore test (5 hours against a 4-hour RTO);
  - an expired evidence item, a synthetic file waiting for its malware scan, and a potentially material incident found yesterday.
- **Coral Bay Private Fund LP**, a private fund. The cybersecurity instruments exclude private funds (footnote 1 to clause 3.1), so the pack does not apply to it.
- **Seagrape Digital Assets Ltd**, a virtual asset service provider (VASP), with the CIMA pack and both [105] preview packs: the October 2026 draft for all regulated entities and the VASP profile.
- Harbour Point also has the preview of the draft for all regulated entities.
- The control pack is loaded but **not reviewed or published**: its source mapping stays a gap for a real person to check.
- A preview pack is a **proposal, not in force**: its title says so, its controls start `CIMA-R4`, and it never counts in readiness or makes a deadline.
- A second workspace, **Lagoon Demo Tenant**, holds the same demo, so tenant isolation can be checked against real-looking records (S01).

**Loading it.**
- Locally and in e2e: `npm run db:seed` (the e2e script runs it on a throwaway database). It refuses, before adding anything:
  - a database that is not on this machine;
  - a database with any workspace other than the default one and Lagoon Demo Tenant;
  - a workspace that holds people, applications or legal entities the demo did not make.
- In the app: an Admin's "Load demo data" on the empty Overview, for a workspace with no applications, people or legal entities. It adds no second tenant.
- Each legal entity the demo makes is marked as demo. While demo data is loaded, "Add legal entity" is disabled and says why, and the API refuses a new entity. Real records never mix with the demo.

**Removing it.** "Remove demo data" removes the CIMA demo with the rest: the entities marked as demo, their records, and the evidence file. It never removes a legal entity someone added. An entity added beside demo data before [107] refused that stays, with its records. Before [107] the demo made no legal entity, so every entity already in a database is real.

## 2. Backup, restore and the restore check (S05)

Evidence files and frozen report files live in Postgres, so one database backup holds them. Each one carries the SHA-256 recorded when it was stored, and a report snapshot cites the evidence versions it used.

1. **Back up:** `pg_dump -Fc -d <database> -f backup.dump`.
2. **Restore into an empty database:** `createdb <restored>`, then `pg_restore --exit-on-error -d <restored> backup.dump`.
3. **Check both** with the read-only restore check:
   ```
   DATABASE_URL=postgres://.../<database> npx tsx scripts/cima-restore-check.ts
   DATABASE_URL=postgres://.../<restored> npx tsx scripts/cima-restore-check.ts
   ```
   It re-hashes every stored evidence file and every frozen CSV and PDF, and checks that every cited evidence version is still there. It prints counts and a fingerprint, with no file contents and no names. It exits 1 on any problem.
4. **A faithful restore** gives the same counts and the same fingerprint as the source, and no problems.

What a problem means:

| Problem | Means | Do |
| --- | --- | --- |
| `evidence_checksum <version id>` | A stored evidence file no longer matches its SHA-256 | Restore from an earlier backup; do not re-upload over it, because the history must show the original |
| `report_csv_checksum <file id>` / `report_pdf_checksum <file id>` | A frozen report file changed | Restore from an earlier backup; a snapshot is never regenerated in place |
| `evidence_file_missing <version id>` | An evidence version has no file in the copy, though it was never deleted past retention | Restore from an earlier backup, or the whole database |
| `missing_cited_version <citation id>` | A snapshot cites an evidence version the copy lacks (a partial or data-only restore) | Restore the whole database, not some tables |

A file deleted past its retention period (its version records when: `files_deleted_at`) is counted as "deleted past retention, checksum kept". That is not a problem: its checksum stays as the record, and when it was deleted is part of the fingerprint. A version with no file and no such date is the `evidence_file_missing` problem.

The drill was run on Postgres 16 with the e2e database; see [test-report.md](test-report.md).

## 3. Migrations and recovery

See [migration-notes.md](migration-notes.md). In short:
- The CIMA migrations are additive.
- The rollback files in `drizzle/rollback/` are for local and throwaway databases only.
- A database that holds data, including UAT, is recovered from the backup taken before the migration. Never run a rollback against UAT.

## 4. Performance (S07)

`scripts/cima-perf.ts` measures the S07 targets on demand. It never runs in CI.
- **Volume:** 1,000 applications, 500 providers and 10,000 evidence records.
- **Targets:** each list the CIMA screens load has a p95 under 2 seconds, and the report job runs within 60 seconds.
- **How:** `DATABASE_URL=postgres://...localhost.../perf_throwaway npm run db:migrate`, then the same `DATABASE_URL` with `npx tsx scripts/cima-perf.ts`.
- It writes into a workspace of its own, and only to a throwaway database. It refuses:
  - a database that is not on this machine;
  - a database whose name does not hold "perf" or "throwaway";
  - a database with any workspace other than an empty default one and earlier S07 runs' own.
- It exits 1 if a target is missed. Record the environment and the numbers in [docs/quality/performance.md](../../quality/performance.md).

## 5. The sample inspection bundle

[sample-inspection-bundle/](sample-inspection-bundle/) is a real bundle, unzipped, made from the fictional demo only.
- Regenerate it after a change to the reports or the seed: `npx tsx scripts/cima-sample-bundle.ts`. It uses an in-memory database and touches no other.
- `manifest.csv` lists every file with its SHA-256 and the record ids it holds.
- The synthetic evidence file is still waiting for its malware scan, so the manifest lists it as "not usable when the snapshot was made" and the bundle does not attach it. A gap is shown, never hidden.

## 6. Traceability

- [traceability.csv](traceability.csv) maps every clause of the current Rule and Statement of Guidance to a feature, its tests and how it is covered: in the app, by outside evidence, not applicable, or `pending` (each entity decides; the app shows it as a gap until someone does).
- [r1-supersession.csv](r1-supersession.csv) maps the earlier Rule upload to the current text.
- [traceability-proposals.csv](traceability-proposals.csv) lists every control of the [105] preview packs, each marked "Proposal, not in force". They are kept apart from the clauses in force.
- [spec-tests.csv](spec-tests.csv) maps every spec test (T01–T13, S01–S07) to its tests.
- `src/lib/cima/traceability.test.ts` fails on any clause, preview control or spec test that is unmapped, on any test file that is listed but missing, and on a listed unit test file with no `it(` or `test(` title that names the spec test.
