'use client';

import {useId, useState} from 'react';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Divider} from '@astryxdesign/core/Divider';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Grid} from '@astryxdesign/core/Grid';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack} from '@astryxdesign/core/HStack';
import {Link} from '@astryxdesign/core/Link';
import {List, ListItem} from '@astryxdesign/core/List';
import {StatusDot} from '@astryxdesign/core/StatusDot';
import {Text} from '@astryxdesign/core/Text';
import {useToast} from '@astryxdesign/core/Toast';
import {VStack} from '@astryxdesign/core/VStack';
import {
  APP_TAB,
  appRoute,
  appTabRoute,
  COMING_UP_TONE,
  MATCH_STATUS,
  MEMBER_ROLE,
  NOTICE_CATEGORY,
  OVERVIEW_DATES_DAYS,
  OVERVIEW_QUEUE_LIMIT,
  ROUTES,
  type ComingUpTone,
} from '@/lib/constants';
import type {App, AppImportCounts, AuditEvent, MonitoringSource, Notice, Onboarding} from '@/lib/ui/api-client';
import {MATCH_STATUS_LABEL, NOTICE_SEVERITY_LABEL, NOTICE_SEVERITY_VARIANT} from '@/lib/ui/copy';
import {deadlineTag, DEFAULT_INBOX_VIEW, INBOX_STATUS, inboxQuery, kindSummary, todayQueue, type InboxRow} from '@/lib/ui/notice-inbox';
import {activityLine} from '@/lib/ui/activity';
import {iconVersions} from '@/lib/ui/app-icon';
import {
  calmHeading,
  comingUpTag,
  dateKindWords,
  freshnessLine,
  freshSourcesNote,
  heroFoot,
  isHeroLoud,
  keyNumbers,
  portfolioSummary,
  shortDate,
  upcomingDates,
  type DateRowData,
  type KeyNumbers,
} from '@/lib/ui/overview';
import {formatDate, timeAgo} from '@/lib/ui/register-view';
import {loadDemoDataAction} from './actions';
import {AppIcon} from './_components/AppIdentity';
import {CardLink, PanelCard} from './_components/Cards';
import {useCurrentUser} from './_components/current-user';
import {FormError} from './_components/FormError';
import {FreshnessMeta, SOURCES_LINK} from './_components/FreshnessMeta';
import {useAction} from './_components/use-action';
import {FirstRunChecklist} from './FirstRunChecklist';
import {PageFrame} from './_components/PageFrame';
import {PageHeader} from './_components/PageHeader';
import {AddApplicationDialog} from './applications/AddApplicationDialog';
import {ImportApplicationsDialog} from './applications/ImportApplicationsDialog';
import type {PersonOption} from './applications/AppForm';

type Props = {
  apps: App[];
  notices: Notice[];
  /** Null when the sources could not be read; the page still shows everything else. */
  sources: MonitoringSource[] | null;
  /** Null when the history could not be read. */
  activity: AuditEvent[] | null;
  people: PersonOption[];
  addKey: string;
  /** [38] The first-run checklist and demo data state; null when it could not be read (the checklist is then left out). */
  onboarding: Onboarding | null;
  /** [85] New this week, counted: proposals that need an OK and facts recorded. Null when it could not be read. */
  changes: Changes | null;
  importKey: string;
  today: string;
  /** The server's time, as ISO, so freshness reads the same on the server and in the browser. */
  now: string;
};

type Changes = {proposals: number; facts: number};

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/**
 * [85] What deploys and repository reads proposed and recorded this week, in words ("2 changes need your OK · 3 changes
 * were recorded this week"); null when there is nothing new, so the header leaves New this week out.
 */
function whatsNew(changes: Changes | null): string | null {
  if (!changes || changes.proposals + changes.facts === 0) {
    return null;
  }
  const proposals = changes.proposals > 0 ? `${plural(changes.proposals, 'change needs', 'changes need')} your OK` : null;
  const facts = changes.facts > 0 ? `${plural(changes.facts, 'change was', 'changes were')} recorded this week` : null;
  return [proposals, facts].filter(Boolean).join(' · ');
}

