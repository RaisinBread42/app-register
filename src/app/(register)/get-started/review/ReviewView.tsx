'use client';

import {useState} from 'react';
import {useRouter} from 'next/navigation';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {CheckboxInput} from '@astryxdesign/core/CheckboxInput';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {HStack} from '@astryxdesign/core/HStack';
import {Selector} from '@astryxdesign/core/Selector';
import {Table, proportional} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {VStack} from '@astryxdesign/core/VStack';
import {APP_KIND, CANDIDATE_LEFT_OUT_REASON, DISCOVERY_SOURCE, PROPOSAL_DECISION, ROUTES, SYNC_SOURCE, type CandidateLeftOutReason, type DiscoverySource, type SyncSource} from '@/lib/constants';
import type {AddedWithoutRepository, Candidate, Discovery, DiscoverySourceView} from '@/lib/ui/api-client';
import {timeAgo} from '@/lib/ui/register-view';
import {addCandidatesAction, decideProposalAction, linkCandidateAction} from '../../actions';
import type {PersonOption} from '../../applications/AppForm';
import {AppIcon} from '../../_components/AppIdentity';
import {FormError} from '../../_components/FormError';
import {PageFrame} from '../../_components/PageFrame';
import {PageHeader} from '../../_components/PageHeader';
import {useAction} from '../../_components/use-action';

const column = (share: number, minWidth = 96) => proportional(share, {minWidth});
const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/** Why a row starts unticked, in words. */
function leftOutWords(reason: CandidateLeftOutReason, row: Candidate): string {
  if (reason === CANDIDATE_LEFT_OUT_REASON.archived) return `Archived on ${row.sourceLabel}`;
  if (reason === CANDIDATE_LEFT_OUT_REASON.fork) return 'A fork of another repository';
  if (reason === CANDIDATE_LEFT_OUT_REASON.onlyDatabases) return 'Only databases found';
  if (reason === CANDIDATE_LEFT_OUT_REASON.inRegister) return `Already in the register as ${row.registerApp?.name ?? 'an application'}`;
  if (reason === CANDIDATE_LEFT_OUT_REASON.appHasRepository) return `${row.registerApp?.name ?? 'Its application'} already has a repository linked`;
  return 'Looks like a test repository';
}

/** The packages or resources found: never "none" when they could not be read. An Azure group says its resources. */
function foundWords(row: Candidate): string {
  if (row.kind === APP_KIND.saas) return row.detail ?? 'SaaS app';
  if (row.source === SYNC_SOURCE.azure) return `${plural(row.resources.length, 'resource')}: ${row.resources.map((resource) => `${resource.name} (${resource.kind})`).join(', ')}`;
  if (row.readError) return `Could not read: ${row.readError}`;
  return row.packageCount === null ? 'No package.json at the root' : plural(row.packageCount, 'package');
}

/** Why we guessed this owner. */
const OWNER_WHY: Partial<Record<SyncSource, string>> = {[SYNC_SOURCE.github]: 'Latest commit', [SYNC_SOURCE.azureDevOps]: 'Latest push'};

/** "GitHub (harbour-digital) and Microsoft Entra ID". */
function sourcesLine(rows: Candidate[]): string {
  const named = [...new Set(rows.map((row) => (row.location ? `${row.sourceLabel} (${row.location})` : row.sourceLabel)))];
  return named.length <= 1 ? (named[0] ?? '') : `${named.slice(0, -1).join(', ')} and ${named.at(-1)}`;
}

/** The code hosts whose read can stop at the cap. */
const CODE_HOST_NAME: Partial<Record<DiscoverySource, string>> = {[DISCOVERY_SOURCE.github]: 'GitHub', [DISCOVERY_SOURCE.azureDevOps]: 'Azure DevOps'};

/** A read that stopped at the cap says so plainly, with how many it read: never a silently cut list. */
function CappedNotice({sources}: {sources: DiscoverySourceView[]}) {
  const capped = sources.flatMap((source) =>
    source.connections
      .filter((connection) => connection.isCapped)
      .map((connection) => {
        const read = connection.found ?? 0;
        return `${CODE_HOST_NAME[source.source] ?? ''} · ${connection.name ?? ''}: Read the first ${read} of ${connection.total ?? `more than ${read}`} repositories`;
      }),
  );
  if (capped.length === 0) {
    return null;
  }
  return (
    <Banner
      status="warning"
      title="Some repositories were not read"
      description={`${capped.join(' · ')}. The ones past that are not listed here: add them by hand or from a CSV file.`}
      collapsible={false}
    />
  );
}

