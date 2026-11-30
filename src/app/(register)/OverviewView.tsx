'use client';

import {useId, useState} from 'react';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Divider} from '@astryxdesign/core/Divider';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack} from '@astryxdesign/core/HStack';
import {Link} from '@astryxdesign/core/Link';
import {Text} from '@astryxdesign/core/Text';
import {useToast} from '@astryxdesign/core/Toast';
import {VStack} from '@astryxdesign/core/VStack';
import {COMING_UP_TONE, MEMBER_ROLE, OVERVIEW_DATES_DAYS, OVERVIEW_DEADLINE_DAYS, ROUTES, SETTINGS_SECTION, settingsRoute} from '@/lib/constants';
import type {App, AppImportCounts, AuditEvent, MonitoringSource, Notice, Onboarding} from '@/lib/ui/api-client';
import {MATCH_STATUS_LABEL, NOTICE_CATEGORY_LABEL, NOTICE_SEVERITY_LABEL, NOTICE_SEVERITY_VARIANT} from '@/lib/ui/copy';
import {DEFAULT_INBOX_VIEW, INBOX_STATUS, inboxQuery, type InboxRow} from '@/lib/ui/notice-inbox';
import {activityLine} from '@/lib/ui/activity';
import {calmHeading, checkStatusLine, comingUpTag, keyNumbers, portfolioNote, portfolioSummary, upcomingDates, urgentQueue, type DateRowData} from '@/lib/ui/overview';
import {formatDate} from '@/lib/ui/register-view';
import {loadDemoDataAction} from './actions';
import {CardLink, PanelCard} from './_components/Cards';
import {useCurrentUser} from './_components/current-user';
import {FormError} from './_components/FormError';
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
  importKey: string;
  today: string;
  /** The server's time, as ISO, so freshness reads the same on the server and in the browser. */
  now: string;
};

/** [38] What the product does, in one sentence (spec Journey E step 17). */
const VALUE_SENTENCE = 'App Register keeps every application your company buys or builds in one place, and tells you which ones need attention before a renewal, an outdated dependency or a security advisory catches you out.';

/** "1 critical · 2 in review · 1 snoozed", leaving out zeros; snoozed is counted, never hidden (spec Journey A). */
function attentionDetail({critical, inReview, snoozed}: {critical: number; inReview: number; snoozed: number}): string {
  const parts = [critical ? `${critical} critical` : 'none critical', inReview ? `${inReview} in review` : '', snoozed ? `${snoozed} snoozed` : ''];
  return parts.filter(Boolean).join(' · ');
}

const noticeLink = (row: InboxRow) => `${ROUTES.notices}${inboxQuery({...DEFAULT_INBOX_VIEW, notice: row.match.id})}`;

/**
 * [68] The Overview answers one question: what needs attention today (docs/design/screens.md). The answer leads, as a
 * count and the queue beside it, each item with its next step and only the first one primary; then the dates coming
 * up, a quiet portfolio summary and recent activity. With nothing open it says so, and nothing is red.
 */
