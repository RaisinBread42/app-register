import {eq} from 'drizzle-orm';
import {beforeEach, describe, expect, it} from 'vitest';
import {ADVISORY_SEVERITY, ADVISORY_SOURCE, APP_KIND, NOTICE_SEVERITY, REPORT_LIST_MAX, SCORING_VERSION} from '@/lib/constants';
import {appDependencies} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {todayIso} from '@/lib/notice-alerts';
import {createApp, listActiveApps, updateApp} from '@/lib/services/apps';
import {addDependency} from '@/lib/services/dependencies';
import {replaceAdvisories} from '@/lib/services/dependency-advisories';
import {governanceHistory} from '@/lib/services/governance-history';
import {listMonitoringSources} from '@/lib/services/monitoring-sources';
import {listNotices, syncAppNotices} from '@/lib/services/notices';
import {createPerson, listActivePeople} from '@/lib/services/people';
import type {App, HistoryPage, MonitoringSource, Notice} from '@/lib/ui/api-client';
import {deadlines} from '@/lib/ui/governance';
import {historyLine} from '@/lib/ui/governance-history';
import {DEFAULT_INBOX_VIEW, inboxRows} from '@/lib/ui/notice-inbox';
import {governanceReport, type ReportInput} from '@/lib/ui/governance-report';
import {renderGovernancePdf} from './governance-pdf';

/** [51] Adversarial review of the board-ready PDF, kept as regression tests. Same fixture as governance-pdf.test.ts. */

const GENERATED_AT = new Date('2026-11-28T10:00:00.000Z');
const asJson = <T>(value: unknown): T => JSON.parse(JSON.stringify(value)) as T;

async function pdfText(bytes: Buffer): Promise<string> {
  const {getDocument} = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const pdf = await getDocument({data: new Uint8Array(bytes), disableFontFace: true, useSystemFonts: false}).promise;
  const pages: string[] = [];
  for (let number = 1; number <= pdf.numPages; number++) {
    const content = await (await pdf.getPage(number)).getTextContent();
    pages.push(content.items.map((item) => ('str' in item ? item.str : '')).join(' '));
  }
  return pages.join('\n').replace(/\s+/g, ' ');
}

/** The text between two section titles. */
const between = (text: string, from: string, to: string) => text.slice(text.indexOf(from), text.indexOf(to));