/** [85] The way to New this week, in the header (Figma): secondary, with how many proposals wait for your OK. */
function NewThisWeekButton({changes}: {changes: Changes}) {
  return <Button label={changes.proposals > 0 ? `New this week (${changes.proposals})` : 'New this week'} variant="secondary" href={ROUTES.changes} />;
}

/** [38] What the product does, in one sentence (spec Journey E step 17). */
const VALUE_SENTENCE = 'App Register keeps every application your company buys or builds in one place, and tells you which ones need attention before a renewal, an outdated dependency or a security advisory catches you out.';

/** [77] How loud a date reads as a pill: passed with no decision is the loudest, soon is amber, later is quiet. */
const TONE_VARIANT: Record<ComingUpTone, 'error' | 'warning' | 'neutral'> = {
  [COMING_UP_TONE.passed]: 'error',
  [COMING_UP_TONE.soon]: 'warning',
  [COMING_UP_TONE.later]: 'neutral',
};

const noticeLink = (row: InboxRow) => `${ROUTES.notices}${inboxQuery({...DEFAULT_INBOX_VIEW, notice: row.match.id})}`;
const SNOOZED_LINK = `${ROUTES.notices}${inboxQuery({...DEFAULT_INBOX_VIEW, status: INBOX_STATUS.snoozed})}`;
/** Figma's queue: the pill column, so every row's title starts at the same place. */
const PILL_COLUMN = '6rem';
/** Figma's two columns below the hero, 4:3, each wrapping under the other on a narrow screen. */
const WIDE_COLUMN = '4 1 22rem';
const NARROW_COLUMN = '3 1 18rem';

/**
 * [77] The Overview answers one question: what needs you today (docs/design/screens.md). The answer leads, as a count
 * and the queue beside it, each item with its next step and only the first one primary; then the dates coming up and
 * a quiet portfolio side by side, and what happened recently. With nothing to do today it says so, and nothing is red.
 */
export function OverviewView({apps, notices, sources, activity, people, addKey, onboarding, changes, importKey, today, now}: Props) {
  const [isAdding, setIsAdding] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const loadDemo = useAction();
  const showToast = useToast();
  const isAdmin = useCurrentUser()?.role === MEMBER_ROLE.admin;
  const isChecklistShown = onboarding !== null && !onboarding.isDismissed && onboarding.demoLoadedAt === null && onboarding.steps.some((step) => !step.isDone);
  const serverNow = new Date(now);
  const numbers = keyNumbers(notices, apps, sources ?? [], today, serverNow);
  const queue = todayQueue(notices, today);
  const dates = upcomingDates(apps, today);
  const icons = iconVersions(apps);
  const addButton = <Button label="Add application" variant="primary" onClick={() => setIsAdding(true)} />;
  const news = apps.length > 0 && changes ? whatsNew(changes) : null;

  return (
    <PageFrame crumbs={[{label: 'Overview'}]}>
      <PageHeader
        title="Overview"
        description={
          <>
            <Text color="secondary" display="block">
              <FreshnessMeta line={freshnessLine(sources, serverNow)} />
            </Text>
            {news && (
              <Text type="supporting" color="secondary" display="block">
                {news}
              </Text>
            )}
          </>
        }
        actions={news && changes && <NewThisWeekButton changes={changes} />}
      />

      {apps.length === 0 ? (
        <>
          {isChecklistShown && <FirstRunChecklist onboarding={onboarding} />}
          <Card>
            <EmptyState
              title="Add your first application"
              description={`${VALUE_SENTENCE} Nothing is being watched yet, so an empty Overview does not mean all is well.`}
              actions={
                <HStack gap={2} wrap="wrap" hAlign="center">
                  {addButton}
                  <Button label="Import CSV" variant="secondary" onClick={() => setIsImporting(true)} />
                  {isAdmin && <Button label="Load demo data" variant="secondary" isLoading={loadDemo.isPending} onClick={() => loadDemo.run(() => loadDemoDataAction())} />}
                </HStack>
              }
            />
            <FormError error={loadDemo.error} />
          </Card>
        </>
      ) : (
        <>
          {queue.length === 0 ? (
            <CalmHero numbers={numbers} sources={sources} next={dates.find((row) => !row.isOverdue)} />
          ) : (
            <TodayHero queue={queue} numbers={numbers} today={today} now={serverNow} icons={icons} />
          )}

          {isChecklistShown && <FirstRunChecklist onboarding={onboarding} />}

          <HStack gap={4} wrap="wrap">
            <VStack style={{flex: WIDE_COLUMN, minWidth: 0}}>
              <ComingUp dates={dates} today={today} />
            </VStack>
            <VStack style={{flex: NARROW_COLUMN, minWidth: 0}}>
              <Portfolio apps={apps} notices={notices} sources={sources} now={serverNow} />
            </VStack>
          </HStack>

          {numbers.staleSources > 0 && <StaleSources count={numbers.staleSources} />}

          <Recently activity={activity} now={serverNow} icons={icons} />
        </>
      )}
      <AddApplicationDialog isOpen={isAdding} onClose={() => setIsAdding(false)} idempotencyKey={addKey} people={people} />
      <ImportApplicationsDialog isOpen={isImporting} onClose={() => setIsImporting(false)} idempotencyKey={importKey} onImported={({added, updated, unchanged}: AppImportCounts) => showToast({body: `Imported: ${added} added, ${updated} updated, ${unchanged} skipped.`})} />
    </PageFrame>
  );
}


