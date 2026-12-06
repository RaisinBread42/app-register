'use client';

import {Badge} from '@astryxdesign/core/Badge';
import {useState} from 'react';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Code} from '@astryxdesign/core/Code';
import {Divider} from '@astryxdesign/core/Divider';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack} from '@astryxdesign/core/HStack';
import {Link} from '@astryxdesign/core/Link';
import {List, ListItem} from '@astryxdesign/core/List';
import {Selector} from '@astryxdesign/core/Selector';
import {Text} from '@astryxdesign/core/Text';
import {VStack} from '@astryxdesign/core/VStack';
import {CHANGES_WINDOW_DAYS, PROPOSAL_DECISION, PROPOSAL_KIND, ROUTES, SETTINGS_SECTION, UI_QUERY, UI_QUERY_ON, appRoute, settingsRoute, type ProposalDecision} from '@/lib/constants';
import type {Changes, Proposal} from '@/lib/ui/api-client';
import {FACT_GROUPS_SHOWN, factWords, groupFacts, groupHeadline, groupMeta, proposalMeta, proposalWords, resolvedMeta, resolvedWords, sourcesLine, type FactGroup} from '@/lib/ui/changes';
import {timeAgo} from '@/lib/ui/register-view';
import {decideProposalAction} from '../actions';
import type {PersonOption} from '../applications/AppForm';
import {AppIcon} from '../_components/AppIdentity';
import {CardLink, PanelCard} from '../_components/Cards';
import {EditDialog} from '../_components/EditDialog';
import {FormError} from '../_components/FormError';
import {PageFrame} from '../_components/PageFrame';
import {PageHeader} from '../_components/PageHeader';
import {useAction} from '../_components/use-action';

type Props = {changes: Changes; isAll: boolean; now: string; people: PersonOption[]; keys: {accept: Record<string, string>; ignore: Record<string, string>}};

const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/** [85] New this week ([118], Figma 30:3480 / 30:3508): the proposals that need an OK first, then what was recorded, then what a deploy closed. */
export function ChangesView({changes, isAll, now, people, keys}: Props) {
  const at = new Date(now);
  const ago = (iso: string) => timeAgo(iso, at);
  const labels = [...changes.proposals.map((row) => row.sourceLabel), ...changes.facts.map((row) => row.sourceLabel)];
  const description = changes.lastChangeAt
    ? `${sourcesLine(labels)} · last change ${ago(changes.lastChangeAt)}`
    : `Nothing recorded in the last ${CHANGES_WINDOW_DAYS} days`;
  const groups = groupFacts(changes.facts);
  const shown = isAll ? groups : groups.slice(0, FACT_GROUPS_SHOWN);
  return (
    <PageFrame crumbs={[{label: 'Changes'}, {label: 'New this week'}]}>
      <PageHeader title="New this week" description={description} actions={<CardLink label="Monitoring sources" href={settingsRoute(SETTINGS_SECTION.sources)} />} />

      <Card padding={0} style={{overflow: 'hidden'}}>
        <HStack gap={0} wrap="wrap">
          <VStack gap={2} padding={5} style={{flex: '1 1 14rem', background: 'var(--color-background-muted)'}}>
            <Heading level={2} style={{fontSize: 'var(--font-size-lg)'}}>
              <Text type="display-1" display="block" hasTabularNumbers>
                {changes.proposals.length}
              </Text>{' '}
              need your OK
            </Heading>
            <Text color="secondary">Judgements we will not make for you: a new service, a new app, a new environment.</Text>
            <Text type="supporting" color="secondary">
              {plural(changes.factCount, 'fact was', 'facts were')} recorded automatically and {plural(changes.resolved.length, 'notice was', 'notices were')} resolved by a deploy.
            </Text>
          </VStack>
          {/* [118] Figma: a hairline between the count and the proposals. */}
          <Divider orientation="vertical" />
          <VStack gap={0} style={{flex: '999 1 30rem', minWidth: 0}}>
            {changes.proposals.length === 0 ? (
              <VStack gap={2} padding={6}>
                <Heading level={3} style={{fontSize: 'var(--font-size-lg)'}}>
                  You’re up to date
                </Heading>
                <Text color="secondary">A new service, app or environment a source finds will wait here for you.</Text>
              </VStack>
            ) : (
              <List aria-label="Needs your OK" hasDividers density="spacious">
                {changes.proposals.map((proposal, index) => (
                  <ProposalRow key={proposal.id} proposal={proposal} people={people} isFirst={index === 0} meta={proposalMeta(proposal, ago(proposal.proposedAt))} keys={{accept: keys.accept[proposal.id], ignore: keys.ignore[proposal.id]}} />
                ))}
              </List>
            )}
          </VStack>
        </HStack>
      </Card>

      <PanelCard title="Recorded automatically" subtitle="Facts from builds and sources. Nothing to decide." isFlush>
        <SectionRule />
        {groups.length === 0 ? (
          <VStack paddingInline={5} paddingBlockEnd={5}>
            <Text color="secondary">Nothing recorded in the last {CHANGES_WINDOW_DAYS} days.</Text>
          </VStack>
        ) : (
          <List aria-label="Recorded automatically" hasDividers>
            {shown.map((group) => (
              <RecordedRow key={group.key} group={group} meta={groupMeta(group, ago(group.occurredAt))} />
            ))}
          </List>
        )}
        {!isAll && groups.length > FACT_GROUPS_SHOWN && (
          <VStack paddingInline={5} paddingBlock={4}>
            <Link href={`${ROUTES.changes}?${new URLSearchParams({[UI_QUERY.all]: UI_QUERY_ON})}`} size="sm" weight="bold">
              See all {changes.factCount} recorded changes
            </Link>
          </VStack>
        )}
      </PanelCard>

      <PanelCard title="Resolved by a deploy" subtitle="Closed for you when a build shipped the fix." isFlush>
        <SectionRule />
        {changes.resolved.length === 0 ? (
          <VStack paddingInline={5} paddingBlockEnd={5}>
            <Text color="secondary">No notice was closed by a deploy this week.</Text>
          </VStack>
        ) : (
          <List aria-label="Resolved by a deploy" hasDividers>
            {changes.resolved.map((change) => {
              const words = resolvedWords(change);
              return (
                <ListItem
                  key={change.id}
                  align="start"
                  startContent={<Badge label="Resolved" variant="success" />}
                  label={
                    <VStack gap={1}>
                      <Text weight="semibold">
                        {words.title} <Link href={appRoute(change.app.id)}>{change.app.name}</Link> {words.now}
                      </Text>
                      <Text type="supporting" color="secondary">
                        {resolvedMeta(change, ago(change.occurredAt))}
                      </Text>
                    </VStack>
                  }
                />
              );
            })}
          </List>
        )}
      </PanelCard>
    </PageFrame>
  );
}

