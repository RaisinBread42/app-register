import {spawnSync} from 'node:child_process';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {afterEach, describe, expect, it} from 'vitest';

/**
 * [127] scripts/uat-clamav-sidecar.sh against a fake `az` that holds one container app in a JSON file, so the guard
 * around the PATCH is proved without Azure. FAKE_PATCH says what the fake service does with the PATCH: `merge` (JSON
 * Merge Patch: only the containers change), `drop-secrets` or `drop-ingress` (the merge, and it loses those too), or
 * `refuse`. Fictional values only.
 */

const SCRIPT = path.resolve(__dirname, '../../scripts/uat-clamav-sidecar.sh');
const ENV = {
  AZURE_SUBSCRIPTION_ID: 'sub-1',
  RESOURCE_GROUP: 'rg-uat',
  APP_NAME: 'appreg-uat',
  APP_CONTAINER: 'app',
  ACR_NAME: 'acr',
  CLAMAV_IMAGE: 'clamav:1.4.3',
  CLAMAV_CONTAINER: 'clamav',
  ARM_API_VERSION: '2024-03-01',
};
const SECRETS = [
  {name: 'database-url', value: 'fictional-database-url-4f1c'},
  {name: 'ui-api-key', value: 'fictional-api-key-9b2e'},
];
const APP = {
  name: 'app',
  image: 'acr.azurecr.io/app-register:abc123',
  resources: {cpu: 0.25, memory: '0.5Gi'},
  env: [
    {name: 'DATABASE_URL', secretRef: 'database-url'},
    {name: 'NODE_ENV', value: 'production'},
  ],
};
const CLAMAV = {name: 'clamav', image: 'acr.azurecr.io/clamav:1.4.3', resources: {cpu: 1.5, memory: '3Gi'}};

// A container app as ARM holds it. GET answers with secret names only, as Azure does; `secret list --show-values`
// answers with the values. It also records the saved copy's permissions when the script writes it.
const FAKE_AZ = `#!/usr/bin/env node
const fs = require('node:fs');
const dir = process.env.FAKE_AZ_DIR;
const args = process.argv.slice(2);
const arg = (flag) => args[args.indexOf(flag) + 1];
const state = JSON.parse(fs.readFileSync(dir + '/app.json', 'utf8'));
const configuration = state.properties.configuration;
const save = () => fs.writeFileSync(dir + '/app.json', JSON.stringify(state));
const command = args.slice(0, 3).join(' ');
fs.appendFileSync(dir + '/calls.jsonl', JSON.stringify(args) + '\\n');
if (args[0] === 'rest' && arg('--method') === 'GET') {
  const secrets = configuration.secrets.map(({name}) => ({name}));
  process.stdout.write(JSON.stringify({...state, properties: {...state.properties, configuration: {...configuration, secrets}}}));
} else if (args[0] === 'rest' && arg('--method') === 'PATCH') {
  if (process.env.FAKE_PATCH === 'refuse') {
    console.error('Bad Request');
    process.exit(1);
  }
  state.properties.template.containers = JSON.parse(arg('--body')).properties.template.containers;
  if (process.env.FAKE_PATCH === 'drop-secrets') configuration.secrets = [];
  if (process.env.FAKE_PATCH === 'drop-ingress') delete configuration.ingress;
  save();
} else if (command === 'containerapp secret list') {
  const showValues = args.includes('--show-values');
  if (showValues) fs.writeFileSync(dir + '/copy-mode', (fs.statSync(process.env.SECRETS_FILE).mode & 0o777).toString(8));
  process.stdout.write(JSON.stringify(configuration.secrets.map(({name, value}) => (showValues ? {name, value} : {name}))));
} else if (command === 'containerapp secret set') {
  const [name, ...value] = arg('--secrets').split('=');
  configuration.secrets.push({name, value: value.join('=')});
  save();
} else {
  console.error('fake az: unexpected call: ' + args.join(' '));
  process.exit(2);
}
`;

function uatApp(containers: object[] = [APP]) {
  return {
    location: 'UK South',
    properties: {
      provisioningState: 'Succeeded',
      configuration: {
        ingress: {fqdn: 'appreg-uat.example.azurecontainerapps.io', targetPort: 3000, external: true},
        registries: [{server: 'acr.azurecr.io', identity: '/fictional/identities/appreg-uat-identity'}],
        secrets: SECRETS,
      },
      template: {containers},
    },
  };
}
type App = ReturnType<typeof uatApp>;

let dir: string;

