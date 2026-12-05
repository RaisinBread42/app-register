'use client';

import {useDeferredValue, useEffect, useMemo, useRef, useState} from 'react';
import {useRouter, useSearchParams} from 'next/navigation';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {HStack} from '@astryxdesign/core/HStack';
import {Link} from '@astryxdesign/core/Link';
import {SegmentedControl, SegmentedControlItem} from '@astryxdesign/core/SegmentedControl';
import {Selector} from '@astryxdesign/core/Selector';
import {StatusDot} from '@astryxdesign/core/StatusDot';
import {Table, proportional, useTableGroupedRows} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {useToast} from '@astryxdesign/core/Toast';
import {VStack} from '@astryxdesign/core/VStack';
import {
  APP_CRITICALITIES,
  APP_GROUP,
  APP_GROUPS,
  APP_LIST_SORTS,
  APP_LIST_TAB,
  APP_STATE,
  COMING_UP_TONE,
  CRITICALITY_FILTER_NOT_SET,
  DATE_KIND,
  FILTER_ALL,
  HEALTH_STATUS,
  PLAN_ALLOWANCE,
  ROUTES,
  UI_QUERY_ON,
  type AppGroup,
  type AppListSort,
  type AppListTab,
  type ComingUpTone,
  type HealthStatus,
  appRoute,
} from '@/lib/constants';
import type {App, AppImportCounts} from '@/lib/ui/api-client';
import {
  appGroup,
  appListTab,
  appListTabCounts,
  applyAppListView,
  attentionPhrase,
  catalogOwners,
  DEFAULT_APP_LIST_VIEW,
  filterByName,
  isFiltered,
  isGrouped,
  nextDate,
  rowHealthWord,
  scoreState,
  viewForTab,
  type AppListView,
  type IssueSummary,
} from '@/lib/ui/catalog';
import {
  APP_LIST_SORT_LABEL,
  CRITICALITY_LABEL,
  CRITICALITY_NOT_SET,
  HEALTH_FILTER_OPTIONS,
  KIND_LABEL,
  KIND_OPTIONS,
  NOTICE_SEVERITY_LABEL,
  NOTICE_SEVERITY_VARIANT,
} from '@/lib/ui/copy';
import {appListQuery, appListViewFrom} from '@/lib/ui/list-filters';
import {rememberListQuery} from '@/lib/ui/list-memory';
import {DEFAULT_INBOX_VIEW, deadlineTag, inboxQuery} from '@/lib/ui/notice-inbox';
import {coverageShort, formatDate, healthWord} from '@/lib/ui/register-view';
import {unarchiveAppAction} from '../actions';
import {AppCell} from '../_components/AppIdentity';
import {PageFrame} from '../_components/PageFrame';
import {PageHeader} from '../_components/PageHeader';
import {UpgradeCard} from '../_components/UpgradeCard';
import {AddApplicationDialog} from './AddApplicationDialog';
import {ImportApplicationsDialog} from './ImportApplicationsDialog';
import type {PersonOption} from './AppForm';

/** Narrow enough floors that every column fits a 1280 px screen beside the side nav. */
const column = (share: number) => proportional(share, {minWidth: 80});