export function OverviewView({apps, notices, sources, activity, people, addKey, onboarding, importKey, today, now}: Props) {
  const [isAdding, setIsAdding] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const loadDemo = useAction();
  const showToast = useToast();
  const isAdmin = useCurrentUser()?.role === MEMBER_ROLE.admin;
  const isChecklistShown = onboarding !== null && !onboarding.isDismissed && onboarding.demoLoadedAt === null && onboarding.steps.some((step) => !step.isDone);
  const numbers = keyNumbers(notices, apps, sources ?? [], today, new Date(now));
  const queue = urgentQueue(notices);
  const dates = upcomingDates(apps, today);
  const portfolio = portfolioSummary(apps, notices);
  const addButton = <Button label="+ Add application" variant="primary" onClick={() => setIsAdding(true)} />;
  const snoozedLink = `${ROUTES.notices}${inboxQuery({...DEFAULT_INBOX_VIEW, status: INBOX_STATUS.snoozed})}`;
  const nextDate = dates.find((row) => !row.isOverdue);
  const calm = calmHeading(numbers, sources);

  return (
    <PageFrame crumbs={[{label: 'Overview'}]}>
      <PageHeader title="Overview" description={checkStatusLine(sources)} />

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
            <Card elevation="med" padding={6}>
              <VStack gap={2}>
                <Heading level={2}>{calm.title}</Heading>
                <Text color="secondary">
                  {[
                    calm.detail,
                    nextDate ? `Next due: ${nextDate.title} on ${formatDate(nextDate.date)}.` : '',
                    numbers.snoozed ? `${numbers.snoozed} snoozed until their dates.` : '',
                    'Snoozed and handled notices are in the Notices inbox.',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                </Text>
                <HStack gap={4} wrap="wrap">
                  {numbers.snoozed > 0 && <CardLink label={`${numbers.snoozed} snoozed`} href={snoozedLink} />}
                  <CardLink label="All notices" href={ROUTES.notices} />
                </HStack>
              </VStack>
            </Card>
          ) : (
            <Card elevation="med" padding={0} style={{overflow: 'hidden'}}>
              <HStack gap={0} wrap="wrap">
                <VStack
                  gap={1}
                  padding={6}
                  style={{flex: '1 1 16rem', backgroundColor: numbers.critical ? 'var(--color-error-muted)' : 'var(--color-background-muted)'}}>
                  <HStack gap={2} vAlign="end" wrap="wrap">
                    <Text type="display-2" hasTabularNumbers style={numbers.critical ? {color: 'var(--color-text-error)'} : undefined}>
                      {numbers.needAttention}
                    </Text>{' '}
                    <Text type="large" weight="bold">
                      {numbers.needAttention === 1 ? 'needs attention' : 'need attention'}
                    </Text>
                  </HStack>
                  <Text color="secondary">{attentionDetail(numbers)}</Text>
                  {numbers.snoozed > 0 && <CardLink label={`${numbers.snoozed} snoozed`} href={snoozedLink} />}
                </VStack>
                <VStack gap={0} style={{flex: '999 1 30rem', minWidth: 0}}>
                  <HStack gap={3} hAlign="between" vAlign="center" wrap="wrap" paddingInline={5} paddingBlockStart={5} paddingBlockEnd={2}>
                    <VStack gap={0.5}>
                      <Heading level={2}>Needs attention</Heading>
                      <Text type="supporting" color="secondary">
                        The most severe open notices first
                      </Text>
                    </VStack>
                    <CardLink label="All notices" href={ROUTES.notices} />
                  </HStack>
                  {queue.map((row, index) => (
                    <AttentionRow key={row.match.id} row={row} isPrimary={index === 0} />
                  ))}
                </VStack>
              </HStack>
            </Card>
          )}

          {isChecklistShown && <FirstRunChecklist onboarding={onboarding} />}

          <PanelCard
            title="Coming up"
            subtitle={`Notice deadlines and renewals in the next ${OVERVIEW_DATES_DAYS} days; ${numbers.deadlinesSoon} ${numbers.deadlinesSoon === 1 ? 'notice deadline' : 'notice deadlines'} in the next ${OVERVIEW_DEADLINE_DAYS}${numbers.overdue ? `; ${numbers.overdue} passed with no decision` : ''}`}>
            {dates.length === 0 ? (
              <EmptyState title={`No dates in the next ${OVERVIEW_DATES_DAYS} days`} description="Add renewal and notice dates when you edit an application." isCompact />
            ) : (
              <VStack gap={0} paddingInline={5} paddingBlockEnd={3}>
                {dates.map((row, index) => (
                  <VStack key={`${row.appId}-${row.kind}`} gap={0}>
                    {index > 0 && <Divider />}
                    <ComingUpRow row={row} today={today} />
                  </VStack>
                ))}
              </VStack>
            )}
          </PanelCard>

          <Card variant="muted" padding={5}>
            <VStack gap={2}>
              <HStack gap={3} hAlign="between" vAlign="center" wrap="wrap">
                <Heading level={2}>Your applications</Heading>
                <CardLink label="All applications" href={ROUTES.applications} />
              </HStack>
              <Text>{`${portfolio.total} applications · ${portfolio.withOpenNotices} with open notices`}</Text>
              <Text color="secondary">{portfolioNote(portfolio)}</Text>
            </VStack>
          </Card>

          {numbers.staleSources > 0 && (
            <Banner
              status="warning"
              title={`${numbers.staleSources} ${numbers.staleSources === 1 ? 'source is' : 'sources are'} out of date`}
              description="They did not answer, or were not checked recently, so some findings may be missing."
              endContent={<CardLink label="Open sources" href={settingsRoute(SETTINGS_SECTION.sources)} />}
              collapsible={false}
            />
          )}

          <PanelCard title="Recent activity">
            {activity === null ? (
              <EmptyState title="Activity could not be loaded" description="Reload the page to try again; everything above is current." isCompact />
            ) : activity.length === 0 ? (
              <EmptyState title="No activity yet" description="Actions on notices and applications show here." isCompact />
            ) : (
              <VStack gap={1} paddingInline={5} paddingBlockEnd={5}>
                {activity.map((event) => (
                  <Text key={event.id} size="sm" color="secondary">
                    {activityLine(event)}
                  </Text>
                ))}
              </VStack>
            )}
          </PanelCard>
        </>
      )}
      <AddApplicationDialog isOpen={isAdding} onClose={() => setIsAdding(false)} idempotencyKey={addKey} people={people} />
      <ImportApplicationsDialog isOpen={isImporting} onClose={() => setIsImporting(false)} idempotencyKey={importKey} onImported={({added, updated, unchanged}: AppImportCounts) => showToast({body: `Imported: ${added} added, ${updated} updated, ${unchanged} skipped.`})} />
    </PageFrame>
  );
}

