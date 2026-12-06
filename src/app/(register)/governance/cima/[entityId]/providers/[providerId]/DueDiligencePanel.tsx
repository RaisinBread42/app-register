'use client';

import {useState} from 'react';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {DateInput} from '@astryxdesign/core/DateInput';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {HStack} from '@astryxdesign/core/HStack';
import {Selector} from '@astryxdesign/core/Selector';
import {Table} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {TextArea} from '@astryxdesign/core/TextArea';
import {VStack} from '@astryxdesign/core/VStack';
import {
  ARRANGEMENT_STATUS,
  DUE_DILIGENCE_AREAS,
  DUE_DILIGENCE_RESULTS_WITH_NOTE,
  DUE_DILIGENCE_STATUS,
  EXCEPTION_COVERED_GAPS,
  EXCEPTION_STATUS,
  type DueDiligenceArea,
  type DueDiligenceResult,
} from '@/lib/constants';
import type {Arrangement, DueDiligenceException} from '@/lib/ui/api-client';
import {DUE_DILIGENCE_LABEL, UNKNOWN} from '@/lib/ui/cima-providers';
import {DUE_DILIGENCE_AREA_LABEL, DUE_DILIGENCE_RESULT_LABEL, DUE_DILIGENCE_RESULT_OPTIONS, EXCEPTION_STATUS_LABEL} from '@/lib/ui/cima-risks';
import {NOT_SET} from '@/lib/ui/copy';
import {formatDate} from '@/lib/ui/register-view';
import {approveDueDiligenceExceptionAction, recordDueDiligenceCheckAction, requestDueDiligenceExceptionAction, reviewDueDiligenceAction} from '../../../../../actions';
import {KeyValueRows, PanelCard} from '../../../../../_components/Cards';
import {EditDialog} from '../../../../../_components/EditDialog';
import {FormError} from '../../../../../_components/FormError';
import {isoDate} from '../../../../../_components/iso-date';
import {useAction} from '../../../../../_components/use-action';

export type DueDiligenceKeys = {record: Record<string, string>; review: string; exception: string; approve: Record<string, string>};

type Props = {
  entityId: string;
  arrangement: Arrangement;
  /** A compliance owner, a contributor or a tenant admin, on an entity that is not archived. */
  mayRecord: boolean;
  /** A compliance owner, an independent reviewer or a tenant admin, signed in, on an entity that is not archived. */
  mayApprove: boolean;
  /** The signed-in person: nobody approves the exception they asked for. */
  userId: string | null;
  keys: DueDiligenceKeys;
};

type AreaRow = {id: DueDiligenceArea; result: DueDiligenceResult | null; notes: string | null; checkedOn: string | null};
type Recording = {area: DueDiligenceArea; result: DueDiligenceResult | null; notes: string | null; checkedOn: string | null};

/**
 * [99] Due diligence on one arrangement: what was found for each of the nine areas (an area not recorded is a gap), the
 * review that sets the next one from the entity's policy, and exceptions. An exception covers the gap until it expires,
 * once someone other than the person who asked approves it; the gap stays listed either way.
 */
