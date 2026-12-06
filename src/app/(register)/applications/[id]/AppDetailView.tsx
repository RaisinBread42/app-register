'use client';

import {useId, useState} from 'react';
import {useRouter, useSearchParams} from 'next/navigation';
import {useImperativeAlertDialog} from '@astryxdesign/core/AlertDialog';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Divider} from '@astryxdesign/core/Divider';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Grid} from '@astryxdesign/core/Grid';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack} from '@astryxdesign/core/HStack';
import {Icon} from '@astryxdesign/core/Icon';
import {Link} from '@astryxdesign/core/Link';
import {MoreMenu} from '@astryxdesign/core/MoreMenu';
import {Tab, TabList} from '@astryxdesign/core/TabList';
import {Text} from '@astryxdesign/core/Text';
import {useToast} from '@astryxdesign/core/Toast';
import {VStack} from '@astryxdesign/core/VStack';
import {
  APP_ACTIVITY_LIMIT,
  APP_TAB,
  APP_TABS,
  COMING_UP_TONE,
  HEALTH_MAX_SCORE,
  MEMBER_ROLE,
  NOTICE_CATEGORY,
  NOTICE_SEVERITY,
  ROUTES,
  SCORING_VERSION,
  SETUP_ITEM,
  UI_QUERY,
  appTabRoute,
  editAppRoute,
  type AppTab,
  type ComingUpTone,
  type NoticeSeverity,
  type SetupItemKey,
} from '@/lib/constants';
import type {Access, AppDetail, AuditEvent, Deduction, DeployHistory, Health, HostingCatalog, LastDeployedSummary, Notice, RelationshipsOfApp, Repository, ScoreSnapshot, SourceCredential} from '@/lib/ui/api-client';
import {attentionMeta, checkedAgo, checkedCoverageLine, contractLine, deductionTone, environmentsLine, firstToFix, isPackageAtRisk, repositoryLabel, runsOn} from '@/lib/ui/app-detail';
import {atRiskCount} from '@/lib/ui/indirect-packages';
import {
  CHECK_FAILED,
  CRITICALITY_LABEL,
  CRITICALITY_NOT_SET,
  HEALTH_STATUS_VARIANT,
  ICON_FAILURE_WORDS,
  KIND_LABEL,
  NO_BACKUP_OWNER,
  NO_SCORE_HINT,
  NO_SCORE_TITLE,
  NOT_SET,
  NOTICE_SEVERITY_LABEL,
  NOTICE_SEVERITY_VARIANT,
  orDash,
} from '@/lib/ui/copy';
import {lastDeployedLine} from '@/lib/ui/deploys';
import {fixInstructions, isCodeFixable} from '@/lib/ui/fix-instructions';
import {whereItRunsLine} from '@/lib/ui/notice-where';
import {appTab} from '@/lib/ui/list-filters';
import {useRememberedListHref} from '@/lib/ui/list-memory';
import {useOpenNoticesCollapsed} from '@/lib/ui/open-notices-memory';
import {DEFAULT_INBOX_VIEW, deadlineTag, inboxQuery, inboxRows, nextStep, notAffectedChoice, openNoticesHeadline, severityCounts, type InboxRow} from '@/lib/ui/notice-inbox';
import {isOverdue} from '@/lib/ui/overview';
import {activityDetail, activitySummary} from '@/lib/ui/activity';
import {allDeductions, coverageLine, formatDate, healthWord, scoreBasis} from '@/lib/ui/register-view';
import {isSetupIncomplete, setupChecklist} from '@/lib/ui/setup-checklist';
import {iconVersion} from '@/lib/ui/app-icon';
import {archiveAppAction, chooseInitialsAction, refreshIconAction, unarchiveAppAction} from '../../actions';
import {AppIcon} from '../../_components/AppIdentity';
import {FootNote, PanelCard} from '../../_components/Cards';
import {CopyFixButton} from '../../_components/CopyFixButton';
import {STATUS_TEXT_COLOR, ScorePill} from '../../_components/Health';
import {FormError} from '../../_components/FormError';
import {NotAffectedButton} from '../../_components/NotAffected';
import {PageFrame} from '../../_components/PageFrame';
import {useAction} from '../../_components/use-action';
import {DependenciesTab} from './DependenciesTab';
import {RelationshipsTab} from './RelationshipsTab';
import {AccessTab} from './AccessTab';
import {DeploysTab} from './DeploysTab';
import {useCurrentUser} from '../../_components/current-user';
import {RepositoryPanel} from './RepositoryPanel';
import {ScoreHistoryPanel} from './ScoreHistoryPanel';
import {HostingTab} from './HostingTab';
import {LicenceTab} from './LicenceTab';

export type AppDetailKeys = {
  archive: string;
  unarchive: string;
  addDependency: string;
  importDependencies: string;
  addHosting: string;
  addRelationship: string;
  addAccess: string;
  removeAccess: Record<string, string>;
  saveContract: string;
  recordDecision: string;
  dependencies: Record<string, string>;
  hosting: Record<string, string>;
};

