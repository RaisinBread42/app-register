import {eq} from 'drizzle-orm';
import {beforeEach, describe, expect, it} from 'vitest';
import {ADVISORY_SEVERITY, ADVISORY_SOURCE, APP_KIND, REPORT_LIST_MAX, REPORT_MAX_BYTES, REPORT_MAX_MS, SCORING_VERSION} from '@/lib/constants';
import {appDependencies} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {todayIso} from '@/lib/notice-alerts';
import {createApp, listActiveApps} from '@/lib/services/apps';
import {addDependency} from '@/lib/services/dependencies';
import {replaceAdvisories} from '@/lib/services/dependency-advisories';
import {governanceHistory} from '@/lib/services/governance-history';
import {listMonitoringSources} from '@/lib/services/monitoring-sources';
import {listNotices, syncAppNotices} from '@/lib/services/notices';
import {createPerson, listActivePeople} from '@/lib/services/people';
import type {App, HistoryPage, MonitoringSource, Notice} from '@/lib/ui/api-client';
import {accountability, deadlines, executiveSummary, outstandingRisk, portfolioHealth, PORTFOLIO_FIGURES} from '@/lib/ui/governance';
import {governanceReport, type ReportInput} from '@/lib/ui/governance-report';
import {renderGovernancePdf} from './governance-pdf';

/** [51] The board-ready PDF: the board's own figures, in the set order, names only, the same bytes each time, within its limits. */

const GENERATED_AT = new Date('2026-11-28T10:00:00.000Z');
/** What the API sends (dates as strings), so the report sees exactly what the board page sees. */
const asJson = <T>(value: unknown): T => JSON.parse(JSON.stringify(value)) as T;

/** The text of every page, as a reader (or a screen reader) gets it. */
async function pdfText(bytes: Buffer): Promise<string> {
  const {getDocument} = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const pdf = await getDocument({data: new Uint8Array(bytes), disableFontFace: true, useSystemFonts: false}).promise;
  const pages: string[] = [];
  for (let number = 1; number <= pdf.numPages; number++) {
    const content = await (await pdf.getPage(number)).getTextContent();
    pages.push(content.items.map((item) => ('str' in item ? item.str : '')).join(' '));
  }
  // Every page carries its footer, so a page without one would be a stray blank page.
  expect(pages.every((page, index) => page.includes(`Page ${index + 1} of ${pdf.numPages}`)), 'every page has its footer').toBe(true);
  return pages.join('\n').replace(/\s+/g, ' ');
}

