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
import {Tab, TabList} from '@astryxdesign/core/TabList';
import {Text} from '@astryxdesign/core/Text';
import {useToast} from '@astryxdesign/core/Toast';
import {VStack} from '@astryxdesign/core/VStack';
import {APP_ACTIVITY_LIMIT, APP_TAB, APP_TABS, HEALTH_MAX_SCORE, NOTICE_SEVERITY, ROUTES, SCORING_VERSION, SETUP_ITEM, UI_QUERY, appTabRoute, editAppRoute, type AppTab, type NoticeSeverity, type SetupItemKey} from '@/lib/constants';
import type {AppDetail, AuditEvent, Deduction, Health, HostingCatalog, Notice, RelationshipsOfApp, Repository, ScoreSnapshot, SourceCredential} from '@/lib/ui/api-client';
import {
  CRITICALITY_LABEL,
  CRITICALITY_NOT_SET,
  ENVIRONMENT_LABEL,
  HEALTH_STATUS_VARIANT,
  KIND_LABEL,
  MATCH_STATUS_LABEL,
  CHECK_FAILED,
  NO_BACKUP_OWNER,
  NO_SCORE_HINT,
  NO_SCORE_TITLE,
  NOT_SET,
  NOTICE_CATEGORY_LABEL,
  NOTICE_SEVERITY_LABEL,
  NOTICE_SEVERITY_VARIANT,
  orDash,
} from '@/lib/ui/copy';
import {BackArrowIcon, PencilIcon} from '@/lib/ui/icons';
import {appTab} from '@/lib/ui/list-filters';
import {useRememberedListHref} from '@/lib/ui/list-memory';
import {DEFAULT_INBOX_VIEW, inboxQuery, inboxRows, nextStep, openNoticesHeadline, severityCounts, type InboxRow} from '@/lib/ui/notice-inbox';
import {isOverdue} from '@/lib/ui/overview';
import {activityDetail, activitySummary} from '@/lib/ui/activity';
import {allDeductions, checkTimesLine, coverageLine, coverageShort, formatDate, healthWord, primaryHosting, scoreBasis} from '@/lib/ui/register-view';
import {isSetupIncomplete, setupChecklist} from '@/lib/ui/setup-checklist';
import {archiveAppAction, unarchiveAppAction} from '../../actions';
import {AppIcon} from '../../_components/AppIdentity';
import {FootNote, KeyValueRows, PanelCard} from '../../_components/Cards';
import {DimensionPill, STATUS_TEXT_COLOR, ScorePill} from '../../_components/Health';
import {FormError} from '../../_components/FormError';
import {PageFrame} from '../../_components/PageFrame';
import {useAction} from '../../_components/use-action';
import {DependenciesTab} from './DependenciesTab';
import {RelationshipsTab} from './RelationshipsTab';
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
  /** [42] The linked GitHub repository, and the tokens an Admin can link with (empty for Members). */
  repository?: Repository | null;
  credentials?: SourceCredential[];
  /** [45] The app's stored scores, oldest first (null when they could not be read). */
  scoreHistory?: ScoreSnapshot[] | null;
  /** [44] Both directions of the app's verified relationships (null when they could not be read), and the apps it can point at. */
  relationships?: RelationshipsOfApp | null;
  otherApps?: {id: string; name: string}[];
};

const NOT_RECORDED = 'Not recorded';
const TAB_PANEL_ID = 'app-tab-panel';
const TAB_LABEL: Record<AppTab, string> = {
  [APP_TAB.overview]: 'Overview',
  [APP_TAB.dependencies]: 'Dependencies',
  [APP_TAB.hosting]: 'Hosting & infrastructure',
  [APP_TAB.licence]: 'Licences',
  [APP_TAB.relationships]: 'Relationships',
  [APP_TAB.activity]: 'Activity',
};
/** The breakdown shows the biggest deductions first, with the rest behind "See scoring details" (spec §8). */
const TOP_DEDUCTIONS = 3;
const dateOrDash = (iso: string | null) => (iso ? formatDate(iso) : NOT_SET);

