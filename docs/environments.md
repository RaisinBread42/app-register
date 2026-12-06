# Environments

Variable **names** only, never values.

| | UAT | PROD |
| --- | --- | --- |
| URL | TBD (preview / single VM) | TBD |
| Hosting | Single Node process (Next.js) | Same shape; human-promoted |
| Auth | UI: each person signs in with their own email and password ([37]), or, with `AUTH_PROVIDER=cognito`, through AWS Cognito managed login ([82], [auth-cognito.md](auth-cognito.md)); roles Admin and Member per workspace; App Register's own session in an httpOnly cookie either way. API: bearer API keys (hashed in `api_keys`, one workspace per key) or a session token | Same |
| Database | Postgres 18 via `DATABASE_URL` | Postgres 18 via `DATABASE_URL` |
| Other services | Email sink / provider via `EMAIL_*`. ClamAV (clamd) beside the app, for evidence scans ([127], below) | Real email provider |
| Outbound HTTPS | `registry.npmjs.org` and `api.osv.dev` for dependency monitoring (free, no key). Blocked hosts only mark dependencies `unavailable`. [91] The free public stack check also calls `endoflife.date` and, without a token, `api.github.com` (60 calls an hour for the whole server; the check spends at most 40 of them an hour, then asks visitors to paste the package.json). [127] `database.clamav.net` for ClamAV's signatures | Same |
| Who deploys | Agent may deploy via CI to UAT | Human only |

## Environment variables

| Name | What it is for | Where it is set |
| --- | --- | --- |
| `DATABASE_URL` | Postgres connection URL (`postgres://user:password@host:5432/db`) | Host env / secrets; local value in `.env.example` matches `docker-compose.yml` |
| `EMAIL_FROM` | From-address for notice alerts | Host env / secrets |
| `EMAIL_PROVIDER` | `sink` (tests / early UAT) or provider id. With `sink`, reminders are recorded but nobody receives them; Settings › Notifications says so | Host env |
| `APP_URL` | Address the UI server calls for `/api/*` (loopback in UAT) | Host env |
| `APP_PUBLIC_URL` | Public base URL for links in outbound email, share links ([90]) and the AI agent guide and approval links ([59]); email falls back to `APP_URL`, the others to the address the request came in on, when unset. Behind the UI server that address is its loopback (`localhost:3000`), so set it wherever people use the app | Host env; UAT: the deploy sets it from the app's address on every rollout ([109]) |
| `APP_REGISTER_API_KEY` | A full-access bearer key for the daily job and scripts. The UI no longer uses it: it acts with each signed-in user's session ([37]). Create it with `npm run api-key:create -- "Jobs"`. ([110]) The app server holds the same value as the daily job, only to recognise it: on the job's five calls the bearer equal to it (compared in constant time), while it is still an active key, runs the work for every workspace, and any other key or session acts on its own workspace. Unset, empty or different on the app, the job reaches the default workspace only: its log shows answers without `"scope":"all"` and a line naming `APP_REGISTER_API_KEY`, and the run fails. To rotate it, create a new key, set it on the job and the app, then revoke the old key; revoking it stops the job everywhere. The default workspace is the operator's own, made at first-run setup: an Admin there revoking "Jobs" in Settings › API keys is the operator's kill switch for the job in every workspace | Host secrets: the job and the app, the same value. UAT: Bicep `uiApiKey` sets the `ui-api-key` secret on both the job and the app, and `APP_REGISTER_API_KEY` on both from it |
| `CREDENTIALS_KEY` | ([42]) 32 random bytes in base64 (`openssl rand -base64 32`) that encrypt source tokens (GitHub, Azure DevOps) and the Azure client secret ([86]) and [87] the Microsoft Entra ID client secret at rest (D11), and [111] seals the sign-in page's 5-minute reference to someone Cognito signed in who is in no workspace yet. Without it no token or secret can be added, and with `AUTH_PROVIDER=cognito` someone in no workspace is told signing in is not set up yet. Changing it makes stored tokens and secrets unreadable: add them again | Host secrets |
| `AUTH_PROVIDER` | ([82]) `local` (the default: email and password, [37]) or `cognito` (AWS Cognito managed login). With `cognito`, password sign-in, password change, first-run setup and adding a user with a starting password are off (404); API keys and agent connections are unchanged. Any other value is `local` | Host env; UAT: Bicep `authProvider` |
| `COGNITO_REGION` | ([82]) The Cognito user pool's AWS region, e.g. `eu-west-2` | Host env; UAT: Bicep `cognitoRegion` |
| `COGNITO_USER_POOL_ID` | ([82]) The user pool id, e.g. `eu-west-2_AbC123` (not a secret) | Host env; UAT: Bicep `cognitoUserPoolId` |
| `COGNITO_CLIENT_ID` | ([82]) The public app client's id (PKCE, no client secret; not a secret) | Host env; UAT: Bicep `cognitoClientId` |
| `COGNITO_DOMAIN` | ([82]) The managed-login host name, e.g. `name.auth.eu-west-2.amazoncognito.com` (no `https://`). Cognito sends people back to `${APP_PUBLIC_URL}/auth/callback`, so `APP_PUBLIC_URL` must be set too. With `cognito` and any of these missing, sign-in refuses to start and the log names what is missing | Host env; UAT: Bicep `cognitoDomain` |
| `UPGRADE_CONTACT_EMAIL` | ([83]) The team mailbox "Contact us to upgrade" on the pricing page writes to (`mailto:`), e.g. a sales address. Never a person's own email. Unset or not an email: the pricing page asks people to contact whoever runs App Register instead | Host env |
| `CLAMAV_ADDRESS` | ([95] C5) Where clamd (ClamAV) listens, as `host:port`, e.g. `localhost:3310` beside the app. Uploaded CIMA evidence files are streamed to it with `INSTREAM` over TCP after they are saved; only a clean file can be downloaded or reviewed. Unset, or clamd not answering: every uploaded file waits for its scan (the Evidence & Findings tab says so) and nothing is downloadable until it is clean; links to evidence kept elsewhere are not affected. Read at each scan, so setting it needs no restart of the scan logic | Host env; UAT: Bicep `clamavEnabled` (on since [127]: sets `localhost:3310` and runs the `clamav` container beside the app), and the Deploy UAT workflow sets it at every rollout |
| `UI_PASSWORD` | ([37]) Only asked for by first-run setup (`/setup`), to prove whoever creates the first Admin ran the register before. Remove it once the first Admin has signed in: setup then stays locked for good | Host secrets |

