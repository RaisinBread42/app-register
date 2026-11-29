# Environments

Variable **names** only, never values.

| | UAT | PROD |
| --- | --- | --- |
| URL | TBD (preview / single VM) | TBD |
| Hosting | Single Node process (Next.js) | Same shape; human-promoted |
| Auth | UI: each person signs in with their own email and password ([37]); roles Admin and Member per workspace; sessions in an httpOnly cookie. API: bearer API keys (hashed in `api_keys`, one workspace per key) or a session token | Same |
| Database | Postgres 18 via `DATABASE_URL` | Postgres 18 via `DATABASE_URL` |
| Other services | Email sink / provider via `EMAIL_*` | Real email provider |
| Outbound HTTPS | `registry.npmjs.org` and `api.osv.dev` for dependency monitoring (free, no key). Blocked hosts only mark dependencies `unavailable` | Same |
| Who deploys | Agent may deploy via CI to UAT | Human only |

## Environment variables

| Name | What it is for | Where it is set |
| --- | --- | --- |
| `DATABASE_URL` | Postgres connection URL (`postgres://user:password@host:5432/db`) | Host env / secrets; local value in `.env.example` matches `docker-compose.yml` |
| `EMAIL_FROM` | From-address for notice alerts | Host env / secrets |
| `EMAIL_PROVIDER` | `sink` (tests / early UAT) or provider id. With `sink`, reminders are recorded but nobody receives them; Settings › Notifications says so | Host env |
| `APP_URL` | Address the UI server calls for `/api/*` (loopback in UAT) | Host env |
| `APP_PUBLIC_URL` | Public base URL for links in outbound email and in the AI agent guide and approval links ([59]); email falls back to `APP_URL`, agent links to the address the request came in on, when unset | Host env |
| `APP_REGISTER_API_KEY` | A full-access bearer key for the daily job and scripts. The UI no longer uses it: it acts with each signed-in user's session ([37]). Create it with `npm run api-key:create -- "Jobs"` | Host secrets |
| `CREDENTIALS_KEY` | ([42]) 32 random bytes in base64 (`openssl rand -base64 32`) that encrypt source tokens (GitHub, Azure DevOps) at rest (D11). Without it no token can be added. Changing it makes stored tokens unreadable: add them again | Host secrets |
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
5. The UI no longer uses `APP_REGISTER_API_KEY`; only the daily job and scripts do.

Sessions last 7 days or until sign-out; removing someone's access ends their sessions at once; five wrong passwords in a row (signing in or changing the password) lock an account for 15 minutes. There is no rate limit on signing in yet: put one in front of `POST /api/sessions` at the ingress before a public pilot.

## Deploy flow

PR merged to `main` → CI gate green → human deploys/promotes UAT → human promotes PROD.

The Deploy UAT workflow only builds the image and updates the app's container. Changes to `infra/main.bicep` (the daily job's calls and time limit, new secrets such as `CREDENTIALS_KEY`) take effect only when a person applies the template again. Since [40]–[42] that job also syncs GitHub repositories, sends the weekly digest and applies retention, and the app needs `credentialsKey` for GitHub tokens.

## Test accounts (UAT)

Documented in the README once auth exists. Passwords never live in the repo.
