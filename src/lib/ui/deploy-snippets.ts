import {DEPLOY_ACTION, DEPLOY_KEY_SECRET, EXAMPLE_REGISTER_URL, GITHUB_WEB_URL, HTTPS_PROTOCOL} from '@/lib/constants';

/**
 * [88] The CI step that sends a deploy report ([85]), as Settings › Sources and syncing shows it to copy: the GitHub
 * Actions step (the composite action pinned to a full commit SHA) and the Azure Pipelines step that runs the same script
 * with the same variables. docs/api.md shows both with its example values, and `deploy-snippets.test.ts` holds them equal.
 */

export type SnippetValues = {url: string; appId: string};

/** What the page puts in the app id: each application's own id is the last part of its page address. */
export const APP_ID_PLACEHOLDER = '<application id>';

/** Whether this App Register's address is https; an address that does not parse is not. */
export function isHttpsOrigin(origin: string): boolean {
  return URL.canParse(origin) && new URL(origin).protocol === HTTPS_PROTOCOL;
}

/** The address the step sends the key to: this App Register's own when it is https, else an example (the step refuses http). */
export function snippetUrl(origin: string): string {
  return isHttpsOrigin(origin) ? origin : EXAMPLE_REGISTER_URL;
}

/** The script at the pinned commit, for a pipeline that keeps a copy of it (Azure Pipelines). */
export function deployScriptUrl(): string {
  return `${GITHUB_WEB_URL}/${DEPLOY_ACTION.repository}/blob/${DEPLOY_ACTION.sha}/${DEPLOY_ACTION.path}/${DEPLOY_ACTION.script}`;
}

/**
 * [128] The environment line's comment: a pipeline that deploys to uat or staging must say so, or its report counts as
 * production and changes the application's packages.
 */
const ENVIRONMENT_HINT = '# set to the environment this pipeline deploys to: production, uat, staging…';
/** [153] The key line's comment: a job reads an environment's secrets only when it names that environment. */
const KEY_HINT = "# a repository secret; an environment secret needs the job's environment: <name>";

export function githubActionsStep({url, appId}: SnippetValues): string {
  return [
    '- name: Tell App Register what was deployed',
    `  uses: ${DEPLOY_ACTION.repository}/${DEPLOY_ACTION.path}@${DEPLOY_ACTION.sha} # a full commit SHA, never a branch`,
    '  continue-on-error: true # a register outage never fails a deploy',
    '  with:',
    `    url: ${url}`,
    `    api-key: \${{ secrets.${DEPLOY_KEY_SECRET} }} ${KEY_HINT}`,
    `    app-id: ${appId}`,
    `    environment: production ${ENVIRONMENT_HINT}`,
    '    component: main # one name per pipeline when several deploy this application',
  ].join('\n');
}

export function azurePipelinesStep({url, appId}: SnippetValues): string {
  return [
    `- script: node ${DEPLOY_ACTION.script}`,
    '  displayName: Tell App Register what was deployed',
    '  continueOnError: true',
    '  env:',
    `    APP_REGISTER_URL: ${url}`,
    `    ${DEPLOY_KEY_SECRET}: $(${DEPLOY_KEY_SECRET}) # a secret pipeline variable`,
    `    APP_REGISTER_APP_ID: ${appId}`,
    '    DEPLOY_BUILD_ID: $(Build.BuildId)',
    `    DEPLOY_ENVIRONMENT: production ${ENVIRONMENT_HINT}`,
    '    DEPLOY_COMPONENT: main',
    '    DEPLOY_COMMIT: $(Build.SourceVersion)',
    '    DEPLOY_BRANCH: $(Build.SourceBranchName)',
    '    DEPLOY_LOCKFILE: package-lock.json',
  ].join('\n');
}
