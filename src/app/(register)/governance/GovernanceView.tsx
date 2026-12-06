'use client';

import {useId, useState} from 'react';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Divider} from '@astryxdesign/core/Divider';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Grid} from '@astryxdesign/core/Grid';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack} from '@astryxdesign/core/HStack';
import {Link} from '@astryxdesign/core/Link';
import {List, ListItem} from '@astryxdesign/core/List';
import {Selector} from '@astryxdesign/core/Selector';
import {StatusDot} from '@astryxdesign/core/StatusDot';
import {Table, proportional} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {VStack} from '@astryxdesign/core/VStack';
import {
  DECISION_REASON,
  DEFAULT_HISTORY_PERIOD,
  HANDLED_RECENTLY_DAYS,
  HISTORY_CHANGE,
  HISTORY_PERIOD,
  HISTORY_PERIODS,
  APP_HEALTH_FILTER,
  NOTICE_SEVERITY,
  ROUTES,
  UI_QUERY,
  type DecisionReason,
  type HistoryPeriod,
  type NoticeSeverity,
} from '@/lib/constants';
import type {App, Leaver, MonitoringSource, Notice} from '@/lib/ui/api-client';
import {NOTICE_CATEGORY_LABEL, NOTICE_SEVERITY_LABEL} from '@/lib/ui/copy';
import {staleSources} from '@/lib/ui/freshness';
import {
  PORTFOLIO_FIGURES,
  PORTFOLIO_FIGURE_LABEL,
  accountability,
  deadlines,
  decisionCounts,
  decisionsByOwner,
  executiveSummary,
  isDecisionLoud,
  openBySeverity,
  outstandingRisk,
  portfolioHealth,
  type CategoryRisk,
  type DatedItem,
  type DecisionGroup,
  type DecisionItem,
  type Figure,
  type NamedLink,
  type PortfolioFigure,
} from '@/lib/ui/governance';
import {DEFAULT_HISTORY_VIEW, HISTORY_PERIOD_LABEL, historyPageHref} from '@/lib/ui/governance-history';
import {freshnessLine} from '@/lib/ui/overview';
import {iconVersions} from '@/lib/ui/app-icon';
import {formatDate} from '@/lib/ui/register-view';
import {AppIcon} from '../_components/AppIdentity';
import {CardLink, PanelCard} from '../_components/Cards';
import {FreshnessMeta} from '../_components/FreshnessMeta';
import {PageFrame} from '../_components/PageFrame';
import {PageHeader} from '../_components/PageHeader';
import {GovernanceTabs} from './GovernanceTabs';

/**
 * `apps`, `activePersonIds` and `notices` are null when they could not be read: the board then says so and counts nothing.
 * `hasDemoData`: [45] demo data is not exported (D14), so the portfolio CSV is not offered.
 */
type Props = {
  apps: App[] | null;
  activePersonIds: string[] | null;
  notices: Notice[] | null;
  /** [79] People who left with something still to hand over or remove; their access to remove needs a decision. */
  leavers?: Leaver[] | null;
  sources: MonitoringSource[] | null;
  today: string;
  now: string;
  hasDemoData?: boolean;
};

/** The board's PDF covers a recent period; a custom range is chosen on History. */
const REPORT_PERIOD_OPTIONS = HISTORY_PERIODS.filter((value) => value !== HISTORY_PERIOD.custom).map((value) => ({value, label: HISTORY_PERIOD_LABEL[value]}));
const column = (share: number) => proportional(share, {minWidth: 72});
/** [78] Score changes across the portfolio: History filtered to them. */
const SCORE_HISTORY_LINK = historyPageHref({...DEFAULT_HISTORY_VIEW, change: HISTORY_CHANGE.score});
const NO_OWNER = 'No owner';
/** Figma's decision rows: the reason badge sits in a column of its own, so every title starts at the same place. */
const BADGE_COLUMN = '6.5rem';

/** [120] Each figure's number in its state's colour when it counts something (colour means state; the words say it too). */
const HEALTH_COLOUR: Record<PortfolioFigure, string> = {
  [APP_HEALTH_FILTER.attention]: 'var(--color-text-warning)',
  [APP_HEALTH_FILTER.critical]: 'var(--color-text-error)',
  [APP_HEALTH_FILTER.stale]: 'var(--color-text-warning)',
  [APP_HEALTH_FILTER.notMonitored]: 'var(--color-text-secondary)',
  [APP_HEALTH_FILTER.healthy]: 'var(--color-text-success)',
};
const SEVERITY_COLOUR: Record<NoticeSeverity, string> = {
  [NOTICE_SEVERITY.critical]: 'var(--color-text-error)',
  [NOTICE_SEVERITY.high]: 'var(--color-text-error)',
  [NOTICE_SEVERITY.medium]: 'var(--color-text-warning)',
  [NOTICE_SEVERITY.low]: 'var(--color-text-secondary)',
  [NOTICE_SEVERITY.unknown]: 'var(--color-text-secondary)',
};

