# Gap analysis — spec v1.0 against the code

**Date:** 2026-11-28 · **Baseline:** `main` at `7422425` · **Spec:** [spec-v1.md](spec-v1.md) plus the owner's [Governance Board](governance-board.md) addition · **Tracker:** GitHub issue #68

## 1. What already exists

| Area | Today | Where |
| --- | --- | --- |
| Inventory | One record per app: four kinds (`saas`, `in_house`, `citizen_built`, `vendor_service`), owner and backup owner, vendor, renewal date, notice deadline, cost, three in-house fields, soft archive | `src/lib/db/schema.ts`, `src/lib/services/apps.ts` |
| Health | 100 minus fixed deductions from two dimensions, dependencies and hosting; licence and pricing are not monitored | `src/lib/services/health.ts` |
| Dependencies | Import from `package.json` or a lockfile; latest versions from npm; advisories from OSV, stored as rows | `dependency-health.ts`, `dependency-advisories.ts` |
| Hosting | Catalog of providers and services; end-of-support dates from endoflife.date; public status feeds | `hosting-monitor.ts`, `src/lib/monitoring/` |
| Alerts | Rows scheduled 90, 60 and 30 days before the notice deadline. **No email is sent on main** (PR #33 open) | `notice-alerts.ts` |
| API | Bearer keys, `Idempotency-Key`, OpenAPI spec, replay from relational rows | `src/lib/api/` |
| UI | Overview, Applications, App detail, Sources (coming soon), Settings (static), People; Astryx with the Obsidian theme | `src/app/(register)/` |
| Ops | UAT on Azure Container Apps, deployed on every push to `main`; daily refresh job | `.github/workflows/deploy-uat.yml`, `infra/main.bicep` |
| Tests | 25 Vitest files, 222 tests, PGlite, network blocked | `vitest.config.ts`, `src/test-setup.ts` |

Open work found: PR #33 (alert email, sink only), PR #36 (Settings sources and scoped API keys), PR #37 (leaver mockups). The Round 2 mockups live only on branch `mockups/03-app-list`, with no PR.

## 2. Conflicts with the spec

1. **Navigation** (§4): there is no Notices page (it redirects to Overview), while Sources and People are primary nav items.
2. **Notices** (§3 P0): there is no Notice entity, status, history or match confidence. Findings are replaced on every check.
3. **Actions** (§3 P0): there is no review, assign, snooze or handled workflow, and no audit table.
4. **Score** (§8): no version and no coverage. A stale dependency source can still show green (breaks check 23). Provider-wide incidents lower the score.
5. **Overview** (§4.1, §7) leads with five metric cards and a distribution chart.
6. **Inventory** (Journey B): there is no criticality or environment field. The backup owner and in-house fields are mandatory.
7. **Security** (§9): no users, memberships or roles; one shared UI password.
8. **Verification** (§11): no E2E or accessibility tooling.
9. **Docs** (§10 item 32): positioning still reads "renewal and ownership register", and CLAUDE.md said SQLite.
10. **shadcn/ui**: not compatible, because CLAUDE.md requires Astryx only. The spec allows this ("only if compatible").

## 3. Decisions taken

The owner has delegated every decision. The spec is the source of truth.

| # | Decision |
| --- | --- |
| D1 | Each PR is merged by the agent once `gate.sh`, CI and a fresh-agent adversarial review all pass. Merging deploys to UAT, so migrations stay additive only. |
| D2 | PR #36 is merged first, then PR #33. |
| D3 | Design baseline: the prototype on `main` (`docs/design/app-register-prototype.html`). The Round 2 mockups are a reference for Notices and Sources only. See [ADR 0003](../adr/0003-navigation-and-design-baseline.md). |
| D4 | Playwright and axe-core are added as dev dependencies, for journeys and accessibility. |
| D5 | People moves under Settings. Primary nav: Overview, Applications, Notices, Governance; Settings at the bottom. |
| D6 | The backup owner and the in-house fields become optional. A missing backup owner shows as a setup item and as a Governance accountability gap. |
| D7 | Email stays in the sink until a provider and its credentials exist; Azure Communication Services is intended. |
| D8 | Sign-in uses individual accounts with Admin and Member roles. It starts with email and password (Node `scrypt`, no new library), and a first-run setup creates the first Admin. Magic link comes once email works. |
| D9 | Health score v2 sits behind a workspace setting that is off by default, with a scoring doc and a dry-run comparison. |
| D10 | Retention: audit events and score snapshots are kept indefinitely; alert deliveries for 2 years. |
| D11 | GitHub uses a fine-grained read-only token and Azure DevOps a read-only PAT. Both are encrypted at rest with a key from an environment variable. |
| D12 | Notice summaries are extractive only (quoted and linked); no LLM for now. ([46]) Built that way: a workspace setting, off by default, that shows a long notice's first sentences, quoted and marked as generated. Choosing an LLM, its provider and its budget stays a human decision. |
| D13 | The Governance PDF uses a pure-JS PDF library in the Node container. |
| D14 | ([38], decided in the unattended run) Demo data is a state of the whole workspace, never mixed with real data. An Admin can load it only into a workspace with no applications and no people. While it is there: new applications, people and CSV imports are refused; the CSV export is refused; deadline reminders are not sent; every page shows a Demo banner, which is checked again on each page change; and the Governance PDF says demo. API keys that read the applications can read the demo state (`GET /api/onboarding`). What people add to demo records or change in them (an entered notice, an edited person) is part of the demo, and the banner says so. Removing it deletes every application, person and notice in one transaction. The audit trail is append-only: events about removed applications and notices stay stored but are hidden from every list, while workspace events (settings changed, a dry run) are what real people did and stay. `npm run db:seed` loads the same fictional data as a test fixture, without this state. |
| D15 | ([38], decided in the unattended run) The checklist belongs to the workspace, and anyone signed in can dismiss it for everyone. Its steps are done when the workspace has: an active application (add apps); an application with dependencies or hosting for the sources to check (connect sources); and deadline alerts turned on (configure notices). Workspaces from before [38] see it once too, until someone dismisses it (no migration writes into existing rows). |
| D16 | ([40], decided in the unattended run) The weekly digest covers Monday to Sunday in a workspace time zone (UTC by default), and the first daily run on or after Monday 00:00 there sends it. Admins keep the list of who gets it in Settings › Notifications: people do not sign in, so they opt in and out through an Admin. "New notices" are those first seen that week, or back in the queue that week (reopened, or a snooze ended), and still open (new or in review). Deadline days are counted in each contract's time zone. Someone who leaves stays on the list but gets nothing, as with the deadline-reminder recipients. Deadlines are notice deadlines and renewals in the next 30, 60 and 90 days. An empty week sends nothing unless the workspace asks for it. |
| D17 | ([41], decided in the unattended run) Retention follows D10 (audit events and score snapshots kept for good; alert deliveries two years); digest deliveries also two years, and archived applications are kept. Removing personal data applies to People (application owners): the name and email are replaced and the record stays, so the history keeps its ids. A sign-in account's name stays as the recorded actor in the append-only trail: erasing that would mean changing the trail, which needs a human decision. The export is a ZIP of CSV files written without a library. |
| D18 | ([42], decided in the unattended run) GitHub sync uses a fine-grained, read-only token per D11, encrypted at rest with AES-256-GCM under `CREDENTIALS_KEY`. It reads only the repository metadata and the first of `package-lock.json` or `package.json` at the root of the default branch (npm only, as the import supports). Sync runs daily and on demand. Webhooks are not used, so there is no public endpoint. Each application links one repository; Admins manage tokens and links, and anyone signed in can sync. |
| D19 | ([43], decided in the unattended run) Azure DevOps uses a personal access token with Code (Read) only (per D11), not an Entra app registration. A PAT needs no tenant admin consent and fits a lean IT team. An Entra app can come later behind the same token storage. It shares GitHub's token storage, link table (plus a `project` column) and import path. |
| D20 | ([44], decided in the unattended run) A relationship is either entered by a signed-in person, or imported from a source the caller names; an API key cannot claim a person entered it, so an agent's link always reads as a source's. The same target is recorded once while the first is in place. While either app is archived, the relationships between them stay as they are. A source name is taken as given (nothing checks that an import ran); the audit event records who sent it. There is no diagram (spec: a diagram is optional and never the only way). |
| D21 | ([45], decided in the unattended run) Score history is a table on the application's Activity tab, with the reason for each change; there is no chart yet. Astryx draws charts with Recharts, a library the project does not have, and adding one needs a human's approval (CLAUDE.md). The table is the text equivalent a chart would need anyway. The portfolio report is CSV and names no people, but it says where notices stand, so like the notices it needs a signed-in user or a full-access key. It counts a snooze whose date has come as open, as the inbox does. It is refused, and not offered, while demo data is loaded (D14). The app page shows the latest 50 score changes. On a scoring switch the findings are re-weighed, not new or gone, so neither the reason nor the audit note lists them. The Overview is unchanged. |
| D22 | ([47], decided in the unattended run) The CI dependency audit fails on any high or critical advisory in what ships (`npm audit --omit=dev`), and the image now holds only that. The Dockerfile prunes the dev tools after the build, and `tsx`, which runs the migrations at start-up, became a dependency. drizzle-orm went from 0.43 to 0.45 to clear its SQL-identifier advisory; the code never passes user input as an identifier, but the upgrade removes the question. Vitest went from 3.1 to 3.2.7, which clears its own critical advisory. The full audit, dev tools included, runs too but does not fail the build. What it still reports never ships: Tinypool (critical, prototype pollution through worker options, which only the test runner sets) needs Vitest 4, a major upgrade npm's resolver could not install here, so it is a follow-up; @vitest/mocker and drizzle-kit's esbuild are moderate. The visual baseline covers states that do not move with the clock; seeded pages are covered by axe and screenshots. The screen-reader spot check, the manual pass and the job-failure alert need a person. |
| D23 | ([59], agreed with the product owner as a test round on UAT before planning it for everyone) An AI agent connects with a device-code style approval, not a key in the chat: it asks for a connection, its user approves the code in the browser while signed in, and the agent picks up, once, a 60-minute session of that user. The session has a Member's rights at most: no deletes, no archiving (the archive route calls itself a soft delete), nothing Admin only (nor the list of people who have left), no password change, and it cannot approve or disconnect agents; its dependency imports only add and update. Every change it saves is an audit event of its own (`agent.changed`), because many changes have none for anyone yet. The applications CSV stays open to it, as to its user: it reads the same apps and owners through the API anyway, and the export AC3 refuses is the Admin-only workspace export. An approved request the agent has not collected yet is not listed and cannot be withdrawn; it lapses after its 10 minutes. What it saves reads "*name* via *agent*", and it may record a relationship as entered by a person, because the person confirmed it through the agent and the label says so. Every user sees and disconnects their own agents in Settings › AI agents (a new section, so a Member's other Settings stay as [37] set them); an Admin sees everyone's. An API key in an environment variable stays the fallback for agents that cannot keep a token out of the chat. Approval needs only a signed-in user and the token is App Register's own session, so the move to AWS Cognito changes neither. The guide is for agents that can connect; one that cannot (a web chat whose code has no internet) says so and stops, as an import file made by a chat proved confusing in the product owner's test. One project is one application: what it runs on, its code host, its packages and the services it calls are recorded on it, never as applications of their own, and the guide's worked example, which a test sends through the API, shows that. Like any device-code flow, a person tricked into approving someone else's code gives that person an hour as them; the approval page says to approve only a code their own agent shows, the session has fewer rights, each change it makes is an audit event, and it can be ended at once. |
| D24 | ([79], the product owner's decision in issue #143) One exception to D23: an Admin's AI agent may record who has access to an application (`POST /api/apps/:id/access`), which also adds someone new to People, because the product owner asked for the connected agent to record the access it finds in Azure or Cloudflare. Nothing else that is Admin only: an agent cannot mark access removed, import access from CSV, hand a leaver's applications over, or list the people who have left (`GET /api/leavers` refuses it, as `GET /api/people?status=left` does). A Member's agent cannot record access, as its Member cannot. |

### CIMA readiness decisions (issue [92], 5 Dec 2026)

The product owner's handoff (`docs/research/cima/handoff-2026-12-05.md`) adds a CIMA readiness module. Verified sources: `docs/research/cima/`. Issues [92]–[107], tracked in #184.

| # | Decision |
| --- | --- |
| C1 | The workspace is the tenant. A legal entity is a new record under a workspace. A person sees an entity's CIMA data only with a role on that entity. A workspace Admin is the tenant admin. A service provider (MSP) gets no access to a client by default. |
| C2 | Entity roles are compliance owner, contributor, independent reviewer and read-only auditor. |
| C3 | The Rule is the file CIMA's sector pages link to now (`…_1686262615.pdf`), not the older file the handoff links. The Statement of Guidance is as given. The October 2026 consultations go in a preview pack only, until their final text and commencement are published. |
| C4 | No pack is switched on until a person (the compliance owner, or an Admin) reviews its source mapping. The transcription made by the AI build starts as unreviewed, and no AI result approves itself. |
| C5 | Evidence files are stored in Postgres, as app icons are, and scanned by ClamAV running beside the app. Until a scanner is set up, every upload waits for its scan and cannot be downloaded. |
| C6 | The inspection bundle's ZIP reuses `src/lib/zip.ts`, the workspace export's writer. No new library. |
| C7 | Reminders go through the existing email port, which is only `sink` today. A real email provider is a separate follow-up; the calendar shows everything in the app. |
| C8 | The daily job covers every workspace. |
| C9 | A new legal entity's time zone defaults to America/Cayman. Each cadence cites a verified clause or is labelled "policy". No universal monthly report or five-year retention is assumed. |
| C10 | ([140], the product owner's decision on 6 Dec 2026, issue #268) Approved inspection reports keep the names they hold after a person's personal-data removal ([41]). This covers the CIMA report snapshots of [106]: who generated and approved them, the compliance owners on their cover, and the names in their frozen CSV and PDF reports. Reason: an approved report is the regulator's record of what the entity reported that day, and it never changes afterwards. Draft snapshots are still deleted by a removal, and nothing else keeps a removed person's name because of this decision. Before an Admin confirms a removal, Settings › Data says how many approved snapshots hold the person's current name and that they keep it; the removal's answer and its audit event record that number, never a name. The count matches the name as it is now: a report approved before the person was renamed holds the old name and is not counted (it keeps that name all the same). Retention and deletion of other personal data stay as D10 and D17 set them. |

## 4. Plan

Each issue is one PR, merged in this order. The issue numbers are on tracker #68.

1. **M0:** [19] docs · [20] verification harness and seed data
2. **M1:** PR #36 · [21] navigation · [22] inventory fields · [25] notices domain · [26] actions and audit · [27] Notices inbox · [28] Overview · [29] app detail · [23] catalog · [24] add app and archive · [30] visual and accessibility baseline
3. **M2:** [31] source freshness · [32] score v2 · [33] score snapshots · [34] contracts and deadlines · PR #33 then [35] alert delivery · [36] licensing and pricing notices · [37] sign-in and roles
4. **Governance:** [49] board · [50] history · [51] PDF
5. **M3:** [38] first run · [39] CSV · [40] weekly digest · [41] export, retention and deletion
6. **P1 and P2:** [42] GitHub · [43] Azure DevOps · [44] relationships · [45] score history · [46] summaries
7. **M4:** [47] release gates · [48] usability review, which people run, not an agent

## 5. Out of scope (spec §3 "Avoid", and the owner's governance limit)

Incident command, universal cloud auto-discovery, ticketing, procurement, endpoint monitoring, automated remediation, MSP billing, and a full GRC or compliance platform.