Copy names into `.env.example` when the skeleton lands. Never commit `.env` files.

## Local and test databases

| Where | Database | How |
| --- | --- | --- |
| Local dev | Postgres 18 in Docker | `npm run db:up`, then `npm run db:migrate` |
| Unit tests | PGlite (in-process, in-memory) | Nothing to start; each test builds a fresh DB from `drizzle/` |
| CI | `postgres:18` service container | `npm run db:migrate` runs twice to prove migrations apply and are idempotent |

## API keys

Not environment variables: keys live hashed in the database (`api_keys`), with optional `expires_at` and relational scopes in `api_key_scopes`.

- **Full access** (no scope rows): `npm run api-key:create -- "<name>"` against that environment's `DATABASE_URL`. Use this for the daily job's `APP_REGISTER_API_KEY` (the UI needs no key: it acts with each user's session). Store the printed key in the client's secret store, never in the repo.
- **Applications register** (Settings / `POST /api/api-keys`): scoped to apps, dependencies and hosting only; optional expiry date or no expiry. The full key is shown once in Settings (copyable). Revoke from Settings or with `npm run api-key:revoke -- <prefix|id>`.
- Expired and revoked keys get `401`. A scoped key on an out-of-scope route gets `403`.

Only Admins can list, create or revoke keys from Settings ([37]).

## Moving off the shared password ([37])

1. Deploy. The UI now asks everyone to sign in; with no user yet, `/sign-in` sends you to `/setup`.
2. On `/setup`, enter the current `UI_PASSWORD` and your own name, email and password. You are the first Admin, signed in at once.
3. In Settings › Users, add everyone else with a starting password and a role (Admin or Member). They change it after signing in (account menu › Change password).
4. Remove `UI_PASSWORD` from the host secrets: in UAT, deploy with the `uiPassword` parameter empty (`infra/main.bicep` then sets no `UI_PASSWORD` on the app). Setup is refused once any user exists, and with no `UI_PASSWORD` it is locked even on an empty database.
5. The UI no longer uses `APP_REGISTER_API_KEY`; only the daily job and scripts send it (the app server holds it only to recognise the job, [110]).

Sessions last 7 days or until sign-out; removing someone's access ends their sessions at once; five wrong passwords in a row (signing in or changing the password) lock an account for 15 minutes. There is no rate limit on signing in yet: put one in front of `POST /api/sessions` at the ingress before a public pilot.

## Connecting Microsoft Entra ID ([87])

No new environment variable: the app registration's credentials are entered by an Admin in Settings › Sources and syncing › Microsoft Entra ID and stored in the database, the client secret encrypted under `CREDENTIALS_KEY` (which must be set). The app calls only `login.microsoftonline.com` (the token) and `graph.microsoft.com` (read-only), so outbound HTTPS must reach both. Not connected in UAT yet: it needs the product owner's tenant and an admin's consent.

1. **App registration.** In the Microsoft Entra admin centre › App registrations › New registration: name it `App Register`, single tenant, no redirect URI (it signs in as itself, with client credentials).
2. **Permissions.** API permissions › Add › Microsoft Graph › **Application permissions** (not delegated):
   - `Application.Read.All`: lists the enterprise applications (service principals) to find the SaaS apps. Needed.
   - `AuditLog.Read.All`: reads the sign-ins of the last 30 days to count the people per app. Optional: without it (or without an Entra ID P1 or P2 licence, which the sign-in log needs) the apps are still listed and Settings says the sign-ins could not be counted.
   Then **Grant admin consent** for the tenant (a Global Administrator or Privileged Role Administrator). Both are read-only; nothing App Register does can change the tenant. Nothing else is needed.
3. **Client secret.** Certificates & secrets › New client secret; choose an expiry (12 months is suggested) and copy its **Value** (not the Secret ID) at once.
4. **Connect.** In Settings › Sources and syncing › Microsoft Entra ID › Connect, paste the Directory (tenant) ID and Application (client) ID from the registration's Overview page, and the secret's value. Then Check now (or wait for the daily job).
5. **Before the secret expires,** create a new one and use Replace secret; then delete the old one in Entra ID. An expired secret shows as Failing, with the apps read before kept. Until a read works with the new secret, Settings says "Not checked since the secret was replaced": use Check now.
6. **Another tenant.** Connecting with a different tenant id starts afresh: the old tenant's apps and last read are removed and its open "add to the register?" proposals are ignored by the system. Apps already in the register stay.

What is stored: each SaaS app's name and application id and the number of people who signed in to it in the last 30 days. The sign-in log names people; App Register counts them and keeps only the counts, never a user id, name or email.

**Personal data (record it).** The nightly read (and Check now) loads the tenant's successful sign-ins of the last 30 days into memory, only to count the distinct people per app; of each sign-in only its app id and user id are kept while counting, and they are dropped when the read ends. Nothing about a person is stored or logged. Record this processing in your DPA / records of processing (purpose: counting the users of each SaaS app; data: sign-in events of the last 30 days, held in memory for the length of one read).

## Moving to AWS Cognito ([82])

UAT signs in with Cognito since 6 Dec 2026, set on the app container with `az containerapp update` ([auth-cognito.md](auth-cognito.md) step 4), not through the template: any apply of `infra/main.bicep` must pass `authProvider=cognito` and the four Cognito values, or UAT goes back to local sign-in (the Bicep default). The product owner's steps, what to check after each and how to roll back are in [auth-cognito.md](auth-cognito.md). Existing users are linked by their verified email the first time they sign in with Cognito, so they keep their workspaces. Sign-up on Cognito is open, but only people in a workspace (invited by an Admin) can use App Register.

## Connecting Azure ([86])

The Azure connector needs no environment variable of its own: each workspace's Admin enters a service principal in Settings › Sources and syncing › Azure subscriptions, and its client secret is stored encrypted under `CREDENTIALS_KEY` (which must be set). The server must reach `login.microsoftonline.com` and `management.azure.com` over HTTPS; it calls no other Azure host. Until the product owner makes an app registration, the connector is built and tested against a fake Azure only.

Steps for the product owner (in the Azure portal, once per tenant):

1. **App registration.** Microsoft Entra ID › App registrations › New registration. Name it e.g. `App Register (read-only)`, single tenant, no redirect URI. From its Overview, copy the **Directory (tenant) ID** and the **Application (client) ID**. It needs no API permissions (remove the default `User.Read` if you like): Resource Graph is read through Azure RBAC, not Microsoft Graph.
2. **Client secret.** On the registration: Certificates & secrets › New client secret. Choose an expiry (6 or 12 months) and put a reminder in the register for it. Copy the secret's **Value** at once (not its Secret ID): Azure shows it only now.
3. **Reader role, and nothing else.** For each subscription App Register should read (or once on a management group above them): Access control (IAM) › Add role assignment › **Reader** › members: the app registration. Do not give it Contributor or any other role: App Register only reads. Role assignments can take a few minutes to apply.
4. **Connect.** In App Register, Settings › Sources and syncing › Azure subscriptions › Connect Azure: paste the tenant id, client id and secret value. Azure is read at once, and then every night by the daily job (`POST /api/sources/sync`).
5. **Optional tags.** Tag a resource `app-register` with the application's exact name (or its id) to link it at once; tag `environment` or `env` (`production`, `staging`, `dev` …) when the name does not end with it. Tag names match in any case. Untagged resources whose container image names a linked repository, or whose name matches an application, are proposed in New this week (one proposal per resource; once ignored, never again). Any other resource can be linked by hand: Link to… on the Azure card's "Not linked" table.

What a failed read says, and its fix: an expired secret (add a new secret, then Replace secret in Settings), a refused secret (paste the Value, not the Secret ID), an unknown client or tenant id, no subscription visible (give the Reader role), no access to Resource Graph (Reader role), or Azure taking longer than the read's 120 s (Read now to try again; the daily job gives each call 280 s, so this keeps it inside). A failure keeps what was read before and shows on the Azure card; it is never shown as "nothing found". Rows whose values Azure could not have are skipped, and the card counts them.

Follow-ups, not yet done:
- Confirm the runtime path on one real Resource Graph row: App Service stacks are read from `properties.siteConfig.linuxFxVersion`, then from `LinuxFxVersion` / `WindowsFxVersion` in `properties.siteProperties.properties`. Both shapes are faked in tests; neither has been seen on a real tenant yet.
- Resources Azure stops listing are kept with their last-seen time; they are not marked removed yet.
- Resources nothing points at get no proposal (proposals need an app); [84]'s bulk review is to turn them into candidate applications.

To stop: Disconnect in Settings deletes the stored secret; then delete the secret (or the whole registration) in Azure.

## Scanning evidence files ([95])

CIMA evidence files are stored in Postgres (`evidence_versions.bytes`, at most 4 MB each), like an application's icon: no new storage service. Each one waits for a malware scan by ClamAV before anyone can download or review it. The UAT template runs clamd as a second container in the app's replica (`clamavEnabled`, on since [127] by the product owner's decision: it needs 1.5 vCPU and 3 GiB more, as the product owner sized it from ClamAV's documented 3 GiB minimum, so the replica becomes 1.75 vCPU and 3.5 GiB); it then sets `CLAMAV_ADDRESS=localhost:3310`. freshclam fetches its signatures at start-up and every 2 hours from `database.clamav.net` ([142]: `FRESHCLAM_CHECKS=12` on the clamav container; the image's own default is once a day), so outbound HTTPS must reach it. Files uploaded while clamd was down or starting stay pending: someone who records evidence scans them with "Scan waiting files" on the Evidence & Findings tab (`POST /api/cima/entities/:id/evidence-scans`). Local development and the tests use no scanner, or a fake clamd on 127.0.0.1 in the tests.

## Deploy flow

PR merged to `main` → CI gate green → human deploys/promotes UAT → human promotes PROD.

The Deploy UAT workflow builds the image, updates the app's container and, once, adds ClamAV beside it ([127], below). Changes to `infra/main.bicep` (the daily job's calls and time limit, new secrets such as `CREDENTIALS_KEY`) take effect only when a person applies the template again. Since [40]–[42] that job also syncs GitHub repositories (and, since [86], reads Azure for workspaces that connected it, through the same `/api/sources/sync` call), sends the weekly digest and applies retention, and the app needs `credentialsKey` for GitHub tokens. Since [110] the template also gives the app the job's key (the `ui-api-key` secret as `APP_REGISTER_API_KEY`), so each of the job's calls covers every workspace. The job's log says which happened: each answer starts `{"scope":"all","workspaceCount":N,…}` when it covered every workspace; an answer without `scope` (`{"sync":…}`, `{"refresh":…}`…) covered the default workspace only, and the job then logs "Ran for one workspace only: APP_REGISTER_API_KEY on the app …" and the run fails. The job waits at most 280 s for each call, and the app starts no work after 240 s of one: a workspace not reached by then, or whose work it cut short, answers `"error":"NotReached"` (503) in that call's list and the call answers 500, so the run fails; what it did not read or check keeps what it had, and the sync and the health refresh start the next run with the workspaces read or checked least recently.

[127] UAT runs ClamAV (clamd) beside the app, turned on 6 Dec 2026 by the product owner's decision, so CIMA evidence files ([95]) are scanned over `CLAMAV_ADDRESS=localhost:3310`. The Deploy UAT workflow copies `clamav/clamav:1.4.7` ([141], 6 Dec 2026; it was 1.4.3, last rebuilt upstream on 2 Mar 2026) into the UAT registry once (UAT then pulls it with the app's identity, never from Docker Hub), adds a `clamav` container when the app has none (or swaps it in when `CLAMAV_IMAGE` or its environment changes: [142] sets `FRESHCLAM_CHECKS=12`, equal to `freshclamChecks` in the template), and sets `CLAMAV_ADDRESS` on the app at every rollout. The container is added by `scripts/uat-clamav-sidecar.sh` with one guarded PATCH. If the PATCH changes the app container (apart from its read-only `ephemeralStorage`) or the scale, a second PATCH sends the saved ones back, and the run fails only if they still differ. If it changes a secret (name or value), every saved secret is set again and the run fails. A changed ingress or registry fails it too. After the rollout the deploy fails unless the running revision is the latest and runs both containers, running or healthy. Size: clamav gets 1.5 vCPU / 3 GiB, so with the app's 0.25 / 0.5Gi the replica is 1.75 vCPU / 3.5 GiB, a Consumption combination. ClamAV documents a 3 GiB minimum: loading its signatures takes upwards of 1.2 GiB, and the daily signature reload briefly needs double that (upwards of 2.4 GiB), so with less memory clamd is killed during the reload. The template carries the same sidecar (`clamavEnabled` on, `clamavImage` naming the registry copy, 1.5 vCPU / 3 GiB, `CLAMAV_ADDRESS` on the app), so applying `infra/main.bicep` keeps it. Keep `clamavImage` in the template and `CLAMAV_IMAGE` in the workflow equal. A new environment needs the registry copy (`az acr import`, as the workflow does) before the app is deployed with `clamavEnabled`.

