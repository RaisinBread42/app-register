import {readFileSync} from 'node:fs';
import path from 'node:path';
import {describe, expect, it} from 'vitest';

/**
 * [141] The ClamAV image UAT runs is named in two places: the Deploy UAT workflow (copied into the registry, then swapped
 * in beside the app) and infra/main.bicep (applied by a person). Both must name the same image, or applying the template
 * would swap clamd back to another version.
 */

const ROOT = path.resolve(__dirname, '../..');
const WORKFLOW = readFileSync(path.join(ROOT, '.github/workflows/deploy-uat.yml'), 'utf8');
const TEMPLATE = readFileSync(path.join(ROOT, 'infra/main.bicep'), 'utf8');

function workflowValue(name: string): string | undefined {
  return WORKFLOW.match(new RegExp(`^\\s*${name}:\\s*(\\S+)\\s*$`, 'm'))?.[1];
}

function clamavSettings() {
  const source = workflowValue('CLAMAV_SOURCE');
  return {
    image: workflowValue('CLAMAV_IMAGE'),
    sourceTag: source?.split(':').pop(),
    sourceRepository: source?.slice(0, source.lastIndexOf(':')),
    templateImage: TEMPLATE.match(/^param clamavImage string = '([^']+)'$/m)?.[1],
  };
}

describe('[141] the ClamAV image on UAT', () => {
  it('AC1: UAT runs ClamAV 1.4.7, copied from the official clamav/clamav image', () => {
    const settings = clamavSettings();
    expect(settings.sourceRepository).toBe('docker.io/clamav/clamav');
    expect(settings.sourceTag).toBe('1.4.7');
    expect(settings.image).toBe('clamav:1.4.7');
    expect(settings.templateImage).toBe('clamav:1.4.7');
  });

  it('AC2: the workflow and the template name the same image, and the registry copy keeps the source tag', () => {
    const settings = clamavSettings();
    expect(settings.image).toBeDefined();
    expect(settings.templateImage).toBe(settings.image);
    expect(settings.image).toBe(`clamav:${settings.sourceTag}`);
  });
});