type Props = {
  app: AppDetail;
  notices: Notice[] | null;
  activity: AuditEvent[] | null;
  initialTab: AppTab;
  keys: AppDetailKeys;
  catalog: HostingCatalog;
  today: string;
  /** [77] The server's time as ISO, so "checked 4 min ago" reads the same on the server and in the browser. */
  now: string;
  /** [42] The linked GitHub repository, and the tokens an Admin can link with (empty for Members). */
  repository?: Repository | null;
  credentials?: SourceCredential[];
  /** [45] The app's stored scores, oldest first (null when they could not be read). */
  scoreHistory?: ScoreSnapshot[] | null;
  /** [44] Both directions of the app's verified relationships (null when they could not be read), and the apps it can point at. */
  relationships?: RelationshipsOfApp | null;
  otherApps?: {id: string; name: string}[];
  /** [79] Who has or had access (null when it could not be read), and the people access can be recorded for. */
  access?: Access[] | null;
  people?: {id: string; name: string}[];
  /** [128] One page of the app's deploy reports, read only while the Deploys tab is open (null when it could not be read). */
  deploys?: DeployHistory | null;
  /** [128] When each environment was last deployed, for the header (null when it could not be read). */
  lastDeployed?: LastDeployedSummary | null;
  /** [128] The Deploys tab shows an older page ("Older deploys"). */
  isOlderDeploysPage?: boolean;
};

const TAB_PANEL_ID = 'app-tab-panel';
const TAB_NAME: Record<AppTab, string> = {
  [APP_TAB.dependencies]: 'Dependencies',
  [APP_TAB.hosting]: 'Hosting',
  [APP_TAB.licence]: 'Licences',
  [APP_TAB.relationships]: 'Relationships',
  [APP_TAB.access]: 'People with access',
  [APP_TAB.deploys]: 'Deploys',
  [APP_TAB.activity]: 'Activity',
};
/** [71] Tabs with a primary action of their own; on the others the hero's first next step is the page's one primary. */
const TABS_WITH_OWN_PRIMARY: readonly AppTab[] = [APP_TAB.hosting, APP_TAB.licence, APP_TAB.relationships, APP_TAB.access];
/** "Contributing findings" (what lowers the score) shows the biggest deductions; "How the score works" shows every one (spec §8). */
const TOP_DEDUCTIONS = 3;
/** [77] A deadline's tag in place of a severity pill: passed is the loudest state, soon is amber, later quiet. */
const DEADLINE_TAG_VARIANT: Record<ComingUpTone, 'error' | 'warning' | 'neutral'> = {
  [COMING_UP_TONE.passed]: 'error',
  [COMING_UP_TONE.soon]: 'warning',
  [COMING_UP_TONE.later]: 'neutral',
};
const dateOrDash = (iso: string | null) => (iso ? formatDate(iso) : NOT_SET);
/** Tab text with its count, "Hosting · 2"; the plain name when there is nothing to count. */
const withCount = (name: string, count: number | null) => (count ? `${name} · ${count}` : name);

