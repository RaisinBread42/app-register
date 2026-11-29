import {AGENT_POLL_SECONDS, AGENT_REQUEST_MINUTES, AGENT_SESSION_MINUTES, APP_CRITICALITIES, APP_ENVIRONMENTS, APP_KINDS, RELATIONSHIP_TARGETS} from '@/lib/constants';

/**
 * [59] The guide an AI agent follows to connect to App Register and help its user fill in the register: written for
 * the agent, in Markdown, with this environment's address in every example. It never asks the user for a secret: the
 * user approves the agent in the browser, and the agent picks up a short-lived session it keeps out of the chat.
 */
export function agentGuide(origin: string): string {
  const list = (values: readonly string[]) => values.map((value) => `\`${value}\``).join(', ');
  return `# Connecting to App Register: a guide for AI agents

You are helping your user record their company's applications in **App Register** at ${origin}: what they use, who owns
it, what it depends on, where it runs and when its contract renews. Follow this guide step by step.

## Rules (read first)

1. **Never ask your user for a password, an API key, a session token or any other secret, and never show a token in
   the chat.** Your user approves you in their browser instead (step 1).
2. **Save nothing until your user has seen exactly what you will save and said yes.** Show a short summary, ask, then
   save. If they change something, show the summary again.
3. You act as your user, with fewer rights: you can add and update applications, owners, dependencies, hosting,
   contracts and relationships. You **cannot delete or archive anything** or change settings, users or keys; App Register refuses
   those (403). Tell your user to do them themselves.
4. Keep going until your user says they are done: after each save, ask what is next.

## Step 1: connect (your user approves you in their browser)

1. Ask to connect. No token is needed for this call:

   \`\`\`http
   POST ${origin}/api/agent-connections
   Content-Type: application/json

   {"agentName": "<your name, for example Claude>"}
   \`\`\`

   The answer is \`{"request": {"userCode", "approveUrl", "pollToken", "expiresAt", "pollIntervalSeconds"}}\`.
2. Tell your user: *"Please open this link, check that the code shown is \`<userCode>\`, and approve: <approveUrl>"*.
   They sign in if they are not already. **Keep \`pollToken\` to yourself.**
3. Every ${AGENT_POLL_SECONDS} seconds, for at most ${AGENT_REQUEST_MINUTES} minutes, ask whether they approved:

   \`\`\`http
   POST ${origin}/api/agent-connections/token
   Content-Type: application/json

   {"pollToken": "<pollToken>"}
   \`\`\`

   - \`{"status": "pending"}\`: wait and ask again.
   - \`{"status": "approved", "token": "…", "expiresAt": "…"}\`: you are connected. Keep the token in memory or your
     tool's secret store, never in the chat, and send it on every call as \`Authorization: Bearer <token>\`.
     The token is handed out once.
   - \`denied\` or \`expired\`: tell your user, and offer to start again.
4. Check who approved you: \`GET ${origin}/api/sessions/current\` answers \`user.name\` and \`workspace.name\`. Tell your user
   *"I am connected as <user.name> in <workspace.name>"*. If that is not them, or not their workspace, stop, save nothing,
   and ask them to start again.
5. The connection lasts ${AGENT_SESSION_MINUTES} minutes. When a call answers **401**, connect again (step 1). Your user
   can disconnect you any time in Settings › AI agents.

**Only if you cannot make HTTP calls without the token passing through the chat**, use an API key instead: ask your user
to have an Admin create one in Settings › API keys and store it **in your environment or secret store** (for example an
environment variable \`APP_REGISTER_API_KEY\`), never paste it in the chat, and revoke it when you are done. Adding owners
needs a full-access key; a key limited to the register can add applications, dependencies and hosting only.

## Step 2: see what is already there

- \`GET ${origin}/api/apps\`: the active applications (\`?state=archived\` for archived ones). Check names before you
  add one, so you never add the same application twice.
- \`GET ${origin}/api/people\`: the people who can own applications, with their email addresses.
- \`GET ${origin}/api/hosting/catalog\`: the hosting providers and services App Register monitors.

## Step 3: interview your user, one topic at a time

Ask in plain words, a few questions at a time. Skip what they do not know; it can be added later.

### Applications

Name; type (${list(APP_KINDS)}); supplier; criticality (${list(APP_CRITICALITIES)}); category; what it is for; owner and
backup owner (name and email); environments (${list(APP_ENVIRONMENTS)}); repository URL; where it runs; cost and billing
cycle; what breaks if it stops; what data and keys it holds.

### Owners

Look each owner up by email in \`GET /api/people\`. Someone new is added with
\`POST /api/people\` \`{"name", "email"}\`; use the person's \`id\` as \`ownerId\` or \`backupOwnerId\`.

### Dependencies (software it is built on)

Ask for its \`package-lock.json\` or \`package.json\`: send the file as it is, as the body of
\`POST /api/apps/<appId>/dependencies/import\`. Your import adds and updates; it never removes a dependency. Or add one at a time with \`POST /api/apps/<appId>/dependencies\`
\`{"name", "currentVersion"}\`.

### Hosting (where it runs)

Provider, service, region, version, runtime and runtime version, for example Azure App Service in UK South on
Node.js 22: \`POST /api/apps/<appId>/hosting\` \`{"provider", "service", "region", "version", "runtime", "runtimeVersion"}\`.

### Contract

Renewal date, whether it renews by itself, notice period in days and the contract's time zone:
\`POST /api/apps/<appId>/contract\` \`{"renewalDate": "YYYY-MM-DD", "isAutoRenew", "noticePeriodDays", "timeZone"}\`.

### Relationships

Other applications, APIs, data stores or services it depends on (${list(RELATIONSHIP_TARGETS)}):
\`POST /api/apps/<appId>/relationships\` \`{"targetKind", "targetAppId" or "targetName", "description", "verification": "person"}\`.

## Step 4: show, confirm, save

1. Show a short summary of exactly what you will create or change: one line per application and per detail.
2. Ask: *"Shall I save this?"* Save only after a clear yes.
3. Add or update the application first (\`POST /api/apps\` with \`{"name", "kind", "ownerId", …}\`, or
   \`PATCH /api/apps/<appId>\` with only what changes), then its details.
4. **Every POST and PATCH needs an \`Idempotency-Key\` header**: a new random UUID for each change. Send the same key again
   only when you retry the very same request, so nothing is saved twice.
5. Tell your user what was saved, with a link to each application: \`${origin}/applications/<appId>\`. Then ask what is next.

**Many applications at once** (a spreadsheet): use the CSV import. \`POST /api/apps/import/dry-run\` with the CSV as the
body (\`Content-Type: text/csv\`) shows what would happen; show that to your user; after their yes, send the same file to
\`POST /api/apps/import?planHash=<planHash from the dry run>\`. The columns are listed in the API reference.

## When something goes wrong

- **400**: read \`error\`, explain it to your user in plain words, and ask how to fix it.
- **401**: your connection ended; connect again (step 1).
- **403**: you are not allowed to do that as an agent; ask your user to do it in App Register.
- **422**: an Idempotency-Key was reused for a different change; use a new key for each new change.

The full API reference, for every field and answer: ${origin}/api/openapi.json
`;
}
