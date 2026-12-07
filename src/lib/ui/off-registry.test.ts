import {describe, expect, it} from 'vitest';
import {CHECK_NOTICES, CHECK_READ_STATUS} from '@/lib/constants';
import type {DependencyCheck} from './api-client';
import {checkResultView} from './dependency-check';
import {whereItRunsLine} from './notice-where';
import {flaggedReason, offRegistryLine, offRegistryStatus, suggestedNotAffectedReason} from './off-registry';

/** [157] What App Register says of an advisory on a package installed from outside the npm registry. Fictional data; xlsx's CDN as the example. */

const NOW = new Date('2026-12-07T10:00:00Z');
const SAYS =
  "Installed from cdn.sheetjs.com, not the npm registry. The advisory database tracks npm versions only, so it cannot tell whether this version is fixed. If the vendor's notes say it is, mark it Not affected.";
/** OSV lists no fixed npm version for either xlsx advisory (introduced 0, no fixed event). */
const XLSX_ADVISORY = {id: 'GHSA-4r6h-8v6p-xvw6', aliases: [], severity: 'high' as const, summary: 'Prototype pollution in xlsx', url: 'https://osv.dev/vulnerability/GHSA-4r6h-8v6p-xvw6', fixedVersion: null};
const STATUS = "Installed from cdn.sheetjs.com · the advisory database lists no fixed npm version: check the vendor's notes";
const NOTICE = {noticeId: 'n1', title: 'xlsx prototype pollution', externalId: 'GHSA-4r6h-8v6p-xvw6', severity: 'high' as const};

const checkWith = (stillOpen: DependencyCheck['stillOpen']): DependencyCheck => ({
  refresh: {checked: 1, notFound: 0, unavailable: 0, invalidVersion: 0, advisories: 1},
  notChecked: 0,
  indirectNotKnown: 0,
  notices: CHECK_NOTICES.updated,
  read: {status: CHECK_READ_STATUS.notLinked, provider: null, repository: null, branch: null, file: null, error: null, lastGoodReadAt: null},
  changes: [],
  notApplied: [],
  productionDeploy: null,
  githubDeploy: null,
  resolved: [],
  stillOpen,
  storedVersions: [],
});
const stillOpenText = (check: DependencyCheck) => checkResultView(check).sections.find((section) => section.heading === 'Still open')?.lines.join(' ');

describe('[157] an advisory on a package installed outside the npm registry', () => {
  it("AC2: the Dependencies tab, the notice (Notices page and the application's notices) and Check now's still open text each say so plainly", () => {
    expect(flaggedReason({sourceHost: 'cdn.sheetjs.com', advisories: [XLSX_ADVISORY]}), 'the Dependencies tab').toBe(STATUS);
    expect(whereItRunsLine({deploy: null, repository: null, sourceHost: 'cdn.sheetjs.com'}, 'xlsx', NOW), 'a notice').toBe(SAYS);
    expect(stillOpenText(checkWith([{name: 'xlsx', currentVersion: '0.20.3', isIndirect: false, sourceHost: 'cdn.sheetjs.com', notices: [NOTICE]}]))).toContain(SAYS);
    expect(stillOpenText(checkWith([{name: 'xlsx', currentVersion: '0.20.3', isIndirect: true, sourceHost: 'cdn.sheetjs.com', notices: [NOTICE]}])), 'an indirect one').toContain(SAYS);
  });

  it('the Status column says why a package is flagged, next to its severity badges: from outside the registry (direct and indirect), or no fixed version listed', () => {
    expect(flaggedReason({sourceHost: 'cdn.sheetjs.com', advisories: [XLSX_ADVISORY, {...XLSX_ADVISORY, id: 'GHSA-5pgg-2g8v-p4x9'}]})).toBe(STATUS);
    expect(offRegistryStatus({sourceHost: 'cdn.sheetjs.com', advisories: [XLSX_ADVISORY]}), 'an indirect package').toBe(STATUS);
    expect(flaggedReason({sourceHost: 'cdn.sheetjs.com', advisories: [{...XLSX_ADVISORY, fixedVersion: '0.20.4'}]}), 'a fix is listed, but only for npm').toBe(
      "Installed from cdn.sheetjs.com · the advisory database tracks npm versions only: check the vendor's notes",
    );
    expect(flaggedReason({sourceHost: null, advisories: [XLSX_ADVISORY]}), 'from the registry, no fixed version listed').toBe('No fixed version listed');
    expect(flaggedReason({sourceHost: null, advisories: [{...XLSX_ADVISORY, fixedVersion: '7.0.7'}]}), 'a fix to move to: the badges say enough').toBeNull();
    const marked = {...XLSX_ADVISORY, notAffected: {id: 'r1', advisoryId: XLSX_ADVISORY.id, packageName: 'xlsx', version: '0.20.3', reason: 'Vendor build has the fix', decidedBy: 'Avery Owner', decidedByUserId: null, decidedAt: '2026-12-06T09:00:00Z', isApplying: true}};
    expect(flaggedReason({sourceHost: 'cdn.sheetjs.com', advisories: [marked]}), 'nothing counts once marked Not affected').toBeNull();
  });

  it('AC3: the Not affected form starts with a suggested reason naming the host, for the person to edit; none for a registry package', () => {
    expect(suggestedNotAffectedReason('cdn.sheetjs.com')).toBe("Installed from cdn.sheetjs.com, outside the npm registry; the vendor's version includes the fix");
    expect(suggestedNotAffectedReason(null)).toBe('');
  });

  it('AC4: a package from the npm registry reads as before: no line on its advisory, its notice or its still open entry', () => {
    expect(offRegistryLine(null)).toBeNull();
    expect(offRegistryStatus({sourceHost: null, advisories: [XLSX_ADVISORY]})).toBeNull();
    expect(whereItRunsLine({deploy: null, repository: null, sourceHost: null}, 'cross-spawn', NOW)).toBeNull();
    expect(stillOpenText(checkWith([{name: 'cross-spawn', currentVersion: '7.0.6', isIndirect: false, sourceHost: null, notices: [{...NOTICE, externalId: 'GHSA-ghv9-86vm-4v8m'}]}]))).toBe(
      'cross-spawn 7.0.6: GHSA-ghv9-86vm-4v8m. Upgrade to a version without it, mark it Not affected if your version is fixed outside the registry, or record why the risk is accepted.',
    );
  });

  it('security: the host is shown as plain text, never as a link or markup', () => {
    for (const line of [offRegistryLine('cdn.sheetjs.com'), flaggedReason({sourceHost: 'cdn.sheetjs.com', advisories: [XLSX_ADVISORY]}), suggestedNotAffectedReason('cdn.sheetjs.com')]) {
      expect(line).not.toMatch(/https?:|<|>|\]\(/);
    }
  });
});