/**
 * The hero with something to do today (Figma "Daily priority queue"): the count in the display style (red when
 * anything is critical or passed) and what kind, with the way to all open notices beside it; below, the queue, each
 * row with its one action, and a quiet foot (snoozed is counted, never hidden).
 */
function TodayHero({queue, numbers, today, now, icons}: {queue: InboxRow[]; numbers: KeyNumbers; today: string; now: Date; icons: Record<string, string>}) {
  const isLoud = isHeroLoud(queue, today);
  return (
    <Card padding={0}>
      <VStack gap={0}>
        <HStack gap={4} hAlign="between" vAlign="center" wrap="wrap" paddingInline={5} paddingBlock={4}>
          <VStack gap={1}>
            <Heading level={2} style={{fontSize: 'var(--font-size-2xl)'}}>
              <Text type="display-1" hasTabularNumbers style={{color: isLoud ? 'var(--color-text-error)' : undefined}}>
                {queue.length}
              </Text>{' '}
              {queue.length === 1 ? 'needs you today' : 'need you today'}
            </Heading>
            <Text color="secondary">{kindSummary(queue)}</Text>
          </VStack>
          <CardLink label={numbers.open === 1 ? 'See the open notice' : `See all ${numbers.open} open notices`} href={ROUTES.notices} />
        </HStack>
        <Divider />
        <List aria-label="Needs you today" hasDividers density="spacious">
          {queue.slice(0, OVERVIEW_QUEUE_LIMIT).map((row, index) => (
            <TodayRow key={row.match.id} row={row} isPrimary={index === 0} today={today} now={now} iconVersion={icons[row.match.app.id] ?? null} />
          ))}
        </List>
        <Divider />
        <HStack gap={3} vAlign="center" wrap="wrap" paddingInline={5} paddingBlock={3}>
          <Text type="supporting" color="secondary">
            {heroFoot(queue, numbers.handledThisWeek)}
          </Text>
          {numbers.snoozed > 0 && (
            <Link href={SNOOZED_LINK} size="sm" weight="bold">
              {`${numbers.snoozed} snoozed`}
            </Link>
          )}
        </HStack>
      </VStack>
    </Card>
  );
}

/**
 * One thing that needs you today (Figma "Priority row"): its pill (severity, or how soon a deadline is), what and which
 * application, why we think so, its source and freshness, and one action. A deadline row's action records the decision
 * on the Licences tab. Each action is described by its row's title line, so a screen reader can tell them apart (WCAG 2.4.4).
 */