/** [77] The filter bar's options; "any" reads as "Type: any" on the closed selector. */
const TYPE_FILTERS = [{value: FILTER_ALL, label: 'Any type'}, ...KIND_OPTIONS];
const CRITICALITY_FILTERS = [
  {value: FILTER_ALL, label: 'Any criticality'},
  ...APP_CRITICALITIES.map((value) => ({value, label: CRITICALITY_LABEL[value]})),
  {value: CRITICALITY_FILTER_NOT_SET, label: CRITICALITY_NOT_SET},
];
const NOTICE_FILTERS = [
  {value: FILTER_ALL, label: 'Any notices'},
  {value: UI_QUERY_ON, label: 'Open notices'},
];
const SORT_OPTIONS = APP_LIST_SORTS.map((sort) => ({value: sort, label: APP_LIST_SORT_LABEL[sort]}));
/** [69] The view switch, in order: the apps that need help first. */
const LIST_TABS: {tab: AppListTab; label: string}[] = [
  {tab: APP_LIST_TAB.attention, label: 'Needs attention'},
  {tab: APP_LIST_TAB.all, label: 'All'},
  {tab: APP_LIST_TAB.notMonitored, label: 'Not monitored'},
  {tab: APP_LIST_TAB.archived, label: 'Archived'},
];
/** [69] Each group's heading, in its state's colour on the list's own surface (never a band in the page colour); [77] with its dot. */
const GROUP_HEADING: Record<AppGroup, {label: string; color: string; dot: 'warning' | 'success' | 'neutral'}> = {
  [APP_GROUP.attention]: {label: 'Need attention', color: 'var(--color-text-warning)', dot: 'warning'},
  [APP_GROUP.good]: {label: 'Looking good', color: 'var(--color-text-success)', dot: 'success'},
  [APP_GROUP.notMonitored]: {label: 'Not monitored', color: 'var(--color-text-secondary)', dot: 'neutral'},
};
/** [77] A score and its word in their state's text colour; a healthy score stays plain beside its small badge. */
const SCORE_COLOR: Partial<Record<HealthStatus, string>> = {
  [HEALTH_STATUS.critical]: 'var(--color-text-error)',
  [HEALTH_STATUS.attention]: 'var(--color-text-warning)',
};
/** [77] A deadline notice's tag: passed is the loudest, soon amber, later quiet. */
const DEADLINE_TAG_VARIANT: Record<ComingUpTone, 'error' | 'warning' | 'neutral'> = {
  [COMING_UP_TONE.passed]: 'error',
  [COMING_UP_TONE.soon]: 'warning',
  [COMING_UP_TONE.later]: 'neutral',
};
const AGENT_GUIDE_TOOLTIP =
  'Downloads a Markdown (.md) file to give your AI agent. It connects to App Register after you approve it in your browser, then adds your applications with you: it finds what it can and asks you for the rest.';

/** The list the view switch controls (each segment's aria-controls). */
const LIST_PANEL_ID = 'applications-list';

/** [77] "In-house · Bookings · Contoso": the type, category and vendor under the name. */
const appMeta = (app: App) => [KIND_LABEL[app.kind], app.category, app.vendor].filter(Boolean).join(' · ');
/** "Needs attention first" → "needs attention first", for "Sort: …" and the list's foot. */
const lowerFirst = (text: string) => `${text.charAt(0).toLowerCase()}${text.slice(1)}`;

type Props = {
  apps: App[];
  /** Each app's most severe open notice, worked out on the server; null when the notices could not be read. */
  issues: Record<string, IssueSummary> | null;
  archivedApps: App[];
  /** One Idempotency-Key per archived app for Unarchive, rendered with the page. */
  unarchiveKeys: Record<string, string>;
  people: PersonOption[];
  addKey: string;
  /** [39] The Idempotency-Key of the next CSV import's commit. */
  importKey: string;
  /** [38] While the workspace holds demo data, nothing is added, imported or exported (D14). */
  hasDemoData?: boolean;
  /** [83] Set when the free plan's applications are all used: the upgrade card shows, and Add and Import wait for the paid plan. */
  fullApps?: {used: number; limit: number} | null;
  initialView: AppListView;
  isAddOpen: boolean;
  today: string;
  /** [77] The header's freshness ("checked 4 min ago"), worded on the server so the server and the browser agree. */
  checked: string;
};

/**
 * The applications catalog (spec §4): one dense row per app with its highest active
 * issue, the apps that need attention first, and search, filters and sort in the URL.
 */
