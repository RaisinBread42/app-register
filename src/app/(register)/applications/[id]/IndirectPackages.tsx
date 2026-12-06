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
import {fixWords, indirectLine, viaWords} from '@/lib/ui/indirect-packages';
import {worstAdvisoriesFirst} from '@/lib/ui/register-view';
import {listIndirectPackagesAction} from '../../actions';
import {FootNote} from '../../_components/Cards';
import {useAction} from '../../_components/use-action';

/** How many advisory badges one row shows before "+N more". */
const ADVISORIES_SHOWN = 3;

const column = (share: number) => proportional(share, {minWidth: 100});

/**
 * [130] The Dependencies tab's Indirect section: how many indirect packages the lockfile gave (or that a lockfile is
 * needed), then those with an advisory, at risk first, each with its version, advisories and the direct packages that
 * bring it in; the rest behind "Show all N indirect packages", read only when asked for.
 */
export function IndirectPackages({appId, summary, now}: {appId: string; summary: IndirectSummary; now: Date}) {
  const [all, setAll] = useState<IndirectPackage[] | null>(null);
  const load = useAction();
  const shown = all ?? summary.withAdvisories;

  function toggle() {
    if (all) {
      setAll(null);
      return;
    }
    load.run(() => listIndirectPackagesAction(appId), (result) => setAll(result.packages ?? []));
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
            {key: 'advisories', header: 'Advisories', width: proportional(4, {minWidth: 160}), renderCell: (item: IndirectPackage) => <AdvisoriesCell item={item} />},
            {key: 'fix', header: 'Fix', width: column(3), renderCell: (item: IndirectPackage) => <FixCell item={item} />},
          ]}
        />
      )}
      {summary.count > summary.withAdvisories.length && (
        <HStack paddingInline={5} paddingBlock={3}>
          <Link size="sm" weight="semibold" aria-expanded={all !== null} onClick={toggle}>
            {all ? 'Show the ones with advisories only' : `Show all ${summary.count} indirect packages`}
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
          Indirect packages are what the direct ones bring in. Critical and High advisories on them count as on a direct package; to fix one, update the direct package that brings it in, or mark the advisory Not affected.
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

/** Each advisory's severity, worst first, linked to OSV; "No advisories" once OSV has answered, else that it has not yet. */
function AdvisoriesCell({item}: {item: IndirectPackage}) {
  if (item.advisories.length === 0) {
    return (
      <Text size="sm" color="secondary">
        {item.checkedAt ? 'No advisories' : 'Not checked yet'}
      </Text>
    );
  }
  const shown = worstAdvisoriesFirst(item.advisories).slice(0, ADVISORIES_SHOWN);
  const hidden = item.advisories.length - shown.length;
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

/** What fixes its worst advisory. */
function FixCell({item}: {item: IndirectPackage}) {
  const [worst] = worstAdvisoriesFirst(item.advisories);
  return (
    <Text size="sm" color="secondary">
      {worst ? fixWords(worst) : '—'}
    </Text>
  );
}
