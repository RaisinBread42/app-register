'use client';

import {Banner} from '@astryxdesign/core/Banner';
import {Card} from '@astryxdesign/core/Card';
import {Heading} from '@astryxdesign/core/Heading';
import {Link} from '@astryxdesign/core/Link';
import {Text} from '@astryxdesign/core/Text';
import {VStack} from '@astryxdesign/core/VStack';
import {CIMA_TAB, ENTITY_ACTION, MEMBER_ROLE, cimaEntityRoute, cimaIncidentRoute, mayOnEntity} from '@/lib/constants';
import type {CimaIncidentSummary, LegalEntity} from '@/lib/ui/api-client';
import {profileGaps} from '@/lib/ui/cima';
import {CLOCK_TAG, clockSentence, formatInZone, incidentsNeedingAttention} from '@/lib/ui/cima-incidents';
import {useCurrentUser} from '../../../_components/current-user';
import {CimaEmptyTab} from './CimaEmptyTab';

/**
 * [93] Overview: the profile details nobody has recorded yet come first, with where to add them for those who may;
 * then what the overview will show once the entity's records exist.
 * [100] An overdue incident, or one to notify CIMA about now, comes first and overrides any positive summary: while one
 * is there, "The profile is filled in" is not said.
 */
export function EntityOverview({entity, incidents, now}: {entity: LegalEntity; incidents: CimaIncidentSummary[]; now: string}) {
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
          title={`${CLOCK_TAG[incident.clock].label}: regulator notification for ${incident.title}`}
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
      {incidents.length === 0 && <CimaEmptyTab tab={CIMA_TAB.overview} />}
    </VStack>
  );
}
