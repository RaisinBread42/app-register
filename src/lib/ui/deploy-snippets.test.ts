import {readFileSync} from 'node:fs';
import path from 'node:path';
import {describe, expect, it} from 'vitest';
import {DEPLOY_ACTION} from '@/lib/constants';
import {azurePipelinesStep, githubActionsStep, snippetUrl} from './deploy-snippets';

/** [88] AC3: the "Sync on every deploy" steps are the ones docs/api.md documents, pinned and https only, and both make the same call. */

const read = (file: string) => readFileSync(path.join(process.cwd(), file), 'utf8');
/** docs/api.md's example values. */
const DOCS_EXAMPLE = {url: 'https://register.example.com', appId: '3f6c2a1e-0000-4000-8000-000000000000'};

describe('[88] the deploy steps on Sources and syncing', () => {
  it('AC3: the GitHub Actions step is the documented one, pinned to a full commit SHA and https only; the Azure Pipelines step sets every variable the action sets', () => {
    const docs = read('docs/api.md');
    expect(docs).toContain(githubActionsStep(DOCS_EXAMPLE));
    expect(docs).toContain(azurePipelinesStep(DOCS_EXAMPLE));

    const step = githubActionsStep({url: snippetUrl('https://register.harbour.example'), appId: '<application id>'});
    expect(step).toMatch(new RegExp(`uses: ${DEPLOY_ACTION.repository}/${DEPLOY_ACTION.path}@[0-9a-f]{40} `));
    expect(step).toContain('url: https://register.harbour.example\n');
    // This App Register on plain http: the step would refuse it, so the page shows an https example instead.
    expect(snippetUrl('http://localhost:3100')).toBe('https://register.example.com');
    // A request with no usable host gives an address that does not parse: the example, never an error page.
    expect(snippetUrl('http://')).toBe('https://register.example.com');

    // The same call: the action's script with the variables the action passes it, each one set in the Azure Pipelines step.
    const action = read(`${DEPLOY_ACTION.path}/action.yml`);
    const variables = [...action.matchAll(/^ {8}([A-Z_]+): /gm)].map((match) => match[1]);
    expect(variables).toHaveLength(9); // [150] DEPLOY_BRANCH is the ninth
    const pipeline = azurePipelinesStep(DOCS_EXAMPLE);
    expect(variables.filter((variable) => !pipeline.includes(`\n    ${variable}: `))).toEqual([]);
    expect(action).toContain(`run: node "$GITHUB_ACTION_PATH/${DEPLOY_ACTION.script}"`);
    expect(pipeline).toContain(`- script: node ${DEPLOY_ACTION.script}\n`);
  });

  it('[128] AC7: neither step leads a non-production pipeline to report as production: the environment line says to set it to the environment that pipeline deploys to', () => {
    const hint = '# set to the environment this pipeline deploys to: production, uat, staging…';
    const environmentLine = (step: string, name: string) => step.split('\n').find((line) => line.trimStart().startsWith(`${name}: `));
    expect(environmentLine(githubActionsStep(DOCS_EXAMPLE), 'environment')).toBe(`    environment: production ${hint}`);
    expect(environmentLine(azurePipelinesStep(DOCS_EXAMPLE), 'DEPLOY_ENVIRONMENT')).toBe(`    DEPLOY_ENVIRONMENT: production ${hint}`);
  });

  it("[153] AC3: the GitHub Actions step's key line says an environment secret needs the job to name its environment", () => {
    const keyLine = githubActionsStep(DOCS_EXAMPLE)
      .split('\n')
      .find((line) => line.trimStart().startsWith('api-key: '));
    expect(keyLine).toBe("    api-key: ${{ secrets.APP_REGISTER_DEPLOY_KEY }} # a repository secret; an environment secret needs the job's environment: <name>");
  });
});