export function ApplicationsView({apps, issues: issueRecord, archivedApps, unarchiveKeys, people, addKey, importKey, hasDemoData = false, fullApps = null, initialView, isAddOpen, today, checked}: Props) {
  const searchParams = useSearchParams();
  const [view, setView] = useState<AppListView>(initialView);
  const [isAdding, setIsAdding] = useState(isAddOpen);
  /** The query string this view last wrote, so its own URL updates are not read back as outside changes. */
  const written = useRef(appListQuery(initialView));
  const issues = useMemo(() => new Map(Object.entries(issueRecord ?? {})), [issueRecord]);
  // Typing stays quick on a long list: the table follows the search a moment later.
  const deferredView = useDeferredValue(view);
  const shown = useMemo(() => applyAppListView(apps, deferredView, issues, today), [apps, deferredView, issues, today]);
  const counts = useMemo(() => appListTabCounts(apps, archivedApps.length, issues), [apps, archivedApps.length, issues]);
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set());
  const grouped = useTableGroupedRows<App>({
    data: shown,
    // The group key is the heading a person sees: Astryx names each chevron after it ("Collapse group Need attention").
    groupBy: (app) => GROUP_HEADING[appGroup(app, issues)].label,
    groupOrder: APP_GROUPS.map((group) => GROUP_HEADING[group].label),
    collapsedGroups,
    onToggleGroup: (key) =>
      setCollapsedGroups((previous) => {
        const next = new Set(previous);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        return next;
      }),
    renderGroupHeader: (label, count) => <GroupHeader group={APP_GROUPS.find((group) => GROUP_HEADING[group].label === label)!} count={count} />,
    getRowKey: (app) => app.id,
  });
  // Without the notices, an app with an open one would look good: the list is not grouped and nothing is counted as calm.
  const isGroupedView = isGrouped(deferredView) && issueRecord !== null;
  const attentionCount = issueRecord === null ? null : counts[APP_LIST_TAB.attention];
  const tab = appListTab(view);
  const owners = useMemo(() => {
    const listed = catalogOwners(apps);
    // A shared link can name an owner who owns nothing now: say so instead of showing an unnamed filter.
    const isUnlisted = view.owner !== FILTER_ALL && !listed.some((owner) => owner.value === view.owner);
    return [{value: FILTER_ALL, label: 'Anyone'}, ...listed, ...(isUnlisted ? [{value: view.owner, label: 'Owner with no applications'}] : [])];
  }, [apps, view.owner]);

  // The URL is the source of truth: when it changes from outside (topbar search, the side nav,
  // Back and Forward), the list follows it.
  const urlQuery = searchParams.toString();
  useEffect(() => {
    const fromUrl = appListViewFrom(Object.fromEntries(new URLSearchParams(urlQuery)));
    const asQuery = appListQuery(fromUrl);
    rememberListQuery(asQuery);
    if (asQuery !== written.current) {
      written.current = asQuery;
      setView(fromUrl);
    }
  }, [urlQuery]);

  /** Every change goes into the URL (no server round trip), so Back from an app and shared links restore the same list. */
  const update = (change: Partial<AppListView>) => {
    const next = {...view, ...change};
    setView(next);
    written.current = appListQuery(next);
    rememberListQuery(written.current);
    window.history.replaceState(null, '', `${ROUTES.applications}${written.current}`);
  };
  /** [69] A new view starts with every group open, so a group collapsed in another view never hides its rows here. */
  const switchTab = (next: AppListTab) => {
    setCollapsedGroups(new Set());
    update(viewForTab(next));
  };
  // [69] The page's one primary action; Import is secondary, the AI agent guide and Export quiet links.
  // [83] At the free plan's limit the upgrade card holds the one primary: Add and Import step back, disabled, and say why.
  const limitTooltip = fullApps ? `The free plan holds ${fullApps.limit} applications` : undefined;
  const addButton = (
    <Button label="Add application" variant={fullApps ? 'secondary' : 'primary'} isDisabled={fullApps !== null} tooltip={limitTooltip} onClick={() => setIsAdding(true)} />
  );
  // [39] Import from CSV (a dry run first) and export to CSV (a plain page load, so the file downloads).
  const [isImporting, setIsImporting] = useState(false);
  const showToast = useToast();
  const importButton = <Button label="Import CSV" variant="secondary" isDisabled={fullApps !== null} tooltip={limitTooltip} onClick={() => setIsImporting(true)} />;
  const exportLink = (
    <Link weight="semibold" onClick={() => window.location.assign(ROUTES.applicationsExport)}>
      Export CSV
    </Link>
  );
  // [59] A Markdown guide for an AI agent: it checks that it can reach App Register, connects after the user approves it
  // in the browser, and adds their applications with them.
  // [84] "Where are your apps?": find them in the sources already connected, then review and add them in one go.
  const findLink = (
    <Link href={ROUTES.getStarted} weight="semibold">
      Find your applications
    </Link>
  );
  const agentLink = (
    <Link weight="semibold" tooltip={AGENT_GUIDE_TOOLTIP} onClick={() => window.location.assign(ROUTES.agentGuide)}>
      AI agent guide
    </Link>
  );
  const imported = ({added, updated, unchanged}: AppImportCounts) => showToast({body: `Imported: ${added} added, ${updated} updated, ${unchanged} skipped.`});
  /** [77] Health and Notices come in by URL (Governance links to them): shown only while set, so a filtered list says so. */
  const isHealthShown = view.health !== FILTER_ALL && tab !== APP_LIST_TAB.notMonitored;

  return (
    <PageFrame crumbs={[{label: 'Applications'}]}>
      <PageHeader
        title="Applications"
        description={
          apps.length > 0 ? (
            <HeaderMeta active={apps.length} attention={attentionCount} checked={checked} />
          ) : (
            'Every application your company buys or builds, the ones that need attention first.'
          )
        }
        actions={
          !hasDemoData && (apps.length > 0 || archivedApps.length > 0) ? (
            <HStack gap={4} wrap="wrap" vAlign="center">
              {findLink}
              {agentLink}
              {apps.length > 0 && exportLink}
              <HStack gap={2} wrap="wrap" vAlign="center">
                {importButton}
                {addButton}
              </HStack>
            </HStack>
          ) : undefined
        }
      />
      {fullApps && !hasDemoData && <UpgradeCard kind={PLAN_ALLOWANCE.apps} used={fullApps.used} limit={fullApps.limit} />}
      {issueRecord === null && apps.length > 0 && (
        <Banner
          status="warning"
          title="Notices could not be loaded"
          description="The highest active issue is missing for now, so the order may not show what needs attention first. Reload to try again."
          collapsible={false}
        />
      )}
      {apps.length === 0 && archivedApps.length === 0 ? (
        <Card>
          <EmptyState
            title="No applications yet"
            description="Nothing is being watched until you add an application, so an empty list does not mean all is well. Add the first one, or import a CSV file of them, to see their health, notices and dates."
            actions={
              <HStack gap={2} wrap="wrap" vAlign="center">
                {addButton}
                {importButton}
                {findLink}
                {agentLink}
              </HStack>
            }
          />
        </Card>
      ) : (
        <Card elevation="med" padding={0} style={{overflow: 'hidden'}}>
          <VStack gap={0}>
            <HStack gap={3} paddingInline={4} paddingBlock={4} hAlign="between" vAlign="center" wrap="wrap">
              {/* On a phone the switch keeps its whole labels and counts and scrolls sideways, instead of cutting them short. */}
              <HStack isScrollable maxWidth="100%">
                <SegmentedControl label="Applications view" value={tab} onChange={(value) => switchTab(value as AppListTab)} style={{maxWidth: 'none', flexShrink: 0}}>
                  {LIST_TABS.map((item) => (
                    <SegmentedControlItem
                      key={item.tab}
                      value={item.tab}
                      label={item.tab === APP_LIST_TAB.attention && attentionCount === null ? item.label : `${item.label} ${counts[item.tab]}`}
                      aria-controls={LIST_PANEL_ID}
                    />
                  ))}
                </SegmentedControl>
              </HStack>
              <TextInput
                label="Filter applications by name"
                isLabelHidden
                placeholder="Filter by name"
                startIcon="search"
                value={view.query}
                onChange={(value) => update({query: value ?? ''})}
                width={260}
              />
            </HStack>
            {view.state === APP_STATE.active && (
              <HStack
                gap={2}
                paddingInline={4}
                paddingBlock={3}
                hAlign="between"
                vAlign="center"
                wrap="wrap"
                style={{background: 'var(--color-background-muted)', borderBlock: 'var(--border-width) solid var(--color-border)'}}>
                <HStack gap={2} vAlign="center" wrap="wrap">
                  <FilterSelector label="Type" options={TYPE_FILTERS} value={view.kind} onChange={(value) => update({kind: value})} />
                  <FilterSelector label="Owner" anyWord="anyone" options={owners} value={view.owner} onChange={(value) => update({owner: value})} hasSearch />
                  <FilterSelector label="Criticality" options={CRITICALITY_FILTERS} value={view.criticality} onChange={(value) => update({criticality: value})} />
                  {isHealthShown && <FilterSelector label="Health" options={HEALTH_FILTER_OPTIONS} value={view.health} onChange={(value) => update({health: value})} />}
                  {view.openNotices && (
                    <FilterSelector label="Notices" options={NOTICE_FILTERS} value={UI_QUERY_ON} onChange={(value) => update({openNotices: value === UI_QUERY_ON})} />
                  )}
                </HStack>
                <Selector
                  label="Sort"
                  isLabelHidden
                  variant="ghost"
                  size="sm"
                  options={SORT_OPTIONS}
                  value={view.sort}
                  onChange={(value) => update({sort: (value as AppListSort | null) ?? DEFAULT_APP_LIST_VIEW.sort})}
                  renderValue={(option) => `Sort: ${lowerFirst(option.label ?? APP_LIST_SORT_LABEL[view.sort])}`}
                />
              </HStack>
            )}
            <VStack id={LIST_PANEL_ID} role="region" aria-label="Applications list" gap={0}>
              {view.state === APP_STATE.archived ? (
                <ArchivedTable apps={filterByName(archivedApps, view.query)} total={archivedApps.length} keys={unarchiveKeys} />
              ) : (
                <>
                  <Table
                    aria-label="Applications"
                    data={isGroupedView ? grouped.data : shown}
                    idKey={isGroupedView ? grouped.idKey : 'id'}
                    plugins={isGroupedView ? {grouped: grouped.plugin} : undefined}
                    hasHover
                    emptyState={
                      apps.length === 0 ? (
                        <EmptyState
                          title="No active applications"
                          description={`All ${archivedApps.length} are archived. Unarchive one from the Archived list, or add a new one.`}
                          isCompact
                        />
                      ) : tab === APP_LIST_TAB.attention && !isFiltered({...view, needsAttention: false}) ? (
                        <EmptyState
                          title="Nothing needs attention"
                          description="No open notices, passed deadlines, low or stale scores or failed checks right now."
                          actions={<Button label="Show all applications" variant="secondary" onClick={() => switchTab(APP_LIST_TAB.all)} />}
                          isCompact
                        />
                      ) : (
                        <EmptyState
                          title="No applications match these filters"
                          description="Change the search or clear the filters to see every application."
                          actions={<Button label="Clear filters" variant="secondary" onClick={() => update({...DEFAULT_APP_LIST_VIEW, sort: view.sort})} />}
                          isCompact
                        />
                      )
                    }
                    columns={[
                      {key: 'name', header: 'Application', width: proportional(2, {minWidth: 170}), renderCell: (app: App) => <AppCell app={app} meta={appMeta(app)} />},
                      {key: 'health', header: 'Health', width: proportional(1.4, {minWidth: 130}), renderCell: (app: App) => <HealthCell app={app} />},
                      {
                        key: 'issue',
                        header: 'Highest issue',
                        width: proportional(2.2, {minWidth: 170}),
                        renderCell: (app: App) => <IssueCell app={app} issue={issues.get(app.id)} today={today} />,
                      },
                      {key: 'owner', header: 'Owner', width: column(1), renderCell: (app: App) => app.owner.name},
                      {key: 'next', header: 'Next date', width: proportional(1.8, {minWidth: 110}), renderCell: (app: App) => <NextDateCell app={app} today={today} />},
                    ]}
                  />
                  <HStack paddingInline={4} paddingBlock={4} role="status">
                    <Text type="supporting" color="secondary">
                      {`Showing ${shown.length} of ${apps.length} · ${lowerFirst(APP_LIST_SORT_LABEL[deferredView.sort])}`}
                    </Text>
                  </HStack>
                </>
              )}
            </VStack>
          </VStack>
        </Card>
      )}
      <AddApplicationDialog isOpen={isAdding} onClose={() => setIsAdding(false)} idempotencyKey={addKey} people={people} />
      <ImportApplicationsDialog isOpen={isImporting} onClose={() => setIsImporting(false)} idempotencyKey={importKey} onImported={imported} />
    </PageFrame>
  );
}

