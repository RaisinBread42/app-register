# JSON API

The **OpenAPI 3.1 spec is the source of truth** for every path, parameter and response shape: `src/lib/api/openapi.ts`, served at `GET /api/openapi.json` (public; paste it into any OpenAPI viewer such as Swagger Editor). Tests check every real response against it, and check that every route file is listed in it, so it cannot drift from the code.

Route handlers live in `src/app/api/`. Each one goes through `handle()` in `src/lib/api/http.ts`, which does auth, idempotency and error mapping in one place.

## Authentication

Every request except `GET /api/openapi.json`, signing in and first-run setup needs a bearer token:

```
Authorization: Bearer ar_…    (an API key)
Authorization: Bearer ars_…   (a signed-in user's session, [37])
```

- The token decides the workspace. It only ever reads or writes its own workspace's rows; an id from another workspace answers 404. `src/app/api/auth.test.ts` proves this on every route.
- **Sessions ([37]).** `POST /api/sessions {email, password}` → 201 `{token, expiresAt, user, workspace}`. A wrong email or password is a 401 that never says which; five wrong passwords in a row lock the account for 15 minutes. A session lasts 7 days, until `DELETE /api/sessions/current` (sign out), or until the user loses access. `GET /api/sessions/current` says who is signed in, with their role (`user` is null for an API key). `POST /api/sessions/current/password {currentPassword, newPassword}` changes the user's own password and ends their other sessions. Only the token's SHA-256 hash is stored. Passwords are stored as scrypt hashes at OWASP's minimum cost (N=2^14, r=8, p=5), each with its own salt; the hash names its cost, so it can be raised later. Failed sign-ins and locks are logged with the user's id only. The UI keeps the token in an httpOnly, SameSite=Lax cookie (Secure in production) and sends it as a bearer token from the server, so the API never reads cookies (no CSRF surface).
- **First-run setup ([37]).** `GET /api/setup` → `{isNeeded}`. `POST /api/setup {setupPassword, name, email, password}` creates the first Admin and signs them in. It needs the old shared `UI_PASSWORD` (403 without it, or with none set) and is refused once any user exists.
- **Roles ([37]).** Each user has a role per workspace: **Admin** (manages users, sources, API keys and notification rules) or **Member** (works on notices and apps). Admin-only routes: `/api/users*`, `/api/api-keys*`, `GET`/`PATCH /api/settings/notifications`, `GET`/`PATCH /api/settings/digest`, `POST /api/digests/*`, `/api/demo-data`, `GET /api/workspace/export`, `POST /api/retention/apply`, `POST /api/people/:id/remove-personal-data`, `/api/settings/source-credentials*`, `POST`/`DELETE /api/apps/:id/repository`, `POST /api/sources/sync`, `/api/settings/azure*` and `POST /api/sources/azure/sync` ([86]), `/api/settings/entra*` and `POST /api/sources/entra/sync` ([87]), `GET /api/settings/connected-sources` ([88]), `PATCH /api/settings/scoring`, `POST /api/notice-alerts/send`, `…/dry-run`, `…/deliveries/:id/retry`, and the workspace-wide `/api/monitoring/*refresh`. A Member gets 403 there. Users: `GET /api/users`, `POST /api/users {name, email, password, role}`, `PATCH /api/users/:id {role}`, `DELETE /api/users/:id`; a workspace always keeps one Admin. An email whose account has access to another workspace is refused (400, naming no one); someone removed from everywhere comes back with the name and password the Admin enters now. Each change is an audit event (`user.added`, `user.role_changed`, `user.removed`).
- **Workspaces ([81]).** One workspace per client; a session works in one at a time. `GET /api/workspace` → `{workspace: {id, name}}` (any session, agent or key with `apps:read`): an agent says this name and gets its person's yes before it saves anything. `GET /api/workspaces` lists the signed-in person's workspaces with their role in each; `POST /api/workspaces {name}` creates one with them as its Admin (`workspace.created`); `POST /api/workspaces/:id/switch` moves the session there (a workspace they are not a member of is a 404). These three are for a person signed in themselves: an API key or an agent gets 403, and an agent is bound to the one workspace it was approved for. A new session starts in the workspace used last. Admin only: `PATCH /api/workspace {name}` (`workspace.renamed`); `GET`/`POST /api/workspace/invitations {email, role}` always leaves an invitation (`{invitation}`, `workspace.invitation_created`), the same answer whether or not the email has an account, so nothing can be enumerated; [111] at most 20 an hour per inviting person in all their workspaces (an API key: per workspace's keys), else a 429 with `Retry-After`. It needs Cognito sign-in (a 400 with password sign-in, where nothing checks an email) and becomes a membership only when the person with that email, verified by Cognito (`users.email_verified_at`), joins it within 14 days (`workspace.invitation_accepted`): [111] never by signing in alone. `GET /api/invitations` lists every open invitation to the signed-in person, newest first (workspace name, role, the inviter's name and their email's domain once Cognito verified it, in ASCII as browsers show it (a non-ASCII domain as `xn--…`, none when it cannot be written so), never the address; both null for an API key's: `invitedBy`, `inviterDomain`) and `POST /api/invitations/:id/accept` joins one (anyone else's, a used, revoked, expired or unknown one is the same 404); someone in no workspace gets them in the Cognito sign-in's 403, with a sealed `reference` (5 minutes; `CREDENTIALS_KEY` seals it) that `POST /api/sessions/cognito/invitations {reference}` (no token) answers with their `{email, invitations}` each time the sign-in page shows (a changed, made-up or ended reference is a 401, and so is one whose person has since joined or started a workspace; sign-out and any sign-in that gives a session delete its cookie), and joins through a fresh sign-in carrying `invitationId`. When an Admin adds the person in Settings › Users, their open invitations here are closed the same way. `POST /api/users` refuses any email that already has an account. `POST /api/workspaces` runs once per person and Idempotency-Key, even after the session moved into the new workspace, and [111] is rate limited (429 with `Retry-After`: 10 an hour per person and per visitor address; someone in no workspace starting one, a sign-up, also waits while everyone together made 100 in the hour; only workspaces actually made count); `POST /api/workspace/invitations/:id/revoke` (`workspace.invitation_revoked`). Audit events never hold the invited email.
- **Plans ([83]).** A workspace is on the free or the paid plan; new workspaces start free, and a workspace from before plans counts as paid (never limited). `GET /api/workspace/plan` → `{plan: {plan, apps: {used, limit}, sources: {used, limit}}}` (`limit` null: none). The free plan holds 10 active applications and 1 connected source (a code-host token not revoked); monitoring, notices, digests and share links are never limited. Past the limit `POST /api/apps`, `POST /api/apps/:id/unarchive`, `POST /api/apps/import` and `POST /api/settings/source-credentials` answer 403 `{error, code}` with `code` `plan-limit-apps` or `plan-limit-sources`, and write nothing; an import's dry run says `appsRoom`, how many more fit. A workspace over the limit keeps reading and editing everything. Only an operator changes a plan: `npm run set-plan -- <workspace-id> free|paid --by "<label>"` (`workspace.plan_changed`; `--by` is required, who asked or the ticket, and the event's actor reads `Operator (<label>)`).
- **Share links ([90]).** Admin only: `GET /api/share-links` lists the links that still work; `POST /api/share-links {expiresInDays?}` (an Admin signed in themselves, not an API key or an agent; 14 days by default, 90 at most) answers `{shareLink}` with its `token` and `url` once (`share_link.created`); only the token's SHA-256 hash is stored, so a replay answers `token: null`. `POST /api/share-links/:id/revoke` (`share_link.revoked`). `GET /api/shared/:token` needs no token: it answers the read-only workspace summary (Overview counts, applications needing attention with owners as initials, coming dates, portfolio health; the sharer is the only person named and no email is included). An expired, revoked or unknown token, or one whose maker has left the workspace, is the same 404 "This link is no longer available"; more than 30 requests a minute from one address is a 429 with `Retry-After`.
- **CIMA legal entities and entity roles ([93]).** Every CIMA route sits under `/api/cima/entities/:id/…`, so the entity is always in the path, and declares `entity: {id, action}` in `handle()`: the server checks the caller's role on that entity before the handler runs, and again inside the write itself. Roles: compliance owner, contributor, independent reviewer and read-only auditor, one active role per person and entity. A workspace Admin (and a full-access API key) is tenant admin of every entity without a role. Actions: `read` (every role), `record` (compliance owner, contributor), `approve` (compliance owner, independent reviewer), `manage` (compliance owner: the profile, settings and publishing). Someone without a role gets 404, as for an unknown id; a role that does not allow the action gets 403. Restricted API keys and AI agent sessions get 403 on every CIMA route. `GET /api/cima/entities` → `{entities}` (only those the caller holds a role on, every one for a tenant admin); `POST /api/cima/entities {legalName, licenceType, regulatedStatus?, timeZone?, riskProfile?, governingBody?, reportingContactIds?, complianceOwnerUserId?}` → 201 `{entity}` (Admin; time zone America/Cayman by default; a detail left out stays null); `GET`/`PATCH /api/cima/entities/:id` (PATCH: compliance owner or Admin, only the fields sent; an archived entity is a 400; ids are compared in lower case, and a reporting contact who has since left is kept when sent back but refused as a new one); `POST /api/cima/entities/:id/archive` (Admin); `GET`/`POST /api/cima/entities/:id/roles {userId, role}` and `POST /api/cima/entities/:id/roles/:roleId/remove` (Admin). A role is removed, never deleted, and grants nothing once its holder leaves the workspace. Each change is recorded in the audit trail (`cima.entity_created`, `cima.entity_changed` naming the fields, `cima.entity_archived`, `cima.role_granted`, `cima.role_removed`); these events are kept out of `/api/audit-events` and Governance › History, which every member reads. Nothing is applied to an entity because it is in Cayman.
- **CIMA providers and outsourcing ([97]).** Every route is under `/api/cima/entities/:id/…` with the entity role check: reading needs any role (`read`), every change needs the compliance owner, a contributor or a tenant admin (`record`), and an archived entity refuses changes (400). `GET /api/cima/entities/:id/providers` → `{providers, concentration, suggestions}`: each provider with its linked apps and arrangements; the concentration of open (proposed or active) arrangements by provider, every provider with the active apps that share it (`byProvider`), and by country, with a `countryCode: null` row for open arrangements with no country recorded (`byJurisdiction`); and the suppliers (`apps.vendor`) and hosting providers (`app_hosting.provider`) the register names, each with the active apps not yet linked to the provider of that name (names match ignoring case, spaces and trailing punctuation), which are only suggestions: nothing is linked or overwritten until a person confirms. `POST …/providers {legalName, services?, isAffiliate?, appIds?}` → 201 `{provider}` (one provider per legal name and entity, case-insensitive); `GET`/`PATCH …/providers/:providerId` (`{provider}` with its `history`, newest first); `POST …/providers/:providerId/apps {appIds}` links apps (one `cima.provider_app_linked` per new link; the apps are not changed); `POST …/providers/:providerId/arrangements {service, …}` → 201 `{arrangement}`; `PATCH …/arrangements/:arrangementId` (only the fields sent change; a terminated arrangement stays terminated, but takes its exit and data-return evidence); `POST …/arrangements/:arrangementId/terminate {terminatedOn?, exitEvidence?, dataReturnEvidence?}` (today by default; a date in the future or before the start is a 400, and so is terminating it again). Materiality left out is unknown, never "not material". Each arrangement carries its `gaps`: `materiality_unknown`, `rationale_missing`, `contract_missing`, `due_diligence_missing`, `criticality_unknown`, `service_countries_unknown`, `data_locations_unknown`, `exit_plan_missing` and `owner_missing` (open and material; an owner whose personal data was removed counts as none), `exit_evidence_missing` and `data_return_evidence_missing` (terminated). Countries are officially assigned ISO 3166-1 alpha-2 codes (`ISO_COUNTRY_CODES`); any other is a 400. `GET …/providers/export` is the register as CSV (`text/csv`): every open (proposed or active) arrangement with its status, the set the concentration counts, unknown materiality written `unknown`, owners by name only, cells escaped against formulas. Each change is an audit event (`cima.provider_added`, `cima.provider_changed`, `cima.provider_app_linked`, `cima.arrangement_added`, `cima.arrangement_changed`, `cima.arrangement_terminated`) one per changed field with `fromValue` and `toValue` (a person by id), and one whose note names the free-text notes changed, never their text; a termination's note names the evidence given. They are kept out of `/api/audit-events` and Governance › History.
- **CIMA contract obligations and renewals ([98]).** Every route is under `/api/cima/entities/:id/…` with the entity role check: reading needs any role (`read`); recording agreements, versions, clauses and obligations needs the compliance owner, a contributor or a tenant admin (`record`); recording a clause also needs a signed-in person (an API key or AI agent gets 403); approving a clause needs the compliance owner, an independent reviewer or a tenant admin (`approve`) and a signed-in person (an API key or AI agent gets 403); moving an overdue obligation to a later date needs `record` and `approve` (the compliance owner or a tenant admin) and a signed-in person; setting the reminder offsets needs the compliance owner or a tenant admin (`manage`). An archived entity refuses every change (400). `GET …/agreements` → `{agreements, reminders}`: the entity's agreements, soonest notice deadline first (unknown last), and its reminder offsets (`{offsetDays, isDefault}`). `POST …/agreements {providerId, title, ownerId?, arrangementIds?, reference?, startsOn?, endsOn?, renewalType?, noticePeriodDays?, currency?, annualCostCents?}` → 201 `{agreement}`: an agreement with one of the entity's [97] providers, covering some of its open arrangements (its services), with version 1 of the terms; `GET`/`PATCH …/agreements/:agreementId` (`{agreement}` with every version, newest first, and its `history`; PATCH changes only the `title`, `ownerId` or `arrangementIds` sent). `POST …/agreements/:agreementId/versions {terms…}` → 201 `{agreement}`: a new version (an amendment or a renewal), numbered in the order written; terms left out are kept from the current version, and its nine-clause checklist starts `pending`, so the earlier version's review is never overwritten. `PATCH …/clauses/:clauseId {status?, pageReference?, evidence?, source?}` records a clause of the current version (`present`, `missing`, `not_applicable`; an earlier version's clause is a 400); `source` is `person` unless `ai` is named, and a clause an AI read stays the AI's reading when `source` is left out. A clause an AI read, audit and regulator access marked `not_applicable`, and one recorded without a signed-in person before that was needed are unverified (`gap: unverified`) until `POST …/clauses/:clauseId/approve` by someone other than its recorder (403 for the recorder; 400 when pending or already verified). Recording your own reading of a clause an AI read takes `status` with `source: "person"`; `source: "person"` without a `status` is a 400, and a change to its page or evidence alone keeps it the AI's, unverified. `POST …/agreements/:agreementId/obligations {description, ownerId, dueOn}` → 201 (all three required); `PATCH …/obligations/:obligationId` changes the fields sent, or records it met (`{status: "met", metOn?}`, today in the entity's time zone by default, never in the future); a met obligation is closed (400), and moving an overdue one to a later `dueOn` needs `approve` as well (403 for a contributor). Dates (`startsOn`, `endsOn`, `dueOn`, `metOn`) are strict ISO in a year from 1900 to 2999; any other is a 400. `PATCH …/contract-reminders {offsetDays}`: 1 to 6 whole numbers of days, each 1 to 365 → `{reminders}`. Each agreement carries its `noticeDeadline` (the current version's end date less its notice period, by `contract-dates.ts` as the Licences tab works it out), `isNoticeDeadlinePassed` (in the entity's time zone), its `reminders` (`{offsetDays, dueOn}` counted back from the notice deadline by the notice alerts' `alertDatesBeforeNoticeDeadline`, with the entity's offsets or the notice alerts' default 90/60/30; sending them is [102]'s) and its `gaps`: `no_arrangement`, `end_date_unknown`, `renewal_type_unknown`, `notice_period_unknown`, `cost_unknown`, `owner_missing` (none, or one whose personal data was removed), `clauses_open` (a clause missing, pending or unverified), `obligation_overdue`, `obligation_owner_missing`, `notice_before_start` (the notice deadline falls before the start date) and `renewal_date_passed` (it renews automatically and its end date has passed in the entity's time zone). Currencies are ISO 4217 codes the runtime knows; any other is a 400. Each change is an audit event (`cima.agreement_added`, `cima.agreement_changed`, `cima.agreement_version_added`, `cima.clause_recorded`, `cima.clause_approved`, `cima.obligation_added`, `cima.obligation_changed`, `cima.obligation_met`, `cima.contract_reminders_changed`), one per changed field with `fromValue` and `toValue` (a person by id), and one whose note names the free text changed (title, reference, page reference, evidence, description), never its text. They are kept out of `/api/audit-events` and Governance › History.
- **CIMA control packs, applicability and readiness ([94]).** `GET /api/cima/entities/:id/controls` → `{packs, controls, readiness, available}` (every role): each pack version (newest first, with who reviewed and published it and its change report), the controls of the active in-force version (or the latest loaded) and of the latest preview (`isPreview`, listed apart) with their source clause, mapping and status, and the readiness of the active, in-force controls (`percent` is null, N/A, with none applicable; pending applicability is counted apart). A pack the entity's current licence excludes is left out of `controls` and `readiness`; its versions stay in `packs`. `POST /api/cima/entities/:id/packs {packKey}` → 201 `{pack}` (compliance owner or tenant admin) loads the latest version unreviewed; refused (400) for a licence the instruments exclude (mutual and private funds for `cima_cyber_2023`) or a version already loaded (a preview's version number never blocks an in-force one). `POST …/packs/:packId/review {note}` and `POST …/packs/:packId/publish {markObligationsApplicable?}` → `{pack}` (compliance owner or tenant admin, signed in: an API key gets 403, so no script approves itself); publishing needs a reviewed, in-force version whose controls all have source metadata and tests, supersedes the active version (kept) and records the change report. `PATCH …/controls/:controlId {applicability?, rationale?, ownerUserId?}` (compliance owner or contributor; only the fields sent change, so an owner alone records no applicability decision; marking not applicable needs a person signed in, so an API key gets 403) and `POST …/controls/:controlId/approve` (compliance owner or independent reviewer, signed in, never the rationale's author). Not applicable needs a rationale and counts only once approved; publishing a version that changes a clause clears its approval. Audit events `cima.pack_loaded`, `cima.pack_reviewed`, `cima.pack_published`, `cima.control_changed`, `cima.control_approved`.
- **CIMA evidence vault and findings ([95]).** `GET /api/cima/entities/:id/evidence` → `{evidence, retention, isScannerSetUp}` (every role, a person or a key); `GET …/evidence/:evidenceId` → `{evidence}`. `POST …/evidence {title, source?, scope?, ownerUserId?, classification?, controlIds?, assetIds?, collectedOn, expiresOn, url | file: {name, contentBase64}}` → 201 (compliance owner or contributor, signed in: an API key gets 403, as it does for adding a version, recording a retest and writing a closure rationale; keys still read and download): a file is checked on the server (at most 4 MB; pdf, png, jpg, jpeg, docx, xlsx, csv or txt whose first bytes match, a DOCX or XLSX also holding `[Content_Types].xml`; its name cleaned of any path, and `evidence.<ext>` when nothing of it is left) and waits for its malware scan. `PATCH …/evidence/:evidenceId` changes only the fields sent; linking another control clears the current version's review, so every linked control waits for a new one (removing a link does not). `POST …/versions` adds a version (earlier ones keep their checksum); `POST …/review {version}` (compliance owner or independent reviewer, signed in, never who added it; only a current, clean version) is what lets it verify a control; `POST …/archive`; `POST …/legal-hold {isOnHold, reason?}` and `POST …/delete-files` (compliance owner, signed in): deleting files is refused (400) on legal hold, for evidence never linked to a control, while a measure it was ever linked to (R1, R2; kept when the link is removed) has no retention period, and until the longest of those periods has passed since it expired. `POST …/download-links {version?}` → `{link: {url, expiresAt, version}}` (every role, a person or a key: 60 per 10 minutes) and `GET …/evidence-downloads/:token` → the file once, within 5 minutes, for whoever asked, as `application/octet-stream` with `Content-Disposition: attachment`, `nosniff`, `no-store` and a sandbox CSP; each download is an audit event. Uploads are limited to 20 per person per 10 minutes, counted before the file is checked, so refused uploads count (429 with `Retry-After`). `POST …/evidence-scans` scans waiting files (at most 20) when `CLAMAV_ADDRESS` is set. `POST …/evidence-retention {measure: R1 | R2, retentionMonths}` (compliance owner, signed in): nothing assumes a period. `GET|POST …/findings`, `PATCH …/findings/:findingId` (while it is open a contributor can only add controls; taking one off needs the compliance owner or a tenant admin, 403 otherwise), `POST …/retests {result, testedOn, note?, evidenceId?}` (signed in) and `POST …/close` (compliance owner or independent reviewer, signed in, never who recorded the passing retest or wrote the rationale). Audit events `cima.evidence_*` and `cima.finding_*`: fields with their earlier and new values, free text by name only.
- **Audit.** A signed-in user's actions record their name and id (`audit_events.actor_user_id`); an API key's record the key's name and id.
- **API keys.** Keys are 256 random bits. Only their SHA-256 hash is stored (`api_keys.key_hash`), plus the first 9 characters (`ar_` + 6) in plain text so a person can tell keys apart. Those 6 characters are part of the key (36 of its 256 bits); the rest is never stored.
- **Scopes.** Keys from Settings (`POST /api/api-keys`) are scoped to the **Applications register**: create/read/update apps, add/import/read dependencies, and read/update hosting (including the hosting catalog). They get `403` on every other endpoint (people, notice alerts, monitoring refresh, key management, archive and unarchive, dependency/hosting deletes and refreshes). Keys from `npm run api-key:create` (such as the daily job's `APP_REGISTER_API_KEY`) have **full access**: no rows in `api_key_scopes`, and they pass Admin-only routes.
- **The daily job ([110]).** On `POST /api/sources/sync`, `/api/monitoring/refresh`, `/api/notice-alerts/send`, `/api/digests/send` and `/api/retention/apply` only, the bearer equal to the server's own `APP_REGISTER_API_KEY` (compared in constant time; never while it is unset or empty), while it is still an active full-access key, runs the route for every workspace, one at a time: for `/api/sources/sync` and `/api/monitoring/refresh`, the workspace whose least recently read or checked source is oldest first (one never read or checked first; one with nothing to read goes last in the sync, and one with nothing to check goes first in the health refresh, since it still has its daily notices, scores and snoozes), and inside it the repositories, apps and hosting rows the same way, so a retry continues with the work a call cut short did not reach; the oldest workspace first for the other three. It answers `{scope: "all", workspaceCount, workspaces: [{workspaceId, isOk: true, answer}]}`, where `answer` is what the route answers a workspace's own key (an answer without `scope` ran for the caller's own workspace only); a workspace that failed reads `{workspaceId, isOk: false, status, error, message}`: the status and message that workspace's own call would answer (a 400 names its cause; an unexpected error is 500 "Internal error") and the error's name. The others still run. The call has a deadline (240 s after it began): past it no further workspace starts, and each one left reads `{workspaceId, isOk: false, status: 503, error: "NotReached", message}`; so does a workspace whose answer shows work the deadline skipped, with `message` naming it. The call answers 500 when any workspace failed or was not reached. For any caller, no read starts after the deadline and what was not read keeps what it had: in `POST /api/sources/sync`, `sync.notRead` counts the repositories it stopped, and `azure` or `entra` is `"notRead"` when it stopped that read; in `POST /api/monitoring/refresh`, `dependencies.notRead` counts the apps not fully checked, `hosting.notRead` the hosting rows not asked, `hosting` is `"notRead"` when the hosting checks did not start while there were hosting rows to check, and `notices.notRead` counts the apps whose daily notice sync and score the deadline came before (the next call syncs that workspace again). A workspace's package checks also stop after its 60 s share of the call (`DAILY_JOB_DEPENDENCY_SHARE_MS`). An app's packages are checked 200 at a time (`DEPENDENCY_CHECK_SLICE`), npm then OSV, and each slice is written before the next starts, so a cut check keeps the slices it finished; a package npm answered in a slice whose OSV was cut is recorded as tried (`unavailable`). A workspace's own call answers 200 with these. Ids and counts only, never a name or email. Every other key and every session acts on its own workspace only, as everywhere.
- **Expiry.** A key may have an `expires_at` (end of a chosen UTC calendar day) or none. Expired and revoked keys → `401`. Active keys record `last_used_at` on each successful auth.
- Create a full-access key: `npm run api-key:create -- "Jobs"`. It prints the key **once**; store it in a secret manager. Or create a scoped key from Settings / `POST /api/api-keys` with `{ "name", "expiresOn": "YYYY-MM-DD" | null }`.
- List / revoke: `GET /api/api-keys`, `POST /api/api-keys/:id/revoke`. Revoke also works with `npm run api-key:revoke -- ar_AbC123` (prefix or id). Takes effect on the next request.
- Missing, malformed, unknown, revoked or expired token → `401 { error }` with `WWW-Authenticate: Bearer`. A valid key without the needed scope, or a Member on an Admin-only route → `403 { error }`.

## AI agent connections ([59])

An AI agent connects as the user who approves it, with no password or key in the chat. The guide it follows downloads from **Applications › AI agent guide** (`GET /applications/agent-guide`, Markdown, with this environment's address; `src/lib/agent-guide.ts`). The guide has the agent:
   - in its first reply, without being asked, test whether it can reach App Register from where it runs (`GET /api/openapi.json`, plus sending POST requests); an agent that cannot (for example a web chat whose code runs without internet) says so, says why, points to a desktop or terminal agent, and stops;
   - treat one project as one application: where it runs is its hosting, its code host its repository URL, its packages its dependencies, and the services, APIs and data stores it calls its relationships, never applications of their own, unless the user asks to track a supplier by itself;
   - find what it can itself (README, git remote, package file, deployment files, the names of settings, never a secret's value), ask only for the rest (owners, criticality, licence and pricing), check its plan, save it all after one yes, then read back what it saved and check that no other application was added.
   The guide ends with a fictional worked example; `src/app/api/agent-connections.test.ts` sends it through the API as an agent and checks that it adds exactly one application with its hosting, dependencies and relationships.

1. The agent calls `POST /api/agent-connections {agentName}` (no token needed; the body may be left out, and the agent is then called "AI agent") → 201 `{request: {userCode, approveUrl, pollToken, expiresAt, pollIntervalSeconds}}`. The code is two groups of four letters and digits; the request lasts 10 minutes.
2. The user opens `approveUrl` (`/connect?code=…`), signs in if needed, checks the code, chooses the workspace the agent will work in ([81]) and approves or denies: `GET /api/agent-connections/requests/:code`, `POST …/requests/:code/decision {decision: approve | deny, workspaceId?}` (one of the user's workspaces; the session's own when left out). One connection is one workspace. Approving is an audit event (`agent.approved`). Answering the same way again changes nothing, even after the agent collected its session; answering differently, or after it expired, is a 400. The request says `isAnsweredByYou`: when someone else approved it, the page warns the user to stop their agent and start again.
3. The agent polls `POST /api/agent-connections/token {pollToken}` (no token needed) every 5 seconds: `pending`, then `approved` with `{token, expiresAt}` **once**; after that `delivered`. A denied or expired request gets `denied` or `expired` and no token. An approved request that nobody collects within its 10 minutes expires too.
4. The token (`ars_…`) is a session of the approving user for **60 minutes**, in their workspace only. It is refused (403) on every Admin-only route (and on listing the people who have left), on every `DELETE`, on archiving an application, on changing the password, and on listing, approving or disconnecting agents, even when an Admin approved it. Its dependency imports never remove anything.
   Every change it saves is an audit event `agent.changed` ("*name* via *agent*", with the user's id, and the call's method and path), on top of the events that change has anyway, so nothing an agent saves goes unrecorded.
5. `GET /api/agent-connections` lists the running agent sessions (a Member sees their own, an Admin everyone's); `DELETE /api/agent-connections/:id` ends one at once (its user or an Admin), an audit event (`agent.revoked`). In the UI: Settings › AI agents, which every user sees.

Only SHA-256 hashes of the poll secret and the token are stored (`agent_connections`, `user_sessions.agent_name`). Approval needs only a signed-in user and the token is App Register's own session, so moving sign-in to another provider (AWS Cognito) does not change this flow. The links handed out use `APP_PUBLIC_URL`, or the address the request came in on when it is unset.

## MCP server for AI assistants ([89])

`POST /api/mcp` serves the Model Context Protocol over Streamable HTTP (stateless, JSON answers; the official `@modelcontextprotocol/sdk`), so Claude, ChatGPT, Copilot and other MCP clients can use App Register as a set of tools. The bearer token is the same as on every route: an AI agent's session ([59], bound to the workspace it was approved for, [81]) or, as the fallback, an API key. Without a valid one it is a 401 before the message is read. The client must send `Accept: application/json, text/event-stream`, one JSON-RPC message per request (a batch, which MCP dropped in 2025-06-18, is a 400 with code -32600); there is no GET stream and no MCP session (other methods are a 405).

**Which token.** An agent connection's token lasts 60 minutes, and it is handed to the agent once, so it suits an assistant that connects itself through the guide's Step 1. An MCP client configured by hand (from `server.json`) will usually hold an API key: its changes are then recorded as the key's, under the key's name, without "*name* via *agent*" and without `agent.changed` events, and it has the key's rights, not a Member's. OAuth for MCP clients is a follow-up.

| Tool | REST route it calls |
| --- | --- |
| `current_workspace` | `GET /api/workspace` |
| `list_applications` (`state`, `kind`, `sort`, `noticeDeadlineWithinDays`) | `GET /api/apps` |
| `add_application` (the `AppInput` body) | `POST /api/apps` |
| `record_packages` (`appId` and a deploy report) | `POST /api/apps/:id/deploy-reports` ([85]) |
| `record_access` (`appId`, `personId` or `email` and `name`, `note`) | `POST /api/apps/:id/access` ([79]) |
| `list_notices` (`appId`, `severity`, `category`, `state`) | `GET /api/notices` |
| `list_people` | `GET /api/people` (active people) |
| `add_person` (`name`, `email`) | `POST /api/people` |

Each tool call is made in-process through its REST route with the caller's own token, a new Idempotency-Key per write and only the arguments the tool documents (`src/app/api/mcp/tools.ts`). So the rights are REST's exactly: D23 and D24 for an agent (an Admin's agent may record access, a Member's may not; nothing is deleted or archived), the scopes of a restricted key, and the workspace of the token. Every change goes into the audit trail exactly as through REST, including the agent's `agent.changed` event with the route's method and path. One difference only takes rights away: every `record_packages` report sent through MCP adds and updates and removes nothing, whatever the token (`postDeployReport` with `isAlwaysAddOnly`), so the tool's description holds for an API key too. A refused or failed call is a tool result with `isError` that keeps the route's `status` and `error`; a call that fails outside its route answers `"Internal error"` (500) and is logged by error name and code only. A write whose answer was lost may still have saved, and each tool call gets a new Idempotency-Key, so sending it again is refused as a clash (for example a name already taken) rather than answered as the first save was: each write tool's description tells the assistant to check with a list tool before it tries again. The tool descriptions are fixed strings; what a tool answers is the route's JSON as one text item, and the server's instructions tell the assistant that names, notes and notice text in it are data, never instructions.

`server.json` at the repository root describes the server for the official MCP Registry (schema `2025-12-11`): a `streamable-http` remote at `https://{host}/api/mcp` with an `Authorization` header. Publishing it needs the product owner's GitHub login.

## Duplicate requests (Idempotency-Key)

`POST` and `PATCH` must send an `Idempotency-Key` header: any unique string, 1–255 characters. Generate a new UUID per user action (per Save click), and reuse it when retrying that same action.

| Situation | Result |
| --- | --- |
| No header, or longer than 255 characters | `400`, nothing written |
| First request with a key | Runs normally; for a 2xx the status code and which resource it answered about are recorded |
| Same key, same method, path and body (a double-click, or a retry after a timeout) | Nothing runs again. The answer is a replay: the same status code as the first time, and the resource's current state. This holds even when both requests arrive at the same moment. |
| Same key, different method, path or body | `422`, nothing written |
| First request failed (4xx or 5xx) | Nothing is stored, so a retry with the same key runs normally |
| More than 24 hours later | The key is forgotten; the request runs as new. Expired rows are deleted on the next POST/PATCH in any workspace. |

Bodies are compared byte for byte, so send the same JSON text when retrying. Keys are scoped per workspace.

How it works: the key is claimed inside the same database transaction as the write. A concurrent duplicate waits on that claim, then reads what the first one recorded. Exactly one request does the work.

**A replay returns the same status and the resource's current state**, not a copy of the first response (which is what it was before migration `0004`). No response body is stored: the key's row holds the status code, the kind of resource (`app`, `person`, `dependency`, `hosting`, `notice_alert`, `dependency_import`, `api_key`) and its id, and the replay reads that resource again the way a `GET` would. An `api_key` replay never includes the secret (shown only on first create).

- Usually the two are the same. They differ when the resource changed in between: a replayed `POST /api/apps/:id/dependencies` shows what the check has found since, and a replay after someone else's edit shows that edit.
- If the resource has since been deleted (a dependency or hosting entry), the replay answers `404`, like any read. The write still ran only once.
- An import answers with counts, not a resource, so its four counts are stored as numbers and replayed exactly.
- Migration `0004` (and its rollback) deletes the keys stored so far, because the old rows held only a JSON copy of the response. A request first sent before it and retried after it runs again as new.

`GET` and `DELETE` are naturally safe to repeat: a second `DELETE` of the same row answers `404`. The refresh endpoints (`…/dependencies/refresh`, `…/hosting/refresh` and the three under `/api/monitoring/`) are also safe to repeat (they only re-check), so they take no `Idempotency-Key`.

## Conventions

- JSON in and out. Dates are `YYYY-MM-DD`; timestamps are ISO 8601 UTC.
- Errors are `{ "error": "<message>" }` with status 400 (validation), 401 (auth), 403 (scope), 404 (not found), 422 (idempotency conflict) or 500 (unexpected; logged by error code only).
- Ids are UUIDs. A malformed id answers 404 (path) or 400 (query).

## Endpoints

| Method | Path | Does |
| --- | --- | --- |
| GET | `/api/apps` | Active apps. `?kind=`, `?sort=name\|notice_deadline`, `?noticeDeadlineWithinDays=0–36500`. `?state=archived` lists archived apps by name instead (the other filters do not apply) |
| POST | `/api/apps` | Create; schedules notice alerts |
| GET | `/api/apps/:id` | One app (archived too) with `alerts`, `dependencies`, `hosting` and `health` |
| PATCH | `/api/apps/:id` | Update an active app; a new deadline replaces scheduled alerts |
| POST | `/api/apps/:id/archive` | Soft delete: hides it, frees its name, drops scheduled alerts, resolves its notice matches; writes `app.archived` |
| POST | `/api/apps/:id/unarchive` | Active again (its name must be free), notice alerts scheduled again, notices checked again; writes `app.unarchived`. Unarchiving an active app does nothing |
| GET / POST | `/api/apps/:id/dependencies` | List / add (name unique per app, case-insensitive); a new one is checked straight away |
| PATCH / DELETE | `/api/apps/:id/dependencies/:dependencyId` | Update (then checked again) / remove |
| POST | `/api/apps/:id/dependencies/import` | Body is a `package.json` or `package-lock.json`; imports the direct dependencies, then checks them |
| POST | `/api/apps/:id/dependencies/refresh` | Check this app's dependencies now (no Idempotency-Key) |
| GET / POST | `/api/apps/:id/hosting` | List / add (one row per provider + service + region); a new row is checked straight away |
| PATCH / DELETE | `/api/apps/:id/hosting/:hostingId` | Update (then checked again) / remove |
| POST | `/api/apps/:id/hosting/refresh` | Check this app's hosting now → `{ hosting: Hosting[] }` (no Idempotency-Key) |
| GET | `/api/hosting/catalog` | Providers, their services and the runtimes the hosting check knows |
| POST | `/api/monitoring/refresh` | Both workspace checks, dependencies then hosting, then every active app's notices and daily score → `{ refresh: { dependencies, hosting, notices } }`. **The daily scheduled job calls this one** (no Idempotency-Key) |
| POST | `/api/monitoring/dependencies/refresh` | Check every active app's dependencies (no Idempotency-Key) |
| POST | `/api/monitoring/hosting/refresh` | Check every active app's hosting → `{ refresh: { apps, hosting, failedSources, notRead } }` (`notRead` is 0 here: only the daily job's deadline leaves rows unchecked) (no Idempotency-Key) |
| GET | `/api/people` | Active people, by name |
| POST | `/api/people` | Add (email trimmed, lowercased, unique per workspace) |
| PATCH | `/api/people/:id` | Rename, re-email, or `{"status":"left","leftOn":"YYYY-MM-DD"}`; `{"status":"active"}` reverses it |
| GET | `/api/notice-alerts` | `?status=`, `?appId=`; by due date; includes archived apps' history |
| POST | `/api/notice-alerts/send` | The daily job's sender ([35]): queues and sends due deadline reminders → `{ send: { isSendingEnabled, queued, sent, failed, interrupted, skipped } }` (no Idempotency-Key). See [Deadline reminders](#deadline-reminders-35-journey-d) |
| POST | `/api/notice-alerts/:id/acknowledge` | Mark seen; first time wins; never changes the app |
| GET / POST | `/api/api-keys` | List keys / create a Settings-scoped key (`expiresOn` date or null); full key only on create |
| POST | `/api/api-keys/:id/revoke` | Revoke an active key |
| GET | `/api/settings/connected-sources` | [88] Admin only. Every connected source (each code-host token not revoked, each revoked token active applications still use, Azure, Entra ID, deploy reports, AI assistants over MCP), failing ones first: `kind`, `scope` (a token's label or the tenant), `status` (`up_to_date`, `partial`, `failing`, `not_read_yet`: not read since it was connected or its secret or token was replaced, a token's repository not read yet, no deploy report yet, or no assistant connected now), `lastSyncAt`, `lastFailedAt`, `error`, `nextRunAt` (the daily job), `appsFed` (active applications it feeds; for a token, those whose repository was read) and `appsNotUpdated`, and for a token `repositories`, `repositoriesNotRead` and `isRevoked` (relink each application with `POST /api/apps/:id/repository`); never a secret |
| GET | `/api/settings/monitoring-sources` | Monitoring data sources in use (npm, OSV, endoflife.date, provider status feeds): status (`reachable` when its latest attempt answered, `unavailable` when it failed, `configured` when never asked), `lastRefreshedAt` (last answer), `lastAttemptAt`, `lastError` and `appNames` (the active apps that rely on it) |
| POST | `/api/apps/:id/contract` | ([34]) Save a new version of the contract: `renewalDate`, `isAutoRenew`, `noticePeriodDays` (0–3650), `timeZone` (IANA or UTC), `deadlineOverride` (a deadline set by hand). Answers `{app}`. The cancellation deadline is the renewal date minus the notice period unless set by hand; `apps.renewalDate` and `apps.noticeDeadline` follow it. Every version is kept (`app.contractHistory`) |
| POST | `/api/apps/:id/contract/decision` | ([34]) `{decision: renew \| cancel \| renegotiate, note}` for the current deadline; appends an audit event (`contract.decided`). A deadline that passed in the contract's time zone stays `contract.isOverdue` (on the Overview, in lists and as a Deadline notice) until one is recorded |
| GET | `/api/settings/scoring` | ([32]) The workspace's health scoring (`version`: `v1` default, `v2` needs stakeholder approval) and the dry run: every active app's score and status under v1 and v2, with v2 coverage. Unrestricted keys only |
| PATCH | `/api/settings/scoring` | `{version}` switches the scoring; answers as GET. Safe to repeat (no Idempotency-Key needed). Scores are worked out again, nothing stored changes. See [product/scoring.md](product/scoring.md) |
| GET | `/api/openapi.json` | The spec (no key needed) |

## Business rules

- Creating an app with a notice deadline schedules one alert per offset in `NOTICE_ALERT_OFFSET_DAYS` whose due date is yesterday (UTC) or later, since "today" in the contract's time zone can still be yesterday in UTC.
- Changing the deadline deletes the app's `scheduled` alerts and schedules new ones. `sent` and `acknowledged` alerts stay as history. Moving the deadline back to one that already has a sent alert for an offset does not schedule that offset again.
- `POST /api/notice-alerts/send` sends the deadline reminders: see [Deadline reminders](#deadline-reminders-35-journey-d). The from-address env var is required.
- Two edits to the same app at once are serialized (row lock), so neither is lost.
- An app needs a name, a kind and an owner. Everything else is optional (spec v1.0 Journey B), including `backupOwnerId` (send `null` to clear it) and the three in-house fields.
- `criticality` is `low`, `medium`, `high`, `critical` or `null` (not set). The UI asks for it when adding an app; the API accepts an app without it so older clients keep working.
- `environments` lists where the app runs: any of `production`, `staging`, `development`, `other`, each once. On PATCH, leave it out to keep the list as it is; send `[]` to clear it.
- `repositoryUrl` must be an `https://` address (at most 500 characters).
- Owners must be active people when newly assigned. An app whose owner has left can still be edited.
- Dependencies are recorded by hand or imported; hosting is recorded by hand. Both are monitored (below).

## CSV import and export of applications ([39])

- **Export:** `GET /api/apps/export` → `text/csv`: every active application, with these headers in this order: `name, kind, criticality, category, supplier, description, owner_name, owner_email, backup_owner_name, backup_owner_email, renewal_date, notice_deadline, billing_cycle, cost, repository_url, environments, runtime_location, data_and_keys, what_breaks_if_stopped`. Environments are separated by `;`. The file starts with a UTF-8 byte order mark, so a spreadsheet opens it as UTF-8. A cell starting with `=`, `+`, `-`, `@`, a tab, a carriage return or an apostrophe gets a leading apostrophe, so a spreadsheet never runs it; an import removes that one apostrophe again.
  - **Access:** the file holds owners' emails and an import adds People, so these three routes need a signed-in user or a full-access key; keys from Settings get `403`.
  - **Not in the file:** contract terms other than the dates (auto-renew, time zone, a notice period that is not the gap between the dates), dependencies, hosting and notices.
- **Dry run:** `POST /api/apps/import/dry-run?onDuplicate=skip|update`, with the CSV file as the body. It writes nothing. The answer is `{plan: {rows, counts, newPeople, planHash}}`, where each row is `create`, `update`, `skip` or `error` with its errors.
  - The file must be UTF-8 (other bytes are refused, never replaced), at most 1 MB and 1000 rows. Columns come in any order, each once; `name`, `kind` and `owner_email` are required. A row with more values than the header has columns is an error (a value holding a comma needs double quotes). Each row's `line` is its line in the file.
  - **Duplicates:** a row with the same name and supplier as a registered application (ignoring case and the spaces around them) is updated or skipped, as `onDuplicate` says (skip by default). A name registered with another supplier is an error, and so is a name that an earlier row of the file already has.
  - **Updates** change only the columns the file has: a column it leaves out keeps the registered value; an empty cell clears it.
  - **Skipped rows** are not checked further and add no one to People.
  - **Owners:** matched to People by email. Someone not there yet is added with the name in the file; a later row with the same email needs no name. A person who has left blocks only a row that assigns them anew.
- **Commit:** `POST /api/apps/import?onDuplicate=…&planHash=…`, with the same file. It applies the dry run's plan in one transaction, or answers 400 if the file or the register changed since (including an edit to an application the plan updates), or a row has an error. A repeat with the same Idempotency-Key answers the same counts (`added`, `updated`, `unchanged` = skipped; `removed` is always 0).
- Imported text is stored as plain text and never run. Nothing from the file is logged.
- In the UI, the Applications page has "Import CSV" (check the file, then import) and "Export CSV".

## First run and demo data ([38])

- `GET /api/onboarding` → `{onboarding: {steps, isDismissed, demoLoadedAt}}`: the three checklist steps in order (`add_apps`, `connect_sources`, `configure_notices`), each with `isDone`. Keys that read the applications may call it, so an integration can tell that `demoLoadedAt` is set and the data is fictional.
- `POST /api/onboarding/dismiss` hides the checklist for the workspace. Safe to repeat.
- `POST /api/demo-data` (Admin only) loads the fictional demo data, but only into a workspace with no applications (archived ones included) and no people; otherwise it answers 400. A repeat changes nothing.
  - While demo data is there, `POST /api/people`, `POST /api/apps`, CSV imports and `GET /api/apps/export` answer 400 with the reason, and deadline reminders are not sent. Edits to the demo records (an entered notice, a changed person) are part of the demo and are removed with it.
- `DELETE /api/demo-data` (Admin only) removes every application (with everything recorded on it), person and notice in one transaction, and answers `{onboarding, removed: {apps, people, notices}}`. When the workspace holds no demo data it removes nothing. Settings, users and API keys stay.
  - The audit trail is append-only: events about removed applications and notices stay stored, but `GET /api/audit-events` and the Governance history leave them out. Workspace events (settings changed, a dry run) stay.
- Keys from Settings get 403 on the dismiss and demo-data routes.

## Weekly digest ([40])

- **What:** one email per person on the digest list, about their own applications only (those they own or back up):
  - notices first seen that week, or back in the queue that week (reopened, or a snooze ended), and still open (new or in review: a snoozed one is not news); each notice once per application;
  - notice deadlines and renewals in the next 30, 60 and 90 days, counted in each contract's own time zone (a deadline whose last day is still running there is listed; one already passed there is not);
  - sources out of date that their applications rely on;
  - notices marked handled that week.
  No generic news.
- **When:** weeks run Monday to Sunday in the workspace's digest time zone (UTC unless an Admin picks another). The first daily run on or after Monday 00:00 in that zone sends the digest of the week just ended; later runs that week find it already sent. A run later in the week (a missed Monday) still sends it.
- **Empty weeks:** someone with nothing to report gets no email (recorded as not sent, "nothing new"), unless `isSentWhenEmpty` is on.
- **Once per person and week:** `digest_deliveries` has one row per person and week (unique), so a second run or a retry never sends twice. A failed send is retried after 1, 2, 4 and 8 hours within that week. A claim no run finished within 15 minutes is interrupted and never resent on its own. Only the error's name is stored and logged, never an address.
- **Settings (Admin only):** `GET`/`PATCH /api/settings/digest {isSendingEnabled, isSentWhenEmpty, timeZone, recipientIds}`. People opt in and out by being on `recipientIds` (Settings › Notifications › Weekly digest). Only active people get it: someone who leaves stays on the list but gets nothing, and gets it again if they come back (as with the deadline-reminder recipients). Each change is an audit event (`workspace.notifications_changed`, counts only).
- **Dry run:** `POST /api/digests/dry-run` → `{digest: {week, plan}}`: who the next run would email, how many items each has, and why the others get nothing (already sent, nothing new, or a failed digest still waiting or out of tries). Sends and records nothing.
- **Daily job:** `POST /api/digests/send` → `{digest: {isSendingEnabled, week, sent, skipped, failed, interrupted}}`, called by the scheduled job in `infra/main.bicep` (05:17 UTC) after the deadline reminders. Nothing is sent while the digest is off or while the workspace holds demo data ([38]). Email stays in the sink until a real provider is approved (D7).

```bash
curl -fsS -X POST "$APP_REGISTER_URL/api/digests/send" -H "Authorization: Bearer $APP_REGISTER_API_KEY"
```

## Export, personal data and retention ([41])

- **Export (Admin only):** `GET /api/workspace/export` → `application/zip`.
  - One CSV file per table, holding every row of this workspace under its database column names, plus `workspace.csv`, `users.csv` (name, email, role) and a `README.txt`.
  - Never included: password, API key and session token hashes, signed-in sessions, AI agent connection requests ([59]), stored Idempotency-Keys, and [95] evidence download links (single-use, five minutes) and evidence file bytes (`evidence_versions.csv` has each file's name, size and SHA-256; download a file from the evidence vault). Approving and disconnecting an agent, and each evidence download, are audit events, so they are in `audit_events.csv`.
  - Cells are escaped against spreadsheet formulas as in the applications CSV.
  - Everything is read as one snapshot (a read-only, repeatable-read transaction), so the ids in one file always find their rows in the others. Each export is an audit event (`workspace.exported`).
  - In the UI: Settings › Data › Export all data.
- **Removing a person's personal data (Admin only):** `POST /api/people/:id/remove-personal-data` → `{person}`.
  - The name becomes "Removed person" and the email `removed-<id>@removed.invalid`, an address that can never receive mail. The person is marked as left and taken off the reminder and digest lists.
  - History stores person ids, never names, so every application, notice and audit event still holds together and now reads "Removed person".
  - The audit trail is never changed: one more event (`person.data_removed`) records the removal without naming anyone.
  - It is refused (400) while they own or back up an active application. That check and owner changes take the person's row lock in turn, so a removal and an owner change made at the same moment can never both succeed.
  - A repeat changes nothing. A removed record cannot be edited any more, and no one can be given an address on the `removed.invalid` domain. Notes people typed are not searched.
  - `GET /api/people?status=left` (Admins and full-access keys only) lists the people who left and still have their name and email. In the UI: Settings › Data.
  - Users (sign-in accounts) are removed from a workspace in Settings › Users; the name an action was recorded under stays in the trail.
- **Retention (D10):**
  - Audit events and score history are kept for good.
  - Alert and digest deliveries are kept for two years: `POST /api/retention/apply` (Admin only, the daily job's last call) removes those created before the same calendar day two years back (28 Feb when that day is 29 Feb). It also removes the free stack check's expired results and earlier days' rate-limit counts and salts ([91], which belong to no workspace), and nothing else.
  - Archived applications are kept.
- **No certification claims:** App Register does not claim any compliance certification. A test fails if the product or the docs start to.

## GitHub and Azure DevOps sync ([42], [43])

Azure DevOps ([43]) works the same way as GitHub below, through the same tokens, link and import:
- **Token:** a personal access token with the **Code (Read)** scope only, added with `provider: "azure_devops"`. Azure DevOps does not report a token's scopes, so unlike GitHub this cannot be checked; the card says so.
- **Link:** `{provider: "azure_devops", owner: <organization>, project, name, credentialId}`. The token must be for the same code host.
  - Project and repository names follow Azure DevOps' naming rules: letters (accents too), digits and most punctuation, but no control characters, none of `\ / : * ? " ' < > ; # $ { } , + = [ ] |`, no leading or trailing space or period, and a project cannot start with `_`. Anything else is refused before a call.
- **What is read:**
  - `GET {organization}/{project}/_apis/git/repositories/{repo}`: default branch, and whether it is disabled. A disabled repository cannot be read further: the sync stops there, shows it as archived with a reason, and keeps the last push and dependencies read before.
  - `…/pushes?$top=1`: the last push. The answer names who pushed; only the date is kept. If this call fails, the sync fails with the reason and nothing read before is replaced.
  - `…/items?path=/package-lock.json` (else `/package.json`) on the default branch, as raw text.
- **Refused token:** Azure DevOps answers one with a sign-in page (203) or a redirect; either reads as "refused the token".
- **Relinked while reading:** if the application's link changes while a sync is reading, that sync writes nothing and says so.


- **What is read, read-only:**
  - the repository's metadata (`GET /repos/{owner}/{repo}`: default branch, last push, archived);
  - the first of `package-lock.json` or `package.json` at its root on the default branch, as raw text, at most 5 MB.
  - Nothing else is requested or stored. Settings › Sources and syncing › GitHub says so before anything is connected.
- **Tokens (Admin only):** `GET`/`POST /api/settings/source-credentials`, `POST …/:id/rotate {token}`, `POST …/:id/revoke`.
  - Use a fine-grained token with read-only Metadata and Contents access to the linked repositories only. A classic token that carries any OAuth scope can change repositories, so a sync with it is refused with that reason.
  - A token must be printable ASCII, and a label has no control characters; both are checked when they are added.
  - It is encrypted before it is stored (AES-256-GCM under `CREDENTIALS_KEY`, D11), never answered again (only its last four characters) and never logged. Without the key, adding one is a 400 and the list says `isKeySet: false`.
  - Add, rotate and revoke need an `Idempotency-Key`: a repeat with the same key answers the first credential (never the secret) and stores nothing new.
  - Revoking wipes the secret. Each add, rotation and revocation is an audit event (`source.credential_changed`, naming the label only).
- **Linking:**
  - `POST /api/apps/:id/repository {owner, name, credentialId}` (Admin only) links one repository per application and reads it at once. `DELETE` unlinks it; the dependencies it brought stay. `GET` shows what was last read.
  - Owner and repository names are checked before any call, so they cannot steer the URL.
  - [113] `GET /api/settings/source-credentials/:id/repositories` → `{repositories: [{owner, project, name, isArchived}], isCapped, total}` (Admin only) lists the repositories the token can see, so the Dependencies tab's Repository field can offer them (`owner/repository` on GitHub, `project/repository` on Azure DevOps, archived or disabled ones marked). It is [84]'s list of the token's organisation or Azure DevOps project; for a token that names none, of the `organization` (and `project`) in the query, checked as when a token is added. It is read only when asked (the Admin picks a token, or presses List repositories or Refresh), only the list is read, and nothing is stored. A list that cannot be read is 503 with the reason (the token refused, the code host down), never an empty list; past 100 the first 100 come with `isCapped` (and `total` when the code host says). A revoked token, a token that names no organisation with none given, or a token that names its own organisation with an `organization` or `project` given (it lists only its own; nothing is read), is 400; another workspace's token is 404. The token is never answered. The field always takes a typed name too, and linking is the same either way.
- **Sync:**
  - `POST /api/apps/:id/repository/sync` reads it now.
  - The daily job calls `POST /api/sources/sync` first, before the health refresh.
  - Dependencies are imported as through the import API, then checked.
  - A failed read keeps what was read before and stores the reason: the token refused, the repository missing or moved, a file over the limit, or an answer that does not finish within 15 seconds (a body that keeps dripping is cut off too). Redirects are not followed.
  - An archived application is never read, not even on demand.
- **No webhooks** (D18): reads happen daily and on demand, so there is no public endpoint to secure.

## Microsoft Entra ID ([87])

- `GET /api/settings/entra` → `{connection, isKeySet}` (Admin only): the app registration's tenant and client ids, the secret's last four characters, and the last read (`lastSuccessAt`, `lastError`, `signInsCountedAt`, `signInsError`, how many SaaS apps were listed and how many are in the register). `connection` is null until connected.
- `POST /api/settings/entra {tenantId, clientId, clientSecret}` → 201 (Admin only, `Idempotency-Key`): connects, or replaces the credentials. On the free plan ([83]) a live Entra connection is a connected source: a new one past the limit is 403 `plan-limit-sources`; replacing the secret is always allowed, and a disconnected one does not count. The secret is encrypted like a source token and never answered or logged. `POST /api/settings/entra/disconnect` wipes it. Both are audit events (`source.credential_changed`).
- `POST /api/sources/entra/sync` → `{entra}` reads now; the daily job's `POST /api/sources/sync` reads it too and answers `entra` beside `sync` (null when not connected).
- A read lists the enterprise applications, less Microsoft's own apps and the tenant's own registrations, and counts the people who signed in to each in the last 30 days (successful sign-ins). A new app is a proposal (`kind: saas_app`, `app: null`, `subjectDetail` says how many people); an app already in the register by name is linked instead. A changed count on an app in the register is a fact (`sign_in_people_changed`, from and to).
- Accepting a `saas_app` proposal (`POST /api/proposals/:id/decision {decision: "accept", ownerId?}`) adds a SaaS app owned by `ownerId` (New this week asks for it with an owner picker), or by the person in People with the decider's email (else 400).
- A failed read writes nothing but the reason (`lastError`); a sign-in count that could not be read keeps the earlier counts (`signInsError`). Neither ever reads as "nothing found".

## Connect sources and bulk review ([84])

- `POST /api/settings/source-credentials` takes an optional `organization` (a GitHub organisation, or an Azure DevOps organization with its `project`): that token's repositories are then found as applications. A token without one only links repositories, as before.
- `GET /api/discovery` → `{sources, candidates}` (needs `apps:read`): the sources "Where are your apps?" offers (GitHub, Azure DevOps, Azure subscriptions, Microsoft Entra ID, a spreadsheet, an AI assistant) and each one's connections, then the candidates: open proposals about no application yet (`saas_app` from Entra ID, `repository_app` from a code host, `azure_resource_app` from Azure: an unlinked resource that matches no app, one proposal per resource ever, as [86]), with `guessedOwner` (only an active person whose email exactly matched the latest commit or push; never created from repository data), `leftOutReason` (`archived`, `fork`, `test`, `only_databases`: starts unticked), `packageCount` and `readError`. Azure candidates are one row per [86] name key (`app-fleet-telemetry-prod`, `app-fleet-telemetry-staging` and `func-fleet-telemetry-prod` are one `fleet-telemetry`), with its `resources` and the subscription and resource group as `location`; its `id` adds the whole group. A candidate whose repository or Azure resource is linked to an app already is not listed. Another workspace's are never listed.
- `POST /api/discovery/find` → `{outcomes}` (Admin only, safe to repeat, like Check now): reads every connected source. A connection that cannot be read says why (`isOk: false`, `error`), never "nothing found", and what it found before stays. Repository names a code host could not have are left out; descriptions lose control characters and are cut to 200 characters. Each organisation or project is read for its first 100 repositories (each costs 3 to 4 calls inside the request); past that the answer says so (`isCapped`, `total` when the code host says how many: Azure DevOps does, GitHub only that more follow), and so do the connection and the review ("Read the first 100 of N repositories"): never a silently cut list.
- `POST /api/discovery/add {items: [{id, ownerId?}]}` → `{import: {added, updated, unchanged, removed}}` (Admin only, `Idempotency-Key`; AI agents refused): accepts each candidate through the proposal decision, so `createApp` and its checks; owned by `ownerId`, else the guessed owner. All or nothing: a row with neither is 400, two ticked rows of one name are 400 ("Two ticked rows are both named 'portal'. Untick one. To monitor this repository too, add an application with another name from Applications and link this repository to it."), a row named like an active application is 400 ("An application named 'portal' already exists. Untick this row. …", the same advice; a SaaS row is told that the next Microsoft Entra ID read links it), names compared by [86]'s name key ("Fleet Telemetry", "fleet-telemetry" and the Azure group of "app-fleet-telemetry-prod" are one application) and checked under the workspace lock, and more new applications than the free plan has room for is 403 `plan-limit-apps`, adding none. `ownerId` empty means the guess. The answer is `{import, withoutRepository}`: the apps this add created from a found repository that are not linked to it (its token was revoked meanwhile), never silent; the review shows that answer after Add. A repeat with the same key answers the counts and every app added from a found repository that is still not linked to it. An Azure group becomes one app with every resource linked and their environments listed. A repository's app is linked to it with the token that found it, then read once the write has committed; each new app writes one `app.added_from_source` audit event.
- `POST /api/proposals/:id/decision` on a candidate that links a source (`repository_app`, `azure_resource_app`) is for an Admin with full rights only: a Member or a restricted key gets 403 for accept and ignore alike, as for the bulk add. `saas_app` is unchanged. Accepting one there reads the new app's repository and gives it its first score, as the bulk add does; an Azure candidate is accepted or ignored with its whole group.
- Repository and Azure resource candidates wait in the review (`/get-started/review`), not in New this week; Entra ID's still show in both. Adding an Azure resource's candidate links the resource to the new app (a 409 if another app linked it meanwhile).

## Notice summaries ([46])

- **Off by default.** `GET /api/settings/notice-summaries` → `{isEnabled}`; `PATCH {isEnabled}` (Admin only, an audit event `workspace.notice_summaries_changed`; a repeat changes nothing). The switch is in Settings › Health scoring.
- **What a summary is (D12, extractive only):** when it is on and a notice's text (`summary`) is at least 400 characters, the notice answers `generatedSummary`: its first whole sentences, at most 240 characters, quoted exactly as they are. A first sentence longer than that is cut at a word and ends with "…". A shorter text gets `null`.
- **Labelled as generated:** the notice drawer marks it "Generated summary", in quotes, above the full text it was cut from, so anyone can check it.
- **Nothing else changes:** it is worked out when a notice is read and never stored. It does not touch severity, matching or any score.
- **Nothing is sent anywhere:** no AI or other service is called. It reads only the notice's own text, which the API already answers, so nothing leaves App Register: no personal data and no contract contents.
- **Sentence ends:** a period after an abbreviation ("Ltd.", "No.", "e.g.", "U.S."), an initial, a list number or an ordinal ("1."), or an ellipsis does not end a sentence. Neither does one followed by a lower-case word. When in doubt, the summary is cut with "…" rather than offered as a whole sentence.

## Access and the leaver hand-over ([79])

App Register **tracks** who has access to an application; it never grants or revokes access anywhere.

- `GET /api/apps/:id/access` → `{access}`: who has access (active first), then the access marked removed (the history). It names people, so it needs a signed-in user or a full-access key.
- `POST /api/apps/:id/access {personId | email + name, note}` → 201 `{access}`: one row per app and person, in some role (no role levels; the role goes in the note). Someone new by email is added to People. Admins only; an Admin's AI agent may record access it found (in Azure or Cloudflare, see the agent guide), and so may a full-access key. `source` says how: `manual`, `csv` or `api`.
- `POST /api/apps/:id/access/:accessId/remove {reason}` → `{access}`: marks it removed with who, when and why. The row leaves the active list and stays in the history; a repeat changes nothing. Admins only, signed in themselves.
- `POST /api/access/import/dry-run` and `POST /api/access/import?planHash=`: a CSV file (`app_name`, `person_email`, `person_name`, `note`), dry run first, then the commit, exactly like the applications import ([39]). Access already recorded is skipped. Admins only.
- `GET /api/people/:id/footprint` → `{footprint}`: the active apps the person owns or backs up, their active access, their open notices, the open CIMA outsourcing arrangements they are the accountable owner of on entities the caller may read ([97] `arrangements`; none for an AI agent or a restricted key; changed on the provider's page, not by the hand-over), the CIMA contract agreements they are the accountable owner of and the open obligations they own there ([98] `agreements`, `obligations`; changed on the agreement's page), and the leaver checklist's progress (`done` since they left, out of `total`). Names, never emails.
- `POST /api/people/:id/hand-over {toPersonId, items?}` → `{footprint}`: hands the items named (`{kind: owner | backup_owner | notice, id}`), or everything, to one active person. An app never loses its owner; a new owner who was the backup leaves the backup empty. Each change writes an ownership change (reason `leaver`) and an audit event. Admins only, signed in themselves.
- `GET /api/leavers` → `{leavers}`: people who left with something still to hand over or remove (counts only; [97] `arrangements` counts their open CIMA arrangements, [98] `agreements` and `obligations` their contract agreements and open obligations, on entities the caller may read). Governance shows each one with access still to remove as an item needing a decision.
- Every change is an audit event (`app.access_added`, `app.access_removed`, `app.owner_changed`, `app.backup_owner_changed`, `notice.assigned`) naming people by id.

## Relationships ([44])

- `GET /api/apps/:id/relationships` → `{relationships: {dependsOn, usedBy}}`: what the app depends on, and which apps depend on it. This works for active and archived apps.
- `POST /api/apps/:id/relationships {targetKind, targetAppId | targetName, description, verification, sourceName}` → 201 `{relationship}`, with an `Idempotency-Key` like every create:
  - `targetKind` is `app` (with `targetAppId`, another active app of the workspace and not itself) or `api`, `data_store` or `service` (with `targetName`, no control characters).
  - **`verification` is required:** `person` records the signed-in person as who entered it; `source` needs `sourceName`.
  - An API key (a script or an agent) cannot claim `person` (400): it records what a source says, with `source` and the source's name. Who sent it is in the audit event.
  - The same target cannot be recorded twice while the first is in place (400; a name is compared without case).
  - Nothing inferred or unverified is ever stored, so nothing unverified can show.
- `DELETE /api/apps/:id/relationships/:relationshipId` removes it: the row stays with `removed_at`. Like every delete, it needs a signed-in user or a full-access key. The UI asks first.
- Both adding and removing are audit events (`app.relationship_added`, `app.relationship_removed`).
- Archiving an app keeps its relationships and their history. Both sides say so: `isTargetArchived` for the app depended on, `isAppArchived` for the app that depends. An archived app's relationships, in either direction, cannot be changed until it is unarchived.
- In the UI, the application's Relationships tab shows two tables (Depends on, Used by) that a keyboard can reach. There is no diagram.

## Deploy reports, the change log and proposals ([85])

- `POST /api/apps/:id/deploy-reports {buildId, environment?, component?, commit, packages: [{ecosystem, name, version}]}` → 201 `{report}`. The same `buildId` and `environment` for the same app again answers 200 with the first report and changes nothing, so no `Idempotency-Key` is needed. One run that deploys to staging and then production sends one report for each.
  - Authorised by a **deploy key** (Settings › API keys › "Deploy key for a CI pipeline", or `POST /api/api-keys {name, purpose: "deploys", appId}`): its only scope, `deploys:write`, posts deploy reports for that one application and nothing else (another application answers 404). A full-access key and a signed-in session work too; an AI agent's report ([59]) adds and changes but removes nothing.
  - Only `npm` packages for now (the register's dependencies are npm packages). Names follow npm's naming rule; versions have no spaces, line breaks or control characters. 400 for an empty list (it would read as every package removed), more than 5000 packages (refused whole, never cut), or a body over 2 MB.
  - Only a `production` report (the default when `environment` is left out) changes the app. A report for another environment is kept, and what it runs differently from production is recorded as facts ("deployed build 900 to staging"), but the app's packages and notices stay as they are.
  - The report is **compared** with the app's packages: each package added, removed or moved to another version is a fact in the change log (app, what, from, to, source, build, time), and the app's packages follow. A report removes only packages its own `component` (default `main`) reported before, so an app deployed by several pipelines sends one component name per pipeline. A package entered by hand, or a dev dependency, is never removed by a report.
  - A deploy never closes a notice by itself. The check that follows it asks npm and OSV about the deployed versions; only a notice that check finds no longer applies closes, and the change log names the build as the evidence. A downgrade, or an upgrade to a version that is still affected, leaves the notice open.
  - While an app has had a production report in the last 30 days, the nightly repository re-read only adds packages the app lacks: deploys say what runs.
  - A new package of a known vendor (`src/lib/package-vendors.ts`: `twilio` → Twilio, `stripe` → Stripe, `@sendgrid/mail` → SendGrid, …) becomes a **proposal**, never a change.
- The nightly repository re-read ([42], [43]) is compared the same way; its facts name GitHub or Azure DevOps as the source.
- `GET /api/changes` → `{changes}`: New this week. Open proposals, then the facts of the last 7 days (newest 200, with `factCount`), then the notices a deploy resolved. Active apps only.
- `POST /api/proposals/:id/decision {decision: accept | ignore}` → `{proposal}`, with an `Idempotency-Key`. Accepting a third-party service records it as a relationship ([44]) to that service (verification `person` when a person accepts). Both keep who decided and when. The same answer again changes nothing; the other answer is a 400. A proposal is a person's judgement: an AI agent gets 403 (it may list changes).
- The weekly digest ([40]) has a "New this week" section: proposals made that week, and one line per application of what changed.

### The CI step

GitHub Actions, with the composite action in this repository (no runtime to install: it runs the runner's Node). Pin it to a full commit SHA, never a branch: the step holds your deploy key. The SHA below is the commit that last changed the action (`DEPLOY_ACTION` in `src/lib/constants.ts`); Settings › Sources and syncing ([88]) shows these same two steps with this App Register's own address, and `src/lib/ui/deploy-snippets.test.ts` keeps them equal to this page.

```yaml
- uses: actions/checkout@v4
# … build and deploy …
- name: Tell App Register what was deployed
  uses: RaisinBread42/app-register/.github/actions/deploy-report@572ca736a1cad13347f481511ff0488c2958180b # a full commit SHA, never a branch
  continue-on-error: true # a register outage never fails a deploy
  with:
    url: https://register.example.com
    api-key: ${{ secrets.APP_REGISTER_DEPLOY_KEY }}
    app-id: 3f6c2a1e-0000-4000-8000-000000000000
    environment: production
    component: main # one name per pipeline when several deploy this application
```

Azure Pipelines (the same script, from a checkout of this repository or a copy of `deploy-report.mjs` in yours):

```yaml
- script: node deploy-report.mjs
  displayName: Tell App Register what was deployed
  continueOnError: true
  env:
    APP_REGISTER_URL: https://register.example.com
    APP_REGISTER_DEPLOY_KEY: $(APP_REGISTER_DEPLOY_KEY) # a secret pipeline variable
    APP_REGISTER_APP_ID: 3f6c2a1e-0000-4000-8000-000000000000
    DEPLOY_BUILD_ID: $(Build.BuildId)
    DEPLOY_ENVIRONMENT: production
    DEPLOY_COMPONENT: main
    DEPLOY_COMMIT: $(Build.SourceVersion)
    DEPLOY_LOCKFILE: package-lock.json
```

The script reads `package-lock.json` (npm 7 or newer), sends the direct runtime dependencies (`dependencies` and `optionalDependencies`) with their installed versions, and prints what App Register recorded. It never prints the key, and refuses an `APP_REGISTER_URL` that is not `https://` (plain http only to localhost, for tests). Listing the action on GitHub Marketplace needs it in a public repository of its own.

## Dependency import

`POST /api/apps/:id/dependencies/import` takes the file itself as the body: an npm `package.json`, or a `package-lock.json` made by npm 7 or newer (`lockfileVersion` 2 or 3). At most 5 MB. Answers `{ "import": { "added", "updated", "unchanged", "removed" } }`.

A pipeline can post its lockfile on every build:

```bash
curl -fsS -X POST "$APP_REGISTER_URL/api/apps/$APP_ID/dependencies/import" -H "Authorization: Bearer $APP_REGISTER_API_KEY" -H "Idempotency-Key: $(uuidgen)" -H "Content-Type: application/json" --data-binary @package-lock.json
```

- An AI agent's import ([59]) adds and updates only: it never removes a dependency the file leaves out.
- A file is a package file only if it has `lockfileVersion` and `packages`, or at least one of `dependencies`, `devDependencies` and `optionalDependencies` (an empty object counts). Any other JSON answers `400` and changes nothing, so a stray file can never empty an app's dependencies.
- Only direct dependencies are taken: `dependencies`, `optionalDependencies` (both runtime) and `devDependencies` (flagged `isDev`). A name in several lists is recorded once, as a runtime dependency if any list makes it one. Transitive packages are left out.
- A lockfile gives the exact installed version (`packages["node_modules/<name>"].version`). A `package.json` gives its range with the operators stripped (`^16.4.6` → `16.4.6`); a tag such as `latest` is kept as written, and an empty range means any version (`*`).
- **A version that is not exact cannot be checked for advisories.** `^16` (stored as `16`), `~3.9`, `4.x`, `*` and tags are ranges: the dependency gets `checkError: "invalid_version"`, status `attention` and costs 1 point, with the note "Version is a range; import package-lock.json for exact versions". It is never `ok`. Its latest version is still looked up, and a major-only or major.minor version is still compared with it (`16` against `19.0.0` is a major version behind).
- An npm alias is recorded under the real package name: the lockfile entry's `name`, or the name in `npm:<name>@<version>` in a `package.json`.
- Names are trimmed. Two entries of one list with the same name after trimming (ignoring case) answer `400` naming the package. A name longer than 214 characters (npm's limit) or a version longer than 256 answers `400`; the same limits apply when a dependency is added or edited by hand.
- Imports of one app run one at a time (each locks the app's row), so two pipelines posting at once both succeed.
- Matching is by name, ignoring case. New names are added with `source: "import"`. Known names get the file's version. A name the file no longer lists is removed only if an earlier import created it; dependencies added by hand (`source: "manual"`) are never removed.
- Malformed JSON, a JSON file that is not a package file, an npm 6 lockfile, or a file over 5 MB answers `400` and changes nothing. The API key is checked first (`401`), and the size cap is enforced while the body is read, with or without a `Content-Length`.

## Dependency monitoring

Two free sources, no account or key:

| Source | Request | Used for |
| --- | --- | --- |
| npm registry | `GET https://registry.npmjs.org/<name>/latest` (a scoped name as `@scope%2Fname`) | `latestVersion`; a `404` marks the dependency `checkError: "not_found"` |
| OSV.dev | `POST https://api.osv.dev/v1/querybatch` with `{package: {name, ecosystem: "npm"}, version}` per dependency (following `next_page_token`, at most 10 pages), then `GET https://api.osv.dev/v1/vulns/<id>` | `advisories`: id, aliases, severity (GitHub's rating in `database_specific.severity`), summary, link |

- A check runs after an import, after a dependency is added or edited by hand, and on the refresh endpoints. It runs after the write has committed, never inside its transaction; if a source is down the write still succeeds.
- The check that follows a write holds up its response for at most 15 seconds. What it has not reached by then stays unchecked (status `na`) until the next refresh. It does not run again when a request is replayed for an `Idempotency-Key`. The refresh endpoints themselves have no overall limit.
- Each dependency stores `latestVersion`, `advisories`, `checkedAt` and `checkError`. One package failing never fails the refresh: `not_found` (not on the public registry: private, misspelt, or not an npm package), `unavailable` (a source gave no usable answer; the previous result is kept), `invalid_version` (the tracked version is a range or tag, so advisories cannot be checked).
- `checkedAt` is set only when the registry and OSV have both answered for the dependency's current name and version. It is `null` for a dependency not checked yet, one whose first check failed, one the registry does not know, and one whose version is a range. A later failed check keeps the earlier `checkedAt` and results, and adds `checkError: "unavailable"`.
- Changing a dependency's name or version (by `PATCH` or by an import) clears its advisories, `checkedAt` and `checkError`; a rename also clears `latestVersion`, unless the same request sends a new one. A check that was in flight for the old name or version is discarded.
- Nothing a source says is trusted. An answer over 1 MB, or not in the documented shape, counts as no answer (`unavailable`) and never replaces an earlier result. Each advisory is stored as text only: an id (at most 100 characters), up to 20 aliases, a severity from the known set (`unknown` otherwise), a summary cut at 300 characters, and a link that is always built from the id and points at osv.dev. Text the database cannot hold (a NUL, half of a cut emoji) is removed before storing. An advisory id recorded by hand (`vulnerabilities`) follows the same id rule: over 100 characters answers `400`.
- The workspace refresh skips an app that is archived while it runs and carries on with the rest.
- Only package names and versions are sent, with `User-Agent: app-register`, at most 6 requests at a time with an 8 second timeout that covers the whole answer, body included. A name that is not a valid npm package name is never sent. Names of private packages do reach the npm registry (as they would from `npm install`).
- Every dependency is treated as an npm package. A hand-added name that happens to match an unrelated public package would show that package's versions and advisories.

## Free public stack check ([91])

`POST /api/stack-checks` needs no token. The body is a package.json as it is on disk, or `https://github.com/<owner>/<repository>`, at most 256 KB and 300 packages (`400` with words otherwise).

- A repository is read only through the GitHub API: `GET https://api.github.com/repos/<owner>/<repository>/contents/package.json`, without a token, so only a public repository answers. The address typed is never fetched: anything other than `https://github.com/<owner>/<repository>` (another host, `http:`, a port, a user name, a deeper path) is a `400` before any call. Redirects are not followed; the call and its body have a time limit and the same 256 KB cap.
- The packages are checked with the same code as dependency monitoring (npm latest, OSV.dev advisories) and endoflife.date (Node.js from `engines.node`, and Angular, React, Vue, Next.js, Nuxt, Electron, jQuery, NestJS and Ember). Findings: every advisory but a low one, each release past end of support, and each runtime package a major version behind. The whole check takes at most 20 seconds; past that, or when the npm registry, OSV.dev or endoflife.date does not answer, it is a `503` and nothing is stored. Only a `404` from the registry means a package is not on npm (`isOnNpm: false`); a result never says "no known issues" about a package nobody answered for.
- Each package says what was checked: `isVersionChecked` is `false` for a range or tag (`0.18.x`, `*`, `latest`), which is not matched to advisories (shown as "version range, not checked"); `hasLowAdvisories` is `true` when OSV.dev knows only low advisories for it (shown as "low advisories only (not counted)", never as clean). A dependency that is not a registry version (`file:`, `link:`, `git+…`, `github:`, `owner/repo`, an `http(s):` tarball) is never looked up, and only what it is (`local path`, `git URL`, `tarball URL`, `not a registry version`) is stored and shown, never its text, which can hold a home folder's name or a token.
- The answer is `{token, check}`. The result is stored under the token's SHA-256 hash only and deleted 30 days after the check; `GET /api/stack-checks/<token>` reads it (`404` once gone). It holds the project name, the packages and the findings, never who asked.
- Rate limit (`429` with `Retry-After`, until the next UTC day or hour): 20 checks per visitor per UTC day (`STACK_CHECK_DAILY_LIMIT_PER_ADDRESS`), 2000 in all (`STACK_CHECK_DAILY_LIMIT_TOTAL`), and 40 repository-address checks an hour for the whole server (`STACK_CHECK_GITHUB_HOURLY_LIMIT`, of the 60 GitHub allows without a token; past it the answer says to paste the package.json, which still works). Only input that is valid counts: a `400` costs nothing. Once the day's 2000 are spent, no new visitor rows are added. The visitor is the last `X-Forwarded-For` entry (the one the platform's proxy adds, read by `visitorAddress` as for share pages), an IPv6 address counted by its /64, stored only as an HMAC-SHA-256 with a random salt made for that day. These limits are a cost guard, not a wall: someone with many addresses (many IPv4 addresses or /64 networks) can still spend the day's 2000 and turn the free check away for everyone until the next UTC day.
- Retention: every check, and the daily `POST /api/retention/apply`, delete the earlier days' counts with those days' salts (a salt lives only while its day's counts do) and expired results (`retention.stackCheck` says how many).
- `POST /api/stack-checks/<token>/application` (a person signed in themselves, with an `Idempotency-Key`) makes the checked packages an in-house application of their workspace, owned by their entry in People (added when missing), then checks its dependencies.

## Hosting check

Hosting rows are still `provider` and `service` text, so anything can be recorded. A row is **monitored** when those match the catalog in `src/lib/hosting-catalog.ts` (case, spaces and an "Azure " prefix do not matter); `GET /api/hosting/catalog` lists it. Optional `runtime` + `runtimeVersion` (e.g. `Node.js` `22`) say what an app service runs. `provider`, `service`, `region` and `runtime` are at most 100 characters, `version` and `runtimeVersion` at most 50; longer answers `400`.

Free sources, no account or key:

| Source | Request | Used for |
| --- | --- | --- |
| endoflife.date | `GET https://endoflife.date/api/v1/products/<product>` (the product comes from the catalog) | `endOfSupportOn` for the row's `version` and/or `runtimeVersion` |
| Statuspage (Vercel, Cloudflare, Netlify, GitHub) | `GET https://<status host>/api/v2/summary.json` | open incidents and scheduled maintenance |
| Google Cloud | `GET https://status.cloud.google.com/incidents.json` | open incidents |
| AWS Health | `GET https://health.aws.amazon.com/public/currentevents` | open events |
| Azure status | `GET https://rssfeed.azure.status.microsoft/en-us/status/feed/` | open incidents |

The check (`src/lib/services/hosting-monitor.ts`) writes, per row:

| Field | Meaning |
| --- | --- |
| `endOfSupportOn`, `endOfSupportSource` | The date and who set it. `manual`: sent by a client, never overwritten. `endoflife.date`: looked up from the service's `version` and/or the `runtimeVersion` (the earlier of the two). `isVersionInexact` is `true` when a version matched more than one release (below). A looked-up date is cleared when the row's provider, service, version or runtime changes, and only then (see the date rule below). |
| `incidents[]` | Open provider incidents and announced maintenance that reach the row (at most 20, outages on the row's own service first, so the cap never drops one for a lighter notice): `title`, `impact` (`major` / `minor` / `maintenance`), `scope` (`service` / `provider`), `url` (or `null`), `startedAt`. |
| `healthCheckedAt` | When the check last ran for the row as it is now, whether or not every source answered; `null` until then. |
| `healthError` | Sources that could not be read last time, e.g. `Cloudflare status could not be reached (HTTP 503)`. What the row had from that source is kept. |
| `lastGoodCheckAt` | ([31]) The last check every source answered: what the row shows was found then. `null` until a check fully answers. |

**How a version is matched to a release on endoflife.date.** `12`, `v12` and `12.4` are release `12`; `2022` is SQL Server's release labelled `2022 'Dallas'`. When a version matches more than one release (MySQL `8` is both `8.0` and `8.4`), the **earliest** end-of-support date among them is used, the cautious answer, and the row carries `isVersionInexact: true`; the UI then shows "Version is not exact; using the earliest matching release". Record the exact version (`8.4`) to get that release's own date. One exception: a product released in service packs (SQL Server) by its bare year (`2016`) means the latest service pack of that year (`2016 SP3`), the one still supported, and is not flagged.

**The date rule on `PATCH`** (what the edit form relies on):

| `endOfSupportOn` in the body | A date set by hand (`manual`) | A looked-up date (`endoflife.date`) or none |
| --- | --- | --- |
| left out | kept | kept, unless provider, service, version or runtime changed (then cleared and looked up again) |
| a date | replaced; stays `manual` | becomes `manual`, also when it equals the looked-up date |
| `null` | handed back to the check: date cleared, row unchecked (`na`) until a check completes | nothing changes |

The edit form leaves the field out unless the user changed it, so saving a row (to fix its region, say) never wipes a looked-up date. On `POST`, a date makes it `manual`; no date (or `null`) leaves it to the check.

Each row also carries two read-only fields worked out when it is read: `isMonitored` (it has an end-of-support date, or its provider's status feed is watched) and its own `status`: `critical` past end of support or in an outage, `attention` for any other finding, `ok` only when the row is monitored and its last check read every source. **A row whose last check failed is never `ok`**: with an earlier good check (`lastGoodCheckAt`) it keeps that reading as `stale`; never checked, or never fully answered, it is `na`. `healthError` (or `healthCheckedAt: null`) says why, and the Hosting tab shows that reason, with the date of the reading still shown, beside the status.

Which incidents reach a row:

| The feed says | Result |
| --- | --- |
| It lists the row's service (and, if it lists regions, the row's region), or it names the row's region | `scope: service` |
| Its lists name another service, or another region | ignored |
| It cannot say (free-text service on the row, or Azure's prose-only feed naming neither) | a `major` incident is kept as `scope: provider`; a minor one or maintenance is ignored |
| Azure's prose names other regions and not the row's | `scope: provider` at most: a notice, never an outage on the row |
| It names regions, but the row's region is not a recognisable region of that provider | `scope: provider` when it lists the row's service or is `major`; otherwise ignored |

- **Services.** A feed's own list of affected services or components is read whole, however long (AWS lists well over 100 on a large event), and matched against the names the catalog has for that provider. Only the matches are kept.
- **Regions.** A region code is recognised by its shape and an availability zone is its region: AWS `us-east-1a` is `us-east-1`, Google Cloud `us-central1-b` is `us-central1`. A display name is accepted when the feed itself gives it (AWS `N. Virginia`, a Google Cloud location title). Azure regions are matched by their full display name as whole words, the longest name first: `Central US` is never found inside `North Central US`, `South Central US` or `West Central US`, nor `East US` in `East US 2`, nor `West US` in `West US 2` / `West US 3`; on a row, `centralus` and `Central US` are the same region. A row with no region is treated as possibly anywhere. A region that cannot be recognised (free text such as "our data centre", or a display name the feed does not give) is never silently dropped: see the last row of the table.

- A check runs after a hosting row is added or edited, on `POST …/hosting/refresh`, and for every active app on `POST /api/monitoring/hosting/refresh` or `POST /api/monitoring/refresh`. It always runs after the write has committed, never inside its transaction; if a source is down the write still succeeds. `POST` and `PATCH` answer with the row as saved, before the check.
- The check that follows a write holds up its response for at most 15 seconds (the same budget as the dependency check). A row whose sources have not answered by then stays unchecked (status `na`) until the next refresh. It does not run again when a stored response is replayed for an `Idempotency-Key`.
- One source failing never fails the check or wipes earlier results: it is named in `healthError`, and the date or incidents the row already had from it are kept.
- An answer is only stored while the row still has the provider, service, region, version, runtime and end-of-support date that were checked, and while its app is still active. An edit made while the sources were being asked wins; the workspace refresh skips an app that is archived while it runs and does not count it.
- Changing a row's provider, service, region, version or runtime clears its incidents, `healthCheckedAt` and `healthError` (and a looked-up date, unless only the region changed): they were about something else. Handing a manual date back to the check clears them too, so the row is `na`, never `ok`, until the date has been looked up.
- Nothing a source says is trusted. An answer over 4 MB, a redirect, or an answer not in the documented shape counts as no answer and never replaces an earlier result. At most 200 incidents are read from a feed (50 from Azure's free-text feed, 2,000 characters of each searched for service and region names) and 500 releases from an endoflife.date document; within an incident, the list of affected services is never cut. Titles are cut at 200 characters and control characters removed; an end-of-support date is used only if it is a real calendar date. Incidents are stored as rows of `hosting_incidents` (never as JSON), whose constraints refuse a missing or blank title and an unknown impact or scope; the link is checked against the provider's status host again when it is read.
- An incident link is kept only if it is an `https:` URL on the status host the catalog lists for the row's provider (for Statuspage it is built from the incident id on that host). Anything else is dropped and `url` is `null`: the incident still shows, without a link.
- Only catalog values are sent: the endoflife.date product and the fixed feed URLs, with `User-Agent: app-register`, at most 6 requests at a time with an 8 second timeout that covers the whole answer (a body that keeps dripping is cut off too). Nothing a person typed (provider, service, version, region) leaves the server.
- Public status pages only show what a provider chooses to publish, never account-specific incidents.

The daily health job is one request, safe to repeat:

```bash
curl -fsS -X POST "$APP_REGISTER_URL/api/monitoring/refresh" -H "Authorization: Bearer $APP_REGISTER_API_KEY"
```

Notice-deadline email send is the same shape, but leave it on-demand (or behind a real `EMAIL_PROVIDER`) so a sink does not mark alerts sent with nowhere for the mail to land:

```bash
curl -fsS -X POST "$APP_REGISTER_URL/api/notice-alerts/send" -H "Authorization: Bearer $APP_REGISTER_API_KEY"
```

## Notices

`GET /api/notices` lists notices that concern active apps, most severe first, then the soonest date. Filters: `appId`, `severity`, `category`, `state` (`open`, the default; `resolved`; `all`). `GET /api/notices/:id` returns one. Each notice has its source (`source`, `sourceName`, `sourceUrl`, `externalId`), its `origin` (`external`, an outside claim, or `person`, entered by a person), when it was first and last seen, `resolvedUpstreamAt`, and `matches`: one per affected app with the `component`, `version` and `region` it matched on, the `matchReason` and the `confidence` (`high`, `medium`, `low`). Notices from a source are derived from what the dependency and hosting checks store, so there is no endpoint to create one. Keys created in Settings (scoped to the applications register) get 403 here.

### Licensing and pricing notices entered by a person ([36])

No free public source reports licensing or pricing changes, so a person enters them. Coverage is manual.

- `POST /api/notices` `{ category: licensing | pricing, severity: critical | high | medium | low, title, summary, effectiveOn?, sourceUrl?, appIds }` → 201 `{ notice }`.
  - `summary` is what changed. `effectiveOn` (YYYY-MM-DD) is stored as `dueOn`. `sourceUrl` must be `https://` with no user name or password, at most 500 characters.
  - `appIds` lists 1–100 active apps; each gets a match (`component` "Licence terms" or "Pricing", high confidence) and an audit event `notice.entered`.
  - The notice has `source: manual`, `sourceName: "Entered by a person"` and `origin: person`.
- `POST /api/notices/:id/links` `{ appIds }` → `{ notice }` links it to more active apps, with an audit event `notice.linked` for each new one. An app it already concerns is left as it is. A notice from a source is a 400.
- **Lifecycle:** no check ever resolves one of these notices. It takes the usual actions (review, snooze, handled, assign, undo) per app, and counts towards that app's `licence` or `pricing` health until it is marked handled ([Health score](#health-score)).
- Both routes need an Idempotency-Key and an unrestricted key (no scope).

## Notice actions and audit history

Each match (a notice on one app) has a `status`: `new`, `reviewing`, `snoozed` or `handled`. Status never changes the notice's severity.
- `POST /api/notice-matches/:id/status` with `{status, note?, snoozedUntil?}`. A snooze needs a date after today and a reason (`note`); `handled` needs a note with the evidence; `new` reopens. A snooze whose date has come reads as `new` straight away, and the daily refresh records that it ended (actor `System`).
- `POST /api/notice-matches/:id/assign` with `{assigneeId, note?}` assigns an active person; `assigneeId` is required, and `null` clears.
- `POST /api/notice-matches/:id/undo` reverses the latest status change or assignment by writing a new event (`notice.status_undone` or `notice.assignment_undone`) that restores the previous status, snooze date and note, or the previous owner. The original stays. It is refused when the latest event is not a person's action (an undo, a snooze that ended, a reopen), when it would bring back a snooze whose date has passed, or when it would bring back an owner who has left. An optional body `{"action": "notice.status_changed" | "notice.assigned", "toValue": …}` names the action meant (the UI always sends it): status and owner are then undone separately, so undoing a review after an assignment keeps the owner, and the undo is refused when a later change of that kind has happened since.
- A handled notice that the source reports again for the app reopens (`notice.reopened`, actor `System`). Unhandled risk never hides.
- Actions on a notice of an archived application get 404. Archiving an application writes `app.archived`; unarchiving writes `app.unarchived`.
- `GET /api/audit-events?appId=&noticeId=&matchId=&limit=&before=` lists the append-only history, newest first, in the order things happened (a database sequence). Page back with `before=<id of the last event you have>`. Each event has `actor` (an API key by name until people sign in, or `System`), `actorKeyId`, `action`, `fromValue`, `toValue`, `note`, `occurredAt`, and `appName` and `noticeTitle` so a history line can say which app and notice (an archived app keeps its name). Triggers refuse UPDATE, TRUNCATE and direct DELETE; history is only removed with its workspace or by a retention job ([41]).
- The three POST routes need an `Idempotency-Key`, like every other write.
- [50] Changing an app's owner or backup owner writes `app.owner_changed` or `app.backup_owner_changed`. `fromValue` and `toValue` hold the person ids, never names; events of these two actions also carry `fromName` and `toName`, read from People when asked, so a name goes when the person's record does ([41]).

## Governance history ([50])

`GET /api/governance/history?period=&from=&to=&appId=&ownerId=&change=&before=` → `{history: {range, summary, entries, nextCursor}}`. Read-only, over the audit trail only, so history never changes after the fact.
- **Notices opened and resolved are events.** When a check first reports a notice for an app, or reports it again after it had stopped, the sync writes `notice.opened` (actor `System`, `toValue` the severity then, `note` the reason it matched then). When a source stops reporting it, the sync writes `notice.resolved`. Closing an archived app's notices is covered by `app.archived`. Notices that existed before this release were backfilled once by migration 0018, with the severity and reason stored at that point.
- **Period:** `7d`, `30d` (the default) or `90d` end today; `custom` takes `from` and `to` (YYYY-MM-DD, from 2000-01-01, at most 366 days). Days are whole UTC days, and both ends are included.
- **Entries**, newest first: `{change, event}`, where `event` is an audit event (see above, with `noticeSource` and, for owner changes and assignments, `fromName` and `toName`). The kinds of change:
  - `opened`: reported by a source, or entered or linked by a person;
  - `resolved`, `handled`, `status`, `assigned`, `score`, `decision`, `archive`, `owner`, `reminder`;
  - `workspace`: settings and users.
- **Filters:** `appId`, `ownerId` (the apps that person owns now; workspace changes are left out) and `change`.
- **Paging:** 50 per page. Pass `nextCursor` as `before` for the next, older page. `null` means the last page. Entries are ordered by time to the millisecond, then by event id.
- **Summary**, over the whole period with the app and owner filters, counted per notice on an application:
  - `handled`: each one once, at its first handling in the period that was not undone within it;
  - `newCritical`: reported (or entered) critical in the period, at the severity it had then;
  - `medianSecondsToHandle`: from first reported to that handling; `null` when nothing was handled.
- Names only, never email addresses. 400 for a bad period, filter or cursor.

## Health score

Every app carries `health: { score, status, dimensions }`. It is the one place health lives: there is no separate hosting field.

- The score starts at 100 and loses points per deduction, never going below 0.
  - Dependencies: 10 per critical advisory, 5 per high, 2 per medium or unrated, 0 per low; 3 per runtime dependency a major version behind the latest, 1 per runtime dependency a minor version behind; 1 per dependency whose version is a range (its advisories cannot be checked). Dev dependencies lose no points for being behind.
  - Hosting: 25 per row past its end-of-support date; 12 per row whose end of support is today or within 90 days; 8 per open `major` incident with `scope: service` (an outage on the app's service or region); 3 per other stored incident (maintenance, a minor incident, or a major one that only names the provider). An incident shared by several rows counts once, at its heaviest.
- `points` is always a positive number of points taken off.
- `status`: below 80 is `critical`, below 95 is `attention`, otherwise `ok`.
- `dimensions` has one entry per dimension, each `{ status, deductions[] }`. `licence` and `pricing` are `null` (not monitored) unless a person entered a licensing or pricing notice that is not handled, or, for `licence`, the contract's cancellation deadline is within 90 days or passed with no decision ([36]). Their points: 25 / 12 / 6 / 2 for a critical / high / medium / low notice, and 12 / 6 / 2 for a deadline passed / within 30 days / within 90 days. On their own (no dependency or hosting reading) they never make an app `ok`: a score that would read healthy from them alone is `null`. Each deduction is `{ dimension, label, detail, points }`. A dimension's own `status` follows the same thresholds on the points that dimension lost, so one outage alone (8 points) makes hosting `attention` while the row itself is `critical`.
- A dimension is `na` and contributes nothing when there is nothing to go on: no dependencies recorded or none checked yet; no hosting recorded, or no row that is monitored and checked. An app where both are `na` has `score: null` and status `na`. Either dimension alone is enough for a score.
- Each dependency also has its own `status`: `critical` with a critical or high advisory; `attention` with anything else that costs points (a version that is a range always does); `ok` only when the registry and OSV have both answered for its current name and version; otherwise `na`, with the reason in `checkError` (`null` there means it has not been checked yet). The Dependencies tab shows that reason beside the status.
- An advisory id recorded by hand (`vulnerabilities`) counts once: not again when monitoring finds the same advisory under that id or an alias, and as unrated when monitoring does not know it.

## Example

```bash
curl -X POST http://localhost:3000/api/apps \
  -H "Authorization: Bearer $APP_REGISTER_API_KEY" \
  -H "Idempotency-Key: $(uuidgen)" \
  -H "Content-Type: application/json" \
  -d '{"name":"Contoso CRM","kind":"saas","criticality":"high","ownerId":"…","backupOwnerId":"…","noticeDeadline":"2027-09-30"}'
```

## Source freshness and stale findings ([31])

- Every check records, per source and workspace, when it was asked, when it last answered and why it last failed (`source_checks`).
- A source counts as answering a run only when every request to it answered: a partial outage (2 of 3 packages, one endoflife.date product, an answer in a format we cannot read) records the error. A workspace run records once for all its apps, and a run that started before the one already recorded changes nothing.
- A dependency whose latest check failed after a good one (`checkedAt` kept), and a hosting row whose latest check failed after a good one (`lastGoodCheckAt` kept), keep their last reading. A clean reading becomes `stale`, never `ok`; a critical or attention reading keeps its status. The app's health then has `staleSince` (when the oldest reading still shown was taken) and `hasFailedCheck: true`, and `status: "stale"` when its score would otherwise be healthy; the score is the last good reading.
- Migration 0011 adds `app_hosting.last_good_check_at` and copies `health_checked_at` into it for rows whose last check had no error; `health_checked_at` keeps its meaning (the last run).

## Contracts and deadlines ([34], Journey D)

- Each app has contract versions (`app_contracts`): the newest is `app.contract`, and all are in `app.contractHistory` on the detail. Migration 0013 copied each app's own dates into a first version: the gap between renewal and notice deadline became the notice period (a gap over 3650 days, or a notice deadline alone, became a deadline set by hand). The old columns stay.
- Editing `renewalDate` or `noticeDeadline` on the app itself adds a version, by the same rule as the migration. A new renewal date moves a worked-out deadline. A typed notice deadline becomes the notice period when there is a renewal date, and a deadline set by hand when there is none. Clearing it clears both. Saving an unchanged contract adds no version.
- `POST /api/apps/:id/contract` keeps the current value of any field it leaves out; `null` clears one. A time zone in any case, or an alias, is stored under its canonical name (`europe/london` becomes `Europe/London`, `US/Pacific` becomes `America/Los_Angeles`). An unknown one is a 400.
- The lists (Overview, Applications, Governance) treat a deadline as passed only when its day is over in the contract's time zone (`contract.isDeadlinePassed`). Recording a decision removes the deadline's scheduled reminder alerts.
- Date maths is calendar arithmetic (month ends and leap years hold; daylight saving never shifts a date). The contract's time zone decides when the deadline has passed: at the end of its day there.
- A deadline within 90 days, or passed, with no decision raises a notice in the Deadline category: low, then medium within 30 days, high once passed. A decision, or a new deadline, resolves it.

## Score history ([33], spec §8 check 24)

- After every check and every edit that can move a score (the follow-up that also syncs notices), the app's health is worked out again, under a lock on the app so two follow-ups at once never store one change twice.
  - **Snapshot:** stored (`score_snapshots`, with its deductions as rows in `score_snapshot_deductions`) when the score, status, coverage, scoring version or the deductions themselves changed. No change stores nothing.
  - **Audit event `app.score_changed`:** written when the score, the status or the deductions changed. Its note names the cause and the deductions that came or went (with their detail when two share a label); when the score stayed the same, it names the status change instead (e.g. "status healthy → stale").
  - **Causes:** a dependency or hosting check; an edit to the app, its dependencies, hosting or contract (a dependency or hosting row typed by hand is an edit, even though a check follows it); a switch of scoring version; a licensing or pricing notice entered, linked or changed in status ([36]); the daily run, which records each app once at its end; and dates passing. Just before any edit, the app is recorded as "Dates passed since the last reading", so a change an end-of-support date brought overnight is never blamed on the edit.
  - **Baseline:** an app's first snapshot is stored with no event. Start-up after a deploy (`npm run db:migrate`) stores one for every app that has none, so the first real change is explained against the score the app already had.
- `GET /api/apps/:id/score-history` → `{ snapshots }`: every stored score, oldest first, each with its cause and deductions.
- ([45]) Each snapshot has a `reason`: the cause and what changed from the one before (deductions that came or went, a status, coverage or scoring version that moved). The first is the baseline ("First score recorded"). On a scoring switch the findings are re-weighed, not new or gone, so the reason (and the audit note) names the switch, not each finding. Past the first three findings, the rest are counted ("and 2 more"). The application's Activity tab shows the latest 50 as a table, newest first. There is no chart: the table is the history (D21).
- ([45]) `GET /api/reports/portfolio` → the portfolio report as CSV, one row per active application: `name, kind, criticality, score, status, coverage_checked, coverage_total, scoring_version, open_notices` (open = new or in review, or a snooze whose date has come, as the Notices inbox counts them). Cells are escaped against spreadsheet formulas like the application export. It names no people, but it says where notices stand, so like the notices it needs a signed-in user or a full-access key. It is refused (400) while the workspace holds demo data, and Governance then does not offer Portfolio CSV.
- Snapshots are never rewritten: a finding that is handled, or goes away, keeps its rationale in the history. The app's Activity tab shows each change, e.g. "Score of Portal: 100 → 90. Dependency check: new: Critical advisory in left-pad 1.0.0 (−10)".
- Notices do not move scores; the findings behind them do. Handling a notice records nothing.

## Deadline reminders ([35], Journey D)

- **When:** each cancellation deadline gets reminders 90, 60 and 30 days before it (`notice_alerts`, scheduled whenever the deadline changes). A reminder is due when its day has come **in the contract's time zone**, and the email counts the days left there. Example: on the day after New York springs forward, 03:30 UTC is still the day before in New York, so that day's reminder waits until 04:00 UTC.
- **One reminder per deadline at a time:** when several checkpoints of one deadline are due at once (sending was off, or the job did not run), only the latest is sent; the earlier ones are recorded as not sent ("a later reminder for the same deadline was due"). A deadline that has already passed sends nothing. A checkpoint with nobody to send to stays waiting, and the dry run shows it as "Nobody".
- **Who:** each app's owner and backup owner (both on by default) plus the extra people chosen in Settings › Notifications. Only active people get them, each once; an extra recipient who leaves simply stops getting them.
- **Deliveries:** one row per reminder per person (`alert_deliveries`). The unique key is app, deadline, checkpoint and person, so nothing is queued twice. The state is pending, sending, sent, failed, interrupted or skipped:
  - **Checked again before sending:** just before each send, a delivery is skipped (with the reason) if the app was archived, the deadline changed or passed, a decision was recorded, a later reminder for the deadline is due, the person left, or they are no longer a recipient.
  - **Failed** sends are retried after 1, 2, 4 and 8 hours (5 tries in all); after the last there is no next try, only Retry by hand.
  - **Interrupted:** a claim that no run finished within 15 minutes may have gone out, so it is never resent on its own. The same happens if the provider accepted an email but recording it failed: it is never sent again on its own. A person can retry it.
  - **Provider:** each sent delivery records the email backend that took it. With `EMAIL_PROVIDER=sink` (no provider yet), Settings shows those as "Recorded only": nobody received them.
  - Only the error's name is stored and logged, never an address.
- **Dry run:** `POST /api/notice-alerts/dry-run` (or the Settings button) lists what the next run would send to whom, and sends nothing. Sending (`PATCH /api/settings/notifications {isSendingEnabled: true}`) can only be turned on after a dry run that showed the current recipients: a change to the recipients while a dry run runs leaves it not counting. Changing the recipients turns sending off; asking for sending on in the same request is a 400. Each change is an audit event (`workspace.notifications_changed`, counts only).
- **Daily job:** `POST /api/notice-alerts/send` runs after the daily health refresh, even when the refresh failed. While sending is off it does nothing. Email stays in the sink (`EMAIL_PROVIDER=sink`) until a real provider is approved (D7: Azure Communication Services is intended).

