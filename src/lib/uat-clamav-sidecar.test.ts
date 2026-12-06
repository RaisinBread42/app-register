import {spawnSync} from 'node:child_process';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {afterEach, describe, expect, it} from 'vitest';

/**
 * [127] scripts/uat-clamav-sidecar.sh against a fake `az` that holds one container app in a JSON file, so the guard
 * around the PATCH is proved without Azure. FAKE_PATCH says what the fake service does wrong on the first PATCH (on
 * every PATCH with FAKE_PATCH_EVERY): lose the secrets, the ingress, the secret-backed env or the secret values, reset
 * the scale, lose the secrets and then fail the next read, or refuse. Without it the PATCH is a JSON Merge Patch: only
 * the containers change. Fictional values only.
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
const CLAMAV = {name: 'clamav', image: 'acr.azurecr.io/clamav:1.4.3', env: [{name: 'FRESHCLAM_CHECKS', value: '12'}], resources: {cpu: 1.5, memory: '3Gi'}};

// A container app as ARM holds it. GET answers with secret names only, as Azure does; `secret list --show-values`
// answers with the values, and records the permissions of the script's copies at that moment.
const FAKE_AZ = `#!/usr/bin/env node
const fs = require('node:fs');
const dir = process.env.FAKE_AZ_DIR;
const mode = process.env.FAKE_PATCH;
const args = process.argv.slice(2);
const arg = (flag) => args[args.indexOf(flag) + 1];
const mark = (name) => fs.writeFileSync(dir + '/' + name, '');
const marked = (name) => fs.existsSync(dir + '/' + name);
const state = JSON.parse(fs.readFileSync(dir + '/app.json', 'utf8'));
const configuration = state.properties.configuration;
const template = state.properties.template;
const save = () => fs.writeFileSync(dir + '/app.json', JSON.stringify(state));
const command = args.slice(0, 3).join(' ');
fs.appendFileSync(dir + '/calls.jsonl', JSON.stringify(args) + '\\n');
const DAMAGE = {
  'drop-secrets': () => { configuration.secrets = []; },
  'drop-ingress': () => { delete configuration.ingress; },
  'blank-secret-env': () => {
    for (const c of template.containers) c.env = (c.env || []).map((e) => (e.secretRef ? {name: e.name, value: ''} : e));
  },
  'blank-secret-values': () => { configuration.secrets = configuration.secrets.map(({name}) => ({name, value: ''})); },
  'reset-scale': () => { template.scale = {minReplicas: 0, maxReplicas: 10}; },
  'recompute-ephemeral-storage': () => {
    for (const c of template.containers) c.resources = {...c.resources, ephemeralStorage: '8Gi'};
  },
  'drop-secrets-then-unreadable': () => { configuration.secrets = []; },
};
if (args[0] === 'rest' && arg('--method') === 'GET') {
  const secrets = configuration.secrets.map(({name}) => ({name}));
  process.stdout.write(JSON.stringify({...state, properties: {...state.properties, configuration: {...configuration, secrets}}}));
} else if (args[0] === 'rest' && arg('--method') === 'PATCH') {
  if (mode === 'refuse') {
    console.error('Bad Request');
    process.exit(1);
  }
  const sent = JSON.parse(arg('--body')).properties.template;
  template.containers = sent.containers;
  if (sent.scale) template.scale = sent.scale;
  if (DAMAGE[mode] && (!marked('patched') || process.env.FAKE_PATCH_EVERY)) DAMAGE[mode]();
  mark('patched');
  save();
} else if (command === 'containerapp secret list') {
  if (mode === 'drop-secrets-then-unreadable' && marked('patched') && !marked('read-failed')) {
    mark('read-failed');
    console.error('(TransientError) the service is busy');
    process.exit(1);
  }
  const copies = [process.env.SECRETS_FILE, process.env.SECRETS_FILE + '.after'].filter((file) => fs.existsSync(file));
  fs.appendFileSync(dir + '/copy-modes', copies.map((file) => (fs.statSync(file).mode & 0o777).toString(8) + '\\n').join(''));
  const showValues = args.includes('--show-values');
  process.stdout.write(JSON.stringify(configuration.secrets.map(({name, value}) => (showValues ? {name, value} : {name}))));
} else if (command === 'containerapp secret set') {
  const [name, ...value] = arg('--secrets').split('=');
  configuration.secrets = [...configuration.secrets.filter((secret) => secret.name !== name), {name, value: value.join('=')}];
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
      template: {containers, scale: {minReplicas: 1, maxReplicas: 1}},
    },
  };
}
type App = ReturnType<typeof uatApp>;

let dir: string;

function run(app: App, patch = '', isEveryPatch = false) {
  dir = mkdtempSync(path.join(tmpdir(), 'clamav-sidecar-'));
  mkdirSync(path.join(dir, 'bin'));
  writeFileSync(path.join(dir, 'bin', 'az'), FAKE_AZ, {mode: 0o755});
  writeFileSync(path.join(dir, 'app.json'), JSON.stringify(app));
  const secretsFile = path.join(dir, 'secrets.json');
  const result = spawnSync('bash', [SCRIPT], {
    encoding: 'utf8',
    env: {
      ...process.env,
      ...ENV,
      PATH: `${path.join(dir, 'bin')}:${process.env.PATH}`,
      FAKE_AZ_DIR: dir,
      FAKE_PATCH: patch,
      FAKE_PATCH_EVERY: isEveryPatch ? '1' : '',
      SECRETS_FILE: secretsFile,
    },
  });
  const read = (name: string) => (existsSync(path.join(dir, name)) ? readFileSync(path.join(dir, name), 'utf8') : '');
  const final = JSON.parse(read('app.json')) as App;
  return {
    code: result.status,
    lines: `${result.stdout}${result.stderr}`.split('\n'),
    calls: read('calls.jsonl').trim().split('\n').map((line) => JSON.parse(line) as string[]),
    app: final,
    secrets: [...final.properties.configuration.secrets].sort((a, b) => a.name.localeCompare(b.name)),
    copyModes: read('copy-modes').split('\n').filter(Boolean),
    isCopyLeft: existsSync(secretsFile) || existsSync(`${secretsFile}.after`),
  };
}

const valueOf = (call: string[], flag: string) => call[call.indexOf(flag) + 1];
const patches = (calls: string[][]) => calls.filter((call) => call[0] === 'rest' && valueOf(call, '--method') === 'PATCH');
const secretSets = (calls: string[][]) => calls.filter((call) => call.slice(0, 3).join(' ') === 'containerapp secret set');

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

  it('AC3: with clamav already beside the app on the same image and environment, it sends no PATCH and never reads the secrets', () => {
    const result = run(uatApp([APP, CLAMAV]));
    expect(result.code).toBe(0);
    expect(result.calls).toEqual([['rest', '--method', 'GET', '--url', expect.stringContaining('api-version=2024-03-01'), '-o', 'json']]);
  });

  it('AC3: a new CLAMAV_IMAGE swaps the clamav container through the same guarded PATCH, the app as it was', () => {
    const result = run(uatApp([APP, {...CLAMAV, image: 'acr.azurecr.io/clamav:1.4.2'}]));
    const [patch, ...others] = patches(result.calls);
    expect({code: result.code, others}).toEqual({code: 0, others: []});
    expect(JSON.parse(valueOf(patch, '--body')).properties.template.containers).toEqual([APP, CLAMAV]);
  });

  it('[142] AC3: clamav on the same image without FRESHCLAM_CHECKS gets it through the same guarded PATCH, the app as it was', () => {
    const {env, ...withoutEnv} = CLAMAV;
    expect(env).toHaveLength(1);
    const result = run(uatApp([APP, withoutEnv]));
    const [patch, ...others] = patches(result.calls);
    expect({code: result.code, others}).toEqual({code: 0, others: []});
    expect(JSON.parse(valueOf(patch, '--body')).properties.template.containers).toEqual([APP, CLAMAV]);
    expect(result.app.properties.configuration).toEqual(uatApp().properties.configuration);
  });

  it('[142] a clamav FRESHCLAM_CHECKS set to another value is set back to 12', () => {
    const result = run(uatApp([APP, {...CLAMAV, env: [{name: 'FRESHCLAM_CHECKS', value: '1'}]}]));
    expect(result.code).toBe(0);
    expect(result.app.properties.template.containers).toEqual([APP, CLAMAV]);
  });

  it('[142] review: an env entry Azure answers with extra fields (a null secretRef beside the value) is no change: no PATCH', () => {
    const result = run(uatApp([APP, {...CLAMAV, env: [{name: 'FRESHCLAM_CHECKS', value: '12', secretRef: null}]}]));
    expect(result.code).toBe(0);
    expect(patches(result.calls)).toEqual([]);
  });

  it('AC4: secrets the PATCH loses are set again from the saved copy, and the run fails naming them', () => {
    const result = run(uatApp(), 'drop-secrets');
    expect(result.code).toBe(1);
    expect(result.secrets).toEqual(SECRETS);
    expect(result.lines).toContain(
      '::error::Secrets were not as saved after the PATCH (database-url, ui-api-key). Every saved secret was set again, and they now match.',
    );
  });

  it('AC4 (review, PROVED): secret values the PATCH blanks, names kept, are set again from the saved copy, and the run fails', () => {
    const result = run(uatApp(), 'blank-secret-values');
    expect(result.code).toBe(1);
    expect(result.secrets).toEqual(SECRETS);
    expect(result.lines).toContain(
      '::error::Secrets were not as saved after the PATCH (database-url, ui-api-key). Every saved secret was set again, and they now match.',
    );
  });

  it('AC4 (review, PROVED): when the secrets cannot be read after a PATCH that lost them, they are still set again before the copy is deleted', () => {
    const result = run(uatApp(), 'drop-secrets-then-unreadable');
    expect({code: result.code, secrets: result.secrets, isCopyLeft: result.isCopyLeft}).toEqual({code: 1, secrets: SECRETS, isCopyLeft: false});
    expect(result.lines).toContain(
      '::error::Secrets were not as saved after the PATCH (could not be read). Every saved secret was set again, and they now match.',
    );
  });

  it('AC4 (review, PROVED): an app container the PATCH changes (secret-backed env blanked) is put back by a second PATCH with the saved one', () => {
    const result = run(uatApp(), 'blank-secret-env');
    expect(result.code).toBe(0);
    expect(result.app.properties.template.containers).toEqual([APP, CLAMAV]);
    expect(patches(result.calls)).toHaveLength(2);
    expect(result.lines).toContain('::warning::The PATCH changed the app container (env). Sending the saved ones back.');
  });

  it('AC4: a scale the PATCH keeps changing fails the run, naming the fields and what a person must check', () => {
    const result = run(uatApp(), 'reset-scale', true);
    expect(result.code).toBe(1);
    expect(result.lines).toContain(
      '::error::The PATCH changed the scale (maxReplicas, minReplicas), and sending the saved ones back did not fix it. A person must check appreg-uat in the Azure portal: Containers › app (image, resources, environment variables) and Scale.',
    );
  });

  it('AC4: a PATCH that changes the ingress fails the run loudly', () => {
    const result = run(uatApp(), 'drop-ingress');
    expect(result.code).toBe(1);
    expect(result.lines).toContain("::error::The PATCH changed the app's ingress. A person must check appreg-uat in the Azure portal: Ingress and Registries.");
  });

  it('an ephemeralStorage Azure recomputes after the PATCH (read-only) is no change: one PATCH, and the run passes', () => {
    const result = run(uatApp([{...APP, resources: {...APP.resources, ephemeralStorage: '1Gi'}}]), 'recompute-ephemeral-storage');
    expect({code: result.code, patches: patches(result.calls).length}).toEqual({code: 0, patches: 1});
    expect(result.lines.filter((line) => line.startsWith('::warning::') || line.startsWith('::error::'))).toEqual([]);
  });

  it('with no container named app, it refuses: no PATCH and no secret read', () => {
    const result = run(uatApp([{...APP, name: 'web'}]));
    expect(result.code).toBe(1);
    expect(result.calls).toHaveLength(1);
  });

  it('a refused PATCH fails the run, and the secrets are checked and left alone', () => {
    const result = run(uatApp(), 'refuse');
    expect(result.code).toBe(1);
    expect(result.lines).toContain('::error::The PATCH that adds clamav was refused or failed.');
    expect(secretSets(result.calls)).toEqual([]);
  });

  it('security: both copies are 0600 and deleted afterwards; each secret value is masked before anything else is printed and is on no other line', () => {
    const result = run(uatApp(), 'drop-secrets');
    expect(result.copyModes.length).toBeGreaterThan(1);
    expect({modes: new Set(result.copyModes), isCopyLeft: result.isCopyLeft}).toEqual({modes: new Set(['600']), isCopyLeft: false});
    expect(result.lines.slice(0, SECRETS.length)).toEqual(SECRETS.map(({value}) => `::add-mask::${value}`));
    for (const {value} of SECRETS) {
      expect(result.lines.filter((line) => line.includes(value)).every((line) => line === `::add-mask::${value}`)).toBe(true);
    }
  });
});