/** [78] Each reason's word (never colour alone), how loud it reads, and the next step it asks for. */
const REASON: Record<DecisionReason, {label: string; variant: 'error' | 'warning' | 'info'; step: string}> = {
  [DECISION_REASON.ownerLeft]: {label: 'Owner left', variant: 'error', step: 'Choose an owner'},
  [DECISION_REASON.accessToRemove]: {label: 'Left with access', variant: 'error', step: 'Open leaver checklist'},
  [DECISION_REASON.unassigned]: {label: 'Unassigned', variant: 'error', step: 'Assign an owner'},
  [DECISION_REASON.deadlinePassed]: {label: 'Passed', variant: 'error', step: 'Record decision'},
  [DECISION_REASON.datePassed]: {label: 'Passed', variant: 'error', step: 'Review notice'},
  [DECISION_REASON.noBackup]: {label: 'No backup', variant: 'warning', step: 'Choose a backup owner'},
  [DECISION_REASON.reopened]: {label: 'Back again', variant: 'info', step: 'Review notice'},
};

/**
 * [78] The Governance Board answers one question: are we on top of ownership and reviews (docs/design/screens.md)?
 * First, the hero: how many items need a decision, grouped by owner, "No owner" first, each with its reason and one
 * next step (only the first is primary). Second, the board's summary and figures, each drilling down to the list
 * that shows it ([49]). Last and quiet, the reports and exports. A light oversight layer: no new monitoring, no
 * data entry, no decorative charts (spec §7).
 */
export function GovernanceView({apps, activePersonIds, notices, leavers = [], sources, today, now, hasDemoData = false}: Props) {
  return (
    <PageFrame crumbs={[{label: 'Governance'}]}>
      <PageHeader title="Governance" description={<FreshnessMeta line={freshnessLine(sources, new Date(now))} />} />
      <GovernanceTabs current={ROUTES.governance} />
      {apps === null || activePersonIds === null || notices === null || leavers === null ? (
        <Banner
          status="error"
          title="The board could not be loaded"
          description="The applications, people or notices could not be read just now, so nothing is counted. Reload the page to try again."
          collapsible={false}
        />
      ) : (
        <Board apps={apps} activePersonIds={activePersonIds} notices={notices} leavers={leavers} sources={sources} today={today} now={now} />
      )}
      <Reports hasDemoData={hasDemoData} />
    </PageFrame>
  );
}

