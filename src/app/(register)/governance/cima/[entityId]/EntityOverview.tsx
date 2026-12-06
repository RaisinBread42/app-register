'use client';

import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Grid} from '@astryxdesign/core/Grid';
import {ProgressBar} from '@astryxdesign/core/ProgressBar';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack} from '@astryxdesign/core/HStack';
import {Link} from '@astryxdesign/core/Link';
import {List, ListItem} from '@astryxdesign/core/List';
import {StatusDot} from '@astryxdesign/core/StatusDot';
import {Text} from '@astryxdesign/core/Text';
import {VStack} from '@astryxdesign/core/VStack';
import {CIMA_TAB, ENTITY_ACTION, MEMBER_ROLE, cimaEntityRoute, cimaIncidentRoute, mayOnEntity} from '@/lib/constants';
import {readinessLevel} from '@/lib/cima/readiness';
import type {AssessmentRegister, CimaIncidentSummary, ControlReadiness, LegalEntity} from '@/lib/ui/api-client';
import {CONTROL_STATUS_LABEL, READINESS_BREAKDOWN, profileGaps, readinessFigure, readinessLine} from '@/lib/ui/cima';
import {
  ATTENTION_REASON_LABEL,
  READINESS_LEVEL_LABEL,
  READINESS_LEVEL_TONE,
  assessmentSignals,
  attentionItems,
  comingUp,
  cycleLine,
  nextAssessmentStep,
  type AssessmentStep,
  type AttentionItem,
} from '@/lib/ui/cima-assessments';
import {formatDate} from '@/lib/ui/register-view';
import {clockSentence, clockTag, formatInZone, incidentsNeedingAttention} from '@/lib/ui/cima-incidents';
import {KeyValueRows, PanelCard} from '../../../_components/Cards';
import {useCurrentUser} from '../../../_components/current-user';
import {CimaEmptyTab} from './CimaEmptyTab';

/**
 * [100] An overdue incident, or one to notify CIMA about now, comes first and overrides any positive summary: while one
 * is there, neither "The profile is filled in" nor a fully ready readiness is shown, and its step is the page's primary.
 * [101] Then what needs attention (an overdue assessment, overdue board actions, missing evidence), each with its one
 * step (the first is the primary when no incident is); with nothing needing attention, the annual assessment's next step
 * is. Then readiness with its colour; what is coming up and the latest approved assessment; and application health,
 * kept apart from regulatory readiness.
 * [93] Last, the profile details nobody has recorded yet, with where to add them for those who may, and what the
 * overview will show once the entity's records exist.
 */
export function EntityOverview({
  entity,
  readiness,
  hasActivePack,
  incidents,
  register,
  now,
}: {
  entity: LegalEntity;
  readiness: ControlReadiness;
  hasActivePack: boolean;
  incidents: CimaIncidentSummary[];
  register: AssessmentRegister;
  now: string;
}) {
  const attention = incidentsNeedingAttention(incidents);
  const items = attentionItems(entity.id, register, readiness, hasActivePack);
  const hasRecords = incidents.length > 0 || register.schedule !== null || register.assessments.length > 0 || register.decisions.length > 0;
  const isAdmin = useCurrentUser()?.role === MEMBER_ROLE.admin;
  const gaps = profileGaps(entity);
  const mayChange = !entity.archivedAt && mayOnEntity(ENTITY_ACTION.manage, entity.myRole, isAdmin);
  const mayRecord = !entity.archivedAt && mayOnEntity(ENTITY_ACTION.record, entity.myRole, isAdmin);
  const step = attention.length === 0 && items.length === 0 && mayRecord ? nextAssessmentStep(entity.id, register) : null;
  return (
    <VStack gap={6}>
      {attention.map((incident, index) => (
        <Banner
          key={incident.id}
          status="error"
          title={`${clockTag(incident).label}: regulator notification for ${incident.title}`}
          description={`${clockSentence(incident.clock, new Date(incident.deadline), new Date(now))} Limit: ${formatInZone(incident.deadline, entity.timeZone)} (${entity.timeZone}).`}
          endContent={
            <Button label="Open incident" aria-label={`Open incident: ${incident.title}`} variant={index === 0 ? 'primary' : 'secondary'} size="sm" href={cimaIncidentRoute(entity.id, incident.id)} />
          }
          collapsible={false}
        />
      ))}
      {items.length > 0 && <AttentionPanel items={items} hasPrimary={attention.length === 0} />}
      {step && <NextStepCard step={step} line={cycleLine(register)} />}
      {(attention.length === 0 || !readiness.isFullyReady) && <ReadinessCards entityId={entity.id} readiness={readiness} hasActivePack={hasActivePack} register={register} />}
      {hasRecords && <ComingUpCards entityId={entity.id} register={register} />}
      <AppHealthCard entityId={entity.id} />
      {(gaps.length > 0 || attention.length === 0) && (
        <Card padding={5}>
          <VStack gap={2}>
            <Heading level={2}>{gaps.length === 0 ? 'The profile is filled in' : `${gaps.length} profile ${gaps.length === 1 ? 'detail is' : 'details are'} missing`}</Heading>
            <Text color="secondary">{gaps.length === 0 ? 'Every detail of the profile has been recorded.' : `Not recorded yet: ${gaps.join(', ')}.`}</Text>
            {gaps.length > 0 && mayChange && <Link href={cimaEntityRoute(entity.id, CIMA_TAB.settings)}>Add them in Settings</Link>}
          </VStack>
        </Card>
      )}
      {!hasRecords && <CimaEmptyTab tab={CIMA_TAB.overview} />}
    </VStack>
  );
}