### The real-scan check on every deploy ([139])

The product owner asked on 6 Dec 2026 for proof, on every deploy, that ClamAV really scans, not only that its container runs. After the smoke test, the Deploy UAT workflow's step "Prove a real ClamAV scan" (`scripts/uat-scanner-check.sh`) calls the app's public scanner check, `GET /api/health/scanner`. The app asks clamd at `CLAMAV_ADDRESS` for its signature version and date (`VERSION`), then streams the standard EICAR anti-virus test string to it (`INSTREAM`). The string is joined from two halves at run time, so no file in the repository holds it and developers' anti-virus leaves the source alone. The check answers 200 with `status: detected`, the signature clamd named and its signature version and date; anything else is a 503 naming the reason. It takes no input, reads no secret and names no address, stack or setting. It runs at most once a minute for the whole server, so the route cannot be used to load clamd, and only the call that starts a check waits for it. Any other call answers at once: while a check is running it gets a 503 with `isRunning: true` and `Retry-After: 5` (never an older result), and the step asks again every 5 s within its 150 s limit; otherwise it gets the last result, from within the minute. clamd opens its port only once its signatures are loaded, about a minute after the replica starts, so while the connection is refused the check tries again every second for up to 90 s; each clamd command then has 10 s. The answer times the two apart: `startupWaitMs` (waiting for clamd to start) and `scanMs` (the scan itself, `VERSION` then `INSTREAM`).

