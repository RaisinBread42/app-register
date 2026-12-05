import {readFileSync} from 'node:fs';
import path from 'node:path';
import yaml from 'js-yaml';
import {describe, expect, it} from 'vitest';
import {DEPLOY_ACTION, DEPLOY_KEY_SECRET} from '@/lib/constants';
import {APP_ID_PLACEHOLDER, azurePipelinesStep, githubActionsStep, snippetUrl} from './deploy-snippets';

/** [88] Adversarial: the "Sync on every deploy" steps parse as the pipelines read them, and make the same call. */

const action = yaml.load(readFileSync(path.join(process.cwd(), DEPLOY_ACTION.path, 'action.yml'), 'utf8')) as {
  inputs: Record<string, {default?: string}>;
  runs: {steps: {env: Record<string, string>}[]};
};

describe('[88] adversarial: deploy steps', () => {
  it('ADV88-D1 holds: both steps are valid YAML with the pinned SHA, an https address, the key only from a secret, and the same values the action sends', () => {
    const values = {url: snippetUrl('https://register.harbour.example'), appId: APP_ID_PLACEHOLDER};
    const [github] = yaml.load(githubActionsStep(values)) as {uses: string; 'continue-on-error': boolean; with: Record<string, string>}[];
    expect(github.uses).toBe(`${DEPLOY_ACTION.repository}/${DEPLOY_ACTION.path}@${DEPLOY_ACTION.sha}`);
    expect(github['continue-on-error']).toBe(true);
    expect(github.with).toEqual({url: 'https://register.harbour.example', 'api-key': `\${{ secrets.${DEPLOY_KEY_SECRET} }}`, 'app-id': APP_ID_PLACEHOLDER, environment: 'production', component: 'main'});

    const [azure] = yaml.load(azurePipelinesStep(values)) as {script: string; continueOnError: boolean; env: Record<string, string>}[];
    expect(azure.continueOnError).toBe(true);
    expect(azure.script).toBe(`node ${DEPLOY_ACTION.script}`);
    // Every variable the action's step sets, with the same value where the action has a fixed one.
    expect(Object.keys(azure.env).sort()).toEqual(Object.keys(action.runs.steps[0].env).sort());
    expect(azure.env.APP_REGISTER_URL).toBe('https://register.harbour.example');
    expect(azure.env[DEPLOY_KEY_SECRET]).toBe(`$(${DEPLOY_KEY_SECRET})`);
    expect(azure.env.DEPLOY_ENVIRONMENT).toBe(action.inputs.environment.default);
    expect(azure.env.DEPLOY_COMPONENT).toBe(action.inputs.component.default);
    expect(azure.env.DEPLOY_LOCKFILE).toBe(action.inputs.lockfile.default);
    for (const step of [githubActionsStep(values), azurePipelinesStep(values)]) {
      expect(step).not.toMatch(/http:\/\//);
      expect(step).not.toMatch(/ard_|ark_|github_pat_/);
    }
  });
});
