'use client';

import {useState} from 'react';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Divider} from '@astryxdesign/core/Divider';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack} from '@astryxdesign/core/HStack';
import {Link} from '@astryxdesign/core/Link';
import {Table, proportional} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {VStack} from '@astryxdesign/core/VStack';
import type {IndirectPackage, IndirectSummary} from '@/lib/ui/api-client';
import {ADVISORY_SEVERITY_LABEL, SEVERITY_VARIANT} from '@/lib/ui/copy';
import {markableAdvisories, notAffectedNotes} from '@/lib/ui/app-detail';
import {fixWords, indirectLine, noAdvisoriesWords, viaWords} from '@/lib/ui/indirect-packages';
import {offRegistryStatus} from '@/lib/ui/off-registry';
import {isNotAffected, worstAdvisoriesFirst} from '@/lib/ui/register-view';
import {listIndirectPackagesAction} from '../../actions';
import {FootNote} from '../../_components/Cards';
import {NotAffectedButton, WithdrawNotAffectedButton} from '../../_components/NotAffected';
import {useAction} from '../../_components/use-action';

/** How many advisory badges one row shows before "+N more". */
const ADVISORIES_SHOWN = 3;

const column = (share: number) => proportional(share, {minWidth: 100});

/**
 * [130] The Dependencies tab's Indirect section: how many indirect packages the lockfile gave (or that a lockfile is
 * needed), then those with an advisory, at risk first, each with its version, advisories and the direct packages that
 * bring it in; the rest behind "Show all N indirect packages", read only when asked for. [130] AC8: an advisory on one
 * can be marked Not affected, as on a direct package.
 */
export function IndirectPackages({appId, summary, now, isReadOnly}: {appId: string; summary: IndirectSummary; now: Date; isReadOnly: boolean}) {
  // The full list belongs to the summary it was read with: after a change (a Not affected mark) the page reads a new one.
  const [all, setAll] = useState<{packages: IndirectPackage[]; of: IndirectSummary} | null>(null);
  const load = useAction();
  const isAllShown = all !== null && all.of === summary;
  const shown = isAllShown ? all.packages : summary.withAdvisories;

  function toggle() {
    if (isAllShown) {
      setAll(null);
      return;
    }
    load.run(() => listIndirectPackagesAction(appId), (result) => setAll({packages: result.packages ?? [], of: summary}));
  }

  return (
    <VStack gap={0}>
      <Divider />
      <VStack gap={0.5} paddingInline={5} paddingBlock={4}>
        <Heading level={3}>Indirect packages</Heading>
        <Text size="sm" color="secondary">
          {indirectLine(summary, now)}
        </Text>
      </VStack>
      {shown.length > 0 && (
        <Table
          data={shown}
          idKey="id"
          hasHover
          aria-label="Indirect packages"
          columns={[
            {key: 'name', header: 'Package', width: proportional(4, {minWidth: 180}), renderCell: (item: IndirectPackage) => <NameCell item={item} />},
            {key: 'version', header: 'In use', width: column(2)},
            {
              key: 'advisories',
              header: 'Advisories',
              width: proportional(4, {minWidth: 160}),
              renderCell: (item: IndirectPackage) => <AdvisoriesCell appId={appId} item={item} isReadOnly={isReadOnly} />,
            },
            {key: 'fix', header: 'Fix', width: column(3), renderCell: (item: IndirectPackage) => <FixCell item={item} />},
            ...(isReadOnly
              ? []
              : [{key: 'actions', header: '', width: column(2), renderCell: (item: IndirectPackage) => <ActionsCell appId={appId} item={item} />}]),
          ]}
        />
      )}
      {summary.count > summary.withAdvisories.length && (
        <HStack paddingInline={5} paddingBlock={3}>
          <Link size="sm" weight="semibold" aria-expanded={isAllShown} onClick={toggle}>
            {isAllShown ? 'Show the ones with advisories only' : `Show all ${summary.count} indirect packages`}
          </Link>
        </HStack>
      )}
      {load.error && (
        <VStack paddingInline={5} paddingBlockEnd={4} role="alert">
          <Banner status="error" title="Could not list the indirect packages" description={load.error} collapsible={false} />
        </VStack>
      )}
      <VStack paddingInline={5} paddingBlock={4}>
        <FootNote>
          Indirect packages are what the direct ones bring in. Critical, High and unrated advisories on them count as on a direct package; to fix one, update the direct package that brings it in, or mark the advisory Not affected.
        </FootNote>
      </VStack>
    </VStack>
  );
}