function Board({apps, activePersonIds, notices, leavers, sources, today, now}: {apps: App[]; activePersonIds: string[]; notices: Notice[]; leavers: Leaver[]; sources: MonitoringSource[] | null; today: string; now: string}) {
  const health = portfolioHealth(apps);
  const risk = outstandingRisk(notices, today);
  const severities = openBySeverity(notices, today);
  const owners = accountability(apps, activePersonIds, notices, today);
  const dates = deadlines(apps, notices, today);
  const summary = executiveSummary(health, risk, owners, dates, {staleSources: sources ? staleSources(sources, new Date(now)).length : 0});
  const decisions = decisionsByOwner(apps, activePersonIds, notices, today, leavers);

  return (
    <>
      {apps.length === 0 ? (
        <Card>
          <EmptyState
            title="Nothing to report yet"
            description="Governance figures come from the applications you register. Add the first one on Applications."
            actions={<Link href={ROUTES.applications}>Go to Applications</Link>}
          />
        </Card>
      ) : decisions.length === 0 ? (
        <CalmHero />
      ) : (
        <DecisionHero groups={decisions} icons={iconVersions(apps)} />
      )}

      <Card padding={5}>
        <VStack gap={2}>
          <Heading level={2}>Executive summary</Heading>
          {summary.map((line) => (
            <Text key={line}>{line}</Text>
          ))}
        </VStack>
      </Card>

      {apps.length > 0 && (
        <>
          <PanelCard
            title="Portfolio health"
            subtitle={`${health.coverage.checked} of ${health.coverage.total} applications have a health score`}
            action={<CardLink label="Score history" href={SCORE_HISTORY_LINK} />}>
            <FigureRow
              noun="applications"
              figures={PORTFOLIO_FIGURES.map((filter) => ({label: PORTFOLIO_FIGURE_LABEL[filter], figure: health.figures[filter], colour: HEALTH_COLOUR[filter]}))}
            />
          </PanelCard>

          <PanelCard title="Outstanding risk" subtitle="Notices on active applications, and where remediation stands" action={<CardLink label="All notices" href={ROUTES.notices} />}>
            <VStack gap={4}>
              <VStack gap={2}>
                <Heading level={3}>Open notices by severity</Heading>
                <FigureRow
                  noun="open notices"
                  figures={severities.map((row) => ({label: NOTICE_SEVERITY_LABEL[row.severity], figure: row.open, colour: SEVERITY_COLOUR[row.severity]}))}
                />
              </VStack>
              <Table
                aria-label="Outstanding risk by kind"
                data={risk.map((row) => ({...row, id: row.category}))}
                idKey="id"
                columns={[
                  {key: 'kind', header: 'Kind', width: proportional(1.6, {minWidth: 130}), renderCell: (row: CategoryRisk) => NOTICE_CATEGORY_LABEL[row.category]},
                  {key: 'open', header: 'Open', width: column(0.8), renderCell: (row: CategoryRisk) => <FigureLink figure={row.open} label={`open ${NOTICE_CATEGORY_LABEL[row.category]} notices`} />},
                  {key: 'critical', header: 'Critical', width: column(0.8), renderCell: (row: CategoryRisk) => <FigureLink figure={row.critical} label={`critical open ${NOTICE_CATEGORY_LABEL[row.category]} notices`} />},
                  {key: 'new', header: 'of them new', width: column(0.9), renderCell: (row: CategoryRisk) => String(row.newCount)},
                  {key: 'reviewing', header: 'in review', width: column(0.9), renderCell: (row: CategoryRisk) => String(row.reviewing)},
                  {key: 'snoozed', header: 'Snoozed', width: column(0.9), renderCell: (row: CategoryRisk) => <FigureLink figure={row.snoozed} label={`snoozed ${NOTICE_CATEGORY_LABEL[row.category]} notices`} />},
                  {
                    key: 'handled',
                    header: `Handled (${HANDLED_RECENTLY_DAYS} days)`,
                    width: column(1.1),
                    renderCell: (row: CategoryRisk) => <FigureLink figure={row.handledRecently} label={`${NOTICE_CATEGORY_LABEL[row.category]} notices handled in the last ${HANDLED_RECENTLY_DAYS} days`} />,
                  },
                ]}
              />
            </VStack>
          </PanelCard>

          <Grid columns={{minWidth: 320, max: 2}} gap={4} align="start">
            <PanelCard title="Owners" subtitle="Each owner's applications and open notices">
              <LinkList
                title="Open notices by owner"
                items={owners.byOwner.map((row) => ({label: row.owner, detail: `${row.open} open · ${row.apps} ${row.apps === 1 ? 'app' : 'apps'}`, href: row.href}))}
                empty="No application has an owner yet."
              />
            </PanelCard>

            <PanelCard title="Coming up" subtitle="Notice deadlines, renewals and the dates on open notices">
              <VStack gap={4}>
                {dates.upcoming.map((window) => (
                  <DateList
                    key={window.toDays}
                    title={window.fromDays === 0 ? `In the next ${window.toDays} days` : `In ${window.fromDays}–${window.toDays} days`}
                    items={window.items}
                    empty="Nothing due."
                  />
                ))}
              </VStack>
            </PanelCard>
          </Grid>
        </>
      )}
    </>
  );
}

/**
 * The hero with decisions to make (Figma "Decisions"): one flat panel. At its head the count in the display style (red
 * when anything has no owner or has passed its date) and how many of each kind in words; below, the items by owner,
 * "No owner" first, each row with its reason, what and why, and its one step (only the first is primary).
 */