The step logs the verdict, the signature version and date, and "Waited N s for the scanner to start; the scan took M s". It fails the deploy, naming the reason:

| Status | Meaning | What to do |
| --- | --- | --- |
| `unreachable` | clamd refused the connection for 90 s, closed it, or answered something that is not clamd's. | Check the `clamav` container's log in the portal (Containers › clamav › Log stream): still loading signatures, killed for memory (it needs its 3 GiB), or not running. The previous step checked that the revision runs it with `CLAMAV_ADDRESS`. Re-run the workflow once clamd logs "socket found, clamd started". |
| `timeout` | clamd took the connection but did not answer within 10 s. | Usually a signature reload under memory pressure: check the clamav log and the replica's memory, then re-run the workflow. |
| `no_signatures` | clamd answered without a signature database. | freshclam could not fetch signatures: check that outbound HTTPS reaches `database.clamav.net` and the clamav log, then restart the revision. |
| `not_detected` | clamd scanned the EICAR test string and called it clean. | clamd's configuration or signatures are wrong: do not trust evidence scans until fixed. Check that the image is the registry copy of `clamav/clamav` and its log. |

Until it passes, evidence files uploaded on UAT stay waiting for their scan, as they do whenever clamd is down.

Signatures more than 3 days old are a warning in the deploy log, not a failure. A deploy of a new commit starts a new revision, so the check runs on a new replica and sees the signatures clamd loaded at start-up: the database built into the clamav image. A re-run of the workflow on the same commit can keep the same revision and replica; the check then sees whatever clamd has loaded since, and a check another caller started is answered as running (503), never with an older result. The image's database is fixed at the date upstream last rebuilt that tag, not the date we imported it: our registry copy (`az acr import`, once) keeps whatever the tag held on the day of the import. Upstream rebuilds supported tags, such as 1.4.7, about weekly with current signatures, and stops rebuilding a patch release once a newer one is out (1.4.3's last rebuild was 2 Mar 2026). So the warning appears on every deploy to a new replica once the registry copy's build is more than 3 days old. freshclam then fetches the current signatures from `database.clamav.net`, usually before clamd is listening, so its "reload now" message to clamd fails ("Clamd was NOT notified") and clamd's own self-check does not notice the new files either (seen on UAT, 6 Dec 2026). [142] So clamd is asked to load its database again (`RELOAD`) whenever its signatures are more than 2 days old (ClamAV publishes about one daily build a day, so a working clamd can hold signatures a little over a day old), at most once an hour for the whole server, as a reload briefly doubles clamd's memory (the limit is shared by every copy of the code in the server). The one exception: when clamd reports a lower signature version than it did before, its container restarted with the image's older database after a reload had brought newer ones in, so it is asked once at its next look, whatever the hourly limit says. A restart before any reload raised the version waits for the hourly limit, at most an hour. The app looks at clamd's signatures every 5 minutes on its own (`src/instrumentation.ts`), so a replica or clamav container that restarts without a deploy is covered too; and the scanner check asks after its scan and answers `isReloadRequested: true`, which the deploy step logs. The check a few minutes later shows the current signatures. Later updates reach clamd directly, every 2 hours. To confirm, look for "Database correctly reloaded" in the clamav container's log (Containers › clamav › Log stream, or run the "UAT ClamAV log" workflow, `.github/workflows/uat-clamav-log.yml`, which prints that log and the replica's system log and changes nothing). To start new replicas with current signatures, import the image again over the registry copy (`az acr import --name <registry> --source docker.io/clamav/clamav:1.4.7 --image clamav:1.4.7 --force`); the workflow's copy step skips the import while the tag exists.

The step also warns when the scan itself took more than its 15 s budget. The wait for clamd to start is logged on its own line and has no warning. The check is UAT only; nothing here touches PROD.

## Test accounts (UAT)

Documented in the README once auth exists. Passwords never live in the repo.
