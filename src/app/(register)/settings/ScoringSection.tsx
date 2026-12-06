'use client';

import {useState} from 'react';
import {Button} from '@astryxdesign/core/Button';
import {Divider} from '@astryxdesign/core/Divider';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {HStack} from '@astryxdesign/core/HStack';
import {Link} from '@astryxdesign/core/Link';
import {Selector} from '@astryxdesign/core/Selector';
import {Table, proportional} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {VStack} from '@astryxdesign/core/VStack';
import {SCORING_VERSION, appRoute, type ScoringVersion} from '@/lib/constants';
import type {ScoringSettings} from '@/lib/ui/api-client';
import {NOT_MONITORED, NO_SCORE_TITLE, NOT_SET} from '@/lib/ui/copy';
import {scoreChange} from '@/lib/ui/register-view';
import {setScoringVersionAction} from '../actions';
import {FootNote, PanelCard} from '../_components/Cards';
import {FormError} from '../_components/FormError';
import {useAction} from '../_components/use-action';

const VERSION_OPTIONS = [
  {value: SCORING_VERSION.v1, label: 'v1 · fixed points per finding (current)'},
  {value: SCORING_VERSION.v2, label: 'v2 · weighted for each application (proposal)'},
];
type Row = ScoringSettings['comparison'][number];
const column = (share: number) => proportional(share, {minWidth: 96});
/** A v2 score, or why there is none: too little checked, or nothing to check at all (as every other page says). */
const v2Word = (row: Row) => (row.v2.score !== null ? String(row.v2.score) : row.v2.coverage.total > 0 ? NO_SCORE_TITLE : NOT_MONITORED);

/**
 * Settings › Health scoring ([32]): which scoring the workspace shows, and the impact preview (a dry run)
 * that scores every active application both ways, so the switch can be judged before it is saved.
 */
export function ScoringSection({settings, saveKey}: {settings: ScoringSettings; saveKey: string}) {
  const [version, setVersion] = useState<ScoringVersion>(settings.version);
  const [note, setNote] = useState('');
  const save = useAction();
  const changed = settings.comparison.filter((row) => row.v1.score !== row.v2.score).length;
  const insufficient = settings.comparison.filter((row) => row.v2.score === null && row.v2.coverage.total > 0).length;
  const needsApproval = version === SCORING_VERSION.v2 && settings.version !== SCORING_VERSION.v2;

  return (
    <VStack gap={4}>
      <PanelCard
        title="Scoring version"
        subtitle="v1 takes the same points off for each kind of finding. v2 weighs each finding for the application: its criticality, whether it runs in production, how close a deadline is, and how sure we are the finding applies.">
        <VStack gap={3}>
          {/* In a row the selector keeps its width on a wide screen and shrinks to fit a phone. */}
          <HStack>
            <Selector label="Scoring" options={VERSION_OPTIONS} value={version} onChange={(value) => setVersion((value as ScoringVersion | undefined) ?? settings.version)} width={360} />
          </HStack>
          {needsApproval && (
            <TextInput label="Who approved v2, and when" value={note} onChange={(value) => setNote(value ?? '')} placeholder="e.g. Approved by the IT director on 2 Dec 2026" isRequired />
          )}
          <FootNote>A stakeholder must approve v2 and its weights before it is turned on in UAT or PROD. Switching changes nothing stored: every score is worked out again from the same data.</FootNote>
        </VStack>
      </PanelCard>

      {/* The impact comes before the save: the one primary sits under the table it changes. */}
      <PanelCard title="Impact preview: v1 against v2" subtitle={`${changed} of ${settings.comparison.length} active applications would change score; ${insufficient} would show "${NO_SCORE_TITLE}" under v2.`} isFlush>
        <Table
          aria-label="Health score under v1 and v2"
          data={settings.comparison}
          idKey="appId"
          emptyState={<EmptyState title="No active applications" description="Add an application to compare its score under both versions." isCompact />}
          columns={[
            {key: 'name', header: 'Application', width: proportional(2, {minWidth: 160}), renderCell: (row: Row) => <Link href={appRoute(row.appId)}>{row.name}</Link>},
            {key: SCORING_VERSION.v1, header: 'v1 score', width: column(1), renderCell: (row: Row) => (row.v1.score === null ? NOT_SET : String(row.v1.score))},
            {key: SCORING_VERSION.v2, header: 'v2 score', width: column(1), renderCell: v2Word},
            {key: 'change', header: 'Change', width: column(1), renderCell: (row: Row) => scoreChange(row.v1.score, row.v2.score)},
            {
              key: 'coverage',
              header: 'Coverage',
              width: column(1.2),
              renderCell: (row: Row) => (
                <Text size="sm" color="secondary">{`${row.v2.coverage.checked} of ${row.v2.coverage.total} checked`}</Text>
              ),
            },
          ]}
        />
        <VStack gap={3} paddingInline={5} paddingBlockStart={3} paddingBlockEnd={5}>
          <Divider />
          <FormError error={save.error} />
          <HStack gap={3} vAlign="center" hAlign="between" wrap="wrap">
            <Text size="sm" weight="medium">
              Review the projected changes before saving a scoring version.
            </Text>
            <Button
              label="Save scoring version"
              variant="primary"
              isDisabled={version === settings.version || (needsApproval && note.trim() === '')}
              isLoading={save.isPending}
              onClick={() => save.run(() => setScoringVersionAction(saveKey, version, note))}
            />
          </HStack>
        </VStack>
      </PanelCard>
    </VStack>
  );
}