function TodayRow({row, isPrimary, today, now, iconVersion}: {row: InboxRow; isPrimary: boolean; today: string; now: Date; iconVersion: string | null}) {
  const {notice, match} = row;
  const titleId = useId();
  const tag = deadlineTag(notice, today);
  const isDeadline = notice.category === NOTICE_CATEGORY.deadline;
  const source = isDeadline ? ['Contract'] : [notice.externalId, notice.sourceName, `found ${timeAgo(match.firstSeenAt, now)}`];
  const meta = [...source, match.status === MATCH_STATUS.reviewing ? MATCH_STATUS_LABEL[match.status] : null].filter(Boolean).join(' · ');
  return (
    <ListItem
      align="start"
      startContent={
        <HStack width={PILL_COLUMN}>
          {tag ? <Badge label={tag.label} variant={TONE_VARIANT[tag.tone]} /> : <Badge label={NOTICE_SEVERITY_LABEL[notice.severity]} variant={NOTICE_SEVERITY_VARIANT[notice.severity]} />}
        </HStack>
      }
      label={
        <HStack gap={3} vAlign="center" hAlign="between" wrap="wrap">
          <VStack gap={1} style={{flex: '1 1 18rem', minWidth: 0}}>
            <HStack gap={2} vAlign="center">
              <AppIcon appId={match.app.id} name={match.app.name} version={iconVersion} size="xs" />
              <Text id={titleId} weight="semibold" style={{fontSize: 'var(--text-heading-3-size)'}}>
                {isDeadline ? 'Decide on renewal' : notice.title} · <Link href={appRoute(match.app.id)}>{match.app.name}</Link>
              </Text>
            </HStack>
            {match.matchReason && <Text color="secondary">{match.matchReason}</Text>}
            <Text type="supporting" color="secondary">
              {meta}
            </Text>
          </VStack>
          <Button
            label={isDeadline ? 'Record decision' : 'Review notice'}
            aria-describedby={titleId}
            variant={isPrimary ? 'primary' : 'secondary'}
            href={isDeadline ? appTabRoute(match.app.id, APP_TAB.licence) : noticeLink(row)}
          />
        </HStack>
      }
    />
  );
}

/**
 * The hero when nothing needs you today: it says so, and when the next date is due, with no red and no primary button.
 * It is calm only when nothing else is owed (calmHeading); open notices that are not urgent, and snoozed ones, are
 * counted and linked, never hidden.
 */
function CalmHero({numbers, sources, next}: {numbers: KeyNumbers; sources: MonitoringSource[] | null; next: DateRowData | undefined}) {
  const calm = calmHeading(numbers, sources);
  const nextDue = next ? `Next due: ${next.appName} ${dateKindWords(next)} on ${formatDate(next.date)}.` : `Nothing is due in the next ${OVERVIEW_DATES_DAYS} days.`;
  return (
    <Card padding={5}>
      <VStack gap={2}>
        <Heading level={2} style={{fontSize: 'var(--font-size-2xl)'}}>
          {calm.title}
        </Heading>
        <Text color="secondary">{[calm.detail, nextDue].filter(Boolean).join(' ')}</Text>
        <HStack gap={4} wrap="wrap">
          <CardLink label={numbers.open ? `${plural(numbers.open, 'open notice', 'open notices')} to look at` : 'All notices'} href={ROUTES.notices} />
          {numbers.snoozed > 0 && <CardLink label={`${numbers.snoozed} snoozed`} href={SNOOZED_LINK} />}
        </HStack>
      </VStack>
    </Card>
  );
}

/** Notice deadlines and renewals in the next 30 days, a passed one with no decision first; each opens the app's Licences tab. */
function ComingUp({dates, today}: {dates: DateRowData[]; today: string}) {
  return (
    <PanelCard title="Coming up" subtitle={`Next ${OVERVIEW_DATES_DAYS} days`} isFlush>
      {dates.length === 0 ? (
        <EmptyState title={`No dates in the next ${OVERVIEW_DATES_DAYS} days`} description="Add renewal and notice dates when you edit an application." isCompact />
      ) : (
        <List aria-label="Coming up" hasDividers density="spacious">
          {dates.map((row) => (
            <ComingUpRow key={`${row.appId}-${row.kind}`} row={row} today={today} />
          ))}
        </List>
      )}
    </PanelCard>
  );
}

/** A date coming up: when, which application and what, and how soon; a passed notice deadline with no decision is the loudest. */
function ComingUpRow({row, today}: {row: DateRowData; today: string}) {
  const tag = comingUpTag(row, today);
  return (
    <ListItem
      href={appTabRoute(row.appId, APP_TAB.licence)}
      startContent={
        <Text weight="semibold" hasTabularNumbers style={{display: 'inline-block', minWidth: '4.5rem'}}>
          {shortDate(row.date, today)}
        </Text>
      }
      label={<Text weight="medium">{`${row.appName} · ${dateKindWords(row)}`}</Text>}
      endContent={
        tag.tone === COMING_UP_TONE.later ? (
          <Text type="supporting" color="secondary" hasTabularNumbers>
            {tag.label}
          </Text>
        ) : (
          <Badge label={tag.label} variant={TONE_VARIANT[tag.tone]} />
        )
      }
    />
  );
}

