'use client';

import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Card} from '@astryxdesign/core/Card';
import {Divider} from '@astryxdesign/core/Divider';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack} from '@astryxdesign/core/HStack';
import {List, ListItem} from '@astryxdesign/core/List';
import {Text} from '@astryxdesign/core/Text';
import {VStack} from '@astryxdesign/core/VStack';
import {COMING_UP_TONE, OVERVIEW_DATES_DAYS} from '@/lib/constants';
import type {SharedSummary} from '@/lib/ui/api-client';
import {DEADLINE_VARIANT} from '@/lib/ui/notice-panel';
import {formatDate, formatDateTime} from '@/lib/ui/register-view';
import {AppIcon} from '../../(register)/_components/AppIdentity';
import {PanelCard} from '../../(register)/_components/Cards';
import {PublicFrame} from '../../_public/PublicFrame';

/** The mockup's display number: half again the theme's display-1 size, for the one number that answers the page. */
const DISPLAY_SIZE = 'calc(var(--text-display-1-size) * 1.5)';
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

const READ_ONLY = (
  <Text type="supporting" color="secondary">
    Read-only report
  </Text>
);

/**
 * [90] The shared, read-only Overview a signed-out visitor opens from a link (the approved mockup): who shared it and
 * until when, then the answer (applications needing attention, with owners as initials), coming dates and the
 * portfolio. No email and no name but the sharer's; nothing here links into the signed-in app.
 */
export function ShareView({summary}: {summary: SharedSummary}) {
  const {attention, portfolio} = summary;
  const header = ['Application overview', plural(summary.appCount, 'application', 'applications'), summary.checked && lowerFirst(summary.checked)].filter(Boolean).join(' · ');
  return (
    <PublicFrame
      banner={
        <Banner
          status="info"
          container="section"
          title={`Shared by ${summary.sharedBy} · link expires ${formatDate(summary.expiresAt)}`}
          description={`A read-only copy of ${summary.workspaceName}’s register as of ${formatDateTime(summary.asOf)}. Owner emails are hidden.`}
          collapsible={false}
        />
      }
      endContent={READ_ONLY}>
      <VStack gap={1}>
        <Heading level={1}>{summary.workspaceName}</Heading>
        <Text color="secondary">{header}</Text>
      </VStack>

      {attention.items.length === 0 ? (
        <Card elevation="med" padding={6}>
          <VStack gap={2}>
            <Heading level={2}>Nothing needs attention today</Heading>
            <Text color="secondary">No application has a critical or high notice, or a deadline due soon.</Text>
          </VStack>
        </Card>
      ) : (
        <Card elevation="med" padding={0} style={{overflow: 'hidden'}}>
          <HStack gap={0} wrap="wrap">
            <VStack gap={2} padding={6} style={{flex: '1 1 16rem', background: attention.isLoud ? 'var(--color-error-muted)' : 'var(--color-background-muted)'}}>
              <Heading level={2} style={{fontSize: 'var(--font-size-xl)'}}>
                <Text type="display-1" display="block" hasTabularNumbers style={{fontSize: DISPLAY_SIZE, color: attention.isLoud ? 'var(--color-text-error)' : undefined}}>
                  {attention.items.length}
                </Text>{' '}
                {attention.items.length === 1 ? 'application needs attention' : 'applications need attention'}
              </Heading>
              <Text color="secondary">{attention.kinds}</Text>
            </VStack>
            <VStack gap={0} style={{flex: '999 1 30rem', minWidth: 0}}>
              <List aria-label="Applications needing attention" hasDividers density="spacious">
                {attention.items.map((item) => (
                  <ListItem
                    key={item.appId}
                    align="start"
                    startContent={<AppIcon appId={item.appId} name={item.appName} version={null} />}
                    label={
                      <VStack gap={1}>
                        <HStack gap={2} vAlign="center">
                          <Text weight="semibold">{item.appName}</Text>
                          <Badge label={item.pill.label} variant={item.pill.variant} />
                        </HStack>
                        <Text color="secondary">{item.why}</Text>
                        {item.ownerInitials && <Text type="supporting" color="secondary">{`Owner ${item.ownerInitials}`}</Text>}
                      </VStack>
                    }
                  />
                ))}
              </List>
            </VStack>
          </HStack>
        </Card>
      )}

      <HStack gap={6} wrap="wrap" vAlign="start">
        <VStack style={{flex: '3 1 22rem', minWidth: 0}}>
          <PanelCard title="Coming up" subtitle={`Next ${OVERVIEW_DATES_DAYS} days`} isFlush>
            {summary.dates.length === 0 ? (
              <EmptyState title={`No dates in the next ${OVERVIEW_DATES_DAYS} days`} isCompact />
            ) : (
              <List aria-label="Coming up" hasDividers>
                {summary.dates.map((row) => (
                  <ListItem
                    key={row.key}
                    startContent={
                      <Text weight="semibold" hasTabularNumbers style={{display: 'inline-block', minWidth: '4.5rem'}}>
                        {row.date}
                      </Text>
                    }
                    label={
                      <Text>
                        <Text weight="semibold">{row.appName}</Text> <Text color="secondary">{`· ${row.what}`}</Text>
                      </Text>
                    }
                    endContent={
                      row.tag.tone === COMING_UP_TONE.later ? <Text color="secondary">{row.tag.label}</Text> : <Badge label={row.tag.label} variant={DEADLINE_VARIANT[row.tag.tone]} />
                    }
                  />
                ))}
              </List>
            )}
          </PanelCard>
        </VStack>
        <VStack style={{flex: '2 1 18rem', minWidth: 0}}>
          <Card variant="muted" padding={5}>
            <VStack gap={4}>
              <Heading level={2}>Portfolio</Heading>
              <HStack gap={4} hAlign="between">
                <Figure value={portfolio.healthy} label="Healthy" color="var(--color-text-success)" />
                <Figure value={portfolio.attention} label="Need attention" color="var(--color-text-warning)" />
                <Figure value={portfolio.notMonitored} label="Not monitored" />
              </HStack>
              <Divider />
              <Text type="supporting" color="secondary">
                {[plural(portfolio.total, 'application', 'applications'), summary.sourcesNote].filter(Boolean).join(' · ')}
              </Text>
            </VStack>
          </Card>
        </VStack>
      </HStack>
    </PublicFrame>
  );
}

function Figure({value, label, color}: {value: number; label: string; color?: string}) {
  return (
    <VStack gap={0.5}>
      <Text size="2xl" weight="bold" hasTabularNumbers style={color ? {color} : undefined}>
        {value}
      </Text>
      <Text size="sm" color="secondary">
        {label}
      </Text>
    </VStack>
  );
}

/** [90] What an expired, revoked or unknown link shows, all alike; and a visitor who asked too often is told to wait. */
export function ShareUnavailable({isRateLimited}: {isRateLimited: boolean}) {
  return (
    <PublicFrame endContent={READ_ONLY}>
      <Card elevation="med" padding={6}>
        <VStack gap={2}>
          <Heading level={1}>{isRateLimited ? 'Too many requests' : 'This link is no longer available'}</Heading>
          <Text color="secondary">
            {isRateLimited ? 'Wait a minute, then reload the page.' : 'It may have expired or been revoked. Ask the person who shared it for a new link.'}
          </Text>
        </VStack>
      </Card>
    </PublicFrame>
  );
}
