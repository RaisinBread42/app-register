# CIMA migration notes ([107])

What the CIMA work changes in the database, how it was tested on an existing register, and how to recover. [107] adds one migration, `0055_demo_entities`, which marks the legal entities the demo makes, so removing the demo removes only those.

## The CIMA migrations

Fifteen migrations, `0041_cima_entities` to `0055_demo_entities`, add the CIMA module. Each has a hand-written inverse in `drizzle/rollback/<tag>.down.sql`.

| Migration | MVP issue | Adds (tables) |
| --- | --- | --- |
| `0041_cima_entities` | [93] | Legal entities, their contacts and entity roles (3) |
| `0042_cima_assets` | [96] | Entity assets and their evidence (2); widens the application kinds |
| `0043_cima_controls` | [94] | Control packs, pack controls, entity controls and pack changes (4) |
| `0044_cima_incidents` | [100] | Incidents, affected items, chronology, notifications and corrections (5) |
| `0045_cima_providers` | [97] | Providers, arrangements, their locations and applications (4) |
| `0046_cima_evidence` | [95] | Evidence items and versions, their links, retention, download links, findings and retests (10) |
| `0047_cima_contracts` | [98] | Agreements, versions, clauses, obligations, arrangements and reminder offsets (6) |
| `0048_cima_risks` | [99] | Risks, risk policies and assessors, due diligence checks and exceptions (6) |
| `0049_cima_continuity` | [104] | Continuity plans, their assets and providers, recovery exercises and exit tasks (5) |
| `0050_cima_security` | [103] | Security tasks, results and their evidence (3) |
| `0051_cima_assessments` | [101] | Assessments, schedules, people, documents, attestations and board decisions and actions (8) |
| `0052_cima_reports` | [106] | Report snapshots, their frozen files, owners, cited evidence and download links (5) |
| `0053_cima_calendar` | [102] | Calendar tasks, reminders and reminder offsets (3) |
| `0054_cima_proposals` | [105] | No table. Two columns on pack changes (the decision a publish carried over, and whether it cleared an approval), and a wider pack-key check that also allows the two preview packs |
| `0055_demo_entities` | [107] | No table. One column on legal entities, `is_demo`, false by default: the entities the demo made, the only ones "Remove demo data" removes |

All of them are additive (CLAUDE.md, hard rules):
- They only create tables, indexes and keys.
- On tables that existed before CIMA they do one thing: replace an allow-list check with a wider one. These are the audit actions and subjects, the idempotency resource kinds, and the application kinds in `0042`. A wider list accepts every row the old one did.
- No migration adds a column to a table that existed before CIMA, drops or renames anything, or updates or deletes a row. `0054` adds two columns to a CIMA table (`pack_changes`, from `0043`): one nullable, one with a default. `0055` adds one column with a default to a CIMA table (`legal_entities`, from `0041`) and writes no row, so every entity already there reads as real and is kept by "Remove demo data". Before [107] the demo made no legal entity, so no entity already there is demo data.

## How it was tested on an existing register (S04)

- **Unit test, every pull request:** `src/lib/db/cima-migration-fixture.test.ts`. It migrates a new PGlite database to `0040` only, through a journal cut there, as a database was before CIMA. It adds a pre-CIMA register: people, a critical application, an archived one and three relationships. It then applies `0041`–`0055` and checks:
  - every row of every pre-CIMA table is unchanged, with the same ids;
  - the relationships list returns the same ids for each application;
  - a new legal entity can link the existing applications, and the archived one is refused.
- **The same drill on Postgres 16:** the script in the test report migrates a database to `0040`, inserts the same kind of fixture, then applies the full set. It compares every row of every pre-CIMA table before and after (see [test-report.md](test-report.md)).
- `src/lib/db/schema.test.ts` still fails on any JSON or array column.

## Rolling back, and the documented recovery

The rollback files are for a **local or throwaway database only**. Never run them against UAT, which holds real working data. They drop CIMA tables and the rows in them. Rolling back is not the recovery path for UAT; restoring the backup taken before the migration is.

What the tests show (`cima-migration-fixture.test.ts`):

1. **Restore from backup (the documented recovery).** A backup taken before the migration and restored afterwards has the same tables, columns and rows as before. It then migrates again cleanly. This is the recovery for any database that holds data.
2. **The rollback files, run newest first on a copy the CIMA demo filled,** remove the CIMA tables and keep every application, person, relationship and audit event. They give back the tables and columns of a database at `0040`, but the allow-list checks the CIMA migrations widened on older tables (such as the audit actions and subjects, the idempotency resource kinds and the application kinds) stay at their wider versions, so the kept rows stay valid. The S04 test therefore builds its register from a real `0040` database, not from a rolled-back one.
3. **Known limit: re-applying after a rollback of a used module.** The rollbacks keep audit events, because the audit log is append-only. Once CIMA has been used, the audit log holds actions that only later CIMA migrations allow. Re-applying `0041` then fails on the `audit_events_action_allowed` check, because `0041` re-creates the shorter list from its own time.
   - The failed migration runs in one transaction, so it changes nothing. The database stays at `0040` with every row intact.
   - The way forward is the backup restore in step 1, not editing the check by hand.

## Data the CIMA demo adds

The in-app "Load demo data" adds the fictional CIMA entities and their gaps ([107] AC1), each marked as demo (`is_demo`), to a workspace with no applications, people or legal entities. While it is loaded, no legal entity can be added. "Remove demo data" removes the demo's entities, with everything recorded on them, and the rest of the demo. It never removes an entity someone added: one added beside demo data before [107] refused that stays, with its records.

`npm run db:seed` (local and e2e only) adds the same demo to the default workspace, and to a second tenant (S01). It refuses a database that is not on this machine, a database with any workspace other than those two, and a workspace that holds people, applications or legal entities the demo did not make.
