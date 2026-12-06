# Operations ([47])

What an operator watches in UAT, where to see it, and what is logged. PROD is out of scope until it is approved.

## What runs

- **The app** (Azure Container Apps): the UI and the API. Start-up applies migrations.
- **The daily job** (an Azure Container Apps job, 05:17 UTC, `infra/main.bicep`). It calls, in order:
  1. `POST /api/sources/sync`: GitHub and Azure DevOps repositories ([42], [43]), then Microsoft Entra ID when connected ([87]).
  2. `POST /api/monitoring/refresh`: dependency and hosting checks.
  3. `POST /api/notice-alerts/send`: deadline reminders ([35]).
  4. `POST /api/digests/send`: the weekly digest, on its day ([40]).
  5. `POST /api/retention/apply`: retention ([41]), including the free stack check's expired results and earlier days' rate-limit counts and salts ([91]).

  Each call runs even when an earlier one failed. The job exits 1 if any of them did, so a failed run shows as failed.

## Where health shows

| What | Where | What it says |
| --- | --- | --- |
| Job health | Azure portal › the Container Apps job › Execution history | Each daily run, its exit code, and its log (the HTTP status of each call) |
| Source health | Settings › Sources and syncing (and the "checked" line on Governance) | Each source's last check, whether it failed, and how stale the readings are ([31]) |
| Code-host sync | Each application's Dependencies tab | The last read, and the reason when it failed ([42], [43]) |
| Failed deliveries | Settings › Notifications | Deadline reminders that failed, with Retry ([35]), and the weekly digest's deliveries ([40]) |
| Audit trail | Governance › History, and each application's Activity tab | Who changed what, including settings changes |

## Error logs

The app writes errors to standard error, and Container Apps sends them to the environment's Log Analytics workspace. Each line names what failed, the error's name, and for a database error its Postgres code (`code`, such as `23505`). It never includes request bodies, personal data or tokens (CLAUDE.md: owner names and emails are personal data).

| Log line | Means |
| --- | --- |
| `API request failed {name, code}` | An unexpected error behind a 500 answer |
| `API follow-up failed {name, code}` | The work after a write failed (a check, a sync); the write stands |
| `UI action failed {name}` / `{status}` | A form or button in the UI got an error |
| `Notice sync failed {name, code}` | Matching notices for an app failed; the next check tries again |
| `Score history failed {name, code}` | A score snapshot was not stored; the next check tries again |
| `repository sync failed {appId, name, code}` | A code-host read failed unexpectedly |
| `notice alert send failed {deliveryId, name}` | A reminder was not sent; it shows as failed, with Retry |
| `notice alert sent but not recorded {deliveryId, name, code}` | It was sent but not marked sent; check the delivery before retrying |
| `weekly digest send failed {deliveryId, name}` | A digest was not sent |
| `weekly digest sent but not recorded {deliveryId, name, code}` | Sent but not marked sent |

## Alerts

There are no automatic alerts yet: setting one up is an infrastructure change a person makes. The suggested ones are:

1. An Azure Monitor alert when a daily job execution fails.
2. A log alert on `API request failed` above a few an hour.
3. A log alert on `notice alert send failed`.

Each needs an action group with the team's email, so it needs a human's decision. Until then, the operator checks the job's execution history and Settings › Notifications once a day.

## Retries and repeats

- Every create or change in the API takes an `Idempotency-Key`. A repeat answers the first result and runs nothing again (`docs/api.md`).
- Reminder sends are claimed before sending, so two runs at once never send twice ([35]). A failed one waits for Retry.

## CIMA module ([107])

Loading and removing the CIMA demo, backing up and checking a restore of evidence and report files (`scripts/cima-restore-check.ts`), the on-demand performance run, and the sample inspection bundle: [docs/compliance/cima/operator-guide.md](compliance/cima/operator-guide.md). Migrations and recovery: [migration-notes.md](compliance/cima/migration-notes.md). What was tested: [test-report.md](compliance/cima/test-report.md).