/** [77] "24 active · 4 need attention · checked 4 min ago", the count that needs attention in the warning colour. */
function HeaderMeta({active, attention, checked}: {active: number; attention: number | null; checked: string}) {
  return (
    <>
      {`${active} active · `}
      {attention !== null && (
        <>
          {attention > 0 ? (
            <Text weight="semibold" style={{color: 'var(--color-text-warning)'}}>
              {attentionPhrase(attention)}
            </Text>
          ) : (
            attentionPhrase(attention)
          )}
          {' · '}
        </>
      )}
      {checked}
    </>
  );
}

/** [77] A compact filter: "Type: any" closed, the full option names open. */
function FilterSelector({
  label,
  anyWord = 'any',
  options,
  value,
  onChange,
  hasSearch = false,
}: {
  label: string;
  anyWord?: string;
  options: {value: string; label: string}[];
  value: string;
  onChange: (value: string) => void;
  hasSearch?: boolean;
}) {
  return (
    <Selector
      label={label}
      isLabelHidden
      variant="ghost"
      size="sm"
      options={options}
      value={value}
      onChange={(next) => onChange(next ?? FILTER_ALL)}
      renderValue={(option) => `${label}: ${option.value === FILTER_ALL ? anyWord : option.label}`}
      hasSearch={hasSearch}
    />
  );
}