/** [101] With nothing needing attention, the annual assessment's next step (start or continue) is the page's one primary. */
function NextStepCard({step, line}: {step: AssessmentStep; line: string}) {
  return (
    <Card padding={5}>
      <HStack gap={3} vAlign="center" hAlign="between" wrap="wrap">
        <VStack gap={0.5} style={{flex: '1 1 16rem', minWidth: 0}}>
          <Heading level={2}>Annual assessment</Heading>
          <Text color="secondary">{line}</Text>
        </VStack>
        <Button label={step.label} variant="primary" href={step.href} />
      </HStack>
    </Card>
  );
}

/** [101] What needs attention (Figma "need attention"): each row its reason, what and why, and one step; the first is primary unless an urgent incident is. */
function AttentionPanel({items, hasPrimary}: {items: AttentionItem[]; hasPrimary: boolean}) {
  return (
    <PanelCard title={`${items.length} ${items.length === 1 ? 'needs' : 'need'} attention`} subtitle="Overdue first, then what is missing." isFlush>
      <List aria-label="Needs attention">
        {items.map((item, index) => {
          const {label, tone} = ATTENTION_REASON_LABEL[item.reason];
          return (
            <ListItem
              key={item.key}
              align="start"
              label={
                <HStack gap={3} vAlign="center" hAlign="between" wrap="wrap">
                  <VStack gap={0.5} style={{flex: '1 1 16rem', minWidth: 0}}>
                    <HStack gap={2} vAlign="center">
                      <StatusDot variant={tone} label={label} />
                      <Text weight="semibold">{`${label}: ${item.title}`}</Text>
                    </HStack>
                    <Text type="supporting" color="secondary">
                      {item.detail}
                    </Text>
                  </VStack>
                  <Button label={item.step} aria-label={`${item.step}: ${item.title}`} variant={index === 0 && hasPrimary ? 'primary' : 'secondary'} size="sm" href={item.href} />
                </HStack>
              }
            />
          );
        })}
      </List>
    </PanelCard>
  );
}

