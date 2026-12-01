import {describe, expect, it} from 'vitest';
import {AGENT_SESSION_MINUTES, API_ROUTES} from '@/lib/constants';
import {openApiSpec} from '@/lib/api/openapi';
import {agentGuide, GUIDE_EXAMPLE} from './agent-guide';

/** [59] The Markdown guide an AI agent follows. */

const ORIGIN = 'https://uat.example.test';
type ObjectSchema = {properties: Record<string, unknown>};
const schemas = openApiSpec.components.schemas as unknown as Record<string, ObjectSchema>;
const relationshipBody = (openApiSpec.paths['/api/apps/{id}/relationships'].post.requestBody.content['application/json'].schema as unknown) as ObjectSchema;

/** The JSON field names the guide quotes in one save step (from its label to the next numbered step). */
function fieldsIn(guide: string, label: string): string[] {
  const rest = guide.slice(guide.indexOf(label) + label.length);
  const step = rest.slice(0, rest.search(/\n {3}\d\. |\n\d\. /));
  // A quoted word after a colon is a value ("verification": "person"), not a field.
  return [...new Set([...step.matchAll(/(?<!:\s?)"([a-zA-Z]+)"/g)].map((match) => match[1]))];
}

describe('[59] AI agent guide', () => {
  it('[79] AC7: explains how to record access found in Azure or Cloudflare, read only, with fields the API accepts, and what only an Admin can do in App Register', () => {
    const guide = agentGuide(ORIGIN);
    const section = guide.slice(guide.indexOf('## Recording who has access (for example in Azure or Cloudflare)'), guide.indexOf('## Worked example'));
    expect(section).toMatch(/In Azure: the role\s+assignments/);
    expect(section).toMatch(/In Cloudflare: the account's\s+members/);
    expect(section).toMatch(/Never grant,\s+change or remove access there yourself/);
    expect(section).toContain(`POST ${ORIGIN}/api/apps/<appId>/access`);
    const accessBody = openApiSpec.paths['/api/apps/{id}/access'].post.requestBody.content['application/json'].schema as unknown as ObjectSchema;
    const fields = [...new Set([...section.matchAll(/(?<!:\s?)"([a-zA-Z]+)"/g)].map((match) => match[1]))];
    expect(fields).toEqual(expect.arrayContaining(['email', 'name', 'note', 'personId']));
    expect(fields.filter((field) => !(field in accessBody.properties))).toEqual([]);
    expect(section).toMatch(/Show your user one summary\*\* and save only after a yes/);
    expect(section).toMatch(/marks their access removed and hands their applications over/);
  });


  it('AC5: tells the agent never to ask for secrets in the chat, to interview its user, and to save only after a yes; the API-key fallback lives in an environment variable', () => {
    const guide = agentGuide(ORIGIN);
    expect(guide).toMatch(/Never ask your user for a password, an API key, a session token or any other secret/);
    expect(guide).toMatch(/never show a token in\s+the chat/);
    expect(guide).toMatch(/interview your user/i);
    expect(guide).toMatch(/Save nothing until your user has seen exactly what you will save and said yes/);
    expect(guide).toMatch(/Shall I save this\?/);
    expect(guide).toContain('environment variable `APP_REGISTER_API_KEY`');
    expect(guide).toMatch(/never paste it in the chat/);
  });

  it('first, without being asked, the agent tests whether it can reach App Register; if it cannot, it says why, says what to use instead, and stops (no workaround)', () => {
    const guide = agentGuide(ORIGIN);
    expect(guide).toMatch(/As soon as your user gives you this file, do Step 0 and report what you found in your first reply\. Do not\s+ask whether to start/);
    expect(guide.indexOf('## Step 0')).toBeLessThan(guide.indexOf('## Rules'));
    expect(guide).toContain(`\`GET ${ORIGIN}/api/openapi.json\``);
    expect(guide).toMatch(/Test it; do not guess/);
    expect(guide).toMatch(/connecting needs POST requests/);
    expect(guide).toMatch(/I cannot reach App Register from here, so I cannot add your applications/);
    expect(guide).toMatch(/sandbox with no internet access/);
    expect(guide).toMatch(/give it this same file\."\* \*\*Then stop\.\*\*/);
    expect(guide).not.toMatch(/CSV/);
  });

  it('one project is one application: its hosting, repository, dependencies and the services it calls are recorded on it, and a supplier becomes an application only when the user asks', () => {
    const guide = agentGuide(ORIGIN);
    expect(guide).toMatch(/One project is one application/);
    expect(guide).toMatch(/where it runs .*: its \*\*hosting\*\*/);
    expect(guide).toMatch(/where its code lives .*: its \*\*repository URL\*\*/);
    expect(guide).toMatch(/its software packages: its \*\*dependencies\*\*/);
    expect(guide).toMatch(/the services and APIs it calls[\s\S]*?: its \*\*relationships\*\*, by name/);
    expect(guide).toMatch(/Add a supplier as an application of its own \*\*only when your user asks\*\*/);
    expect(guide).toMatch(/update an existing application instead of adding a\s+second one/);
  });

  it('a worked example shows one project saved as one application with its hosting, dependencies and relationships, names the services that are not applications, and the agent checks its plan and what it saved', () => {
    const guide = agentGuide(ORIGIN);
    const example = guide.slice(guide.indexOf('## Worked example (fictional): a correct save'));
    expect(example).toContain(JSON.stringify(GUIDE_EXAMPLE.app, null, 2).split('\n')[1].trim());
    for (const relationship of GUIDE_EXAMPLE.relationships) {
      expect(example).toContain(`"targetName":"${relationship.targetName}"`);
    }
    expect(example).toContain(`**Not these:** ${GUIDE_EXAMPLE.notApplications.map((name) => `"${name}"`).join(', ')} are **not** applications`);
    expect(guide).toMatch(/\*\*Check your plan\*\* before you show it/);
    expect(guide).toMatch(/Is there exactly one application for each project your user named, and no other\?/);
    expect(guide).toMatch(/\*\*Check what you saved:\*\*/);
    expect(guide).toMatch(/to make sure no other application was added/);
  });

  it('the agent finds what it can itself first, reading the names of settings but never a secret\'s value, and asks only for the rest', () => {
    const guide = agentGuide(ORIGIN);
    expect(guide.indexOf('## Step 2: find out what you can yourself')).toBeLessThan(guide.indexOf('## Step 3: interview your user for what you could not find'));
    expect(guide).toContain('`git remote get-url origin`');
    expect(guide).toMatch(/Read names only/);
    expect(guide).toMatch(/never copy, show or send a secret's value/);
  });

  it('every field the guide tells the agent to send exists in the API, and the cost is sent in cents', () => {
    const guide = agentGuide(ORIGIN);
    const app = fieldsIn(guide, '**The application:**');
    expect(app).toEqual(expect.arrayContaining(['name', 'kind', 'ownerId', 'vendor', 'costCents', 'environments']));
    expect(app.filter((field) => !(field in schemas.AppInput.properties))).toEqual([]);
    expect(fieldsIn(guide, '**Hosting:**').filter((field) => !(field in schemas.HostingInput.properties))).toEqual([]);
    expect(fieldsIn(guide, '**Contract**').filter((field) => !(field in schemas.ContractInput.properties))).toEqual([]);
    expect(fieldsIn(guide, '**Relationships:**').filter((field) => !(field in relationshipBody.properties))).toEqual([]);
    expect(guide).toContain('`costCents` is whole cents: 1200.50 is `120050`');
  });

  it('every address in the guide is this environment\'s, it names the connection routes and how long a connection lasts, and the agent checks whose session it got before saving', () => {
    const guide = agentGuide(ORIGIN);
    const addresses = guide.match(/https?:\/\/[^\s)`"]+/g) ?? [];
    expect(addresses.length).toBeGreaterThan(5);
    // The worked example's fictional repository is on example.com; every other address is this environment's.
    expect(addresses.filter((address) => !address.startsWith(ORIGIN) && new URL(address).hostname !== 'git.example.com')).toEqual([]);
    expect(guide).toContain(`POST ${ORIGIN}${API_ROUTES.agentConnections}\n`);
    expect(guide).toContain(`POST ${ORIGIN}${API_ROUTES.agentConnections}/token`);
    expect(guide).toContain(`lasts ${AGENT_SESSION_MINUTES} minutes`);
    // Someone who saw the link could approve it in their own workspace: the agent checks whose session it got.
    expect(guide).toContain(`GET ${ORIGIN}/api/sessions/current`);
    expect(guide).toMatch(/If that is not them, or not their workspace, stop, save nothing/);
  });

  it('[81] AC4: the agent says the workspace name from GET /api/workspace and gets a yes before saving anything; one connection is one workspace, so it connects again for another', () => {
    const guide = agentGuide(ORIGIN);
    expect(guide).toContain(`GET ${ORIGIN}${API_ROUTES.workspace}\``);
    expect(guide).toMatch(/I will save into\s+the workspace <workspace\.name>\. Is that the right one\?"\* Save nothing until they say yes/);
    expect(guide).toMatch(/One connection is one workspace\.\*\* You cannot switch workspace or create one\. To work in another workspace, ask\s+your user to connect you again/);
    expect(guide.indexOf(API_ROUTES.workspace + '`')).toBeLessThan(guide.indexOf('## Step 4'));
  });
});