export function AppDetailView({app, notices, activity, initialTab, keys, catalog, today, repository = null, credentials = [], relationships = null, otherApps = [], scoreHistory = null}: Props) {
  const router = useRouter();
  const searchParams = useSearchParams();
  /** The open tab lives in the URL, so a link or Back opens the same tab; the server's choice covers the first render. */
  const tab = searchParams.has(UI_QUERY.tab) ? appTab(searchParams.getAll(UI_QUERY.tab)) : initialTab;
  // Only the URL changes (no server round trip); the tab follows it.
  const setTab = (value: string) => window.history.replaceState(null, '', appTabRoute(app.id, value as AppTab));
  /** Back to the list as the user left it (filters, search, sort); the plain list until known. */
  const listHref = useRememberedListHref();
  const confirm = useImperativeAlertDialog();
  const archive = useAction();
  const unarchive = useAction();
  const showToast = useToast();
  const isArchived = app.archivedAt !== null;
  const hosting = primaryHosting(app.hosting) ?? NOT_RECORDED;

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

  return (
    <PageFrame crumbs={[{label: 'Applications', href: listHref}, {label: app.name}]}>
      <VStack gap={4}>
        <HStack hAlign="between" vAlign="center">
          <Link href={listHref} size="sm" weight="bold">
            <HStack gap={1} vAlign="center" as="span">
              <Icon icon={BackArrowIcon} size="xsm" />
              All applications
            </HStack>
          </Link>
          {!isArchived && (
            <HStack gap={2}>
              <Button label="Archive" variant="ghost" isLoading={archive.isPending} onClick={askToArchive} />
              <Button label="Edit application" icon={<Icon icon={PencilIcon} />} href={editAppRoute(app.id)} />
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
        <AppHero app={app} notices={notices} today={today} isPrimaryHere={tab === APP_TAB.overview} />
      </VStack>

      <VStack gap={4}>
        <TabList value={tab} onChange={setTab} role="tablist" hasDivider>
          {APP_TABS.map((value) => (
            <Tab key={value} value={value} label={TAB_LABEL[value]} panelId={TAB_PANEL_ID} />
          ))}
        </TabList>
        <VStack gap={4} role="tabpanel" id={TAB_PANEL_ID} aria-label={TAB_LABEL[tab]}>
          {tab === APP_TAB.overview && <OverviewTab app={app} hosting={hosting} onOpenTab={setTab} />}
          {tab === APP_TAB.dependencies && <RepositoryPanel appId={app.id} repository={repository} credentials={credentials} isReadOnly={isArchived} />}
          {tab === APP_TAB.dependencies && (
            <DependenciesTab
              app={app}
              addKey={keys.addDependency}
              importKey={keys.importDependencies}
              editKeys={keys.dependencies}
              isReadOnly={isArchived}
            />
          )}
          {tab === APP_TAB.hosting && (
            <HostingTab
              app={app}
              catalog={catalog}
              today={today}
              addKey={keys.addHosting}
              editKeys={keys.hosting}
              isReadOnly={isArchived}
            />
          )}
          {tab === APP_TAB.licence && <LicenceTab app={app} keys={{saveContract: keys.saveContract, recordDecision: keys.recordDecision}} isReadOnly={isArchived} />}
          {tab === APP_TAB.relationships && <RelationshipsTab appId={app.id} addKey={keys.addRelationship} relationships={relationships} otherApps={otherApps} isReadOnly={isArchived} />}
          {tab === APP_TAB.activity && <ScoreHistoryPanel snapshots={scoreHistory} />}
          {tab === APP_TAB.activity && <ActivityTab events={activity} />}
        </VStack>
      </VStack>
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
 * [71] "Is this application healthy, and why?": its name and identity, then the hero. The open notices lead as a count
 * with a severity breakdown (counts lead, scores support); beside them, what needs attention, the first next step being
 * the page's one primary action. The score has its own card in the Overview tab.
 */
function AppHero({app, notices, today, isPrimaryHere}: {app: AppDetail; notices: Notice[] | null; today: string; isPrimaryHere: boolean}) {
  const rows = inboxRows(notices ?? [], DEFAULT_INBOX_VIEW).filter((row) => row.match.app.id === app.id);
  const headline = openNoticesHeadline(rows);
  const counts = severityCounts(rows);
  const isCritical = counts[NOTICE_SEVERITY.critical] > 0;
  // [71] A notice deadline passed with no decision is the loudest state (brand.md), even with its notice handled.
  const isLoud = isCritical || isOverdue(app);
  const identity = [KIND_LABEL[app.kind], app.category, `owner ${app.owner.name}`, `checked: ${checkTimesLine(app)}`].filter(Boolean).join(' · ');
  return (
    <VStack gap={4}>
      <HStack gap={4} vAlign="center" style={{minWidth: 0}}>
        <AppIcon name={app.name} size="lg" />
        <VStack gap={0.5}>
          <Heading level={1}>{app.name}</Heading>
          <Text color="secondary">{identity}</Text>
          {app.description && (
            <Text size="sm" color="secondary">
              {app.description}
            </Text>
          )}
        </VStack>
      </HStack>
      <Card elevation="med" padding={0} style={{overflow: 'hidden'}}>
        <HStack gap={0} wrap="wrap">
          <VStack gap={2} padding={6} style={{flex: '1 1 16rem', backgroundColor: isLoud ? 'var(--color-error-muted)' : 'var(--color-background-muted)'}}>
            {notices === null ? (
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
              <Text weight="bold" style={{color: 'var(--color-text-error)'}}>
                Notice deadline passed with no decision: record one on the Licences tab.
              </Text>
            )}
            <Text>{heroVerdict(app, notices, rows, today)}</Text>
            {notices !== null && (
              <HStack gap={2} wrap="wrap" paddingBlock={1}>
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
              {coverageShort(app.health) ?? 'Nothing recorded can be checked yet.'}
            </Text>
          </VStack>
          <VStack gap={0} style={{flex: '999 1 30rem', minWidth: 0}}>
            <HStack gap={3} hAlign="between" vAlign="center" wrap="wrap" paddingInline={5} paddingBlockStart={5} paddingBlockEnd={2}>
              <VStack gap={0.5}>
                <Heading level={2}>Needs attention</Heading>
                <Text type="supporting" color="secondary">
                  Open notices on this application, most severe first
                </Text>
              </VStack>
            </HStack>
            {notices === null ? (
              <EmptyState title="Notices could not be loaded" description="Reload the page to try again; the rest of this page is current." isCompact />
            ) : rows.length === 0 ? (
              <EmptyState
                title="No open notices"
                description={app.archivedAt ? 'Its notices closed when it was archived. Unarchive it to watch it again.' : 'Snoozed and handled notices are in the Notices inbox.'}
                isCompact
              />
            ) : (
              // The first next step is the page's one primary action on the Overview; another tab's own action is primary there.
              rows.map((row, index) => <AttentionRow key={row.match.id} row={row} isPrimary={isPrimaryHere && index === 0} />)
            )}
          </VStack>
        </HStack>
      </Card>
    </VStack>
  );
}

/** The hero's one line: the top notice's next step, or why there is none. */
function heroVerdict(app: AppDetail, notices: Notice[] | null, rows: InboxRow[], today: string): string {
  if (notices === null) return 'Reload the page to see what is open; the rest of this page is current.';
  if (rows[0]) return nextStep(rows[0].notice, rows[0].match, today);
  // The Notices inbox leaves archived applications out, so never send people there for one.
  return app.archivedAt ? 'Its notices closed when it was archived.' : 'Nothing open. Snoozed and handled notices are in the Notices inbox.';
}

/** One open notice on this application: what, why, and its next step; each "Review notice" is described by its title. */
function AttentionRow({row, isPrimary}: {row: InboxRow; isPrimary: boolean}) {
  const {notice, match} = row;
  const titleId = useId();
  return (
    <VStack gap={0}>
      <Divider />
      <HStack gap={3} vAlign="start" wrap="wrap" paddingInline={5} paddingBlock={4}>
        <Badge label={NOTICE_SEVERITY_LABEL[notice.severity]} variant={NOTICE_SEVERITY_VARIANT[notice.severity]} />
        <VStack gap={1} style={{flex: '1 1 16rem', minWidth: 0}}>
          <VStack gap={0.5}>
            <Text id={titleId} weight="bold" size="sm">
              {notice.title}
            </Text>
            <Text type="supporting" color="secondary">
              {`${NOTICE_CATEGORY_LABEL[notice.category]} · ${MATCH_STATUS_LABEL[match.status]}`}
            </Text>
          </VStack>
          {match.matchReason && (
            <Text size="sm" maxLines={2}>
              {match.matchReason}
            </Text>
          )}
        </VStack>
        <Button
          label="Review notice"
          aria-describedby={titleId}
          size="sm"
          variant={isPrimary ? 'primary' : 'secondary'}
          href={`${ROUTES.notices}${inboxQuery({...DEFAULT_INBOX_VIEW, notice: match.id})}`}
        />
      </HStack>
    </VStack>
  );
}

/** [71] The score in its own card: the number "/ 100" in its state's colour, its word and its coverage (spec §8); what it is based on is the card's foot note. */
function ScoreSummary({health}: {health: Health}) {
  const variant = HEALTH_STATUS_VARIANT[health.status];
  return (
    <VStack gap={1} hAlign="start" paddingBlockEnd={2}>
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

/** The prototype's deductions list: the starting score, each deduction with its points, then the score. */
function HealthBreakdown({health, limit}: {health: Health; limit?: number}) {
  if (health.score === null) {
    // v2 with too little checked: say so, rather than ask for data the app may already have.
    const description = health.scoringVersion === SCORING_VERSION.v2 && health.coverage.total > 0 ? `${coverageLine(health)}: too few to give a score yet. Known findings still show when they put it below healthy.` : NO_SCORE_HINT;
    return <EmptyState title={NO_SCORE_TITLE} description={description} isCompact />;
  }
  const all = allDeductions(health);
  const deductions = all.slice(0, limit);
  const rest = all.slice(deductions.length);
  return (
    <VStack gap={0}>
      <BreakdownRow title="Starting score" detail="Every monitored check starts clear">
        <Text weight="bold" size="sm">{`${HEALTH_MAX_SCORE} pts`}</Text>
      </BreakdownRow>
      {deductions.map((deduction) => (
        <DeductionRow key={`${deduction.label} ${deduction.detail}`} deduction={deduction} />
      ))}
      {rest.length > 0 && (
        <BreakdownRow title={`${rest.length} more ${rest.length === 1 ? 'deduction' : 'deductions'}`} detail="Listed under See scoring details">
          <HStack style={{color: STATUS_TEXT_COLOR.red, flex: 'none'}}>
            <Text color="inherit" weight="bold" size="sm">{`−${rest.reduce((sum, deduction) => sum + deduction.points, 0)} pts in all`}</Text>
          </HStack>
        </BreakdownRow>
      )}
      {deductions.length === 0 &&
        (health.staleSince ? (
          // A clean reading that is out of date is never ticked green (spec §8 check 23).
          <BreakdownRow title="No active deductions in the last good reading" detail={`From ${formatDate(health.staleSince)}; a later check failed`} />
        ) : (
          <BreakdownRow title="No active deductions">
            <HStack style={{color: STATUS_TEXT_COLOR.green}}>
              <Text color="inherit" weight="bold">
                ✓
              </Text>
            </HStack>
          </BreakdownRow>
        ))}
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
      <HStack style={{color: STATUS_TEXT_COLOR.red, flex: 'none'}}>
        <Text color="inherit" weight="bold" size="sm">{`−${deduction.points} pts`}</Text>
      </HStack>
    </BreakdownRow>
  );
}

function BreakdownRow({title, detail, children}: {title: string; detail?: string; children?: React.ReactNode}) {
  return (
    <VStack gap={0}>
      <HStack gap={3} hAlign="between" vAlign="center" paddingBlock={3}>
        <VStack gap={0.5}>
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

function OverviewTab({app, hosting, onOpenTab}: {app: AppDetail; hosting: string; onOpenTab: (tab: AppTab) => void}) {
  const [showAllDeductions, setShowAllDeductions] = useState(false);
  const deductions = allDeductions(app.health);
  const setup = setupChecklist(app);
  return (
    <Grid columns={{minWidth: 320, max: 2}} gap={4} align="start">
      <VStack gap={4}>
        {app.archivedAt === null && isSetupIncomplete(setup) && <SetupChecklist app={app} items={setup} onOpenTab={onOpenTab} />}
        <PanelCard title="About this application" subtitle="Who owns it, what it does, and what it runs on">
          <KeyValueRows
            rows={[
              {label: 'Owner', value: app.owner.name},
              {label: 'Backup owner', value: app.backupOwner?.name ?? NO_BACKUP_OWNER},
              {label: 'Criticality', value: app.criticality ? CRITICALITY_LABEL[app.criticality] : CRITICALITY_NOT_SET},
              {label: 'Environments', value: app.environments.length ? app.environments.map((environment) => ENVIRONMENT_LABEL[environment]).join(', ') : NOT_SET},
              {label: 'Type', value: KIND_LABEL[app.kind]},
              {label: 'Category', value: orDash(app.category)},
              {label: 'Supplier', value: orDash(app.vendor)},
              {label: 'Hosting', value: hosting},
              {label: 'Where it runs', value: orDash(app.runtimeLocation)},
              {
                label: 'Repository',
                value: app.repositoryUrl ? (
                  <Link href={app.repositoryUrl} target="_blank" rel="noopener noreferrer">
                    {app.repositoryUrl}
                  </Link>
                ) : (
                  NOT_SET
                ),
              },
              {label: 'What breaks if it stops', value: orDash(app.whatBreaksIfStopped)},
              {label: 'Data and keys it touches', value: orDash(app.dataAndKeys)},
              {label: 'Renewal', value: dateOrDash(app.renewalDate)},
              {label: 'Notice deadline', value: dateOrDash(app.noticeDeadline)},
              {label: 'Last checked', value: checkTimesLine(app)},
            ]}
          />
        </PanelCard>
      </VStack>
      <VStack gap={4}>
        <PanelCard
          title="Health score"
          subtitle={showAllDeductions || deductions.length <= TOP_DEDUCTIONS ? 'Every deduction that lowers it' : 'The three biggest deductions that lower it'}
          action={
            deductions.length > TOP_DEDUCTIONS ? (
              <Button
                label={showAllDeductions ? 'Show the top three' : 'See scoring details'}
                variant="ghost"
                size="sm"
                aria-expanded={showAllDeductions}
                onClick={() => setShowAllDeductions((current) => !current)}
              />
            ) : undefined
          }>
          <VStack gap={0} paddingInline={5}>
            <ScoreSummary health={app.health} />
          </VStack>
          <HealthBreakdown health={app.health} limit={showAllDeductions ? undefined : TOP_DEDUCTIONS} />
        </PanelCard>
        <PanelCard title="Current status" subtitle="Status by monitored dimension">
          <KeyValueRows
            isLabelStrong
            rows={[
              {label: 'Dependencies', value: <DimensionPill dimension={app.health.dimensions.dependencies} />},
              {label: 'Hosting & infrastructure', value: <DimensionPill dimension={app.health.dimensions.hosting} />},
              {label: 'Licence', value: <DimensionPill dimension={app.health.dimensions.licence} />},
              {label: 'Pricing', value: <DimensionPill dimension={app.health.dimensions.pricing} />},
            ]}
          />
        </PanelCard>
      </VStack>
    </Grid>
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
  [SETUP_ITEM.supplier]: {label: 'Supplier and contract dates', hint: 'Who sells it, and its renewal or notice date.', action: 'Edit details', tab: null},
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
