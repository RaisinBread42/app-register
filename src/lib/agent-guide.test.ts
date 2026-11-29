import {describe, expect, it} from 'vitest';
import {AGENT_SESSION_MINUTES, API_ROUTES, APP_CSV_COLUMNS, IMPORT_ROW_ACTION, ON_DUPLICATE} from '@/lib/constants';
import {createTestDb} from '@/lib/db/test-db';
import {planAppImport} from '@/lib/services/app-csv';
import {agentGuide} from './agent-guide';

/** [59] The Markdown guide an AI agent follows. */

const ORIGIN = 'https://uat.example.test';
/** The first ```csv block after a heading or label in the guide. */
const csvAfter = (guide: string, marker: string) => /```csv\n([\s\S]*?)```/.exec(guide.slice(guide.indexOf(marker)))?.[1] ?? '';
/** The collection brief, as the agent hands it over (between its four-backtick fences). */
const brief = (guide: string) => /````markdown\n([\s\S]*?)````/.exec(guide)?.[1] ?? '';

describe('[59] AI agent guide', () => {
  it('AC5: tells the agent never to ask for secrets in the chat, to interview its user, and to save only after a yes; the API-key fallback lives in an environment variable', () => {
    const guide = agentGuide(ORIGIN);
    expect(guide).toMatch(/Never ask your user for a password, an API key, a session token or any other secret/);
    expect(guide).toMatch(/never show a token in\s+the chat/);
    expect(guide).toMatch(/Interview your user/);
    expect(guide).toMatch(/Save nothing until your user has seen exactly what you will save and said yes/);
    expect(guide).toMatch(/Shall I save this\?/);
    expect(guide).toContain('environment variable `APP_REGISTER_API_KEY`');
    expect(guide).toMatch(/never paste it in the chat/);
  });

  it('first, without being asked, the agent tests whether it can reach App Register from where it runs and tells its user what it can and cannot do', () => {
    const guide = agentGuide(ORIGIN);
    expect(guide).toMatch(/As soon as your user gives you this file, do Step 0 and report what you found in your first reply\. Do not\s+ask whether to start/);
    const check = guide.indexOf('## Step 0');
    expect(check).toBeGreaterThan(-1);
    expect(check).toBeLessThan(guide.indexOf('## Rules'));
    expect(check).toBeLessThan(guide.indexOf('## Path A'));
    expect(guide).toContain(`\`GET ${ORIGIN}/api/openapi.json\``);
    expect(guide).toMatch(/Test it; do\s+not guess/);
    expect(guide).toMatch(/connecting needs POST requests/);
    expect(guide).toMatch(/I cannot reach App Register from here, so I cannot save anything for you directly/);
    expect(guide).toMatch(/sandbox with no internet access/);
    expect(guide).toMatch(/Never pretend that you saved, connected or checked something\s+you could not/);
  });

  it('when it cannot connect, it hands its user, in the same reply, a brief for another agent that asks for App Register\'s exact columns and no secrets; the results come back to be checked', () => {
    const guide = agentGuide(ORIGIN);
    expect(guide).toMatch(/Give the brief \(B1\) right away/);
    expect(guide).toContain('`app-register-collection-brief.md`');
    const handover = brief(guide);
    expect(handover).toContain('# App Register: application inventory brief');
    expect(handover).toContain(APP_CSV_COLUMNS.join(','));
    for (const column of APP_CSV_COLUMNS) {
      expect(handover).toContain(`| \`${column}\` |`);
    }
    expect(handover).toMatch(/Never collect, copy or show passwords, API keys, tokens or any other secret/);
    expect(handover).toMatch(/Do not guess/);
    expect(handover).toContain('**Details for later**');
    expect(handover).toContain('**Gaps**');
    expect(guide).toMatch(/When your user pastes the results back/);
    expect(guide).toMatch(/Never invent a value/);
  });

  it('when it cannot connect, the CSV it builds has App Register\'s exact columns, and the guide\'s example passes the real import check', async () => {
    const guide = agentGuide(ORIGIN);
    const header = csvAfter(guide, '### B3');
    const example = csvAfter(guide, 'Example (fictional):');
    expect(header.trim()).toBe(APP_CSV_COLUMNS.join(','));
    for (const column of APP_CSV_COLUMNS) {
      expect(guide).toContain(`| \`${column}\` |`);
    }
    const t = await createTestDb();
    const plan = await planAppImport(t.db, t.workspaceId, example, ON_DUPLICATE.skip);
    expect(plan.rows.map((row) => ({action: row.action, errors: row.errors}))).toEqual([
      {action: IMPORT_ROW_ACTION.create, errors: []},
      {action: IMPORT_ROW_ACTION.create, errors: []},
    ]);
    expect(guide).toContain('**Applications › Import CSV**');
  });

  it('every address in the guide is this environment\'s, it names the connection routes and how long a connection lasts, and the agent checks whose session it got before saving', () => {
    const guide = agentGuide(ORIGIN);
    const addresses = guide.match(/https?:\/\/[^\s)`"]+/g) ?? [];
    expect(addresses.length).toBeGreaterThan(5);
    expect(addresses.filter((address) => !address.startsWith(ORIGIN))).toEqual([]);
    expect(guide).toContain(`POST ${ORIGIN}${API_ROUTES.agentConnections}\n`);
    expect(guide).toContain(`POST ${ORIGIN}${API_ROUTES.agentConnections}/token`);
    expect(guide).toContain(`lasts ${AGENT_SESSION_MINUTES} minutes`);
    // Someone who saw the link could approve it in their own workspace: the agent checks whose session it got.
    expect(guide).toContain(`GET ${ORIGIN}/api/sessions/current`);
    expect(guide).toMatch(/If that is not them, or not their workspace, stop, save nothing/);
  });
});