export function AppDetailView({app, notices, activity, initialTab, keys, catalog, today, now: nowIso, repository = null, credentials = [], relationships = null, otherApps = [], scoreHistory = null, access = null, people = [], deploys = null, isOlderDeploysPage = false, lastDeployed = null}: Props) {
  const router = useRouter();
  const searchParams = useSearchParams();
  /** The open tab lives in the URL, so a link or Back opens the same tab; the server's choice covers the first render. */
  const tab = searchParams.has(UI_QUERY.tab) ? appTab(searchParams.getAll(UI_QUERY.tab)) : initialTab;
  // Only the URL changes (no server round trip); the tab follows it. [128] The Deploys tab's history is read on the server
  // only while that tab is open, so opening it asks the server for the page.
  const setTab = (value: string) =>
    value === APP_TAB.deploys ? router.replace(appTabRoute(app.id, APP_TAB.deploys), {scroll: false}) : window.history.replaceState(null, '', appTabRoute(app.id, value as AppTab));
  /** Back to the list as the user left it (filters, search, sort); the plain list until known. */
  const listHref = useRememberedListHref();
  const confirm = useImperativeAlertDialog();
  const archive = useAction();
  const unarchive = useAction();
  const showToast = useToast();
  const now = new Date(nowIso);
  const isArchived = app.archivedAt !== null;
  const rows = notices === null ? null : inboxRows(notices, DEFAULT_INBOX_VIEW, today).filter((row) => row.match.app.id === app.id);
  const setup = setupChecklist(app);
  const atRisk = atRiskCount(app.dependencies.filter((dependency) => isPackageAtRisk(dependency, rows ?? [])).length, app.indirectPackages);
  const relationshipCount = relationships ? relationships.dependsOn.length + relationships.usedBy.length : null;
  const tabLabel: Record<AppTab, string> = {
    ...TAB_NAME,
    [APP_TAB.dependencies]: atRisk > 0 ? `${TAB_NAME[APP_TAB.dependencies]} · ${atRisk} at risk` : TAB_NAME[APP_TAB.dependencies],
    [APP_TAB.hosting]: withCount(TAB_NAME[APP_TAB.hosting], app.hosting.length),
    [APP_TAB.relationships]: withCount(TAB_NAME[APP_TAB.relationships], relationshipCount),
    [APP_TAB.access]: withCount(TAB_NAME[APP_TAB.access], access ? access.filter((row) => row.removedAt === null).length : null),
  };
  const isAdmin = useCurrentUser()?.role === MEMBER_ROLE.admin;

  /** Undo from the list after archiving; the toast says why when it cannot (for example, the name was reused). */
  async function undoArchive() {
    const result = await unarchiveAppAction(keys.unarchive, app.id);
    showToast(result.ok ? {body: `${app.name} is active again`} : {body: `Could not undo: ${result.error}`, type: 'error'});
    router.refresh();
  }

  function askToArchive() {
    confirm.show({
      title: `Archive ${app.name}?`,
      description:
        'Its alerts stop, it leaves the applications list and its open notices close. Its history stays, and you can unarchive it from Applications › Archived.',
      actionLabel: 'Archive application',
      onAction: () => {
        confirm.hide();
        archive.run(
          () => archiveAppAction(keys.archive, app.id),
          () => {
            // Undo stays until dismissed (WCAG 2.2.1): focus moves to the list, so a timed toast could vanish first.
            showToast({body: `${app.name} archived`, isAutoHide: false, endContent: <Button label="Undo" size="sm" variant="secondary" onClick={() => void undoArchive()} />});
            router.push(ROUTES.applications);
          },
        );
      },
    });
  }

  const identity = [KIND_LABEL[app.kind], app.category, `owner ${app.owner.name}`, checkedAgo(app, now)].filter(Boolean).join(' · ');

  return (
    <PageFrame crumbs={[{label: 'Applications', href: listHref}, {label: app.name}]}>
      <VStack gap={4}>
        <HStack gap={4} hAlign="between" vAlign="center" wrap="wrap">
          <HStack gap={4} vAlign="center" style={{flex: '1 1 20rem', minWidth: 0}}>
            <AppIcon appId={app.id} name={app.name} version={iconVersion(app)} size="lg" />
            <VStack gap={0.5} style={{minWidth: 0}}>
              <Heading level={1}>{app.name}</Heading>
              <Text color="secondary">{identity}</Text>
              {lastDeployed && (
                <Text size="sm" color="secondary">
                  {lastDeployedLine(lastDeployed, now)}
                </Text>
              )}
              {app.description && (
                <Text size="sm" color="secondary">
                  {app.description}
                </Text>
              )}
            </VStack>
          </HStack>
          {!isArchived && (
            <HStack gap={2} vAlign="center">
              <Button label="Edit details" href={editAppRoute(app.id)} />
              <MoreMenu label="More actions" alignment="end" isDisabled={archive.isPending} items={[{label: 'Archive', onClick: askToArchive}]} />
            </HStack>
          )}
        </HStack>
        {isArchived && (
          <Banner
            status="info"
            title="Archived"
            description={`Archived on ${dateOrDash(app.archivedAt)}. No alerts are sent and it is not in the lists; its history stays.`}
            collapsible={false}
            endContent={
              <Button
                label="Unarchive"
                variant="secondary"
                size="sm"
                isLoading={unarchive.isPending}
                onClick={() => unarchive.run(() => unarchiveAppAction(keys.unarchive, app.id), () => showToast({body: `${app.name} is active again`}))}
              />
            }
          />
        )}
        <FormError error={archive.error ?? unarchive.error} />
        <AppHero app={app} rows={rows} today={today} now={now} isPrimaryHere={!TABS_WITH_OWN_PRIMARY.includes(tab)} />
      </VStack>

      {!isArchived && isSetupIncomplete(setup) && <SetupChecklist app={app} items={setup} onOpenTab={setTab} />}

      <HStack gap={4} vAlign="start" wrap="wrap">
        <VStack style={{flex: '3 1 26rem', minWidth: 0}}>
          <BusinessContextCard app={app} isReadOnly={isArchived} />
        </VStack>
        <VStack style={{flex: '2 1 18rem', minWidth: 0}}>
          <HealthCard health={app.health} />
        </VStack>
      </HStack>

      <Card padding={0}>
        <VStack gap={0}>
          <VStack paddingInline={4} paddingBlockStart={2}>
            <TabList value={tab} onChange={setTab} role="tablist">
              {APP_TABS.map((value) => (
                <Tab key={value} value={value} label={tabLabel[value]} panelId={TAB_PANEL_ID} />
              ))}
            </TabList>
          </VStack>
          <Divider />
          <VStack gap={4} role="tabpanel" id={TAB_PANEL_ID} aria-label={TAB_NAME[tab]} padding={tab === APP_TAB.dependencies ? 0 : 5}>
            {tab === APP_TAB.dependencies && (
              <DependenciesTab
                app={app}
                rows={rows ?? []}
                repository={repository}
                now={now}
                addKey={keys.addDependency}
                importKey={keys.importDependencies}
                editKeys={keys.dependencies}
                isReadOnly={isArchived}
              />
            )}
            {tab === APP_TAB.dependencies && (
              <VStack paddingInline={5} paddingBlockEnd={5}>
                <RepositoryPanel app={app} repository={repository} credentials={credentials} />
              </VStack>
            )}
            {tab === APP_TAB.hosting && (
              <HostingTab app={app} catalog={catalog} today={today} addKey={keys.addHosting} editKeys={keys.hosting} isReadOnly={isArchived} />
            )}
            {tab === APP_TAB.licence && <LicenceTab app={app} keys={{saveContract: keys.saveContract, recordDecision: keys.recordDecision}} isReadOnly={isArchived} />}
            {tab === APP_TAB.relationships && <RelationshipsTab appId={app.id} addKey={keys.addRelationship} relationships={relationships} otherApps={otherApps} isReadOnly={isArchived} />}
            {tab === APP_TAB.access && (
              <AccessTab appId={app.id} access={access} people={people} keys={{add: keys.addAccess, remove: keys.removeAccess}} canChange={isAdmin && !isArchived} />
            )}
            {tab === APP_TAB.deploys && <DeploysTab appId={app.id} deploys={deploys} isOlderPage={isOlderDeploysPage} isArchived={isArchived} isAdmin={isAdmin} now={now} />}
            {tab === APP_TAB.activity && <ScoreHistoryPanel snapshots={scoreHistory} />}
            {tab === APP_TAB.activity && <ActivityTab events={activity} />}
          </VStack>
        </VStack>
      </Card>
      {confirm.element}
    </PageFrame>
  );
}