/** An app this add created from a found repository that is not linked to it is never silent: it says which, to link from the app. */
function UnlinkedNotice({rows}: {rows: AddedWithoutRepository[]}) {
  if (rows.length === 0) {
    return null;
  }
  return (
    <Banner
      status="warning"
      title={`Added without ${rows.length === 1 ? 'its repository' : 'their repositories'}`}
      description={`${rows.map((row) => `${row.app} (${row.repository})`).join(' · ')}. Add each one's repository address as its Code link in Edit details: it is linked on the next read.`}
      collapsible={false}
    />
  );
}

type Props = {discovery: Discovery; people: PersonOption[]; isAdmin: boolean; addKey: string; now: string};

/** [84] The bulk review (mockup 2): what looks like an application starts ticked; Add adds the ticked ones in one go. */
export function ReviewView({discovery, people, isAdmin, addKey, now}: Props) {
  const router = useRouter();
  const rows = discovery.candidates;
  const add = useAction();
  const link = useAction();
  const [linking, setLinking] = useState<string | null>(null);
  const [ticked, setTicked] = useState<Set<string>>(() => new Set(rows.filter((row) => row.leftOutReason === null).map((row) => row.id)));
  const [owners, setOwners] = useState<Record<string, string>>({});
  const [missing, setMissing] = useState<string | null>(null);
  const [unlinked, setUnlinked] = useState<AddedWithoutRepository[]>([]);
  const toggle = (id: string, isOn: boolean) =>
    setTicked((previous) => {
      const next = new Set(previous);
      if (isOn) next.add(id);
      else next.delete(id);
      return next;
    });
  const left = rows.length - ticked.size;
  /** The owner picked in the table, else the guess the picker starts with. */
  const ownerOf = (row: Candidate) => owners[row.id] || row.guessedOwner?.id || '';
  const latest = rows.reduce<string | null>((at, row) => (at === null || row.foundAt > at ? row.foundAt : at), null);
  const submit = () => {
    const chosen = rows.filter((row) => ticked.has(row.id));
    // Every application needs an owner: a row with no guess waits for one picked in the table.
    const ownerless = chosen.filter((row) => !ownerOf(row)).map((row) => row.name);
    setMissing(ownerless.length > 0 ? `Choose an owner for ${ownerless.join(', ')}` : null);
    if (ownerless.length === 0) {
      add.run(
        // The owner each row shows is the owner sent: the app gets the owner the Admin saw.
        () => addCandidatesAction(addKey, chosen.map((row) => ({id: row.id, ownerId: ownerOf(row)}))),
        // An app added without its repository stays on this page, which says which; otherwise on to Applications.
        ({withoutRepository = []}) => {
          setUnlinked(withoutRepository);
          if (withoutRepository.length > 0) router.refresh();
          else router.push(ROUTES.applications);
        },
      );
    }
  };
  const back = <Button label="Back to sources" variant="ghost" size="sm" onClick={() => router.push(ROUTES.getStarted)} />;
  /** "Link to ‹App›": the row joins the application of its name already in the register, and leaves this list. */
  const linkTo = (row: Candidate, appId: string) => {
    setLinking(row.id);
    link.run(
      () => linkCandidateAction(row.id, appId),
      () => router.refresh(),
    );
  };
  /** "Ignore": a row that cannot be linked (its app holds another repository) leaves the review, never asked again. */
  const ignore = (row: Candidate) => {
    setLinking(row.id);
    link.run(
      () => decideProposalAction(crypto.randomUUID(), row.id, PROPOSAL_DECISION.ignore),
      () => router.refresh(),
    );
  };

  if (rows.length === 0) {
    return (
      <PageFrame crumbs={[{label: 'Get started', href: ROUTES.getStarted}, {label: 'Review what we found'}]}>
        <PageHeader title="Nothing waiting to add" description="Everything the sources found is in the register, or nothing was found yet." />
        <CappedNotice sources={discovery.sources} />
        <UnlinkedNotice rows={unlinked} />
        <Card>
          <EmptyState title="No applications to review" description="Connect a source and find your applications, or add one by hand from Applications." actions={back} />
        </Card>
      </PageFrame>
    );
  }

  return (
    <PageFrame crumbs={[{label: 'Get started', href: ROUTES.getStarted}, {label: 'Review what we found'}]}>
      <PageHeader title={`We found ${plural(rows.length, 'application')}`} description={`In ${sourcesLine(rows)}${latest ? ` · read ${timeAgo(latest, new Date(now))}` : ''}`} />
      <CappedNotice sources={discovery.sources} />
      <UnlinkedNotice rows={unlinked} />
      <Card elevation="med" padding={0} style={{overflow: 'hidden'}}>
        <VStack gap={0}>
          <HStack gap={4} paddingInline={5} paddingBlock={4} hAlign="between" vAlign="center" wrap="wrap">
            <VStack gap={0.5}>
              <Text weight="semibold">{`${ticked.size} ticked to add · ${left} left out`}</Text>
              <Text type="supporting" color="secondary">
                {isAdmin
                  ? 'We left out what looks like tests, archives and forks. Owners are a guess: you can change any of them after adding.'
                  : 'Only an Admin can add them: the sources and their links are an Admin’s to manage.'}
              </Text>
              <FormError error={missing ?? add.error ?? link.error} />
            </VStack>
            <Button label={`Add ${plural(ticked.size, 'application')}`} variant="primary" size="lg" isDisabled={!isAdmin || ticked.size === 0} isLoading={add.isPending} onClick={submit} />
          </HStack>
          <Table
            aria-label="Applications found"
            data={rows}
            idKey="id"
            hasHover
            columns={[
              {
                key: 'tick',
                header: '',
                width: proportional(0.3, {minWidth: 48}),
                renderCell: (row: Candidate) => <CheckboxInput label={`Add ${row.name}`} isLabelHidden value={ticked.has(row.id)} isDisabled={!isAdmin} onChange={(isOn) => toggle(row.id, isOn)} />,
              },
              {
                key: 'name',
                header: 'Application',
                width: column(1.7, 200),
                renderCell: (row: Candidate) => (
                  <HStack gap={2} vAlign="center">
                    <AppIcon appId={row.id} name={row.name} version={null} />
                    <VStack gap={0}>
                      <Text weight="semibold" size="sm" color={ticked.has(row.id) ? 'primary' : 'secondary'}>
                        {row.name}
                      </Text>
                      <Text type="supporting" color="secondary">
                        {row.leftOutReason ? leftOutWords(row.leftOutReason, row) : row.kind === APP_KIND.saas ? 'SaaS' : 'In-house'}
                      </Text>
                      {isAdmin && row.registerApp && row.leftOutReason === CANDIDATE_LEFT_OUT_REASON.inRegister && (
                        <Button
                          label={`Link to ${row.registerApp.name}`}
                          variant="secondary"
                          size="sm"
                          isLoading={link.isPending && linking === row.id}
                          isDisabled={link.isPending}
                          onClick={() => linkTo(row, row.registerApp!.id)}
                        />
                      )}
                      {isAdmin && row.leftOutReason === CANDIDATE_LEFT_OUT_REASON.appHasRepository && (
                        <Button label="Ignore" variant="secondary" size="sm" isLoading={link.isPending && linking === row.id} isDisabled={link.isPending} onClick={() => ignore(row)} />
                      )}
                    </VStack>
                  </HStack>
                ),
              },
              {
                key: 'where',
                header: 'Found in',
                width: column(1.2, 140),
                renderCell: (row: Candidate) => <Text size="sm">{row.location ? `${row.sourceLabel} · ${row.location}` : row.sourceLabel}</Text>,
              },
              {
                key: 'owner',
                header: 'Owner (our guess)',
                width: column(1.4, 180),
                // Every row can change its owner before Add: a guess starts the picker, labelled as a guess.
                renderCell: (row: Candidate) => (
                  <VStack gap={0.5}>
                    <Selector
                      label={`Owner of ${row.name}`}
                      isLabelHidden
                      size="sm"
                      options={people}
                      value={ownerOf(row) || undefined}
                      onChange={(value) => setOwners((previous) => ({...previous, [row.id]: value ?? ''}))}
                      hasSearch
                      isDisabled={!isAdmin}
                      placeholder="No owner yet"
                    />
                    {row.guessedOwner && ownerOf(row) === row.guessedOwner.id && (
                      <Text type="supporting" color="secondary">
                        {`Our guess · ${OWNER_WHY[row.source] ?? 'from the source'}`}
                      </Text>
                    )}
                  </VStack>
                ),
              },
              {key: 'found', header: 'Packages or resources', width: column(1.6, 170), renderCell: (row: Candidate) => <Text size="sm" color="secondary">{foundWords(row)}</Text>},
            ]}
          />
          <HStack paddingInline={5} paddingBlock={4} hAlign="between" vAlign="center" wrap="wrap" gap={3}>
            <Text type="supporting" color="secondary">
              {`Showing all ${rows.length} · nothing is added until you press Add`}
            </Text>
            {back}
          </HStack>
        </VStack>
      </Card>
    </PageFrame>
  );
}
