import {HANDLED_RECENTLY_DAYS, HEALTH_ATTENTION_BELOW, HEALTH_CRITICAL_BELOW, REPORT_LIST_MAX, SCORING_VERSION, type ScoringVersion} from '@/lib/constants';
import type {App, HistoryPage, MonitoringSource, Notice} from './api-client';
import {MATCH_STATUS_LABEL, NOTICE_CATEGORY_LABEL, NOTICE_SEVERITY_LABEL} from './copy';
import {staleSources} from './freshness';
import {
  PORTFOLIO_FIGURES,
  PORTFOLIO_FIGURE_LABEL,
  accountability,
  deadlines,
  executiveSummary,
  openBySeverity,
  outstandingRisk,
  portfolioHealth,
  type DatedItem,
  type NamedLink,
} from './governance';
import {HISTORY_PERIOD_LABEL, historyLine, historySummaryText} from './governance-history';
import {DEFAULT_INBOX_VIEW, SEVERITY_RANK, inboxRows} from './notice-inbox';
import {checkStatusLine} from './overview';
import {formatDate, formatDateTime} from './register-view';

/**
 * [51] The board-ready report: the Governance Board ([49]) and its History ([50]) as one document. Every
 * figure comes from the board's own functions over the same lists, so the PDF can never say something the
 * board does not. Pure: the PDF renderer only lays this out. Names only, never email addresses.
 */

export type ReportInput = {
  workspaceName: string;
  apps: App[];
  activePersonIds: string[];
  notices: Notice[];
  sources: MonitoringSource[] | null;
  /** The first page of the period's history, with its summary. */
  history: HistoryPage;
  scoringVersion: ScoringVersion;
  today: string;
  /** When the report was made (ISO); the data is read at that moment. */
  generatedAt: string;
  /** [38] The workspace holds demo data: the title and cover say so. */
  isDemo?: boolean;
};

/** A table; `more` counts the rows left out so the document stays within its size. */
export type ReportTable = {columns: string[]; rows: string[][]; more: number};

export type ReportBlock = {heading?: string; lines?: string[]; table?: ReportTable; empty?: string};

export type ReportSection = {title: string; blocks: ReportBlock[]};

export type GovernanceReport = {title: string; cover: {label: string; value: string}[]; sections: ReportSection[]};

export const REPORT_TITLE = 'Governance report';
/** [38] What a section says when no application is registered: nothing is watched, so nothing is called fine. */
const NO_APPLICATIONS = 'No applications are registered, so nothing is watched yet.';
export const DEMO_REPORT_TITLE = 'Governance report (demo data)';

/** At most REPORT_LIST_MAX rows, and how many were left out (of `total` when the rows are only the first of more). */
function table(columns: string[], rows: string[][], total = rows.length): ReportTable {
  const shown = rows.slice(0, REPORT_LIST_MAX);
  return {columns, rows: shown, more: Math.max(0, total - shown.length)};
}

/** At most REPORT_LIST_MAX names, then how many more. */
function cappedList(names: string[]): string {
  const more = names.length - REPORT_LIST_MAX;
  return more > 0 ? `${names.slice(0, REPORT_LIST_MAX).join(', ')} and ${more} more` : names.join(', ');
}

const linkRows = (items: NamedLink[]) => items.map((item) => [item.label, item.detail]);
const datedRows = (items: DatedItem[]) => items.map((item) => [formatDate(item.date), item.label, item.detail]);

/** Open notices on active apps, most severe first, each with the apps it affects and where remediation stands. */
function topRisks(notices: Notice[], today: string): string[][] {
  const open = inboxRows(notices, DEFAULT_INBOX_VIEW, today);
  const byNotice = new Map<string, {notice: Notice; apps: string[]}>();
  for (const row of open) {
    const entry = byNotice.get(row.notice.id) ?? {notice: row.notice, apps: []};
    entry.apps.push(`${row.match.app.name} (${MATCH_STATUS_LABEL[row.match.status]})`);
    byNotice.set(row.notice.id, entry);
  }
  // The inbox's order (an unrated notice ranks above Low), so the list matches the board's drill-down.
  const rank = (notice: Notice) => SEVERITY_RANK[notice.severity];
  return [...byNotice.values()]
    .sort((a, b) => rank(a.notice) - rank(b.notice) || a.notice.title.localeCompare(b.notice.title))
    .map(({notice, apps}) => [NOTICE_SEVERITY_LABEL[notice.severity], notice.title, NOTICE_CATEGORY_LABEL[notice.category], cappedList(apps)]);
}