function run(app: App, patch = 'merge') {
  dir = mkdtempSync(path.join(tmpdir(), 'clamav-sidecar-'));
  mkdirSync(path.join(dir, 'bin'));
  writeFileSync(path.join(dir, 'bin', 'az'), FAKE_AZ, {mode: 0o755});
  writeFileSync(path.join(dir, 'app.json'), JSON.stringify(app));
  const secretsFile = path.join(dir, 'secrets.json');
  const result = spawnSync('bash', [SCRIPT], {
    encoding: 'utf8',
    env: {...process.env, ...ENV, PATH: `${path.join(dir, 'bin')}:${process.env.PATH}`, FAKE_AZ_DIR: dir, FAKE_PATCH: patch, SECRETS_FILE: secretsFile},
  });
  const read = (name: string) => readFileSync(path.join(dir, name), 'utf8');
  return {
    code: result.status,
    lines: `${result.stdout}${result.stderr}`.split('\n'),
    calls: read('calls.jsonl').trim().split('\n').map((line) => JSON.parse(line) as string[]),
    app: JSON.parse(read('app.json')) as App,
    copyMode: existsSync(path.join(dir, 'copy-mode')) ? read('copy-mode') : null,
    isCopyLeft: existsSync(secretsFile),
  };
}

const valueOf = (call: string[], flag: string) => call[call.indexOf(flag) + 1];
const patches = (calls: string[][]) => calls.filter((call) => call[0] === 'rest' && valueOf(call, '--method') === 'PATCH');

describe('[127] UAT ClamAV sidecar', () => {
  afterEach(() => rmSync(dir, {recursive: true, force: true}));

  it('AC1: with no clamav container, one PATCH sends only location and the containers: the app as it was, plus clamav from the registry at 1.5 vCPU / 3Gi', () => {
    const result = run(uatApp());
    const [patch, ...others] = patches(result.calls);
    expect({code: result.code, others}).toEqual({code: 0, others: []});
    expect(valueOf(patch, '--url')).toBe(
      'https://management.azure.com/subscriptions/sub-1/resourceGroups/rg-uat/providers/Microsoft.App/containerApps/appreg-uat?api-version=2024-03-01',
    );
    expect(JSON.parse(valueOf(patch, '--body'))).toEqual({location: 'UK South', properties: {template: {containers: [APP, CLAMAV]}}});
    expect(result.app.properties.configuration).toEqual(uatApp().properties.configuration);
  });

  it('AC3: with clamav already beside the app, it sends no PATCH and never reads the secrets', () => {
    const result = run(uatApp([APP, CLAMAV]));
    expect(result.code).toBe(0);
    expect(result.calls).toEqual([['rest', '--method', 'GET', '--url', expect.stringContaining('api-version=2024-03-01'), '-o', 'json']]);
  });

  it('AC4: a secret the PATCH loses is put back from the saved copy, and the run fails naming it', () => {
    const result = run(uatApp(), 'drop-secrets');
    expect(result.code).toBe(1);
    expect(result.app.properties.configuration.secrets).toEqual(SECRETS);
    expect(result.lines).toContain('::error::The PATCH lost secrets; restored from the saved copy: database-url ui-api-key. Check the app, then run the deploy again.');
  });

  it('AC4: a PATCH that changes the ingress fails the run loudly', () => {
    const result = run(uatApp(), 'drop-ingress');
    expect(result.code).toBe(1);
    expect(result.lines.some((line) => line.startsWith('::error::The PATCH changed the ingress, registries or app env names.'))).toBe(true);
  });

  it('a refused PATCH fails the run, and the secrets are checked and left alone', () => {
    const result = run(uatApp(), 'refuse');
    expect(result.code).toBe(1);
    expect(result.lines).toContain('::error::The PATCH that adds clamav was refused or failed.');
    expect(result.calls.filter((call) => call.slice(0, 3).join(' ') === 'containerapp secret set')).toEqual([]);
  });

  it('security: the saved copy is 0600 and deleted afterwards; each secret value is masked before anything else is printed and is on no other line', () => {
    const result = run(uatApp(), 'drop-secrets');
    expect({copyMode: result.copyMode, isCopyLeft: result.isCopyLeft}).toEqual({copyMode: '600', isCopyLeft: false});
    expect(result.lines.slice(0, SECRETS.length)).toEqual(SECRETS.map(({value}) => `::add-mask::${value}`));
    for (const {value} of SECRETS) {
      expect(result.lines.filter((line) => line.includes(value))).toEqual([`::add-mask::${value}`]);
    }
  });
});
