'use client';

import {useDeferredValue, useEffect, useMemo, useRef, useState} from 'react';
import {useRouter, useSearchParams} from 'next/navigation';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Tooltip} from '@astryxdesign/core/Tooltip';
import {Card} from '@astryxdesign/core/Card';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {HStack} from '@astryxdesign/core/HStack';
import {Link} from '@astryxdesign/core/Link';
import {Selector} from '@astryxdesign/core/Selector';
import {Table, proportional, useTableGroupedRows} from '@astryxdesign/core/Table';
import {Tab, TabList} from '@astryxdesign/core/TabList';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {useToast} from '@astryxdesign/core/Toast';
import {VStack} from '@astryxdesign/core/VStack';
import {APP_CRITICALITIES, APP_GROUP, APP_GROUPS, APP_LIST_SORTS, APP_LIST_TAB, APP_STATE, CRITICALITY_FILTER_NOT_SET, DATE_KIND, FILTER_ALL, ROUTES, UI_QUERY_ON, type AppGroup, type AppListSort, type AppListTab, appRoute} from '@/lib/constants';
import type {App, AppImportCounts} from '@/lib/ui/api-client';
import {appGroup, appListTab, appListTabCounts, applyAppListView, catalogOwners, DEFAULT_APP_LIST_VIEW, filterByName, isFiltered, isGrouped, nextDate, viewForTab, type AppListView, type IssueSummary} from '@/lib/ui/catalog';
import {
  APP_LIST_SORT_LABEL,
  CRITICALITY_LABEL,
  CRITICALITY_NOT_SET,
  HEALTH_FILTER_OPTIONS,
  KIND_LABEL,
  KIND_OPTIONS,
  NOT_SET,
  NOTICE_SEVERITY_LABEL,
  NOTICE_SEVERITY_VARIANT,
} from '@/lib/ui/copy';
import {appListQuery, appListViewFrom} from '@/lib/ui/list-filters';
import {rememberListQuery} from '@/lib/ui/list-memory';
import {DEFAULT_INBOX_VIEW, inboxQuery} from '@/lib/ui/notice-inbox';
import {coverageShort, formatDate, healthWord} from '@/lib/ui/register-view';
import {unarchiveAppAction} from '../actions';
import {AppCell} from '../_components/AppIdentity';
import {ScorePill} from '../_components/Health';
import {PageFrame} from '../_components/PageFrame';
import {PageHeader} from '../_components/PageHeader';
import {AddApplicationDialog} from './AddApplicationDialog';
import {ImportApplicationsDialog} from './ImportApplicationsDialog';
import type {PersonOption} from './AppForm';

/** Narrow enough floors that every column fits a 1280 px screen beside the side nav. */
const column = (share: number) => proportional(share, {minWidth: 80});

const TYPE_FILTERS = [{value: FILTER_ALL, label: 'All types'}, ...KIND_OPTIONS];
const CRITICALITY_FILTERS = [
  {value: FILTER_ALL, label: 'All criticality'},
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
/** [69] Each group's heading, in its state's colour on the list's own surface (never a band in the page colour). */
const GROUP_HEADING: Record<AppGroup, {label: string; color: string}> = {
  [APP_GROUP.attention]: {label: 'Need attention', color: 'var(--color-text-warning)'},
  [APP_GROUP.good]: {label: 'Looking good', color: 'var(--color-text-success)'},
  [APP_GROUP.notMonitored]: {label: 'Not monitored', color: 'var(--color-text-secondary)'},
};

/** The list the view switch controls (its tabs' aria-controls). */
const LIST_PANEL_ID = 'applications-list';

/** "Finance · Fabrikam": the category and vendor under the name. */
const appMeta = (app: App) => [app.category, app.vendor].filter(Boolean).join(' · ') || NOT_SET;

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
  initialView: AppListView;
  isAddOpen: boolean;
  today: string;
};

/**
 * The applications catalog (spec §4): one dense row per app with its highest active
 * issue, the apps that need attention first, and search, filters and sort in the URL.
 */
