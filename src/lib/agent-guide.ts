import {
  AGENT_POLL_SECONDS,
  AGENT_REQUEST_MINUTES,
  AGENT_SESSION_MINUTES,
  APP_CRITICALITIES,
  APP_ENVIRONMENTS,
  APP_KIND,
  DEPLOY_HISTORY_PAGE_DEFAULT,
  RELATIONSHIP_TARGET,
  RELATIONSHIP_VERIFICATION,
} from '@/lib/constants';

/**
 * [59] The guide an AI agent follows to add its user's applications to App Register, written for the agent, in
 * Markdown, with this environment's address in every example. The agent first checks that it can reach App Register
 * and says plainly if it cannot. It connects after the user approves it in the browser, gathers what it can find
 * itself, asks only for the rest, and saves each application with everything it uses in one go: one project is one
 * application, and the services it uses are recorded on it, never as applications of their own.
 */

const list = (values: readonly string[]) => values.map((value) => `\`${value}\``).join(', ');

/**
 * The guide's worked example (fictional): one project and everything it uses, saved as exactly one application. The
 * guide shows these as the requests to send, and a test sends them through the API as an agent, so the example can
 * never drift from what App Register accepts.
 */
export const GUIDE_EXAMPLE = {
  owner: {name: 'Avery Owner', email: 'avery@example.com'},
  app: {
    name: 'Harbour Bookings',
    kind: APP_KIND.inHouse,
    category: 'Bookings',
    description: 'Online booking site for the marina',
    criticality: 'high',
    environments: ['production', 'staging'],
    repositoryUrl: 'https://git.example.com/acme/harbour-bookings',
    runtimeLocation: 'Production on Vercel; a test copy on Azure Container Apps, West Europe',
    whatBreaksIfStopped: 'Customers cannot book or pay for berths',
  },
  packageFile: {name: 'harbour-bookings', dependencies: {next: '16.0.0', react: '19.0.0'}},
  hosting: [
    {provider: 'Vercel', service: 'Hosting', region: null, runtime: 'Node.js', runtimeVersion: '22'},
    {provider: 'Azure', service: 'Container Apps', region: 'West Europe', runtime: 'Node.js', runtimeVersion: '22'},
  ],
  relationships: [
    {targetKind: RELATIONSHIP_TARGET.service, targetName: 'AWS Cognito', description: 'Sign-in and sign-up'},
    {targetKind: RELATIONSHIP_TARGET.service, targetName: 'Resend', description: 'Sends booking emails'},
    {targetKind: RELATIONSHIP_TARGET.service, targetName: 'Sanity', description: 'Content for the public pages'},
    {targetKind: RELATIONSHIP_TARGET.api, targetName: 'Anthropic API', description: 'AI booking assistant'},
    {targetKind: RELATIONSHIP_TARGET.dataStore, targetName: 'Azure Database for PostgreSQL', description: 'Bookings and customers'},
  ],
  /** What the project uses that must never be added as applications of their own. */
  notApplications: ['Vercel', 'Microsoft Azure', 'AWS Cognito', 'Resend', 'Sanity', 'Anthropic API', 'GitHub'],
} as const;

const json = (value: unknown) => JSON.stringify(value, null, 2);

/** The worked example as the requests the agent sends, in order. */
function workedExample(origin: string): string {
  const {owner, app, packageFile, hosting, relationships, notApplications} = GUIDE_EXAMPLE;
  const withVerification = relationships.map((relationship) => ({...relationship, verification: RELATIONSHIP_VERIFICATION.person}));
  return `Your user says: *"Add Harbour Bookings."* You run in its repository. You find that it is built by the company, its
code is on a git host, it runs in production on Vercel and has a test copy on Azure Container Apps, and its settings name
AWS Cognito, Resend, Sanity, the Anthropic API and an Azure PostgreSQL database. Your user tells you the owner and the
criticality. The right result is **one application**, with everything it uses recorded on it:

1. The owner, if \`GET /api/people\` does not have them yet: \`POST ${origin}/api/people\`

   \`\`\`json
${indent(json(owner))}
   \`\`\`
2. The application: \`POST ${origin}/api/apps\`

   \`\`\`json
${indent(json({...app, ownerId: '<the owner\'s id>'}))}
   \`\`\`
3. Its dependencies: \`POST ${origin}/api/apps/<appId>/dependencies/import\` with its package file as the body, for example

   \`\`\`json
${indent(json(packageFile))}
   \`\`\`
4. Its hosting, one request per place it runs: \`POST ${origin}/api/apps/<appId>/hosting\`

   \`\`\`json
${indent(hosting.map((entry) => json(entry)).join('\n'))}
   \`\`\`
5. Its relationships, one request per service, API or data store: \`POST ${origin}/api/apps/<appId>/relationships\`

   \`\`\`json
${indent(withVerification.map((relationship) => JSON.stringify(relationship)).join('\n'))}
   \`\`\`

**Not these:** ${notApplications.map((name) => `"${name}"`).join(', ')} are **not** applications. Adding them as
applications is the mistake to avoid: they are the hosting, the repository and the relationships above. An
application built in-house needs no contract; for bought software, add one (Step 4).`;
}