describe('governance PDF', () => {
  let t: TestDb;
  let input: ReportInput;

  async function readInput(): Promise<ReportInput> {
    const today = todayIso();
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
      today,
      generatedAt: GENERATED_AT.toISOString(),
    };
  }

  beforeEach(async () => {
    t = await createTestDb();
    const avery = await createPerson(t.db, t.workspaceId, {name: 'Avery Owner', email: 'avery@example.test'});
    const portal = (await createApp(t.db, t.workspaceId, {name: 'Northwind Portal', kind: APP_KIND.inHouse, ownerId: avery.id})).id;
    await createApp(t.db, t.workspaceId, {name: 'Fabrikam Drive', kind: APP_KIND.saas, ownerId: avery.id});
    const dependency = await addDependency(t.db, t.workspaceId, portal, {name: 'left-pad', currentVersion: '1.0.0'});
    await t.db.update(appDependencies).set({checkedAt: new Date(), latestVersion: '1.0.0', checkError: null}).where(eq(appDependencies.id, dependency.id));
    await replaceAdvisories(t.db, {id: dependency.id, workspaceId: t.workspaceId}, ADVISORY_SOURCE.osv, [
      {id: 'GHSA-aaaa-0001-xxxx', aliases: [], severity: ADVISORY_SEVERITY.critical, summary: 'Remote code execution'},
    ]);
    await syncAppNotices(t.db, t.workspaceId, portal);
    input = await readInput();
  });

  it('AC2: the PDF holds, in order, the cover, the executive summary, portfolio health, top risks, ownership, overdue and upcoming, notable changes and how to read it', async () => {
    const text = await pdfText(await renderGovernancePdf(governanceReport(input), GENERATED_AT));
    const order = ['Governance report', 'Obsidian Software', 'Health scoring v1', 'Executive summary', 'Portfolio health', 'Top risks', 'Ownership and accountability', 'Overdue and upcoming', 'Notable changes in the period', 'How to read this'];
    const positions = order.map((title) => text.indexOf(title));
    expect(positions.every((position) => position >= 0), JSON.stringify(Object.fromEntries(order.map((title, index) => [title, positions[index]])))).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    expect(text).toContain('Remote code execution');
  });


  it('AC4: every figure is the board\'s own: the same functions over the same lists give the same numbers and sentences', async () => {
    const report = governanceReport(input);
    const health = portfolioHealth(input.apps);
    const risk = outstandingRisk(input.notices, input.today);
    const owners = accountability(input.apps, input.activePersonIds, input.notices, input.today);
    const dates = deadlines(input.apps, input.notices, input.today);
    const board = executiveSummary(health, risk, owners, dates, {staleSources: 0});

    const section = (title: string) => report.sections.find((s) => s.title === title)!;
    expect(section('Executive summary').blocks[0].lines).toEqual(board);
    expect(section('Portfolio health').blocks[1].table!.rows.map((row) => Number(row[1]))).toEqual(PORTFOLIO_FIGURES.map((figure) => health.figures[figure].count));
    expect(section('Top risks').blocks[1].table!.rows.map((row) => Number(row[1]))).toEqual(risk.map((row) => row.open.count));
    const text = await pdfText(await renderGovernancePdf(report, GENERATED_AT));
    for (const sentence of board) {
      expect(text).toContain(sentence);
    }
  });

  it('AC5: only names reach the PDF, never an email address', async () => {
    const text = await pdfText(await renderGovernancePdf(governanceReport(input), GENERATED_AT));
    expect(text).toContain('Avery Owner');
    expect(text).not.toMatch(/@/);
  });

  it('AC5: an email address typed into a free-text note or title never reaches the PDF', async () => {
    const [entry] = input.history.entries;
    const history = {...input.history, entries: [{...entry, event: {...entry.event, note: 'Handled after a call with bob.smith@contoso.example'}}]};
    const text = await pdfText(await renderGovernancePdf(governanceReport({...input, history}), GENERATED_AT));
    expect(text).not.toMatch(/@/);
    expect(text).toContain('[email address removed]');
  });

  it('AC6: the same data and the same generation time give the same document, byte for byte', async () => {
    const report = governanceReport(input);
    const [first, second] = await Promise.all([renderGovernancePdf(report, GENERATED_AT), renderGovernancePdf(report, GENERATED_AT)]);
    expect(first.subarray(0, 5).toString()).toBe('%PDF-');
    expect(first.equals(second)).toBe(true);
  });

  it(`AC7: a large portfolio stays within ${REPORT_MAX_BYTES / 1_000_000} MB and ${REPORT_MAX_MS / 1000} s, spans pages and says how many rows it left out`, async () => {
    const [sample] = input.apps;
    const many = Array.from({length: 600}, (_, index) => ({...sample, id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`, name: `Application ${index}`, backupOwner: null}));
    const started = Date.now();
    const bytes = await renderGovernancePdf(governanceReport({...input, apps: many}), GENERATED_AT);
    const elapsed = Date.now() - started;
    expect(bytes.length).toBeLessThan(REPORT_MAX_BYTES);
    expect(elapsed).toBeLessThan(REPORT_MAX_MS);
    const text = await pdfText(bytes);
    expect(text).toContain(`and ${600 - REPORT_LIST_MAX} more`);
    expect(text).toMatch(/Page 2 of \d+/);
  });

  it('an empty portfolio says so plainly and claims nothing is healthy', async () => {
    const text = await pdfText(await renderGovernancePdf(governanceReport({...input, apps: [], notices: []}), GENERATED_AT));
    expect(text).toContain('No applications are registered yet.');
    expect(text).toContain('No applications are registered, so there is no portfolio health to report.');
    expect(text).toContain('No notices are open.');
  });
});