/** [71] The severities the breakdown counts, in order; low and unknown are counted together. */
const BREAKDOWN: {label: string; severities: NoticeSeverity[]}[] = [
  {label: NOTICE_SEVERITY_LABEL[NOTICE_SEVERITY.critical], severities: [NOTICE_SEVERITY.critical]},
  {label: NOTICE_SEVERITY_LABEL[NOTICE_SEVERITY.high], severities: [NOTICE_SEVERITY.high]},
  {label: NOTICE_SEVERITY_LABEL[NOTICE_SEVERITY.medium], severities: [NOTICE_SEVERITY.medium]},
  {label: 'Low and info', severities: [NOTICE_SEVERITY.low, NOTICE_SEVERITY.unknown]},
];

/**
 * [71][77][119] "Is this application healthy, and why?": "Open notices" with its count and how to read them; below, the
 * summary leads as a count (counts lead, scores support) beside the notices as rows, the first next step being the
 * page's one primary action (Figma 04, "Open notices"). [144] A chevron in the header collapses all but the header.
 */
function AppHero({app, rows, today, now, isPrimaryHere}: {app: AppDetail; rows: InboxRow[] | null; today: string; now: Date; isPrimaryHere: boolean}) {
  const hasFixable = (rows ?? []).some((row) => isCodeFixable(row.notice));
  // Collapsed, a long list no longer pushes the tabs down; the choice holds on every application in this browser.
  const [isCollapsed, setIsCollapsed] = useOpenNoticesCollapsed();
  const bodyId = useId();
  const toggleLabel = isCollapsed ? 'Expand open notices' : 'Collapse open notices';
  return (
    <Card elevation="med" padding={0}>
      <VStack gap={0}>
        <HStack gap={3} hAlign="between" vAlign="center" wrap="wrap" paddingInline={5} paddingBlock={4}>
          <VStack gap={0.5}>
            <Heading level={2}>
              Open notices
              {rows !== null && (
                <>
                  {' '}
                  <Text weight="medium" color="secondary" hasTabularNumbers>
                    {rows.length}
                  </Text>
                </>
              )}
            </Heading>
            {rows !== null && rows.length > 0 && !isCollapsed && (
              // Only when there is something to read: a calm, archived, unloaded or collapsed hero has nothing to act on.
              <Text type="supporting" color="secondary">
                Read the finding and its source before choosing an action.
              </Text>
            )}
          </VStack>
          <HStack gap={1} vAlign="center">
            {rows !== null && hasFixable && (
              <CopyFixButton label="Copy fix instructions for all" variant="ghost" size="sm" markdown={() => fixInstructions({app, rows, dependencies: app.dependencies, isAll: true, now})} />
            )}
            <Button
              label={toggleLabel}
              tooltip={toggleLabel}
              variant="ghost"
              size="sm"
              isIconOnly
              // Astryx's own disclosure chevron: down while collapsed, turned up while open.
              icon={<Icon icon="chevronDown" style={isCollapsed ? undefined : {transform: 'rotate(180deg)'}} />}
              aria-expanded={!isCollapsed}
              aria-controls={bodyId}
              onClick={() => setIsCollapsed(!isCollapsed)}
            />
          </HStack>
        </HStack>
        {!isCollapsed && (
          // Collapsed, the rows leave the page, and with them the first one's primary: never a second primary.
          <>
            <Divider />
            <HStack id={bodyId} gap={0} vAlign="start" wrap="wrap">
              <VStack padding={4} style={{flex: '1 1 16rem', minWidth: 0}}>
                <HeroSummary app={app} rows={rows} today={today} now={now} />
              </VStack>
              <VStack gap={0} style={{flex: '999 1 30rem', minWidth: 0}}>
                {rows === null ? (
                  <EmptyState title="Notices could not be loaded" description="Reload the page to try again; the rest of this page is current." isCompact />
                ) : rows.length === 0 ? (
                  <EmptyState
                    title="No open notices"
                    description={app.archivedAt ? 'Its notices closed when it was archived. Unarchive it to watch it again.' : 'Snoozed and handled notices are in the Notices inbox.'}
                    isCompact
                  />
                ) : (
                  // The first next step is the page's one primary action; on a tab with its own primary action, that one is.
                  rows.map((row, index) => <AttentionRow key={row.match.id} app={app} row={row} today={today} now={now} isPrimary={isPrimaryHere && index === 0} />)
                )}
              </VStack>
            </HStack>
          </>
        )}
      </VStack>
    </Card>
  );
}

