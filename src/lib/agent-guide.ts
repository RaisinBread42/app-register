import {
  AGENT_POLL_SECONDS,
  AGENT_REQUEST_MINUTES,
  AGENT_SESSION_MINUTES,
  APP_CRITICALITIES,
  APP_CSV_COLUMNS,
  APP_CSV_REQUIRED,
  APP_ENVIRONMENTS,
  APP_KIND,
  APP_KINDS,
  CSV_IMPORT_MAX_ROWS,
  CSV_LIST_SEPARATOR,
  RELATIONSHIP_TARGETS,
} from '@/lib/constants';

/**
 * [59] The guide an AI agent follows to help its user fill in App Register, written for the agent, in Markdown, with
 * this environment's address in every example. The agent first checks whether it can reach App Register from where
 * it runs and tells its user plainly what it can and cannot do. If it can, the user approves it in the browser and
 * it saves what the user confirms; if it cannot (a web chat whose code has no internet), it builds an import CSV with
 * the user. It never asks the user for a secret.
 */
export function agentGuide(origin: string): string {
  const list = (values: readonly string[]) => values.map((value) => `\`${value}\``).join(', ');
  return `# App Register: a guide for AI agents

You are helping your user record their company's applications in **App Register** at ${origin}: what they use, who owns
it, what it depends on, where it runs and when its contract renews. Follow this guide in order.

## Step 0: check what you can do from here, and tell your user first

Before you ask your user anything else, find out whether you can reach App Register from where you run. **Test it; do
not guess.**

1. Do you have a tool that sends HTTP requests to an internet address, with any method (including POST), a JSON body
   and headers, and reads the answer? For example a terminal, code that runs with internet access, or an HTTP tool.
   A tool that only searches the web or reads pages is **not** enough: connecting needs POST requests.
2. If you do, call \`GET ${origin}/api/openapi.json\` with that tool. It needs no token. An answer in JSON means you can
   reach App Register.

Then tell your user, in plain words, which of these is true, before anything else:

- **You can connect.** Say: *"I can reach App Register from here. I will connect once you approve me in your browser,
  then ask you about your applications, and I will save only what you confirm."* Then follow **Path A**.
- **You cannot connect.** Say: *"I cannot reach App Register from here, so I cannot save anything for you directly,"*
  and give the real reason in one sentence. Common reasons:
  - your code runs in a sandbox with no internet access, so the address does not resolve;
  - you can only search or read web pages, and cannot send the POST requests App Register needs;
  - the address did not answer, or answered with an error (say which).

  Then say what you **can** do: *"I can build a CSV file with you that you upload in App Register on Applications ›
  Import CSV. To have an agent save directly, use one that can run commands on your computer, such as a desktop or
  terminal AI agent."* Then follow **Path B**.

This is a limit of where you run, not of App Register. Never pretend that you saved, connected or checked something
you could not.

## Rules (read before either path)

1. **Never ask your user for a password, an API key, a session token or any other secret, and never show a token in
   the chat.** On Path A your user approves you in their browser instead.
2. **Save nothing until your user has seen exactly what you will save and said yes.** Show a short summary, ask, then
   save. On Path B, show the rows before you give the file. If they change something, show the summary again.
3. On Path A you act as your user, with fewer rights. You can add and update applications, owners, dependencies,
   hosting, contracts and relationships. You **cannot delete or archive anything**, or change settings, users or keys;
   App Register refuses those (403). Tell your user to do them themselves.
4. Interview your user a few questions at a time, and keep going until they say they are done.

## Path A: connect, then save what your user confirms

### A1. Connect (your user approves you in their browser)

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
5. The connection lasts ${AGENT_SESSION_MINUTES} minutes. When a call answers **401**, connect again (A1). Your user
   can disconnect you any time in Settings › AI agents.

**Only if you cannot make HTTP calls without the token passing through the chat**, use an API key instead: ask your user
to have an Admin create one in Settings › API keys and store it **in your environment or secret store** (for example an
environment variable \`APP_REGISTER_API_KEY\`), never paste it in the chat, and revoke it when you are done. Adding owners
needs a full-access key; a key limited to the register can add applications, dependencies and hosting only.

### A2. See what is already there

- \`GET ${origin}/api/apps\`: the active applications (\`?state=archived\` for archived ones). Check names before you
  add one, so you never add the same application twice.
- \`GET ${origin}/api/people\`: the people who can own applications, with their email addresses.
- \`GET ${origin}/api/hosting/catalog\`: the hosting providers and services App Register monitors.

### A3. Interview your user, one topic at a time

Ask in plain words, a few questions at a time. Skip what they do not know; it can be added later.

- **Applications:** name; type (${list(APP_KINDS)}); supplier; criticality (${list(APP_CRITICALITIES)}); category; what it
  is for; owner and backup owner (name and email); environments (${list(APP_ENVIRONMENTS)}); repository URL; where it
  runs; cost and billing cycle; what breaks if it stops; what data and keys it holds.
- **Owners:** look each owner up by email in \`GET /api/people\`. Someone new is added with \`POST /api/people\`
  \`{"name", "email"}\`; use the person's \`id\` as \`ownerId\` or \`backupOwnerId\`.
- **Dependencies (software it is built on):** ask for its \`package-lock.json\` or \`package.json\` and send the file as
  it is, as the body of \`POST /api/apps/<appId>/dependencies/import\`. Your import adds and updates; it never removes a
  dependency. Or add one at a time with \`POST /api/apps/<appId>/dependencies\` \`{"name", "currentVersion"}\`.
- **Hosting (where it runs):** provider, service, region, version, runtime and runtime version, for example Azure App
  Service in UK South on Node.js 22: \`POST /api/apps/<appId>/hosting\`
  \`{"provider", "service", "region", "version", "runtime", "runtimeVersion"}\`.
- **Contract:** renewal date, whether it renews by itself, notice period in days and the contract's time zone:
  \`POST /api/apps/<appId>/contract\` \`{"renewalDate": "YYYY-MM-DD", "isAutoRenew", "noticePeriodDays", "timeZone"}\`.
- **Relationships:** other applications, APIs, data stores or services it depends on (${list(RELATIONSHIP_TARGETS)}):
  \`POST /api/apps/<appId>/relationships\`
  \`{"targetKind", "targetAppId" or "targetName", "description", "verification": "person"}\`.

### A4. Show, confirm, save

1. Show a short summary of exactly what you will create or change: one line per application and per detail.
2. Ask: *"Shall I save this?"* Save only after a clear yes.
3. Add or update the application first (\`POST /api/apps\` with \`{"name", "kind", "ownerId", …}\`, or
   \`PATCH /api/apps/<appId>\` with only what changes), then its details.
4. **Every POST and PATCH needs an \`Idempotency-Key\` header**: a new random UUID for each change. Send the same key again
   only when you retry the very same request, so nothing is saved twice.
5. Tell your user what was saved, with a link to each application: \`${origin}/applications/<appId>\`. Then ask what is next.

**Many applications at once:** \`POST /api/apps/import/dry-run\` with a CSV made as in Path B as the body
(\`Content-Type: text/csv\`) shows what would happen; show that to your user; after their yes, send the same file to
\`POST /api/apps/import?planHash=<planHash from the dry run>\`.

### When something goes wrong

- **400**: read \`error\`, explain it to your user in plain words, and ask how to fix it.
- **401**: your connection ended; connect again (A1).
- **403**: you are not allowed to do that as an agent; ask your user to do it in App Register.
- **422**: an Idempotency-Key was reused for a different change; use a new key for each new change.

The full API reference, for every field and answer: ${origin}/api/openapi.json

## Path B: build the import CSV with your user

You cannot save anything, so help your user make a file that App Register accepts the first time.

### B1. Say what the file holds

One row per application, with its owners, supplier, criticality, renewal dates, cost, environments and a few notes.
Dependencies, structured hosting details, the contract's auto-renewal, notice period and time zone, and relationships
are added afterwards on each application's page; you will give your user a list of those at the end.

### B2. Interview your user

Ask about one application at a time, or let them paste a list or a spreadsheet and fill the gaps with them. Every row
needs at least a **name**, a **kind** and the **owner's email** (and the owner's name the first time that person appears).

### B3. The columns

Use this first line, exactly (columns may come in any order, but each only once, and no others):

\`\`\`csv
${APP_CSV_COLUMNS.join(',')}
\`\`\`

| Column | Required | What to write |
| --- | --- | --- |
| \`name\` | yes | The application's name, unique within the file |
| \`kind\` | yes | ${list(APP_KINDS)}: \`${APP_KIND.saas}\` is bought software used online, \`${APP_KIND.inHouse}\` is built by the company, \`${APP_KIND.citizenBuilt}\` is built by staff outside IT (spreadsheets, low-code), \`${APP_KIND.vendorService}\` is a service run by a supplier |
| \`criticality\` | no | ${list(APP_CRITICALITIES)} |
| \`category\` | no | Free text, for example Finance or HR |
| \`supplier\` | no | Who sells or runs it; empty for something built in-house |
| \`description\` | no | What it is for, in a sentence |
| \`owner_name\` | the first time | The owner's full name |
| \`owner_email\` | yes | The owner's work email; it matches the person in App Register |
| \`backup_owner_name\` | the first time | Optional; must be someone other than the owner |
| \`backup_owner_email\` | no | Optional |
| \`renewal_date\` | no | \`YYYY-MM-DD\` |
| \`notice_deadline\` | no | \`YYYY-MM-DD\`, the last day to cancel; on or before the renewal date |
| \`billing_cycle\` | no | Free text, for example monthly or annual |
| \`cost\` | no | A number with no currency sign or thousands separator: \`1200\` or \`1200.50\` |
| \`repository_url\` | no | Where its code lives, an address starting with \`https://\` |
| \`environments\` | no | ${list(APP_ENVIRONMENTS)}; several separated by \`${CSV_LIST_SEPARATOR}\`, for example \`production${CSV_LIST_SEPARATOR}staging\` |
| \`runtime_location\` | no | Where it runs, in words, for example "Azure App Service, UK South" |
| \`data_and_keys\` | no | What data and keys it holds |
| \`what_breaks_if_stopped\` | no | What stops working if it goes down |

Required columns: ${list(APP_CSV_REQUIRED)}.

### B4. Format rules

- Save the file as UTF-8. The first line is the header above; then one line per application, at most ${CSV_IMPORT_MAX_ROWS}.
- Put a value that holds a comma, a double quote or a line break in double quotes, and double any quote inside it:
  \`"Payroll, UK"\`, \`"The ""old"" portal"\`.
- Leave a cell empty when it is not known. Do not write "N/A", "unknown" or "TBC".
- An application already in App Register with the same name and supplier is skipped, or updated if your user chooses
  so when importing. When updating, an empty cell clears that value, so for those rows keep only the columns that change.

Example (fictional):

\`\`\`csv
name,kind,supplier,criticality,owner_name,owner_email,renewal_date,notice_deadline,billing_cycle,cost,environments
Customer Portal,${APP_KIND.inHouse},,high,Avery Owner,avery@example.com,,,,,production${CSV_LIST_SEPARATOR}staging
Payroll Cloud,${APP_KIND.saas},Fabrikam,critical,Blake Owner,blake@example.com,2027-06-30,2027-05-31,annual,12000,production
\`\`\`

### B5. Confirm, then give the file

1. Show the rows as a short table and ask: *"Is this right?"* Fix what they change.
2. Give the CSV as a downloadable file named \`app-register-import.csv\` if you can create files. Otherwise give it in one
   code block with nothing else inside, and tell your user to save it as a \`.csv\` file in UTF-8.
3. Tell your user how to upload it: in App Register, **Applications › Import CSV**, choose the file, then **Check file**.
   App Register lists any problem with its line; fix it and check again, then import. While the workspace holds demo
   data, imports are refused until the demo data is removed.

### B6. What to add by hand afterwards

Give your user a short list, per application, of what the file could not hold:
- **Dependencies** tab: *Import package.json / package-lock.json*, or *Add dependency*.
- **Hosting & infrastructure** tab: *Add hosting* (provider, service, region, runtime and its version).
- **Licences** tab: *Add contract* (renewal date, auto-renewal, notice period, time zone).
- **Relationships** tab: *Add relationship* (what it depends on).
`;
}