export function DueDiligencePanel({entityId, arrangement, mayRecord, mayApprove, userId, keys}: Props) {
  const [recording, setRecording] = useState<Recording | null>(null);
  const [asking, setAsking] = useState<{reason: string; expiresOn: string | null} | null>(null);
  const record = useAction();
  const review = useAction();
  const ask = useAction();
  const approve = useAction();
  const isOpen = arrangement.status !== ARRANGEMENT_STATUS.terminated;
  const checks = new Map(arrangement.dueDiligenceChecks.map((check) => [check.area, check]));
  const rows: AreaRow[] = DUE_DILIGENCE_AREAS.map((area) => ({id: area, result: checks.get(area)?.result ?? null, notes: checks.get(area)?.notes ?? null, checkedOn: checks.get(area)?.checkedOn ?? null}));
  const missing = rows.filter((row) => row.result === null).length;
  const hasCoveredGap = arrangement.gaps.some((gap) => EXCEPTION_COVERED_GAPS.includes(gap));
  const hasLiveException = arrangement.dueDiligenceExceptions.some((exception) => exception.status !== EXCEPTION_STATUS.expired);
  const mayReview = mayApprove && isOpen && arrangement.dueDiligenceStatus !== DUE_DILIGENCE_STATUS.complete;
  const mayAsk = mayRecord && isOpen && hasCoveredGap && !hasLiveException;
  const needsNote = recording?.result ? DUE_DILIGENCE_RESULTS_WITH_NOTE.includes(recording.result) : false;
  const saveRecording = () => {
    if (!recording?.result) return;
    const {area, result, notes, checkedOn} = recording;
    record.run(() => recordDueDiligenceCheckAction(keys.record[area], entityId, arrangement.id, {area, result, notes, checkedOn}), () => setRecording(null));
  };

  return (
    <PanelCard
      title={`Due diligence: ${arrangement.service}`}
      subtitle="Each area as found. An area not recorded is a gap. The next review follows the entity's reassessment policy."
      action={
        (mayReview || mayAsk) && (
          <HStack gap={1}>
            {mayAsk && <Button label="Ask for an exception" variant="ghost" onClick={() => (ask.clearError(), setAsking({reason: '', expiresOn: null}))} />}
            {mayReview && (
              <Button
                label="Mark reviewed"
                variant="secondary"
                isDisabled={missing > 0 || review.isPending}
                onClick={() => review.run(() => reviewDueDiligenceAction(keys.review, entityId, arrangement.id))}
              />
            )}
          </HStack>
        )
      }>
      <KeyValueRows
        rows={[
          {label: 'Due diligence', value: arrangement.dueDiligenceStatus ? DUE_DILIGENCE_LABEL[arrangement.dueDiligenceStatus] : UNKNOWN},
          {label: 'Reviewed on', value: arrangement.dueDiligenceOn ? formatDate(arrangement.dueDiligenceOn) : NOT_SET},
          {label: 'Next review (policy)', value: arrangement.nextReviewOn ? formatDate(arrangement.nextReviewOn) : NOT_SET},
          {label: 'Areas not recorded', value: missing === 0 ? 'None' : <Badge label={String(missing)} variant="warning" />},
        ]}
      />
      {mayReview && missing > 0 && (
        <Text type="supporting" color="secondary">
          It can be marked reviewed once every area is recorded.
        </Text>
      )}
      <FormError error={review.error ?? approve.error} />
      <Table
        aria-label={`Due diligence areas for ${arrangement.service}`}
        data={rows}
        idKey="id"
        columns={[
          {key: 'area', header: 'Area', renderCell: (row: AreaRow) => <Text weight="semibold">{DUE_DILIGENCE_AREA_LABEL[row.id]}</Text>},
          {
            key: 'result',
            header: 'Found',
            renderCell: (row: AreaRow) => (row.result ? DUE_DILIGENCE_RESULT_LABEL[row.result] : <Badge label="Not recorded" variant="warning" />),
          },
          {key: 'checkedOn', header: 'Checked on', renderCell: (row: AreaRow) => (row.checkedOn ? formatDate(row.checkedOn) : NOT_SET)},
          {key: 'notes', header: 'Notes', renderCell: (row: AreaRow) => row.notes ?? NOT_SET},
          ...(mayRecord && isOpen
            ? [
                {
                  key: 'actions',
                  header: '',
                  renderCell: (row: AreaRow) => (
                    <HStack justify="end">
                      <Button
                        label={`Record ${DUE_DILIGENCE_AREA_LABEL[row.id].toLowerCase()}`}
                        variant="ghost"
                        size="sm"
                        onClick={() => (record.clearError(), setRecording({area: row.id, result: row.result, notes: row.notes, checkedOn: null}))}
                      />
                    </HStack>
                  ),
                },
              ]
            : []),
        ]}
      />
      <Table
        aria-label={`Exceptions for ${arrangement.service}`}
        data={arrangement.dueDiligenceExceptions}
        idKey="id"
        emptyState={<EmptyState title="No exceptions" description="An exception covers the gap for a while once someone else approves it. The gap stays listed." isCompact />}
        columns={[
          {key: 'reason', header: 'Exception', renderCell: (row: DueDiligenceException) => row.reason},
          {key: 'expiresOn', header: 'Expires', renderCell: (row: DueDiligenceException) => formatDate(row.expiresOn)},
          {
            key: 'status',
            header: 'Status',
            renderCell: (row: DueDiligenceException) => (
              <VStack gap={0.5}>
                <Text>{EXCEPTION_STATUS_LABEL[row.status]}</Text>
                <Text type="supporting" color="secondary">
                  {[`Asked by ${row.requestedByName}`, row.approvedByName && `approved by ${row.approvedByName}`].filter(Boolean).join(', ')}
                </Text>
              </VStack>
            ),
          },
          ...(mayApprove && isOpen
            ? [
                {
                  key: 'actions',
                  header: '',
                  renderCell: (row: DueDiligenceException) =>
                    row.status === EXCEPTION_STATUS.pending &&
                    row.requestedByUserId !== userId && (
                      <HStack justify="end">
                        <Button
                          label="Approve exception"
                          variant="ghost"
                          size="sm"
                          isDisabled={approve.isPending}
                          onClick={() => approve.run(() => approveDueDiligenceExceptionAction(keys.approve[row.id], entityId, arrangement.id, row.id))}
                        />
                      </HStack>
                    ),
                },
              ]
            : []),
        ]}
      />
      <EditDialog
        title={recording ? `Record ${DUE_DILIGENCE_AREA_LABEL[recording.area].toLowerCase()}` : ''}
        subtitle={arrangement.service}
        isOpen={recording !== null}
        onClose={() => setRecording(null)}
        onSave={saveRecording}
        isSaving={record.isPending}
        error={record.error}
        saveLabel="Record"
        isSaveDisabled={!recording?.result || (needsNote && !recording.notes?.trim())}>
        {recording && (
          <>
            <Selector label="Found" options={DUE_DILIGENCE_RESULT_OPTIONS} value={recording.result ?? undefined} onChange={(value) => setRecording({...recording, result: value as DueDiligenceResult})} placeholder="Choose" isRequired />
            <TextArea
              label="Notes"
              description="What was looked at. A concern or a not-applicable area needs a note saying why."
              value={recording.notes ?? ''}
              onChange={(value) => setRecording({...recording, notes: value || null})}
              isRequired={needsNote}
              isOptional={!needsNote}
            />
            <DateInput label="Checked on" description="Today when left empty." value={isoDate(recording.checkedOn ?? '')} onChange={(value) => setRecording({...recording, checkedOn: value ?? null})} hasClear isOptional />
          </>
        )}
      </EditDialog>
      <EditDialog
        title="Ask for an exception"
        subtitle={arrangement.service}
        isOpen={asking !== null}
        onClose={() => setAsking(null)}
        onSave={() => asking && ask.run(() => requestDueDiligenceExceptionAction(keys.exception, entityId, arrangement.id, asking), () => setAsking(null))}
        isSaving={ask.isPending}
        error={ask.error}
        saveLabel="Ask for approval"
        isSaveDisabled={!asking?.reason.trim() || !asking.expiresOn}>
        {asking && (
          <>
            <Text color="secondary" display="block">
              Someone other than you approves it. It covers the gap until it expires, at most a year from today; the gap stays listed, and opens again when it expires.
            </Text>
            <TextArea label="Why" value={asking.reason} onChange={(reason) => setAsking({...asking, reason})} isRequired />
            <DateInput label="Expires on" value={isoDate(asking.expiresOn ?? '')} onChange={(value) => setAsking({...asking, expiresOn: value ?? null})} isRequired />
          </>
        )}
      </EditDialog>
    </PanelCard>
  );
}