function GroupHeader({group, count}: {group: AppGroup; count: number}) {
  const {label, color, dot} = GROUP_HEADING[group];
  return (
    <HStack gap={2} vAlign="center">
      <StatusDot variant={dot} label={label} aria-hidden />
      <Text size="sm" weight="semibold" style={{color}}>
        {`${label} · ${count}`}
      </Text>
    </HStack>
  );
}

/**
 * [77] The score and its word in their state's colour ("48 Critical" in red, "86 Needs attention" in amber); a healthy
 * score stays plain beside a small "Healthy" badge; no score is a grey badge with its word ("Not monitored"), and a
 * failed check says so. Its coverage below ([32]: every score says how much of it was checked).
 */
function HealthCell({app}: {app: App}) {
  const state = scoreState(app.health);
  const coverage = coverageShort(app.health);
  return (
    <VStack gap={0.5}>
      <HStack gap={2} vAlign="center" wrap="wrap">
        {state === HEALTH_STATUS.na ? (
          app.health.hasFailedCheck ? (
            <Text size="sm" weight="semibold" style={{color: SCORE_COLOR[HEALTH_STATUS.attention]}}>
              {healthWord(app.health)}
            </Text>
          ) : (
            <Badge label={healthWord(app.health)} variant="neutral" />
          )
        ) : state === HEALTH_STATUS.ok ? (
          <>
            <Text size="sm" hasTabularNumbers>
              {String(app.health.score)}
            </Text>
            <Badge label={healthWord(app.health)} variant="green" />
          </>
        ) : (
          <>
            <Text size="sm" weight="semibold" hasTabularNumbers style={{color: SCORE_COLOR[state]}}>
              {String(app.health.score)}
            </Text>
            <Text size="sm" style={{color: SCORE_COLOR[state]}}>
              {rowHealthWord(app.health)}
            </Text>
          </>
        )}
      </HStack>
      {coverage && (
        <Text type="supporting" color="secondary">
          {coverage}
        </Text>
      )}
    </VStack>
  );
}