/**
 * Three quiet figures in the Applications list's own groups, each number in its state's colour when it counts
 * something, and how fresh the sources are.
 */
function Portfolio({apps, notices, sources, now}: {apps: App[]; notices: Notice[]; sources: MonitoringSource[] | null; now: Date}) {
  const portfolio = portfolioSummary(apps, notices);
  const sourcesNote = freshSourcesNote(sources, now);
  const figures = [
    {label: 'Healthy', count: portfolio.healthy, color: 'var(--color-text-success)'},
    {label: 'Need attention', count: portfolio.attention, color: 'var(--color-text-warning)'},
    {label: 'Not monitored', count: portfolio.notMonitored, color: 'var(--color-text-secondary)'},
  ];
  return (
    <Card padding={5}>
      <VStack gap={4}>
        <HStack gap={3} hAlign="between" vAlign="center" wrap="wrap">
          <Heading level={2}>Portfolio</Heading>
          <CardLink label="Open applications" href={ROUTES.applications} />
        </HStack>
        <Grid columns={3} gap={3}>
          {figures.map(({label, count, color}) => (
            <VStack key={label} gap={1}>
              <Text weight="semibold" hasTabularNumbers style={{fontSize: 'var(--text-heading-1-size)', color: count > 0 ? color : undefined}}>
                {count}
              </Text>
              <Text type="supporting" color="secondary">
                {label}
              </Text>
            </VStack>
          ))}
        </Grid>
        <Text type="supporting" color="secondary">
          {[plural(portfolio.total, 'application', 'applications'), sourcesNote].filter(Boolean).join(' · ')}
        </Text>
      </VStack>
    </Card>
  );
}

/** Figma's "Data freshness" strip: quiet, below Coming up and Portfolio, never above the hero; it links to Settings › Sources. */
function StaleSources({count}: {count: number}) {
  return (
    <Card variant="muted" padding={3}>
      <HStack gap={3} hAlign="between" vAlign="center" wrap="wrap">
        <HStack gap={2} vAlign="center" wrap="wrap">
          <StatusDot variant="warning" label="Out of date" />
          <Text>{`${count} ${count === 1 ? 'source is' : 'sources are'} out of date`}</Text>
          <Text color="secondary">They did not answer, or were not checked recently, so some findings may be missing.</Text>
        </HStack>
        <CardLink label="Review sources" href={SOURCES_LINK} />
      </HStack>
    </Card>
  );
}

/** The section's title, also the name of its list for screen readers. */
const RECENTLY = 'Recently';

/** The latest few events, quiet: what happened, then how long ago. */
function Recently({activity, now, icons}: {activity: AuditEvent[] | null; now: Date; icons: Record<string, string>}) {
  return (
    <PanelCard title={RECENTLY} subtitle="Latest workspace changes" isFlush={Boolean(activity?.length)}>
      {activity === null ? (
        <Text size="sm" color="secondary">
          Activity could not be loaded. Reload the page to try again; everything above is current.
        </Text>
      ) : activity.length === 0 ? (
        <Text size="sm" color="secondary">
          No activity yet. Actions on notices and applications show here.
        </Text>
      ) : (
        <List aria-label={RECENTLY} hasDividers>
          {activity.map((event) => {
            const line = activityLine(event, now);
            return (
              <ListItem
                key={event.id}
                align="start"
                startContent={event.appId && event.appName ? <AppIcon appId={event.appId} name={event.appName} version={icons[event.appId] ?? null} size="xs" /> : undefined}
                label={
                  <Text size="sm" weight="medium">
                    {line.summary}
                  </Text>
                }
                description={
                  <Text type="supporting" color="secondary">
                    {line.when}
                  </Text>
                }
              />
            );
          })}
        </List>
      )}
    </PanelCard>
  );
}