function DecisionHero({groups, icons}: {groups: DecisionGroup[]; icons: Record<string, string>}) {
  const isLoud = isDecisionLoud(groups);
  const total = groups.reduce((sum, group) => sum + group.items.length, 0);
  const counts = decisionCounts(groups);
  const passed = counts[DECISION_REASON.deadlinePassed] + counts[DECISION_REASON.datePassed];
  const kinds = [
    `${counts[DECISION_REASON.ownerLeft]} with an owner no longer active`,
    `${counts[DECISION_REASON.unassigned]} open ${counts[DECISION_REASON.unassigned] === 1 ? 'notice' : 'notices'} with no owner`,
    `${passed} passed and still open`,
    `${counts[DECISION_REASON.noBackup]} without an active backup owner`,
    `${counts[DECISION_REASON.reopened]} back in the queue`,
    `${counts[DECISION_REASON.accessToRemove]} ${counts[DECISION_REASON.accessToRemove] === 1 ? 'person' : 'people'} who left with access to remove`,
  ];
  return (
    <Card padding={0}>
      <VStack gap={0}>
        <VStack gap={1} paddingInline={5} paddingBlock={4}>
          <Heading level={2} style={{fontSize: 'var(--font-size-2xl)'}}>
            <Text type="display-1" hasTabularNumbers style={{color: isLoud ? 'var(--color-text-error)' : undefined}}>
              {total}
            </Text>{' '}
            {total === 1 ? 'needs a decision' : 'need a decision'}
          </Heading>
          <Text color="secondary">{`Grouped by owner${groups[0].owner === null ? `, ${NO_OWNER.toLowerCase()} first` : ''}`}</Text>
          <HStack gap={1} wrap="wrap" vAlign="center" paddingBlockStart={1}>
            <Text type="supporting" color="secondary">
              By reason (one item can have more than one):
            </Text>
            {kinds.map((line, index) => (
              <HStack key={line} gap={1} vAlign="center" as="span">
                <Text type="supporting" color="secondary">
                  {line}
                </Text>
                {index < kinds.length - 1 && (
                  <Text type="supporting" color="secondary" aria-hidden>
                    ·
                  </Text>
                )}
              </HStack>
            ))}
          </HStack>
        </VStack>
        {groups.map((group, index) => (
          <VStack key={group.owner?.id ?? NO_OWNER} gap={0}>
            <Divider />
            <List header={<GroupHeader group={group} />} hasDividers density="spacious">
              {group.items.map((item, row) => (
                <DecisionRow key={item.key} item={item} isPrimary={index === 0 && row === 0} icons={icons} />
              ))}
            </List>
          </VStack>
        ))}
      </VStack>
    </Card>
  );
}

/**
 * An owner's heading with its dot and count, in its loudest item's colour; "No owner" is always the error colour. It
 * sits on the list's own surface, with no band behind it.
 */
function GroupHeader({group}: {group: DecisionGroup}) {
  const label = group.owner?.name ?? NO_OWNER;
  // "No owner" is always the error colour; any other owner takes its loudest item's (colour means state).
  const variant = group.owner === null ? 'error' : REASON[group.items[0].steps[0].reason].variant;
  return (
    <HStack gap={2} vAlign="center" paddingInline={5} paddingBlockStart={3}>
      <StatusDot variant={variant === 'info' ? 'accent' : variant} label={label} aria-hidden />
      <Text type="supporting" weight="semibold" style={{color: `var(--color-text-${variant})`}}>
        {`${label} · ${group.items.length}`}
      </Text>
    </HStack>
  );
}

/**
 * One item that needs a decision (Figma "Governance review row"): its loudest reason as a badge in a column of its
 * own, what it is (linked as before) and which application, why in words, and one step. The step is described by the
 * row's title, so a screen reader can tell the buttons apart (WCAG 2.4.4).
 */
function DecisionRow({item, isPrimary, icons}: {item: DecisionItem; isPrimary: boolean; icons: Record<string, string>}) {
  const titleId = useId();
  const [first] = item.steps;
  const why = item.steps.map((step) => (step.date ? `${step.detail} · ${formatDate(step.date)}` : step.detail)).join(' · ');
  return (
    <ListItem
      align="start"
      startContent={
        <HStack width={BADGE_COLUMN}>
          <Badge label={REASON[first.reason].label} variant={REASON[first.reason].variant} />
        </HStack>
      }
      label={
        <HStack gap={3} vAlign="center" hAlign="between" wrap="wrap">
          <VStack gap={0.5} style={{flex: '1 1 16rem', minWidth: 0}}>
            <HStack gap={2} vAlign="center">
              {item.app && <AppIcon appId={item.app.id} name={item.app.name} version={icons[item.app.id] ?? null} size="xs" />}
              <Text id={titleId} weight="semibold">
                <Link href={item.href}>{item.label}</Link>
                {item.appName && ` · ${item.appName}`}
              </Text>
            </HStack>
            <Text type="supporting" color="secondary">
              {why}
            </Text>
          </VStack>
          <Button label={REASON[first.reason].step} aria-describedby={titleId} variant={isPrimary ? 'primary' : 'secondary'} size="sm" href={first.href} />
        </HStack>
      }
    />
  );
}

/** Nothing needs a decision: it says so in words, with no red and no primary button. */
function CalmHero() {
  return (
    <Card padding={5}>
      <VStack gap={2}>
        <Heading level={2} style={{fontSize: 'var(--font-size-2xl)'}}>
          Nothing needs a decision
        </Heading>
        <Text color="secondary">Every application has an active owner and an active backup owner, every open notice has an owner, and nothing has passed its date while still open.</Text>
      </VStack>
    </Card>
  );
}

