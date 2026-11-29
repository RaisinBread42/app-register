import {describe, expect, it} from 'vitest';
import {AGENT_SESSION_MINUTES, API_ROUTES} from '@/lib/constants';
import {agentGuide} from './agent-guide';

/** [59] The Markdown guide an AI agent follows. */

const ORIGIN = 'https://uat.example.test';

describe('[59] AI agent guide', () => {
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