/** [101] The dates coming up, and the latest approved annual assessment (the latest approved report). */
function ComingUpCards({entityId, register}: {entityId: string; register: AssessmentRegister}) {
  const dates = comingUp(register);
  const latest = register.latestApproved;
  return (
    <Grid columns={{minWidth: 320, max: 2}} gap={4} align="start">
      <Card padding={5}>
        <VStack gap={2}>
          <Heading level={2}>Coming up</Heading>
          {dates.length === 0 && <Text color="secondary">No dates yet: set the annual assessment schedule.</Text>}
          {dates.map((item) => (
            <VStack key={item.key} gap={0.5}>
              <Text weight="semibold">{`${formatDate(item.date)} · ${item.title}`}</Text>
              <Text type="supporting" color="secondary">
                {item.detail}
              </Text>
            </VStack>
          ))}
          <Link href={cimaEntityRoute(entityId, CIMA_TAB.assessment)}>Open Assessment &amp; board</Link>
        </VStack>
      </Card>
      <Card padding={5}>
        <VStack gap={2}>
          <Heading level={2}>Latest approved assessment</Heading>
          {latest ? (
            <>
              <Text weight="semibold">{`Annual assessment due ${formatDate(latest.dueOn)}`}</Text>
              <Text type="supporting" color="secondary">{`Approved by ${latest.approvedByName}, ${formatDate(latest.approvedAt)}. Kept as it was signed off.`}</Text>
              <Link href={cimaEntityRoute(entityId, CIMA_TAB.assessment)}>View assessment</Link>
            </>
          ) : (
            <Text color="secondary">None approved yet.</Text>
          )}
        </VStack>
      </Card>
    </Grid>
  );
}

/** [101] Application health is the register's own score: shown apart, never counted in regulatory readiness. */
function AppHealthCard({entityId}: {entityId: string}) {
  return (
    <Card padding={5}>
      <VStack gap={2}>
        <Heading level={2}>Application health</Heading>
        <Text color="secondary">
          Each linked application keeps its own health score in the register, from its dependency, hosting and contract checks. It is not part of regulatory readiness, and readiness does not change it.
        </Text>
        <Link href={cimaEntityRoute(entityId, CIMA_TAB.assets)}>Linked applications</Link>
      </VStack>
    </Card>
  );
}

/**
 * [94] Regulatory readiness and the control gaps behind it (Figma 35:5330 / 35:5090): verified applicable controls over
 * applicable controls, with what is pending applicability apart. N/A with no active pack or no applicable control.
 */
function ReadinessCards({entityId, readiness, hasActivePack, register}: {entityId: string; readiness: ControlReadiness; hasActivePack: boolean; register: AssessmentRegister}) {
  const notVerified = readiness.applicable - readiness.verified;
  const level = readinessLevel(readiness, assessmentSignals(register));
  return (
    <VStack gap={2}>
      <Grid columns={{minWidth: 320, max: 2}} gap={4} align="start">
        <Card padding={5}>
          <VStack gap={3}>
            <Heading level={2}>Regulatory readiness</Heading>
            <Heading level={3}>{readinessFigure(readiness)}</Heading>
            {hasActivePack && (
              <HStack gap={2} vAlign="center">
                <StatusDot variant={READINESS_LEVEL_TONE[level]} label={READINESS_LEVEL_LABEL[level]} />
                <Text>{READINESS_LEVEL_LABEL[level]}</Text>
              </HStack>
            )}
            <Text color="secondary">{hasActivePack ? readinessLine(readiness) : 'No control pack is active yet: load, review and publish one in Controls.'}</Text>
            {readiness.percent !== null && <ProgressBar label="Readiness" isLabelHidden value={readiness.percent} variant={readiness.isFullyReady ? 'success' : 'accent'} />}
            <Text type="supporting" color="secondary">
              Verified applicable controls ÷ applicable controls. Approved not-applicable controls are left out; draft proposals are never counted.
            </Text>
            {notVerified > 0 && <Text weight="semibold">{`${notVerified} applicable ${notVerified === 1 ? 'control is' : 'controls are'} not verified`}</Text>}
            <Link href={cimaEntityRoute(entityId, CIMA_TAB.controls)}>Review controls</Link>
          </VStack>
        </Card>
        <Card padding={5}>
          <VStack gap={2}>
            <Heading level={2}>Control gaps</Heading>
            <KeyValueRows rows={READINESS_BREAKDOWN.map((status) => ({label: CONTROL_STATUS_LABEL[status], value: String(readiness.byStatus[status])}))} />
          </VStack>
        </Card>
      </Grid>
      <Text type="supporting" color="secondary">
        Readiness counts the records kept here. It does not claim that the entity meets CIMA&apos;s requirements.
      </Text>
    </VStack>
  );
}