const indent = (text: string) => text.replace(/^/gm, '   ');

export function agentGuide(origin: string): string {
  return `# App Register: a guide for AI agents

You are adding your user's applications to **App Register** at ${origin}: what each one is, who owns it, what it is built
on, where it runs, what it calls and what it costs. You connect after your user approves you in their browser, find out
what you can yourself, ask your user only for the rest, and save it all in one go. Follow this guide in order.

**Start now.** As soon as your user gives you this file, do Step 0 and report what you found in your first reply. Do not
ask whether to start, and do not ask anything else first.

## Step 0: check that you can reach App Register, and tell your user first

**Test it; do not guess.**

1. Do you have a tool that sends HTTP requests to an internet address, with any method (including POST), a JSON body
   and headers, and reads the answer? For example a terminal, code that runs with internet access, or an HTTP tool.
   A tool that only searches the web or reads pages is **not** enough: connecting needs POST requests.
2. If you do, call \`GET ${origin}/api/openapi.json\` with that tool. It needs no token. An answer in JSON means you can
   reach App Register.

Then tell your user which of these is true:

- **You can connect.** Say: *"I can reach App Register from here. I will connect once you approve me in your browser,
  find out what I can about your application, ask you for the rest, and save only what you confirm."* Go on to Step 1.
- **You cannot connect.** Say: *"I cannot reach App Register from here, so I cannot add your applications,"* and give the
  real reason in one sentence. Common reasons:
  - your code runs in a sandbox with no internet access, so the address does not resolve;
  - you can only search or read web pages, and cannot send the POST requests App Register needs;
  - the address did not answer, or answered with an error (say which).

  Then say: *"To do this, open an AI agent that can make web requests from your computer, such as Claude Code or
  another desktop or terminal AI agent, and give it this same file."* **Then stop.** Do not collect details you cannot
  save, and never pretend that you saved, connected or checked something you could not.

## Rules

1. **Never ask your user for a password, an API key, a session token or any other secret, and never show a token in
   the chat.** Your user approves you in their browser instead.
2. **Save nothing until your user has seen exactly what you will save and said yes.** Show one summary, ask, then save.
   If they change something, show the summary again.
3. You act as your user, with fewer rights. You can add and update applications, owners, dependencies, hosting,
   contracts and relationships, and, when your user is an Admin, record who has access to an application. You **cannot
   delete or archive anything**, mark access removed, hand a leaver's applications over, change settings, users or
   keys, or accept or ignore a proposal (New this week, \`GET /api/changes\`: you may list it and tell your user what is
   waiting, but the decision is theirs); App Register refuses those (403). Tell your user to do them themselves.
4. **One project is one application.** Read the next section before you add anything.
5. Never invent a value. Leave out what nobody knows; it can be added later.

## What counts as an application

- An application is a product or system the company runs or uses **as a whole**: the project your user names, or the
  repository you are working in. One project is one application.
- What it is built on and what it uses are **part of that application**, recorded on it, never as applications of their
  own:
  - where it runs (for example Vercel, Azure Container Apps or AWS): its **hosting**, one entry per place;
  - where its code lives (for example GitHub or Azure DevOps): its **repository URL**;
  - its software packages: its **dependencies**, from its package file;
  - the services and APIs it calls (for example sign-in such as AWS Cognito, email such as Resend, a content system such
    as Sanity, an AI API such as Anthropic, payments): its **relationships**, by name;
  - its databases and file storage: its **relationships** (a data store), by name.
- Add a supplier as an application of its own **only when your user asks**, for example a company-wide subscription they
  want to track with its own contract and cost. Never do it on your own.
- Check what is already registered (\`GET ${origin}/api/apps\`) and update an existing application instead of adding a
  second one with the same name.
- The worked example at the end shows a correct save. Follow it.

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
5. **Say which workspace you will save into, and get a yes.** Your user may have several workspaces, one per client.
   Read \`GET ${origin}/api/workspace\`: it answers \`{"workspace": {"id", "name"}}\`. Tell your user *"I will save into
   the workspace <workspace.name>. Is that the right one?"* Save nothing until they say yes.
6. **One connection is one workspace.** You cannot switch workspace or create one. To work in another workspace, ask
   your user to connect you again (Step 1) and choose that workspace on the approval page.
7. The connection lasts ${AGENT_SESSION_MINUTES} minutes. When a call answers **401**, connect again. Your user can
   disconnect you any time in Settings › AI agents.

**Only if you cannot make HTTP calls without the token passing through the chat**, use an API key instead: ask your user
to have an Admin create one in Settings › API keys and store it **in your environment or secret store** (for example an
environment variable \`APP_REGISTER_API_KEY\`), never paste it in the chat, and revoke it when you are done. Adding owners
needs a full-access key; a key limited to the register can add applications, dependencies and hosting only.

## Step 2: find out what you can yourself

1. See what is registered: \`GET ${origin}/api/apps\` (add \`?state=archived\` for archived ones), \`GET ${origin}/api/people\`
   (the people who can own applications, with their emails) and \`GET ${origin}/api/hosting/catalog\` (the hosting
   providers and services App Register monitors).
2. If you can read the project's files (you run in its repository or folder), collect the facts before you ask:
   - its name and what it is for, from its README;
   - its repository URL, from \`git remote get-url origin\`;
   - its package file (\`package-lock.json\`, or \`package.json\`) for the dependency import;
   - where it runs, from its deployment files (for example a Dockerfile, Bicep or Terraform files, \`vercel.json\`, CI
     workflows), and its environments;
   - the services it calls, from its SDK packages and the **names** of its settings (for example a setting named
     \`RESEND_API_KEY\` means it sends email with Resend). Read names only, from example or configuration files such as
     \`.env.example\`. Never open a file that holds real secrets, and never copy, show or send a secret's value.
3. Tell your user briefly what you found.

## Step 3: interview your user for what you could not find

Ask in plain words, a few questions at a time. Usually that is:
- the **owner** (name and work email) and a **backup owner**;
- the **criticality** (${list(APP_CRITICALITIES)});
- for bought software, the **licence and pricing**: supplier, cost and billing cycle, renewal date, whether it renews by
  itself, notice period in days and the contract's time zone;
- what breaks if it stops, and what data and keys it holds (described, never copied).

The type of application:
- \`${APP_KIND.inHouse}\`: built by the company;
- \`${APP_KIND.saas}\`: bought software the company uses online;
- \`${APP_KIND.citizenBuilt}\`: built by staff outside IT, for example spreadsheets or low-code apps;
- \`${APP_KIND.vendorService}\`: a whole service a supplier runs for the company, for example outsourced payroll. Not a
  service that one of your user's applications calls: that is a relationship.
- \`${APP_KIND.infrastructure}\`: servers, networks and cloud accounts the business runs on;
- \`${APP_KIND.physical}\`: a physical asset, such as a laptop fleet or a firewall;
- \`${APP_KIND.interface}\`: an interface between systems, such as a file transfer or a payment feed.

## Step 4: check your plan, show one summary, get a yes, save it all

1. **Check your plan** before you show it, and fix it if any answer is no:
   - Is there exactly one application for each project your user named, and no other?
   - Is every supplier, platform and service the project uses (its host, its code host, the services and APIs it
     calls, its databases) recorded as its hosting, its repository URL or a relationship, and **not** as an
     application? Only a supplier your user asked for by name may be an application.
   - Does each application that is already registered get an update, not a second copy?
   - Does every owner have a work email, and is every value something you found or your user told you?
2. Show one short summary of everything you will save, starting with the workspace it goes into (its name from
   \`GET /api/workspace\`): the application and its fields, its owners, how many
   dependencies the package file holds, each hosting entry, the contract, and each relationship.
3. Ask: *"Shall I save this?"* Save only after a clear yes.
4. Save in this order. **Every POST and PATCH needs an \`Idempotency-Key\` header**: a new random UUID for each change. Send
   the same key again only when you retry the very same request, so nothing is saved twice.
   1. **Owners:** find each by email in \`GET /api/people\`; add someone new with \`POST ${origin}/api/people\`
      \`{"name", "email"}\`, and use their \`id\`.
   2. **The application:** \`POST ${origin}/api/apps\` with \`{"name", "kind", "ownerId", "backupOwnerId", "vendor" (the
      supplier), "category", "description", "criticality", "environments": [${list(APP_ENVIRONMENTS)}],
      "repositoryUrl", "websiteUrl" (its own site; its icon is fetched from there), "runtimeLocation", "dataAndKeys", "whatBreaksIfStopped", "billingCycle", "costCents"}\`. Leave out
      what is not known. \`costCents\` is whole cents: 1200.50 is \`120050\`. If it is already registered, send
      \`PATCH ${origin}/api/apps/<appId>\` with only what changes.
   3. **Dependencies:** send the package file as it is, as the body of \`POST ${origin}/api/apps/<appId>/dependencies/import\`
      (\`Content-Type: application/json\`). Your import adds and updates; it never removes a dependency.
   4. **Hosting:** \`POST ${origin}/api/apps/<appId>/hosting\` with \`{"provider", "service", "region", "version", "runtime",
      "runtimeVersion"}\`, once for each place it runs, for example production on Vercel and a test copy on Azure
      Container Apps.
   5. **Contract** (bought software): \`POST ${origin}/api/apps/<appId>/contract\` with
      \`{"renewalDate": "YYYY-MM-DD", "isAutoRenew", "noticePeriodDays", "timeZone"}\`.
   6. **Relationships:** \`POST ${origin}/api/apps/<appId>/relationships\` with \`{"targetKind", "targetName", "description",
      "verification": "${RELATIONSHIP_VERIFICATION.person}"}\`, once for each service, API or data store it uses. \`targetKind\`
      is \`${RELATIONSHIP_TARGET.service}\`, \`${RELATIONSHIP_TARGET.api}\` or \`${RELATIONSHIP_TARGET.dataStore}\`; for another registered
      application use \`"targetKind": "${RELATIONSHIP_TARGET.app}"\` with its \`"targetAppId"\` instead of \`targetName\`.
5. **Check what you saved:** read back \`GET ${origin}/api/apps/<appId>\`, its \`/hosting\`, \`/dependencies\` and
   \`/relationships\`, and \`GET ${origin}/api/apps\` to make sure no other application was added. If something was added
   by mistake, tell your user: you cannot archive it, they can. To check its packages now, \`POST
   ${origin}/api/apps/<appId>/dependencies/refresh\` (no body) reads its linked repository first, then answers \`read\` (what
   was read, or why the read failed), \`changes\`, \`resolved\` (notices it closed), \`stillOpen\` (each package still at risk:
   tell your user to upgrade it past those advisories, through the package that brings it in when \`isIndirect\`, mark them
   Not affected on the application page if their version is fixed outside the registry, or record why the risk is
   accepted) and \`storedVersions\` (where
   the versions this read did not give came from). Say "nothing to do" only when \`stillOpen\` is empty and the answer
   is complete: \`read.status\` is not \`failed\`, \`notChecked\`, \`indirectNotKnown\`, \`refresh.notFound\`,
   \`refresh.invalidVersion\` and \`refresh.unavailable\` are 0, and \`notices\` is \`updated\`.
6. Tell your user what was saved, with a link to the application: \`${origin}/applications/<appId>\`. Say what is still
   missing, then ask whether there is another application to add.

## Recording who has access (for example in Azure or Cloudflare)

When your user asks you to record who has access to an application, so that IT knows what to remove when someone
leaves:

1. **Find it where the access is managed, reading only,** with your user's own tools and sign-in. In Azure: the role
   assignments on the application's subscription or resource group (\`az role assignment list --scope <scope>
   --include-inherited\`), and its Microsoft Entra app's assigned users and groups. In Cloudflare: the account's
   members (Manage Account › Members, or the Cloudflare API's \`GET /accounts/<account_id>/members\`). **Never grant,
   change or remove access there yourself:** App Register only keeps track of it.
2. **Show your user one summary** and save only after a yes: for each application, each person with their name and
   work email, and a short note saying where you found them and their role there (for example "Contributor on the
   rg-portal resource group in Azure"). App Register has no role levels: the role goes in the note.
3. **Save each one:** \`POST ${origin}/api/apps/<appId>/access\` with \`{"email", "name", "note"}\`, or \`{"personId",
   "note"}\` for someone already in \`GET ${origin}/api/people\`. Someone not in People yet is added with that name.
   A **400** saying they already have access means it is recorded: skip them. A **403** means your user is not an
   Admin: tell them an Admin has to record access.
4. **Check what you saved:** \`GET ${origin}/api/apps/<appId>/access\` lists who has access.
5. Tell your user that when someone leaves, an Admin marks their access removed and hands their applications over
   on that person's page in App Register (Settings › People); you cannot do that for them.

## Reading what was deployed

When your user asks what was deployed: \`GET ${origin}/api/apps/<appId>/deploy-reports\` lists its deploy reports newest
first, ${DEPLOY_HISTORY_PAGE_DEFAULT} at a time. A production deploy has what it changed (packages added, removed and changed,
and notices resolved). A deploy to another environment changed nothing: its counts are zero, and
\`differencesFromProduction\` says what it ran differently from production. For older ones, call it again with
\`?before=<nextCursor>\`. When it was last deployed: \`GET ${origin}/api/apps/<appId>/last-deployed\` gives the latest
deploy of each environment, production first. Both only read.

## Worked example (fictional): a correct save

${workedExample(origin)}

## When something goes wrong

- **400**: read \`error\`, explain it to your user in plain words, and ask how to fix it.
- **401**: your connection ended; connect again (Step 1).
- **403**: you are not allowed to do that as an agent; ask your user to do it in App Register.
- **422**: an Idempotency-Key was reused for a different change; use a new key for each new change.

The full API reference, for every field and answer: ${origin}/api/openapi.json
`;
}