/** [118] Figma: a hairline under each card's title, inset to the card's padding. */
function SectionRule() {
  return (
    <VStack paddingInline={5} paddingBlockEnd={4}>
      <Divider />
    </VStack>
  );
}

function ProposalRow({proposal, people, isFirst, meta, keys}: {proposal: Proposal; people: PersonOption[]; isFirst: boolean; meta: string; keys: {accept: string; ignore: string}}) {
  const decide = useAction();
  const words = proposalWords(proposal);
  // [87] A new SaaS app needs an owner before it joins the register: Add asks who, with the Add application picker.
  const isNewApp = proposal.kind === PROPOSAL_KIND.saasApp;
  const [isChoosingOwner, setIsChoosingOwner] = useState(false);
  const [ownerId, setOwnerId] = useState('');
  const answer = (decision: ProposalDecision, owner?: string) =>
    decide.run(() => decideProposalAction(decision === PROPOSAL_DECISION.accept ? keys.accept : keys.ignore, proposal.id, decision, owner));
  const closeOwner = () => {
    setIsChoosingOwner(false);
    decide.clearError();
  };
  return (
    <ListItem
      align="start"
      startContent={<AppIcon appId={proposal.id} name={proposal.subjectName} version={null} />}
      label={
        <HStack gap={3} vAlign="start" hAlign="between" wrap="wrap">
          <VStack gap={1} style={{flex: '1 1 18rem', minWidth: 0}}>
            <Text weight="semibold">
              {proposal.app && proposal.kind === PROPOSAL_KIND.thirdPartyService ? (
                <>
                  {words.question} <Link href={appRoute(proposal.app.id)}>{proposal.app.name}</Link>?
                </>
              ) : (
                words.question
              )}
            </Text>
            <Text color="secondary">{words.why}</Text>
            <Text type="supporting" color="secondary">
              {meta}
            </Text>
            <FormError error={decide.error} />
          </VStack>
          <HStack gap={2}>
            <Button label="Ignore" variant="ghost" isDisabled={decide.isPending} onClick={() => answer(PROPOSAL_DECISION.ignore)} />
            <Button label={words.addLabel} variant={isFirst ? 'primary' : 'secondary'} isLoading={decide.isPending} onClick={() => (isNewApp ? setIsChoosingOwner(true) : answer(PROPOSAL_DECISION.accept))} />
          </HStack>
          {isNewApp && (
            <EditDialog
              title={`Add ${proposal.subjectName} to the register`}
              isOpen={isChoosingOwner}
              onClose={closeOwner}
              onSave={() => answer(PROPOSAL_DECISION.accept, ownerId)}
              isSaving={decide.isPending}
              error={decide.error}
              saveLabel={words.addLabel}
              isSaveDisabled={ownerId === ''}>
              <Selector label="Owner" options={people} value={ownerId || undefined} onChange={(value) => setOwnerId(value ?? '')} hasSearch placeholder="Choose a person" />
            </EditDialog>
          )}
        </HStack>
      }
    />
  );
}

function RecordedRow({group, meta}: {group: FactGroup; meta: string}) {
  return (
    <ListItem
      align="start"
      startContent={<AppIcon appId={group.app.id} name={group.app.name} version={null} />}
      label={
        <VStack gap={1}>
          <Text>
            <Text weight="semibold">{group.app.name}</Text> {groupHeadline(group)}{' '}
            {group.facts.map((fact, index) => {
              const {verb, code} = factWords(fact);
              return (
                <Text key={fact.id}>
                  {index > 0 && ', '}
                  {verb && `${verb} `}
                  <Code>{code}</Code>
                </Text>
              );
            })}
          </Text>
          <Text type="supporting" color="secondary">
            {meta}
          </Text>
        </VStack>
      }
    />
  );
}