/**
 * The most severe open notice: its severity, or a deadline's "Due in 6 days", then its title linked to it in the inbox;
 * otherwise what is known about issues (never an all-clear after a failed check).
 */
function IssueCell({app, issue, today}: {app: App; issue: IssueSummary | undefined; today: string}) {
  if (!issue) {
    // [69] Nothing recorded that a source can check: the next step, not a dead end. The app's page has its setup
    // checklist, which knows what is recorded already.
    if (app.health.score === null && !app.health.hasFailedCheck && app.health.coverage.total === 0) {
      return (
        <Link href={appRoute(app.id)} size="sm">
          Set up monitoring to start checks
        </Link>
      );
    }
    return (
      <Text size="sm" color="secondary">
        {app.health.score === null ? healthWord(app.health) : app.health.hasFailedCheck ? 'None known: last check failed' : 'No active issues'}
      </Text>
    );
  }
  const tag = deadlineTag(issue, today);
  return (
    <HStack gap={2} vAlign="center">
      <HStack style={{flex: 'none'}}>
        {tag ? (
          <Badge label={tag.label} variant={DEADLINE_TAG_VARIANT[tag.tone]} />
        ) : (
          <Badge label={NOTICE_SEVERITY_LABEL[issue.severity]} variant={NOTICE_SEVERITY_VARIANT[issue.severity]} />
        )}
      </HStack>
      <Link href={`${ROUTES.notices}${inboxQuery({...DEFAULT_INBOX_VIEW, notice: issue.matchId})}`} color="primary" size="sm" maxLines={2}>
        {issue.title}
      </Link>
    </HStack>
  );
}