/** The report, section by section, in the order the issue sets. */
export function governanceReport(input: ReportInput): GovernanceReport {
  const {apps, notices, today} = input;
  const health = portfolioHealth(apps);
  const risk = outstandingRisk(notices, today);
  const severities = openBySeverity(notices, today);
  const owners = accountability(apps, input.activePersonIds, notices, today);
  const dates = deadlines(apps, notices, today);
  const stale = input.sources ? staleSources(input.sources, new Date(input.generatedAt)).length : 0;
  const summary = executiveSummary(health, risk, owners, dates, {staleSources: stale});
  const {range} = input.history;
  const isEmpty = apps.length === 0;

  const cover = [
    {label: 'Workspace', value: input.workspaceName},
    {label: 'Period', value: `${HISTORY_PERIOD_LABEL[range.period]}: ${formatDate(range.from)} to ${formatDate(range.to)}`},
    {label: 'Generated', value: formatDateTime(input.generatedAt)},
    {label: 'Data as of', value: formatDateTime(input.generatedAt)},
    {label: 'Freshness', value: `${checkStatusLine(input.sources)}${stale > 0 ? ` · ${stale} monitoring ${stale === 1 ? 'source is' : 'sources are'} out of date` : ''}`},
    {label: 'Scoring', value: `Health scoring ${input.scoringVersion}`},
    ...(input.isDemo ? [{label: 'Demo', value: 'Every application, person and notice in this report is fictional demo data.'}] : []),
  ];

  const sections: ReportSection[] = [
    {title: 'Executive summary', blocks: [{lines: summary}]},
    {
      title: 'Portfolio health',
      blocks: isEmpty
        ? [{empty: 'No applications are registered, so there is no portfolio health to report.'}]
        : [
            {lines: [`${health.coverage.checked} of ${health.coverage.total} applications have a health score.`]},
            {table: table(['Applications', 'Count'], PORTFOLIO_FIGURES.map((figure) => [PORTFOLIO_FIGURE_LABEL[figure], String(health.figures[figure].count)]))},
          ],
    },
    {
      title: 'Top risks',
      blocks: [
        {table: table(['Severity', 'Open notices'], severities.map((row) => [NOTICE_SEVERITY_LABEL[row.severity], String(row.open.count)]))},
        {
          heading: 'By kind, and where remediation stands',
          table: table(
            ['Kind', 'Open', 'Critical', 'New', 'In review', 'Snoozed', `Handled (${HANDLED_RECENTLY_DAYS} days)`],
            risk.map((row) => [NOTICE_CATEGORY_LABEL[row.category], row.open.count, row.critical.count, row.newCount, row.reviewing, row.snoozed.count, row.handledRecently.count].map(String)),
          ),
        },
        {heading: 'Open notices, most severe first, each with the applications it affects', table: table(['Severity', 'Notice', 'Kind', 'Applications (status)'], topRisks(notices, today)), empty: 'No notices are open.'},
      ],
    },
    {
      title: 'Ownership and accountability',
      // [38] With no applications there is nothing to account for: never an all-clear (spec Journey E step 19).
      blocks: isEmpty
        ? [{empty: NO_APPLICATIONS}]
        : [
            {heading: `No active backup owner (${owners.noActiveBackup.length})`, table: table(['Application', 'Gap'], linkRows(owners.noActiveBackup)), empty: 'Every application has an active backup owner.'},
            {heading: `Owner no longer active (${owners.ownerLeft.length})`, table: table(['Application', 'Gap'], linkRows(owners.ownerLeft)), empty: "Every application's owner is still active."},
            {heading: `Open notices with no owner (${owners.unassigned.length})`, table: table(['Notice', 'Application'], linkRows(owners.unassigned)), empty: 'Every open notice has an owner.'},
            {heading: 'Open notices by owner', table: table(['Owner', 'Open notices', 'Applications'], owners.byOwner.map((row) => [row.owner, String(row.open), String(row.apps)])), empty: 'No application has an owner yet.'},
          ],
    },
    {
      title: 'Overdue and upcoming',
      blocks: isEmpty
        ? [{empty: NO_APPLICATIONS}]
        : [
            {heading: `Passed, still open (${dates.overdue.length})`, table: table(['Date', 'Item', 'What'], datedRows(dates.overdue)), empty: 'Nothing has passed its date while still open.'},
            {
              heading: `Back in the queue: a snooze ended, or the source reported it again (${dates.reopened.length})`,
              table: table(['Notice', 'Application'], linkRows(dates.reopened)),
              empty: 'Nothing has come back unpicked.',
            },
            ...dates.upcoming.map((window) => ({
              heading: `${window.fromDays === 0 ? `Next ${window.toDays} days` : `In ${window.fromDays}–${window.toDays} days`} (${window.items.length})`,
              table: table(['Date', 'Item', 'What'], datedRows(window.items)),
              empty: 'Nothing due.',
            })),
          ],
    },
    {
      title: 'Notable changes in the period',
      blocks: [
        {lines: [historySummaryText(input.history), 'The latest changes are listed; Governance › History in the register lists every one.']},
        {
          table: table(['When', 'Change'], input.history.entries.map((entry) => [formatDateTime(entry.event.occurredAt), historyLine(entry)]), input.history.total),
          empty: 'Nothing changed in this period.',
        },
      ],
    },
    {
      title: 'How to read this',
      blocks: [
        {
          lines: [
            `Each application's health score is 100 minus deductions for what its checks found${input.scoringVersion === SCORING_VERSION.v2 ? ', each weighed by how much it matters to that application (scoring v2)' : ' (scoring v1, fixed deductions)'}. Below ${HEALTH_CRITICAL_BELOW} is critical, below ${HEALTH_ATTENTION_BELOW} needs attention, otherwise healthy.`,
            'An application with no score has insufficient data: nothing it relies on has been checked yet. It is never counted as healthy.',
            'Licence and pricing are only what people entered; no source monitors them. Out-of-date data means a source could not be read on the last check.',
            'Every number here is the figure on the Governance Board at the time above. Names only: no email addresses or contract contents.',
          ],
        },
      ],
    },
  ];
  return {title: input.isDemo ? DEMO_REPORT_TITLE : REPORT_TITLE, cover, sections};
}