describe('governance PDF (adversarial)', () => {
  let t: TestDb;
  let input: ReportInput;
  let averyId: string;
  let portalId: string;

  async function readInput(): Promise<ReportInput> {
    const [apps, people, notices, sources, history] = await Promise.all([
      listActiveApps(t.db, t.workspaceId),
      listActivePeople(t.db, t.workspaceId),
      listNotices(t.db, t.workspaceId),
      listMonitoringSources(t.db, t.workspaceId),
      governanceHistory(t.db, t.workspaceId, {}),
    ]);
    return {
      workspaceName: 'Obsidian Software',
      apps: asJson<App[]>(apps),
      activePersonIds: people.map((person) => person.id),
      notices: asJson<Notice[]>(notices),
      sources: asJson<MonitoringSource[]>(sources),
      history: asJson<HistoryPage>(history),
      scoringVersion: SCORING_VERSION.v1,
      today: todayIso(),
      generatedAt: GENERATED_AT.toISOString(),
    };
  }

  beforeEach(async () => {
    t = await createTestDb();
    averyId = (await createPerson(t.db, t.workspaceId, {name: 'Avery Owner', email: 'avery@example.test'})).id;
    portalId = (await createApp(t.db, t.workspaceId, {name: 'Northwind Portal', kind: APP_KIND.inHouse, ownerId: averyId})).id;
    await createApp(t.db, t.workspaceId, {name: 'Fabrikam Drive', kind: APP_KIND.saas, ownerId: averyId});
    const dependency = await addDependency(t.db, t.workspaceId, portalId, {name: 'left-pad', currentVersion: '1.0.0'});
    await t.db.update(appDependencies).set({checkedAt: new Date(), latestVersion: '1.0.0', checkError: null}).where(eq(appDependencies.id, dependency.id));
    await replaceAdvisories(t.db, {id: dependency.id, workspaceId: t.workspaceId}, ADVISORY_SOURCE.osv, [
      {id: 'GHSA-aaaa-0001-xxxx', aliases: [], severity: ADVISORY_SEVERITY.critical, summary: 'Remote code execution'},
    ]);
    await syncAppNotices(t.db, t.workspaceId, portalId);
    input = await readInput();
  });

  it('a change of owner in the period says who it moved from and to, as History does (the fonts have no arrow, so it reads "to")', async () => {
    const blair = await createPerson(t.db, t.workspaceId, {name: 'Blair Next', email: 'blair@example.test'});
    await updateApp(t.db, t.workspaceId, portalId, {ownerId: blair.id});
    input = await readInput();
    const line = input.history.entries.map(historyLine).find((entry) => entry.includes('changed the owner of'))!;
    expect(line).toContain('Avery Owner → Blair Next');
    const text = await pdfText(await renderGovernancePdf(governanceReport(input), GENERATED_AT));
    expect(text).toContain('Avery Owner to Blair Next');
  });

  it('an owner name in Latin script with Polish and Czech letters is printed in full', async () => {
    const lukasz = await createPerson(t.db, t.workspaceId, {name: 'Łukasz Dvořák', email: 'lukasz@example.test'});
    await updateApp(t.db, t.workspaceId, portalId, {ownerId: lukasz.id});
    input = await readInput();
    const text = await pdfText(await renderGovernancePdf(governanceReport(input), GENERATED_AT));
    // The Polish and Czech letters come from the Latin Extended font file: the text reader puts a space where the file changes.
    expect(text.replace(/\s/g, '')).toContain('ŁukaszDvořák');
  });

  it('the severity column of "Open notices, most severe first" never splits a severity word in two (the demo seed\'s advisory title)', async () => {
    const [notice] = input.notices;
    const notices = [{...notice, title: 'Demo advisory: request smuggling in the router'}];
    const text = await pdfText(await renderGovernancePdf(governanceReport({...input, notices}), GENERATED_AT));
    const list = between(text, 'Open notices, most severe first', 'Ownership and accountability');
    expect(list).toContain('Severity Notice');
    expect(list).toContain('Critical Demo advisory');
  });

  it('"and N more" under Notable changes counts the changes the period left out, not only those on the first page', async () => {
    const blair = await createPerson(t.db, t.workspaceId, {name: 'Blair Next', email: 'blair@example.test'});
    for (let index = 0; index < 60; index++) {
      await updateApp(t.db, t.workspaceId, portalId, {ownerId: index % 2 === 0 ? blair.id : averyId});
    }
    let total = 0;
    let before: string | null = null;
    do {
      const page = await governanceHistory(t.db, t.workspaceId, {before});
      total += page.entries.length;
      before = page.nextCursor;
    } while (before);
    input = await readInput();
    const text = await pdfText(await renderGovernancePdf(governanceReport(input), GENERATED_AT));
    const changes = between(text, 'Notable changes in the period', 'How to read this');
    expect(total).toBeGreaterThan(60);
    expect(changes.match(/and \d+ more/)?.[0]).toBe(`and ${total - REPORT_LIST_MAX} more`);
  }, 60_000);

  it(`one notice on many applications lists at most ${REPORT_LIST_MAX} of them, as REPORT_LIST_MAX promises, and counts the rest`, async () => {
    const [sample] = input.apps;
    const many = Array.from({length: 300}, (_, index) => ({...sample, id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`, name: `Contoso Application ${index}`}));
    const [notice] = input.notices;
    const wide: Notice = {
      ...notice,
      matches: many.map((app, index) => ({...notice.matches[0], id: `10000000-0000-4000-8000-${String(index).padStart(12, '0')}`, app: {id: app.id, name: app.name}})),
    };
    const text = await pdfText(await renderGovernancePdf(governanceReport({...input, apps: many, notices: [wide]}), GENERATED_AT));
    const list = between(text, 'Open notices, most severe first', 'Ownership and accountability');
    expect(list.match(/Contoso Application \d+/g)!.length).toBeLessThanOrEqual(REPORT_LIST_MAX);
  });

  it('a notice back in the queue, listed on the board under "Overdue and upcoming", is in the PDF\'s "Overdue and upcoming" too', async () => {
    const [notice] = input.notices;
    const reopened: Notice = {...notice, matches: [{...notice.matches[0], statusChangedAt: '2026-11-20T09:00:00.000Z'}]};
    const notices = [reopened];
    expect(deadlines(input.apps, notices, input.today).reopened.map((item) => item.label)).toEqual(['Remote code execution']);
    const text = await pdfText(await renderGovernancePdf(governanceReport({...input, notices}), GENERATED_AT));
    expect(between(text, 'Overdue and upcoming', 'Notable changes in the period')).toContain('Remote code execution');
  });

  it('"most severe first" ranks an unrated notice as the inbox and the notice service do (above Low), so the cap never cuts it before a Low one', async () => {
    const [notice] = input.notices;
    const copy = (n: number, severity: Notice['severity'], title: string): Notice => ({
      ...notice,
      id: `40000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
      severity,
      title,
      matches: [{...notice.matches[0], id: `50000000-0000-4000-8000-${String(n).padStart(12, '0')}`}],
    });
    const lows = Array.from({length: REPORT_LIST_MAX}, (_, n) => copy(n, NOTICE_SEVERITY.low, `Low notice ${String(n).padStart(2, '0')}`));
    const notices = [...lows, copy(99, NOTICE_SEVERITY.unknown, 'Unrated advisory from a source with no severity')];
    // The board's drill-down list (the inbox) puts the unrated notice before every Low one.
    expect(inboxRows(notices, DEFAULT_INBOX_VIEW, input.today)[0].notice.severity).toBe(NOTICE_SEVERITY.unknown);
    const text = await pdfText(await renderGovernancePdf(governanceReport({...input, notices}), GENERATED_AT));
    expect(between(text, 'Open notices, most severe first', 'Ownership and accountability')).toContain('Unrated advisory from a source with no severity');
  });
});