/**
 * Last and quiet (Figma "Reports and exports"): History on the left; the PDF's period, the PDF and the portfolio CSV
 * (not while demo data is loaded) on the right, all secondary.
 */
function Reports({hasDemoData}: {hasDemoData: boolean}) {
  // [51] The period the PDF's "notable changes" covers; the rest of the report is the board as it is now.
  const [period, setPeriod] = useState<HistoryPeriod>(DEFAULT_HISTORY_PERIOD);
  /** A file download, not a page: loaded as a whole page so the server answers it once. */
  const reportUrl = `${ROUTES.governanceReport}?${new URLSearchParams({[UI_QUERY.period]: period})}`;
  return (
    <HStack gap={4} hAlign="between" vAlign="center" wrap="wrap">
      <VStack gap={1}>
        <Heading level={2} color="secondary" style={{fontSize: 'var(--text-heading-3-size)'}}>
          Reports and exports
        </Heading>
        <Link href={ROUTES.governanceHistory} size="sm" weight="bold">
          History: what changed, and who did it
        </Link>
      </VStack>
      <HStack gap={2} vAlign="center" wrap="wrap">
        <Selector label="Report period" isLabelHidden options={REPORT_PERIOD_OPTIONS} value={period} onChange={(value) => setPeriod(value as HistoryPeriod)} width={160} size="sm" />
        {/* A plain page load, not a client navigation: the server builds the PDF once and the browser saves it. */}
        <Button
          label="Export PDF"
          variant="secondary"
          size="sm"
          // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a file download: a client navigation fetched it twice
          onClick={() => window.location.assign(reportUrl)}
        />
        {/* [45] Every active application's score, coverage, scoring version and open notices, for a spreadsheet. */}
        {hasDemoData ? (
          <Text size="sm" color="secondary">
            Portfolio CSV is left out while demo data is loaded.
          </Text>
        ) : (
          <Button label="Portfolio CSV" variant="secondary" size="sm" onClick={() => window.location.assign(ROUTES.governancePortfolio)} />
        )}
      </HStack>
    </HStack>
  );
}

/**
 * A row of numbers (Figma "Portfolio at a glance"), each linking to the list behind it, in its state's colour when it
 * counts something, with its words below (never colour alone).
 */
function FigureRow({noun, figures}: {noun: string; figures: {label: string; figure: Figure; colour: string}[]}) {
  return (
    <Grid columns={{minWidth: 120, max: 5}} gap={4}>
      {figures.map(({label, figure, colour}) => (
        <VStack key={label} gap={0.5}>
          <Text
            weight="semibold"
            hasTabularNumbers
            style={{
              fontSize: 'var(--text-heading-1-size)',
              color: figure.count > 0 ? colour : 'var(--color-text-secondary)',
            }}>
            <Link href={figure.href} type="inherit" color="inherit" weight="bold" label={`${figure.count} ${noun}: ${label}`}>
              {String(figure.count)}
            </Link>
          </Text>
          <Text type="supporting" color="secondary">
            {label}
          </Text>
        </VStack>
      ))}
    </Grid>
  );
}

/** A count in the risk table; its accessible name says what it counts, since the number alone does not. */
function FigureLink({figure, label}: {figure: Figure; label: string}) {
  return (
    <Link href={figure.href} label={`${figure.count} ${label}`}>
      {String(figure.count)}
    </Link>
  );
}

/** A titled list with its count; every item is shown and links to the app or notice it is about. */
function LinkList({title, items, empty}: {title: string; items: NamedLink[]; empty: string}) {
  return (
    <VStack gap={1}>
      <Heading level={3}>{`${title} (${items.length})`}</Heading>
      {items.length === 0 ? (
        <Text size="sm" color="secondary">
          {empty}
        </Text>
      ) : (
        items.map((item, index) => (
          <VStack key={`${item.href}-${index}`} gap={0}>
            {index > 0 && <Divider />}
            <HStack gap={2} hAlign="between" paddingBlock={1} wrap="wrap">
              <Link href={item.href} size="sm">
                {item.label}
              </Link>
              <Text type="supporting" color="secondary">
                {item.detail}
              </Text>
            </HStack>
          </VStack>
        ))
      )}
    </VStack>
  );
}

function DateList({title, items, empty}: {title: string; items: DatedItem[]; empty: string}) {
  return <LinkList title={title} items={items.map((item) => ({...item, detail: `${item.detail} · ${formatDate(item.date)}`}))} empty={empty} />;
}