function NameCell({item}: {item: IndirectPackage}) {
  const via = viaWords(item);
  return (
    <VStack gap={0.5}>
      <Text weight="bold" size="sm">
        {item.name}
      </Text>
      {via && (
        <Text type="supporting" color="secondary">
          {via}
        </Text>
      )}
    </VStack>
  );
}

/**
 * Each advisory that counts, worst first, linked to OSV, then [157] where it came from when not the npm registry (its Fix
 * column already says when no fixed version is listed), then each one marked Not affected (a neutral badge, never a
 * severity colour, with who, when and why, and Withdraw); "No advisories" only once OSV has answered, else why not.
 */
function AdvisoriesCell({appId, item, isReadOnly}: {appId: string; item: IndirectPackage; isReadOnly: boolean}) {
  if (item.advisories.length === 0) {
    return (
      <Text size="sm" color="secondary">
        {noAdvisoriesWords(item)}
      </Text>
    );
  }
  const counting = worstAdvisoriesFirst(counted(item));
  const shown = counting.slice(0, ADVISORIES_SHOWN);
  const hidden = counting.length - shown.length;
  const asPackage = {id: item.id, name: item.name, currentVersion: item.version, isIndirect: true};
  const offRegistry = offRegistryStatus(item);
  return (
    <VStack gap={1}>
      {counting.length > 0 && <SeverityLinks shown={shown} hidden={hidden} />}
      {offRegistry && (
        <Text type="supporting" color="secondary">
          {offRegistry}
        </Text>
      )}
      {notAffectedNotes(item).map(({advisory, record, text}) => (
        <HStack key={record.id} gap={1} vAlign="center" wrap="wrap">
          <Badge label="Not affected" variant="neutral" />
          <Text type="supporting" color="secondary" maxLines={2}>
            {text}
          </Text>
          {!isReadOnly && <WithdrawNotAffectedButton appId={appId} dependency={asPackage} advisory={advisory} />}
        </HStack>
      ))}
    </VStack>
  );
}

function SeverityLinks({shown, hidden}: {shown: IndirectPackage['advisories']; hidden: number}) {
  return (
    <HStack gap={1} wrap="wrap">
      {shown.map((advisory) => (
        <Link
          key={advisory.id}
          href={advisory.url}
          target="_blank"
          rel="noreferrer"
          label={`${ADVISORY_SEVERITY_LABEL[advisory.severity]} advisory ${advisory.id}`}
          tooltip={`${advisory.id}: ${advisory.summary}`}>
          <Badge label={ADVISORY_SEVERITY_LABEL[advisory.severity]} variant={SEVERITY_VARIANT[advisory.severity]} />
        </Link>
      ))}
      {hidden > 0 && <Badge label={`+${hidden} more`} variant="neutral" />}
    </HStack>
  );
}

/** Its advisories no Not affected record applies to. */
const counted = (item: IndirectPackage) => item.advisories.filter((advisory) => !isNotAffected(advisory));

/** [130] AC8: "Not affected…" on an advisory not yet marked, as on a direct package. */
function ActionsCell({appId, item}: {appId: string; item: IndirectPackage}) {
  const markable = markableAdvisories(item);
  return markable.length > 0 ? (
    <HStack hAlign="end">
      <NotAffectedButton appId={appId} dependency={{id: item.id, name: item.name, currentVersion: item.version, sourceHost: item.sourceHost, isIndirect: true}} advisories={markable} />
    </HStack>
  ) : null;
}

/** What fixes its worst advisory that counts. */
function FixCell({item}: {item: IndirectPackage}) {
  const [worst] = worstAdvisoriesFirst(counted(item));
  return (
    <Text size="sm" color="secondary">
      {worst ? fixWords(worst) : '—'}
    </Text>
  );
}
