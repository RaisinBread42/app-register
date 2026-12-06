'use client';

import {useState} from 'react';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Link} from '@astryxdesign/core/Link';
import {Table} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {VStack} from '@astryxdesign/core/VStack';
import {CIMA_TAB, cimaIncidentRoute} from '@/lib/constants';
import type {CimaIncidentSummary, LegalEntity, PersonRef} from '@/lib/ui/api-client';
import {CIMA_TAB_EMPTY} from '@/lib/ui/cima';
import {CLOCK_TAG, MATERIALITY_LABEL, OUTER_LIMIT_COPY, SEVERITY_LABEL, clockSentence, formatInZone, incidentsNeedingAttention} from '@/lib/ui/cima-incidents';
import {NOT_SET} from '@/lib/ui/copy';
import {PanelCard} from '../../../../_components/Cards';
import {EditDialog} from '../../../../_components/EditDialog';
import {useAction} from '../../../../_components/use-action';
import {recordIncidentAction} from './actions';
import {IncidentFields, emptyIncidentForm, incidentFormToInput} from './IncidentFields';

type Props = {entity: LegalEntity; incidents: CimaIncidentSummary[]; mayRecord: boolean; people: PersonRef[]; now: string; recordKey: string};

/**
 * [100] Incidents: what is due to CIMA comes first (overdue, then to notify now), then every incident in one table with
 * where it stands on the 72-hour clock. Recording an incident is the one primary action.
 */
export function IncidentsView({entity, incidents, mayRecord, people, now, recordKey}: Props) {
  const [isRecording, setRecording] = useState(false);
  const [values, setValues] = useState(emptyIncidentForm);
  const save = useAction();
  const input = incidentFormToInput(values);
  const attention = incidentsNeedingAttention(incidents);
  const nowDate = new Date(now);
  const close = () => {
    setRecording(false);
    setValues(emptyIncidentForm());
    save.clearError();
  };

  return (
    <VStack gap={6}>
      {attention.map((incident) => (
        <Banner
          key={incident.id}
          status="error"
          title={`${CLOCK_TAG[incident.clock].label}: ${incident.title}`}
          description={`${clockSentence(incident.clock, new Date(incident.deadline), nowDate)} Limit: ${formatInZone(incident.deadline, entity.timeZone)} (${entity.timeZone}).`}
          endContent={<Link href={cimaIncidentRoute(entity.id, incident.id)}>Open incident</Link>}
          collapsible={false}
        />
      ))}
      <PanelCard title="Incidents" subtitle={OUTER_LIMIT_COPY} action={mayRecord && <Button label="Record an incident" variant="primary" onClick={() => setRecording(true)} />} isFlush>
        <Table
          aria-label="Incidents"
          data={incidents}
          idKey="id"
          emptyState={<EmptyState title={CIMA_TAB_EMPTY[CIMA_TAB.incidents].title} description={CIMA_TAB_EMPTY[CIMA_TAB.incidents].description} isCompact />}
          columns={[
            {key: 'title', header: 'Incident', renderCell: (row: CimaIncidentSummary) => <Link href={cimaIncidentRoute(entity.id, row.id)}>{row.title}</Link>},
            {key: 'discoveredAt', header: `Discovered (${entity.timeZone})`, renderCell: (row: CimaIncidentSummary) => formatInZone(row.discoveredAt, entity.timeZone)},
            {key: 'materiality', header: 'Materiality', renderCell: (row: CimaIncidentSummary) => MATERIALITY_LABEL[row.materiality]},
            {key: 'severity', header: 'Severity', renderCell: (row: CimaIncidentSummary) => SEVERITY_LABEL[row.severity]},
            {key: 'clock', header: 'Notification', renderCell: (row: CimaIncidentSummary) => <Badge label={CLOCK_TAG[row.clock].label} variant={CLOCK_TAG[row.clock].tone} />},
            {key: 'deadline', header: 'Outer limit', renderCell: (row: CimaIncidentSummary) => formatInZone(row.deadline, entity.timeZone)},
            {key: 'owner', header: 'Owner', renderCell: (row: CimaIncidentSummary) => row.owner?.name ?? NOT_SET},
            {key: 'closedAt', header: 'State', renderCell: (row: CimaIncidentSummary) => <Text color="secondary">{row.closedAt ? 'Closed' : 'Open'}</Text>},
          ]}
        />
      </PanelCard>
      <EditDialog
        title="Record an incident"
        subtitle={entity.legalName}
        isOpen={isRecording}
        onClose={close}
        onSave={() => input && save.run(() => recordIncidentAction(recordKey, entity.id, input), close)}
        isSaving={save.isPending}
        error={save.error}
        saveLabel="Record incident"
        isSaveDisabled={!input}>
        <IncidentFields values={values} onChange={setValues} people={people} timeZone={entity.timeZone} isNew />
      </EditDialog>
    </VStack>
  );
}