export function ApplicationsView({apps, issues: issueRecord, archivedApps, unarchiveKeys, people, addKey, importKey, hasDemoData = false, initialView, isAddOpen, today}: Props) {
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
  const owners = useMemo(() => {
    const listed = catalogOwners(apps);
    // A shared link can name an owner who owns nothing now: say so instead of showing an unnamed filter.
    const isUnlisted = view.owner !== FILTER_ALL && !listed.some((owner) => owner.value === view.owner);
    return [{value: FILTER_ALL, label: 'All owners'}, ...listed, ...(isUnlisted ? [{value: view.owner, label: 'Owner with no applications'}] : [])];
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
  const switchTab = (tab: AppListTab) => {
    setCollapsedGroups(new Set());
    update(viewForTab(tab));
  };
  // [69] The page's one primary action; Import and Export are secondary, the AI agent guide is quiet.
  const addButton = <Button label="+ Add application" variant="primary" onClick={() => setIsAdding(true)} />;
  // [39] Import from CSV (a dry run first) and export to CSV (a plain page load, so the file downloads).
  const [isImporting, setIsImporting] = useState(false);
  const showToast = useToast();
  const importButton = <Button label="Import CSV" variant="secondary" onClick={() => setIsImporting(true)} />;
  const exportButton = <Button label="Export CSV" variant="secondary" onClick={() => window.location.assign(ROUTES.applicationsExport)} />;
  // [59] A Markdown guide for an AI agent: it checks that it can reach App Register, connects after the user approves it
  // in the browser, and adds their applications with them.
  const agentButton = (
    <Tooltip content="Downloads a Markdown (.md) file to give your AI agent. It connects to App Register after you approve it in your browser, then adds your applications with you: it finds what it can and asks you for the rest.">
      <Button label="Download AI agent guide" variant="ghost" onClick={() => window.location.assign(ROUTES.agentGuide)} />
    </Tooltip>
  );
  const imported = ({added, updated, unchanged}: AppImportCounts) => showToast({body: `Imported: ${added} added, ${updated} updated, ${unchanged} skipped.`});

  return (
    <PageFrame crumbs={[{label: 'Applications'}]}>
      <PageHeader
        title="Applications"
        description={
          apps.length > 0
            ? [`${apps.length} active`, attentionCount === null ? '' : `${attentionCount} ${attentionCount === 1 ? 'needs' : 'need'} attention`].filter(Boolean).join(' · ')
            : 'Every application your company buys or builds, the ones that need attention first.'
        }
        actions={
          !hasDemoData && (apps.length > 0 || archivedApps.length > 0) ? (
            <HStack gap={2} wrap="wrap" vAlign="center">
              {agentButton}
              {apps.length > 0 && exportButton}
              {importButton}
              {addButton}
            </HStack>
          ) : undefined
        }
      />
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
              <HStack gap={2} wrap="wrap">
                {addButton}
                {importButton}
                {agentButton}
              </HStack>
            }
          />
        </Card>
      ) : (
        <Card padding={0}>
          <VStack gap={0}>
            <HStack gap={3} paddingInline={4} paddingBlockStart={3} hAlign="between" vAlign="center" wrap="wrap">
              <TabList value={appListTab(view)} onChange={(tab) => switchTab(tab as AppListTab)} role="tablist" aria-label="Applications view">
                {LIST_TABS.map(({tab, label}) => (
                  <Tab
                    key={tab}
                    value={tab}
                    label={label}
                    panelId={LIST_PANEL_ID}
                    endContent={tab === APP_LIST_TAB.attention && attentionCount === null ? undefined : <Badge variant="neutral" label={String(counts[tab])} />}
                  />
                ))}
              </TabList>
              <TextInput
                label="Filter applications by name"
                isLabelHidden
                placeholder="Filter by name…"
                value={view.query}
                onChange={(value) => update({query: value ?? ''})}
                width={260}
              />
            </HStack>
            {view.state === APP_STATE.active && (
              <HStack gap={2} paddingInline={4} paddingBlock={3} vAlign="center" wrap="wrap">
                <Selector label="Type" isLabelHidden options={TYPE_FILTERS} value={view.kind} onChange={(value) => update({kind: value ?? FILTER_ALL})} width={128} />
                <Selector
                  label="Criticality"
                  isLabelHidden
                  options={CRITICALITY_FILTERS}
                  value={view.criticality}
                  onChange={(value) => update({criticality: value ?? FILTER_ALL})}
                  width={128}
                />
                <Selector label="Owner" isLabelHidden options={owners} value={view.owner} onChange={(value) => update({owner: value ?? FILTER_ALL})} width={128} hasSearch />
                <Selector label="Health" isLabelHidden options={HEALTH_FILTER_OPTIONS} value={view.health} onChange={(value) => update({health: value ?? FILTER_ALL})} width={128} />
                <Selector
                  label="Notices"
                  isLabelHidden
                  options={NOTICE_FILTERS}
                  value={view.openNotices ? UI_QUERY_ON : FILTER_ALL}
                  onChange={(value) => update({openNotices: value === UI_QUERY_ON})}
                  width={128}
                />
                <Selector
                  label="Sort by"
                  isLabelHidden
                  options={SORT_OPTIONS}
                  value={view.sort}
                  onChange={(value) => update({sort: (value as AppListSort | null) ?? DEFAULT_APP_LIST_VIEW.sort})}
                  width={180}
                />
              </HStack>
            )}
            <VStack id={LIST_PANEL_ID} role="tabpanel" aria-label="Applications list" gap={0}>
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
                  ) : appListTab(view) === APP_LIST_TAB.attention && !isFiltered({...view, needsAttention: false}) ? (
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
                  {
                    key: 'kind',
                    header: 'Type',
                    width: proportional(1.1, {minWidth: 110}),
                    renderCell: (app: App) => (
                      <Text size="sm" color="secondary">
                        {KIND_LABEL[app.kind]}
                      </Text>
                    ),
                  },
                  {key: 'health', header: 'Health', width: column(1.3), renderCell: (app: App) => <HealthCell app={app} group={appGroup(app, issues)} />},
                  {
                    key: 'issue',
                    header: 'Highest active issue',
                    width: proportional(2.2, {minWidth: 170}),
                    renderCell: (app: App) => <IssueCell app={app} issue={issues.get(app.id)} />,
                  },
                  {key: 'owner', header: 'Owner', width: column(1.1), renderCell: (app: App) => app.owner.name},
                  {
                    key: 'criticality',
                    header: 'Criticality',
                    width: column(0.9),
                    renderCell: (app: App) => (app.criticality ? CRITICALITY_LABEL[app.criticality] : CRITICALITY_NOT_SET),
                  },
                  {key: 'next', header: 'Next date', width: column(1), renderCell: (app: App) => <NextDateCell app={app} today={today} />},
                ]}
              />
              <HStack paddingInline={4} paddingBlock={4} role="status">
                <Text type="supporting" color="secondary">
                  {`Showing ${shown.length} of ${apps.length} applications${isFiltered(deferredView) ? ' (filtered)' : ''}`}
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

function GroupHeader({group, count}: {group: AppGroup; count: number}) {
  const {label, color} = GROUP_HEADING[group];
  return (
    <Text size="sm" weight="semibold" style={{color}}>
      {`${label} · ${count}`}
    </Text>
  );
}

/**
 * The score with a word ("Healthy", "Needs attention"), or "Not monitored" when nothing has been checked; its coverage
 * below. [69] A healthy row stays quiet: the score as plain text beside a small "Healthy" badge.
 */
function HealthCell({app, group}: {app: App; group: AppGroup}) {
  const coverage = coverageShort(app.health);
  return (
    <VStack gap={0.5}>
      <HStack gap={2} vAlign="center" wrap="wrap">
        {group === APP_GROUP.good ? (
          <>
            <Text size="sm" hasTabularNumbers>
              {String(app.health.score)}
            </Text>
            <Badge label={healthWord(app.health)} variant="green" />
          </>
        ) : (
          <>
            <ScorePill health={app.health} />
            <Text size="sm" color="secondary">
              {healthWord(app.health)}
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

/** The most severe open notice, linked to it in the inbox; otherwise what is known about issues (never an all-clear after a failed check). */
function IssueCell({app, issue}: {app: App; issue: IssueSummary | undefined}) {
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
  return (
    <HStack gap={2} vAlign="center">
      <HStack style={{flex: 'none'}}>
        <Badge label={NOTICE_SEVERITY_LABEL[issue.severity]} variant={NOTICE_SEVERITY_VARIANT[issue.severity]} />
      </HStack>
      <Link href={`${ROUTES.notices}${inboxQuery({...DEFAULT_INBOX_VIEW, notice: issue.matchId})}`} size="sm" maxLines={2}>
        {issue.title}
      </Link>
    </HStack>
  );
}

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
    <VStack gap={0.5}>
      <Text size="sm">{formatDate(next.date)}</Text>
      {next.isOverdue ? (
        <Badge label="Notice deadline passed" variant="red" />
      ) : (
        <Text type="supporting" color="secondary">
          {next.kind === DATE_KIND.notice ? 'Notice deadline' : 'Renewal'}
        </Text>
      )}
    </VStack>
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
                <AppCell app={app} />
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