/**
 * One open notice: its severity, what and where, why we think so, and its next step (the first one is the screen's primary).
 * Each "Review notice" is described by its row's title, so a screen reader can tell them apart (WCAG 2.4.4).
 */
function AttentionRow({row, isPrimary}: {row: InboxRow; isPrimary: boolean}) {
  const {notice, match} = row;
  const titleId = useId();
  return (
    <VStack gap={0}>
      <Divider />
      <HStack gap={3} vAlign="start" wrap="wrap" paddingInline={5} paddingBlock={4}>
        <Badge label={NOTICE_SEVERITY_LABEL[notice.severity]} variant={NOTICE_SEVERITY_VARIANT[notice.severity]} />
        <VStack gap={1} style={{flex: '1 1 18rem', minWidth: 0}}>
          <VStack gap={0.5}>
            <Link id={titleId} href={noticeLink(row)} weight="bold">
              {notice.title}
            </Link>
            <Text type="supporting" color="secondary">
              {`${match.app.name} · ${NOTICE_CATEGORY_LABEL[notice.category]} · ${MATCH_STATUS_LABEL[match.status]}`}
            </Text>
          </VStack>
          {match.matchReason && (
            <Text size="sm" maxLines={2}>
              {match.matchReason}
            </Text>
          )}
        </VStack>
        <Button label="Review notice" aria-describedby={titleId} size="sm" variant={isPrimary ? 'primary' : 'secondary'} href={noticeLink(row)} />
      </HStack>
    </VStack>
  );
}

/** A date coming up: when, what, and how soon; a passed notice deadline with no decision is the loudest. */
function ComingUpRow({row, today}: {row: DateRowData; today: string}) {
  const tag = comingUpTag(row, today);
  return (
    <HStack gap={3} vAlign="center" hAlign="between" paddingBlock={3} wrap="wrap">
      <HStack gap={3} vAlign="center" style={{minWidth: 0}}>
        <Text size="sm" weight="semibold" hasTabularNumbers>
          {formatDate(row.date)}
        </Text>
        <Link href={`${ROUTES.applications}/${encodeURIComponent(row.appId)}`} size="sm" weight="bold">
          {row.title}
        </Link>
      </HStack>
      {tag.tone === COMING_UP_TONE.later ? (
        <Text size="sm" color="secondary" hasTabularNumbers>
          {tag.label}
        </Text>
      ) : (
        <Badge label={tag.label} variant={tag.tone === COMING_UP_TONE.passed ? 'error' : 'warning'} />
      )}
    </HStack>
  );
}
