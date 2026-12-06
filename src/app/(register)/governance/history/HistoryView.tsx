'use client';

import {useState} from 'react';
import {useRouter} from 'next/navigation';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {DateInput} from '@astryxdesign/core/DateInput';
import {Divider} from '@astryxdesign/core/Divider';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack} from '@astryxdesign/core/HStack';
import {Link} from '@astryxdesign/core/Link';
import {Selector} from '@astryxdesign/core/Selector';
import {Text} from '@astryxdesign/core/Text';
import {VStack} from '@astryxdesign/core/VStack';
import {FILTER_ALL, HISTORY_CHANGES, HISTORY_PERIOD, HISTORY_PERIODS, ROUTES, type HistoryChange, type HistoryPeriod} from '@/lib/constants';
import type {HistoryPage} from '@/lib/ui/api-client';
import {
  HISTORY_CHANGE_LABEL,
  HISTORY_PERIOD_LABEL,
  historyDetail,
  historyEntryHref,
  historyLine,
  historyPageHref,
  historySummaryText,
  type HistoryView as View,
} from '@/lib/ui/governance-history';
import {isoDate} from '../../_components/iso-date';
import {PageFrame} from '../../_components/PageFrame';
import {PageHeader} from '../../_components/PageHeader';
import {GovernanceTabs} from '../GovernanceTabs';

type Option = {value: string; label: string};
type Props = {view: View; history: HistoryPage | null; error: string | null; apps: Option[]; owners: Option[]};

const PERIOD_OPTIONS = HISTORY_PERIODS.map((period) => ({value: period, label: HISTORY_PERIOD_LABEL[period]}));
const CHANGE_OPTIONS = [{value: FILTER_ALL, label: 'All changes'}, ...HISTORY_CHANGES.map((change) => ({value: change, label: HISTORY_CHANGE_LABEL[change]}))];

/**
 * Governance › History ([50]; [120] Figma 30:3536 / 30:3616): the Governance tabs, the period's summary, then every
 * change in it, newest first, a page at a time.
 * Each filter is part of the URL, so Back and a shared link show the same list. Read-only.
 */
export function HistoryView({view, history, error, apps, owners}: Props) {
  const router = useRouter();
  const [from, setFrom] = useState(view.from || history?.range.from || '');
  const [to, setTo] = useState(view.to || history?.range.to || '');
  const isCustom = view.period === HISTORY_PERIOD.custom;
  /** A new filter starts from the newest change again. */
  const go = (change: Partial<View>) => router.push(historyPageHref({...view, before: '', ...change}));

  return (
    <PageFrame crumbs={[{label: 'Governance', href: ROUTES.governance}, {label: 'History'}]}>
      <PageHeader title="Governance history" description="What changed across the portfolio, and who did it. This history is never rewritten." />
      <GovernanceTabs current={ROUTES.governanceHistory} />
      {history && (
        <Card padding={5}>
          <VStack gap={1}>
            <Heading level={2}>Period summary</Heading>
            <Text>{historySummaryText(history)}</Text>
          </VStack>
        </Card>
      )}
      <Card padding={0}>
        <VStack gap={0}>
          <HStack gap={2} padding={4} wrap="wrap" vAlign="end">
            <Selector
              label="Period"
              isLabelHidden
              options={PERIOD_OPTIONS}
              value={view.period}
              onChange={(value) => (value === HISTORY_PERIOD.custom ? go({period: HISTORY_PERIOD.custom, from, to}) : go({period: value as HistoryPeriod}))}
              width={170}
            />
            {isCustom && (
              <>
                <DateInput label="From" size="sm" value={isoDate(from)} onChange={(value) => setFrom(value ?? '')} />
                <DateInput label="To" size="sm" value={isoDate(to)} onChange={(value) => setTo(value ?? '')} />
                <Button label="Show" variant="secondary" size="sm" onClick={() => go({from, to})} />
              </>
            )}
            <Selector label="Application" isLabelHidden options={[{value: FILTER_ALL, label: 'All applications'}, ...apps]} value={view.app} onChange={(value) => go({app: value ?? FILTER_ALL})} width={200} />
            <Selector label="Owner" isLabelHidden options={[{value: FILTER_ALL, label: 'All owners'}, ...owners]} value={view.owner} onChange={(value) => go({owner: value ?? FILTER_ALL})} width={180} />
            <Selector label="Change" isLabelHidden options={CHANGE_OPTIONS} value={view.change} onChange={(value) => go({change: (value ?? FILTER_ALL) as HistoryChange | typeof FILTER_ALL})} width={200} />
          </HStack>
          <Divider />
          {error ? (
            <VStack padding={4}>
              <Banner status="error" title="That period cannot be shown" description={error} collapsible={false} />
            </VStack>
          ) : !history || history.entries.length === 0 ? (
            <EmptyState title="Nothing changed" description="No change matches this period and these filters." isCompact />
          ) : (
            <VStack gap={0} paddingInline={4}>
              {history.entries.map((entry, index) => (
                <VStack key={entry.event.id} gap={0}>
                  {index > 0 && <Divider />}
                  <VStack gap={0.5} paddingBlock={3}>
                    <Link href={historyEntryHref(entry)} size="sm">
                      {historyLine(entry)}
                    </Link>
                    <Text type="supporting" color="secondary">
                      {historyDetail(entry)}
                    </Text>
                  </VStack>
                </VStack>
              ))}
            </VStack>
          )}
          {history && (history.nextCursor || view.before) && (
            <>
              <Divider />
              <HStack gap={4} padding={4} wrap="wrap">
                {view.before && <Link href={historyPageHref({...view, before: ''})}>Back to the newest</Link>}
                {history.nextCursor && <Link href={historyPageHref({...view, before: history.nextCursor})}>Older changes</Link>}
              </HStack>
            </>
          )}
        </VStack>
      </Card>
    </PageFrame>
  );
}