/**
 * The hero's summary, in a muted well: the count (in the error colour when one is critical), what to fix first and its
 * next step, the severity breakdown, staleness and how much is checked (counts lead, scores support).
 */
function HeroSummary({app, rows, today, now}: {app: AppDetail; rows: InboxRow[] | null; today: string; now: Date}) {
  const headline = openNoticesHeadline(rows ?? []);
  const counts = severityCounts(rows ?? []);
  const isCritical = counts[NOTICE_SEVERITY.critical] > 0;
  const top = rows?.[0];
  return (
    <Card variant="muted" padding={4}>
      <VStack gap={3}>
        {rows === null ? (
          <Text weight="bold">Notices could not be loaded</Text>
        ) : (
          <HStack gap={2} vAlign="end" wrap="wrap">
            <Text type="display-2" hasTabularNumbers style={isCritical ? {color: 'var(--color-text-error)'} : undefined}>
              {headline.count}
            </Text>{' '}
            <Text type="large" weight="bold">
              {headline.words}
            </Text>
          </HStack>
        )}
        {isOverdue(app) && (
          // [71] A notice deadline passed with no decision is the loudest state (brand.md), even with its notice handled.
          <Text weight="bold" style={{color: 'var(--color-text-error)'}}>
            Notice deadline passed with no decision: record one on the Licences tab.
          </Text>
        )}
        <VStack gap={1}>
          {top && <Text weight="bold">{firstToFix(top)}</Text>}
          <Text size="sm" color="secondary">
            {heroVerdict(app, rows, today)}
          </Text>
        </VStack>
        <Divider />
        {rows !== null && (
          <HStack gap={2} wrap="wrap">
            {BREAKDOWN.map(({label, severities}) => {
              // The first severity present gives the colour, so an unrated notice alone stays grey, never Low's blue.
              const present = severities.find((severity) => counts[severity] > 0);
              const count = severities.reduce((sum, severity) => sum + counts[severity], 0);
              return <Badge key={label} label={`${label} ${count}`} variant={present ? NOTICE_SEVERITY_VARIANT[present] : 'neutral'} />;
            })}
          </HStack>
        )}
        {app.health.staleSince && (
          // Spec §8: stale data stays visible on every tab, not only beside the score.
          <Text size="sm" weight="bold" style={{color: 'var(--color-text-warning)'}}>
            {`Data stale since ${formatDate(app.health.staleSince)}: a later check failed.`}
          </Text>
        )}
        <Text type="supporting" color="secondary">
          {checkedCoverageLine(app, now)}
        </Text>
      </VStack>
    </Card>
  );
}

/** The hero's paragraph: the top notice's next step, or why there is none. */
function heroVerdict(app: AppDetail, rows: InboxRow[] | null, today: string): string {
  if (rows === null) return 'Reload the page to see what is open; the rest of this page is current.';
  if (rows[0]) return nextStep(rows[0].notice, rows[0].match, today);
  // The Notices inbox leaves archived applications out, so never send people there for one.
  return app.archivedAt ? 'Its notices closed when it was archived.' : 'Nothing open. Snoozed and handled notices are in the Notices inbox.';
}

/**
 * One open notice on this application: its pill, what and why, where it came from, then its next step. A notice a code
 * change can fix offers its fix instructions (#119); a deadline shows when it is due and "Record decision" ([77]).
 */
