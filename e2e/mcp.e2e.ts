import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {expect, test} from '@playwright/test';
import {E2E} from './e2e-config';

/**
 * [89] The MCP server on the built app, reached by the SDK's own client the way an AI assistant reaches it: a token
 * is needed, the tools are listed, and a tool answers the register's JSON. Nothing is written. Fictional data only.
 */

const MCP_URL = new URL('/api/mcp', E2E.baseUrl);

test('AC1: an MCP client connects to /api/mcp with an API key, lists the tools and reads the workspace; without a token it is refused', async () => {
  const signedOut = await fetch(MCP_URL, {method: 'POST', headers: {'content-type': 'application/json', accept: 'application/json, text/event-stream'}, body: '{}'});
  expect(signedOut.status).toBe(401);

  const client = new Client({name: 'e2e assistant', version: '1.0.0'});
  await client.connect(new StreamableHTTPClientTransport(MCP_URL, {requestInit: {headers: {authorization: `Bearer ${process.env.APP_REGISTER_API_KEY}`}}}));
  try {
    const {tools} = await client.listTools();
    expect(tools.map((tool) => tool.name)).toEqual(['current_workspace', 'list_applications', 'add_application', 'record_packages', 'record_access', 'list_notices', 'list_people', 'add_person']);
    const workspace = await client.callTool({name: 'current_workspace', arguments: {}});
    const [content] = workspace.content as {type: string; text: string}[];
    expect(JSON.parse(content.text).workspace).toEqual({id: expect.any(String), name: expect.any(String)});
    const apps = await client.callTool({name: 'list_applications', arguments: {}});
    expect(apps.isError).toBeFalsy();
  } finally {
    await client.close();
  }
});
