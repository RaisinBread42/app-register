'use client';

import {Banner} from '@astryxdesign/core/Banner';
import {Card} from '@astryxdesign/core/Card';
import {Grid} from '@astryxdesign/core/Grid';
import {ProgressBar} from '@astryxdesign/core/ProgressBar';
import {Heading} from '@astryxdesign/core/Heading';
import {Link} from '@astryxdesign/core/Link';
import {Text} from '@astryxdesign/core/Text';
import {VStack} from '@astryxdesign/core/VStack';
import {CIMA_TAB, ENTITY_ACTION, MEMBER_ROLE, cimaEntityRoute, cimaIncidentRoute, mayOnEntity} from '@/lib/constants';
import type {CimaIncidentSummary, ControlReadiness, LegalEntity} from '@/lib/ui/api-client';
import {CONTROL_STATUS_LABEL, READINESS_BREAKDOWN, profileGaps, readinessFigure, readinessLine} from '@/lib/ui/cima';
import {clockSentence, clockTag, formatInZone, incidentsNeedingAttention} from '@/lib/ui/cima-incidents';
import {KeyValueRows} from '../../../_components/Cards';
import {useCurrentUser} from '../../../_components/current-user';
import {CimaEmptyTab} from './CimaEmptyTab';

/**
 * [93] Overview: the profile details nobody has recorded yet come first, with where to add them for those who may;
 * then what the overview will show once the entity's records exist.
 * [100] An overdue incident, or one to notify CIMA about now, comes first and overrides any positive summary: while one
 * is there, neither "The profile is filled in" nor a fully ready readiness is shown.
 */
export function EntityOverview({
  entity,
  readiness,
  hasActivePack,
  incidents,
  now,
}: {
  entity: LegalEntity;
  readiness: ControlReadiness;
  hasActivePack: boolean;
  incidents: CimaIncidentSummary[];
  now: string;
}) {
  const attention = incidentsNeedingAttention(incidents);
  const isAdmin = useCurrentUser()?.role === MEMBER_ROLE.admin;
  const gaps = profileGaps(entity);
  const mayChange = !entity.archivedAt && mayOnEntity(ENTITY_ACTION.manage, entity.myRole, isAdmin);
  return (
    <VStack gap={6}>
      {attention.map((incident) => (
        <Banner
          key={incident.id}
          status="error"
          title={`${clockTag(incident).label}: regulator notification for ${incident.title}`}
          description={`${clockSentence(incident.clock, new Date(incident.deadline), new Date(now))} Limit: ${formatInZone(incident.deadline, entity.timeZone)} (${entity.timeZone}).`}
          endContent={<Link href={cimaIncidentRoute(entity.id, incident.id)}>Open incident</Link>}
          collapsible={false}
        />
      ))}
      {(gaps.length > 0 || attention.length === 0) && (
        <Card padding={5}>
          <VStack gap={2}>
            <Heading level={2}>{gaps.length === 0 ? 'The profile is filled in' : `${gaps.length} profile ${gaps.length === 1 ? 'detail is' : 'details are'} missing`}</Heading>
            <Text color="secondary">{gaps.length === 0 ? 'Every detail of the profile has been recorded.' : `Not recorded yet: ${gaps.join(', ')}.`}</Text>
            {gaps.length > 0 && mayChange && <Link href={cimaEntityRoute(entity.id, CIMA_TAB.settings)}>Add them in Settings</Link>}
          </VStack>
        </Card>
      )}
      {(attention.length === 0 || !readiness.isFullyReady) && <ReadinessCards entityId={entity.id} readiness={readiness} hasActivePack={hasActivePack} />}
      {incidents.length === 0 && <CimaEmptyTab tab={CIMA_TAB.overview} />}
    </VStack>
  );
}

/**
 * [94] Regulatory readiness and the control gaps behind it (Figma 35:5330 / 35:5090): verified applicable controls over
 * applicable controls, with what is pending applicability apart. N/A with no active pack or no applicable control.
 */
function ReadinessCards({entityId, readiness, hasActivePack}: {entityId: string; readiness: ControlReadiness; hasActivePack: boolean}) {
  const notVerified = readiness.applicable - readiness.verified;
  return (
    <VStack gap={2}>
      <Grid columns={{minWidth: 320, max: 2}} gap={4} align="start">
        <Card padding={5}>
          <VStack gap={3}>
            <Heading level={2}>Regulatory readiness</Heading>
            <Heading level={3}>{readinessFigure(readiness)}</Heading>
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
