# Release blockers ([47], spec §11.2)

Each blocker in spec §11.2, the evidence that it is clear, and its status on the branch that closes [47]. "Clear" means a test fails the build if the blocker comes back. A blocker that needs a person says so.

Run everything with `bash scripts/gate.sh` (lint, types, unit and integration tests) and `bash scripts/e2e.sh` (journeys, axe, widths). CI runs both on every pull request, plus the dependency audit, the secrets scan, migrations on Postgres 18 and the real-Postgres concurrency suites.

| Blocker | Evidence | Status |
| --- | --- | --- |
| **Cross-tenant data access** | `src/app/api/auth.test.ts` › AC3: on every route, a signed-in Admin of workspace B can neither read nor change workspace A. Where that test cannot fill an id (a relationship, a token, a delivery), it uses a random one, so the per-feature isolation tests cover those routes with real ids: ADV44-24 relationships, ADV43 tokens, `portfolio-report.test.ts` | Clear |
| **Leaked secrets** | `scripts/secrets-scan.sh` in CI (tested in `src/lib/secrets-scan.test.ts`). It reads every tracked text file, tests and UTF-16 included, and fails on the app's own API keys and session tokens, database URLs with a password, `CREDENTIALS_KEY`, GitHub, AWS, Slack, Azure, OpenAI and Anthropic keys, JWTs and private keys. It fails closed when it cannot read a file. It checks the files at the commit, not history; GitHub's secret scanning covers pushes. Code-host tokens are sealed with AES-256-GCM and never answered or logged (`secret-box.test.ts`, ADV43-8, ADV43-15). Log lines carry names and codes only (`docs/operations.md`) | Clear |
| **Untrusted imports executing content** | CSV cells are escaped against formulas, both ways (`csv.test.ts`, `app-csv.test.ts`, ADV45-3). `package.json` and lockfile imports are parsed as data, never run (`dependency-import.test.ts`). Code-host reads follow no redirects and cap their size (`github.adversarial.test.ts`, `azure-devops.adversarial.test.ts`) | Clear |
| **Broken authorization** | `auth.test.ts` › AC2/AC5: a Member gets 403 from every Admin-only route, and the list is every route that declares Admin-only. Scope tests per route (API keys, ADV44-21, ADV45-31) | Clear |
| **Incorrect recipient routing** | `notice-alert-send.test.ts` and `notice-alert-send.pg.adversarial.test.ts` ADV35-20/21 (recipient changes during a send). The digest goes to its opted-in list only (`digest.test.ts`) | Clear |
| **Silent false-positive or false-negative matching on critical risk** | `notices.test.ts` and `notices.adversarial.test.ts` (matching by component, version and region). `hosting-health.test.ts` (outage scope). `source-freshness.adversarial.test.ts` (a failed source never reads as healthy). ADV31-E1..E6 in e2e | Clear for the rules the spec gives. A person should spot-check a week of real notices in UAT ([48]) |
| **Unsupported claims about monitored coverage** | `trust-claims-guard.adversarial.test.ts`. Every score has a coverage line ("3 of 4 checked"), and an app with nothing to check has no score (`hosting-health.test.ts`, catalog ADV23-E7) | Clear |
| **Duplicate deadline emails at scale** | Sends are claimed before sending; four truly concurrent runs send each reminder once (`notice-alert-send.pg.adversarial.test.ts` ADV35-22). Digest sends are also claimed once (`digest.pg.adversarial.test.ts`) | Clear |
| **Missed required deadline alerts** | `notice-alerts.test.ts` (which reminders are due), `notice-alert-send.test.ts` (a failure waits for Retry, never drops). The daily job calls send even when an earlier call failed (`docs/operations.md`) | Clear in code. An alert on a failed daily run still needs setting up by a person (`docs/operations.md` › Alerts) |
| **Erroneous date calculations** | `contract-dates.test.ts`, `contracts.test.ts` and `contracts.adversarial.test.ts` (deadlines in the contract's time zone, month ends, leap years); `digest.test.ts` (week boundaries per time zone); `personal-data.adversarial.test.ts` (the 29 February retention cutoff) | Clear |
| **Critical interaction inaccessible by keyboard** | The keyboard tests in `docs/quality/accessibility.md`, and axe on every primary screen | Clear by machine. The screen-reader spot check needs a person (`docs/quality/accessibility.md`) |
| **Irreversible accidental destructive action** | Archive offers Undo, and an archived app keeps all its data (`add-archive.e2e.ts`). Removals ask first (Dependencies, Relationships ADV44-42). Records are removed softly, and the audit trail is append-only. Removing personal data is Admin only and an audit event, and the record stays (`personal-data.test.ts`) | Clear |
| **Broken primary daily user journey** | `e2e/journeys.e2e.ts` (daily check-in), plus the journey tests in `notices.e2e.ts`, `add-archive.e2e.ts`, `contracts.e2e.ts` and `notifications.e2e.ts` | Clear by machine. The usability sessions with 5 IT users are [48] |

## Also checked for [47]

- **Dependency audit** (D22): CI fails on any high or critical advisory in what ships (`npm audit --omit=dev --audit-level=high`). There are none on this branch, after drizzle-orm went from 0.43.1 to 0.45.4. The image ships only those dependencies: the Dockerfile prunes the dev tools after the build, and `tsx` (start-up migrations) is a dependency.
- The full audit, dev tools included, is printed but does not fail the build. Vitest went to 3.2.7, which clears its own critical. What remains never ships:
  - Tinypool: critical, prototype pollution through worker options, which only the test runner sets. The fix is Vitest 4, a follow-up.
  - @vitest/mocker and drizzle-kit's esbuild: moderate.
- Performance budgets: `docs/quality/performance.md`.