function AttentionRow({app, row, today, now, isPrimary}: {app: AppDetail; row: InboxRow; today: string; now: Date; isPrimary: boolean}) {
  const {notice, match} = row;
  const titleId = useId();
  const tag = deadlineTag(notice, today);
  const where = whereItRunsLine(match.whereItRuns, match.component, now);
  const variant = isPrimary ? 'primary' : 'ghost';
  // [129] An advisory monitoring found on a package can be marked Not affected here too.
  const notAffected = app.archivedAt ? null : notAffectedChoice(row, app.dependencies);
  return (
    <VStack gap={0}>
      <HStack gap={3} vAlign="start" wrap="wrap" paddingInline={5} paddingBlock={4}>
        {tag ? <Badge label={tag.label} variant={DEADLINE_TAG_VARIANT[tag.tone]} /> : <Badge label={NOTICE_SEVERITY_LABEL[notice.severity]} variant={NOTICE_SEVERITY_VARIANT[notice.severity]} />}
        <VStack gap={1} style={{flex: '1 1 16rem', minWidth: 0}}>
          <Text id={titleId} weight="semibold" size="sm">
            {notice.title}
          </Text>
          {match.matchReason && (
            <Text size="sm" color="secondary" maxLines={2}>
              {match.matchReason}
            </Text>
          )}
          {where && (
            <Text size="sm" weight="semibold">
              {where}
            </Text>
          )}
          <Text type="supporting" color="secondary">
            {attentionMeta(row, now)}
          </Text>
        </VStack>
        <HStack gap={1} vAlign="center">
          {isCodeFixable(notice) && (
            <CopyFixButton label={`Copy fix instructions for ${notice.title}`} variant="ghost" size="sm" isIconOnly markdown={() => fixInstructions({app, rows: [row], dependencies: app.dependencies, now})} />
          )}
          {notAffected && <NotAffectedButton appId={app.id} dependency={notAffected.dependency} advisories={[notAffected.advisory]} />}
          {notice.category === NOTICE_CATEGORY.deadline ? (
            <Button label="Record decision" aria-describedby={titleId} size="sm" variant={variant} href={appTabRoute(app.id, APP_TAB.licence)} />
          ) : (
            <Button label="Review notice" aria-describedby={titleId} size="sm" variant={variant} href={`${ROUTES.notices}${inboxQuery({...DEFAULT_INBOX_VIEW, notice: match.id})}`} />
          )}
        </HStack>
      </HStack>
      <Divider />
    </VStack>
  );
}

/**
 * [77] Business context: what breaks if it stops leads in a muted well, then the data it holds, then who owns it, what
 * it runs on and its contract as label-above-value pairs (Figma 04, "Business context").
 */
function BusinessContextCard({app, isReadOnly}: {app: AppDetail; isReadOnly: boolean}) {
  const where = runsOn(app);
  const pairs: {label: string; value: React.ReactNode}[] = [
    {label: 'Owner', value: app.owner.name},
    {label: 'Backup owner', value: app.backupOwner?.name ?? NO_BACKUP_OWNER},
    {label: 'Criticality', value: app.criticality ? <Badge label={CRITICALITY_LABEL[app.criticality]} variant="neutral" /> : CRITICALITY_NOT_SET},
    {label: 'Environments', value: environmentsLine(app) ?? NOT_SET},
    {label: 'Runs on', value: where.length ? where.map((line) => <Text key={line}>{line}</Text>) : NOT_SET},
    {label: 'Contract', value: contractLine(app) ?? NOT_SET},
    ...(app.vendor ? [{label: 'Supplier', value: app.vendor}] : []),
    {label: 'Website', value: app.websiteUrl ? <WebsiteValue app={app} websiteUrl={app.websiteUrl} isReadOnly={isReadOnly} /> : NOT_SET},
    {
      label: 'Code',
      value: app.repositoryUrl ? (
        <Link href={app.repositoryUrl} target="_blank" rel="noopener noreferrer">
          {repositoryLabel(app.repositoryUrl)}
        </Link>
      ) : (
        NOT_SET
      ),
    },
  ];
  return (
    <PanelCard title="Business context">
      <VStack gap={4}>
        <Card variant="muted" padding={3}>
          <VStack gap={1}>
            <LabelText>If it stops</LabelText>
            <Text weight="semibold">{orDash(app.whatBreaksIfStopped)}</Text>
          </VStack>
        </Card>
        <ContextPair label="Data it holds" value={orDash(app.dataAndKeys)} />
        <Divider />
        <Grid columns={{minWidth: 180, max: 3}} gap={4}>
          {pairs.map(({label, value}) => (
            <ContextPair key={label} label={label} value={value} />
          ))}
        </Grid>
      </VStack>
    </PanelCard>
  );
}

/** A quiet label above its value. */
function LabelText({children}: {children: string}) {
  return (
    <Text type="supporting" weight="medium" color="secondary">
      {children}
    </Text>
  );
}

/** One label-above-value pair; long values (repository addresses, host names) wrap anywhere instead of running off a phone screen. */
function ContextPair({label, value}: {label: string; value: React.ReactNode}) {
  return (
    <VStack gap={1} style={{minWidth: 0, overflowWrap: 'anywhere'}}>
      <LabelText>{label}</LabelText>
      {typeof value === 'string' ? <Text>{value}</Text> : value}
    </VStack>
  );
}

/**
 * [80] The website as a safe link, whether its icon could be fetched (in words), and the icon's two actions: fetch it
 * again, or show the initials instead.
 */
function WebsiteValue({app, websiteUrl, isReadOnly}: {app: AppDetail; websiteUrl: string; isReadOnly: boolean}) {
  const refresh = useAction();
  const initials = useAction();
  return (
    <VStack gap={2} hAlign="start">
      <Link href={websiteUrl} target="_blank" rel="noopener noreferrer">
        {websiteUrl}
      </Link>
      {app.iconFailure && (
        <Text size="sm" color="secondary">
          {ICON_FAILURE_WORDS[app.iconFailure]}
        </Text>
      )}
      {!isReadOnly && (
        <HStack gap={2} wrap="wrap">
          <Button label="Fetch again" size="sm" variant="secondary" isLoading={refresh.isPending} onClick={() => refresh.run(() => refreshIconAction(app.id))} />
          {app.hasIcon && <Button label="Use initials instead" size="sm" variant="ghost" isLoading={initials.isPending} onClick={() => initials.run(() => chooseInitialsAction(app.id))} />}
        </HStack>
      )}
      <FormError error={refresh.error ?? initials.error} />
    </VStack>
  );
}