/** "14 Dec 2026 notice deadline", the date bold; a passed deadline says so; or "None ahead". */
function NextDateCell({app, today}: {app: App; today: string}) {
  const next = nextDate(app, today);
  if (!next) {
    return (
      <Text size="sm" color="secondary">
        None ahead
      </Text>
    );
  }
  return (
    <HStack gap={1} vAlign="center" wrap="wrap">
      <Text size="sm" weight="semibold">
        {formatDate(next.date)}
      </Text>
      {next.isOverdue ? (
        <Badge label="Notice deadline passed" variant="red" />
      ) : (
        <Text size="sm" color="secondary">
          {next.kind === DATE_KIND.notice ? 'notice deadline' : 'renewal'}
        </Text>
      )}
    </HStack>
  );
}

/** Archived applications, each with Unarchive; the toast says why when it cannot (for example, the name is in use). */
function ArchivedTable({apps, total, keys}: {apps: App[]; total: number; keys: Record<string, string>}) {
  const router = useRouter();
  const showToast = useToast();
  const [pendingId, setPendingId] = useState<string | null>(null);
  const regionRef = useRef<HTMLDivElement>(null);
  const restore = async (app: App) => {
    setPendingId(app.id);
    const result = await unarchiveAppAction(keys[app.id], app.id);
    setPendingId(null);
    showToast(result.ok ? {body: `${app.name} is active again`} : {body: `Could not unarchive: ${result.error}`, type: 'error'});
    // The row (and its button) leaves the list: keep keyboard focus on the list, not the page.
    regionRef.current?.focus();
    router.refresh();
  };
  return (
    <VStack ref={regionRef} tabIndex={-1} gap={0}>
      <Table
        aria-label="Archived applications"
        data={apps}
        idKey="id"
        hasHover
        emptyState={
          <EmptyState
            title={total === 0 ? 'No archived applications' : 'Nothing archived matches the search'}
            description={total === 0 ? 'Archived applications show here, each with Unarchive.' : 'Change or clear the search.'}
            isCompact
          />
        }
        columns={[
          {
            key: 'name',
            header: 'Application',
            width: proportional(2, {minWidth: 150}),
            renderCell: (app: App) => (
              <VStack gap={1}>
                <AppCell app={app} meta={appMeta(app)} />
                <Text type="supporting" color="secondary">{`Archived ${app.archivedAt ? formatDate(app.archivedAt) : ''}`}</Text>
              </VStack>
            ),
          },
          {
            key: 'action',
            header: 'Action',
            width: proportional(1, {minWidth: 100}),
            renderCell: (app: App) => <Button label="Unarchive" size="sm" variant="secondary" isLoading={pendingId === app.id} onClick={() => void restore(app)} />,
          },
        ]}
      />
    </VStack>
  );
}