/**
 * [71][77] The score in a card of its own: the number "/ 100" in its state's colour with its word and coverage (spec §8),
 * what lowers it most, and "How the score works" for every deduction and what the score is based on.
 */
function HealthCard({health}: {health: Health}) {
  const [isExplained, setIsExplained] = useState(false);
  const breakdownId = useId();
  const deductions = allDeductions(health);
  const shown = deductions.slice(0, TOP_DEDUCTIONS);
  const rest = deductions.slice(shown.length);
  return (
    <PanelCard title="Health score">
      <VStack gap={4}>
        <ScoreSummary health={health} />
        <Divider />
        {health.score === null ? (
          <NoScore health={health} />
        ) : (
          <VStack gap={2}>
            <LabelText>Contributing findings</LabelText>
            {shown.map((deduction) => (
              <PointsLine key={`${deduction.label} ${deduction.detail}`} label={deduction.label} points={deduction.points} />
            ))}
            {rest.length > 0 && <PointsLine label={`${rest.length} more ${rest.length === 1 ? 'deduction' : 'deductions'}`} points={rest.reduce((sum, deduction) => sum + deduction.points, 0)} />}
            {shown.length === 0 && <NothingLowersIt health={health} />}
          </VStack>
        )}
        {health.score !== null && (
          <VStack gap={2} hAlign="start">
            <Link size="sm" weight="semibold" aria-expanded={isExplained} aria-controls={breakdownId} onClick={() => setIsExplained((current) => !current)}>
              How the score works
            </Link>
            {isExplained && (
              <VStack id={breakdownId} gap={0} width="100%">
                <HealthBreakdown health={health} />
              </VStack>
            )}
          </VStack>
        )}
      </VStack>
    </PanelCard>
  );
}

/** The score "/ 100" in its state's colour and its word, with its coverage beside it (spec §8). */
function ScoreSummary({health}: {health: Health}) {
  const variant = HEALTH_STATUS_VARIANT[health.status];
  return (
    <VStack gap={1} hAlign="start">
      <HStack gap={2} vAlign="end" wrap="wrap">
        <HStack gap={1} vAlign="end" style={{color: STATUS_TEXT_COLOR[variant]}}>
          <Text type="display-3" color="inherit">
            {health.score ?? NOT_SET}
          </Text>
          {health.score !== null && (
            <Text size="lg" weight="medium" color="secondary">
              {`/ ${HEALTH_MAX_SCORE}`}
            </Text>
          )}
        </HStack>
        <Badge label={health.score === null ? (health.hasFailedCheck ? CHECK_FAILED : NO_SCORE_TITLE) : healthWord(health)} variant={variant} />
      </HStack>
      {coverageLine(health) && (
        <Text type="supporting" color="secondary">
          {coverageLine(health)}
        </Text>
      )}
    </VStack>
  );
}

/** No score yet: say why, rather than ask for data the app may already have. */
function NoScore({health}: {health: Health}) {
  const description = health.scoringVersion === SCORING_VERSION.v2 && health.coverage.total > 0 ? `${coverageLine(health)}: too few to give a score yet. Known findings still show when they put it below healthy.` : NO_SCORE_HINT;
  return <EmptyState title={NO_SCORE_TITLE} description={description} isCompact />;
}

/** No deductions: a tick, unless the reading is out of date, which is never ticked green (spec §8 check 23). */
function NothingLowersIt({health}: {health: Health}) {
  if (health.staleSince) {
    return <Text size="sm" color="secondary">{`No active deductions in the last good reading, from ${formatDate(health.staleSince)}; a later check failed`}</Text>;
  }
  return (
    <HStack gap={2} vAlign="center">
      <Text size="sm">No active deductions</Text>
      <HStack style={{color: STATUS_TEXT_COLOR.green}}>
        <Text color="inherit" weight="bold">
          ✓
        </Text>
      </HStack>
    </HStack>
  );
}

/** One line of "Contributing findings": its label and its points in the state that deduction alone would cause. */
function PointsLine({label, points}: {label: string; points: number}) {
  return (
    <HStack gap={3} hAlign="between" vAlign="start">
      <Text size="sm">{label}</Text>
      <HStack style={{color: STATUS_TEXT_COLOR[deductionTone(points)], flex: 'none'}}>
        <Text color="inherit" weight="bold" size="sm" hasTabularNumbers>{`−${points}`}</Text>
      </HStack>
    </HStack>
  );
}

/** How the score works: the starting score, every deduction with its points, the score, and what it is based on. */
function HealthBreakdown({health}: {health: Health}) {
  const deductions = allDeductions(health);
  return (
    <VStack gap={0}>
      <BreakdownRow title="Starting score" detail="Every monitored check starts clear">
        <Text weight="bold" size="sm">{`${HEALTH_MAX_SCORE} pts`}</Text>
      </BreakdownRow>
      {deductions.map((deduction) => (
        <DeductionRow key={`${deduction.label} ${deduction.detail}`} deduction={deduction} />
      ))}
      {deductions.length === 0 && <BreakdownRow title={health.staleSince ? 'No active deductions in the last good reading' : 'No active deductions'} />}
      <BreakdownRow title="Current health score">
        <HStack gap={2} vAlign="center">
          <Text size="sm" color="secondary">
            {healthWord(health)}
          </Text>
          <ScorePill health={health} />
        </HStack>
      </BreakdownRow>
      <FootNote>{scoreBasis(health)}</FootNote>
    </VStack>
  );
}

function DeductionRow({deduction}: {deduction: Deduction}) {
  return (
    <BreakdownRow title={deduction.label} detail={deduction.detail}>
      <HStack style={{color: STATUS_TEXT_COLOR[deductionTone(deduction.points)], flex: 'none'}}>
        <Text color="inherit" weight="bold" size="sm">{`−${deduction.points} pts`}</Text>
      </HStack>
    </BreakdownRow>
  );
}

function BreakdownRow({title, detail, children}: {title: string; detail?: string; children?: React.ReactNode}) {
  return (
    <VStack gap={0}>
      <HStack gap={3} hAlign="between" vAlign="center" paddingBlock={3}>
        <VStack gap={0.5} style={{minWidth: 0}}>
          <Text weight="bold" size="sm">
            {title}
          </Text>
          {detail && (
            <Text type="supporting" color="secondary">
              {detail}
            </Text>
          )}
        </VStack>
        {children}
      </HStack>
      <Divider />
    </VStack>
  );
}

function ActivityTab({events}: {events: AuditEvent[] | null}) {
  return (
    <PanelCard title="Activity" subtitle="Who did what, and when; this history is never rewritten">
      {events === null ? (
        <EmptyState title="Activity could not be loaded" description="Reload the page to try again." isCompact />
      ) : events.length === 0 ? (
        <EmptyState title="No activity yet" description="Actions on this application and its notices show here." isCompact />
      ) : (
        <VStack gap={0}>
          {events.map((event, index) => (
            <VStack key={event.id} gap={0}>
              {index > 0 && <Divider />}
              <VStack gap={0.5} paddingBlock={3}>
                <Text size="sm">{activitySummary(event)}</Text>
                <Text type="supporting" color="secondary">
                  {activityDetail(event)}
                </Text>
              </VStack>
            </VStack>
          ))}
          {events.length >= APP_ACTIVITY_LIMIT && <FootNote>{`Showing the latest ${APP_ACTIVITY_LIMIT} events.`}</FootNote>}
        </VStack>
      )}
    </PanelCard>
  );
}

/** What each setup item asks for, and where to add it. */
const SETUP_COPY: Record<SetupItemKey, {label: string; hint: string; action: string; tab: AppTab | null}> = {
  [SETUP_ITEM.supplier]: {label: 'Supplier and contract dates', hint: 'Who sells it, and its renewal or notice date.', action: 'Add supplier and dates', tab: null},
  [SETUP_ITEM.hosting]: {label: 'Where it runs', hint: 'The hosting provider and service, so outages and end of support are watched.', action: 'Add hosting', tab: APP_TAB.hosting},
  [SETUP_ITEM.code]: {label: 'Dependencies or repository', hint: 'Import a package.json, or add the repository on Edit.', action: 'Add dependencies', tab: APP_TAB.dependencies},
  [SETUP_ITEM.firstCheck]: {label: 'First check by a source', hint: 'Happens on the next check once hosting or dependencies are recorded; until then nothing a source checks counts towards the score.', action: '', tab: null},
};

/** The new app's checklist (spec Journey B): each item ticks itself off when its data is added. */
function SetupChecklist({app, items, onOpenTab}: {app: AppDetail; items: ReturnType<typeof setupChecklist>; onOpenTab: (tab: AppTab) => void}) {
  const doneCount = items.filter((item) => item.isDone).length;
  return (
    <PanelCard title="Set up monitoring" subtitle={`${doneCount} of ${items.length} done · each item ticks itself off when its data is added`}>
      <VStack gap={0}>
        {items.map((item, index) => {
          const copy = SETUP_COPY[item.key];
          return (
            <VStack key={item.key} gap={0}>
              {index > 0 && <Divider />}
              <HStack gap={3} vAlign="center" hAlign="between" paddingBlock={3} wrap="wrap">
                <VStack gap={0.5} style={{flex: 1, minWidth: 0}}>
                  <Text weight="bold" size="sm">
                    {copy.label}
                  </Text>
                  <Text type="supporting" color="secondary">
                    {copy.hint}
                  </Text>
                </VStack>
                {item.isDone ? (
                  <Badge label="Done" variant="green" />
                ) : copy.tab ? (
                  <Button label={copy.action} size="sm" onClick={() => onOpenTab(copy.tab as AppTab)} />
                ) : copy.action ? (
                  <Button label={copy.action} size="sm" href={editAppRoute(app.id)} />
                ) : (
                  <Badge label="Waiting" variant="neutral" />
                )}
              </HStack>
            </VStack>
          );
        })}
      </VStack>
    </PanelCard>
  );
}
