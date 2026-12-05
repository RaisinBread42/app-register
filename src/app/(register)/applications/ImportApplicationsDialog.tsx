'use client';

import {useState} from 'react';
import {FileInput} from '@astryxdesign/core/FileInput';
import {Link} from '@astryxdesign/core/Link';
import {RadioList, RadioListItem} from '@astryxdesign/core/RadioList';
import {Table, proportional} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {VStack} from '@astryxdesign/core/VStack';
import {APP_CSV_REQUIRED, BYTES_PER_MB, CSV_IMPORT_MAX_BYTES, CSV_IMPORT_MAX_ROWS, IMPORT_ROW_ACTION, ON_DUPLICATE, ROUTES, type ImportRowAction, type OnDuplicate} from '@/lib/constants';
import type {AppImportCounts, ImportPlan} from '@/lib/ui/api-client';
import {importLimitSentence} from '@/lib/ui/plan-limits';
import {dryRunAppImportAction, importAppsAction} from '../actions';
import {EditDialog} from '../_components/EditDialog';
import {FootNote} from '../_components/Cards';
import {useAction} from '../_components/use-action';

type Row = ImportPlan['rows'][number];

/** What each row will do, in words. */
const ACTION_LABEL: Record<ImportRowAction, string> = {
  [IMPORT_ROW_ACTION.create]: 'Add',
  [IMPORT_ROW_ACTION.update]: 'Update',
  [IMPORT_ROW_ACTION.skip]: 'Skip (already registered)',
  [IMPORT_ROW_ACTION.error]: 'Cannot import',
};
const CSV_FILE_TYPES = '.csv,text/csv';
const READ_FAILED = 'The file could not be read: choose it again.';

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** The dry run in one sentence: what will be added, updated and skipped, and what blocks the import. */
function planSentence(plan: ImportPlan): string {
  const {create, update, skip, error} = plan.counts;
  const parts = [`${create} to add`, `${update} to update`, `${skip} to skip`];
  const people = plan.newPeople.length > 0 ? ` ${plural(plan.newPeople.length, 'person is', 'people are')} added to People: ${plan.newPeople.join(', ')}.` : '';
  const blocked = error > 0 ? ` ${plural(error, 'row has', 'rows have')} a problem: fix the file and check it again.` : '';
  return `${parts.join(', ')}.${people}${blocked}`;
}

/**
 * [39] Import applications from a CSV file, in two steps: check the file (a dry run that writes nothing and
 * says what each row would do), then import exactly that. Duplicates (same name and supplier) are skipped or
 * updated, as chosen.
 */
export function ImportApplicationsDialog({isOpen, onClose, idempotencyKey, onImported}: {isOpen: boolean; onClose: () => void; idempotencyKey: string; onImported: (counts: AppImportCounts) => void}) {
  const [file, setFile] = useState<File | null>(null);
  // The text the dry run checked: the import sends exactly this, not the file read again.
  const [text, setText] = useState<string | null>(null);
  const [onDuplicate, setOnDuplicate] = useState<OnDuplicate>(ON_DUPLICATE.skip);
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const check = useAction();
  const commit = useAction();
  const toWrite = plan ? plan.counts.create + plan.counts.update : 0;
  // [83] A file whose new rows do not fit the free plan is never imported in part: it says how many fit.
  const overLimit = plan ? importLimitSentence(plan) : null;
  const canImport = plan !== null && plan.counts.error === 0 && toWrite > 0 && overLimit === null;

  function reset() {
    setPlan(null);
    setText(null);
    check.clearError();
    commit.clearError();
  }

  function close() {
    setFile(null);
    setOnDuplicate(ON_DUPLICATE.skip);
    reset();
    onClose();
  }

  function save() {
    if (!file) {
      return;
    }
    if (!plan || !canImport || text === null) {
      commit.clearError();
      check.run(
        async () => {
          const content = await file.text().catch(() => null);
          if (content === null) {
            return {ok: false as const, error: READ_FAILED};
          }
          setText(content);
          return dryRunAppImportAction(content, onDuplicate);
        },
        (result) => setPlan(result.plan ?? null),
      );
      return;
    }
    commit.run(
      async () => {
        const result = await importAppsAction(idempotencyKey, text, onDuplicate, plan.planHash);
        // A refused import (the register changed since the check) goes back to checking the file.
        if (!result.ok) {
          setPlan(null);
        }
        return result;
      },
      (result) => {
        if (result.counts) {
          onImported(result.counts);
        }
        close();
      },
    );
  }

  return (
    <EditDialog
      title="Import applications"
      subtitle="From a CSV file. Nothing is written until you have checked the file."
      isOpen={isOpen}
      onClose={close}
      onSave={save}
      isSaving={check.isPending || commit.isPending}
      error={check.error ?? commit.error}
      saveLabel={canImport ? `Import ${plural(toWrite, 'application', 'applications')}` : 'Check file'}>
      <FileInput
        label="CSV file"
        description={`UTF-8, at most ${CSV_IMPORT_MAX_BYTES / BYTES_PER_MB} MB and ${CSV_IMPORT_MAX_ROWS} rows. The first line names the columns; ${APP_CSV_REQUIRED.join(', ')} are required. Export CSV gives a file with every column.`}
        accept={CSV_FILE_TYPES}
        maxSize={CSV_IMPORT_MAX_BYTES}
        value={file}
        onChange={(picked) => {
          setFile(Array.isArray(picked) ? (picked[0] ?? null) : picked);
          reset();
        }}
        mode="dropzone"
        isRequired
      />
      <RadioList
        label="When an application is already registered (same name and supplier)"
        value={onDuplicate}
        onChange={(value) => {
          setOnDuplicate(value as OnDuplicate);
          reset();
        }}>
        <RadioListItem value={ON_DUPLICATE.skip} label="Skip it" description="The registered application stays as it is." />
        <RadioListItem value={ON_DUPLICATE.update} label="Update it" description="The values in the file replace the registered ones; a column the file leaves out stays as it is." />
      </RadioList>
      {plan && (
        <VStack gap={2}>
          <Text weight="bold">Check result</Text>
          <Text size="sm">{planSentence(plan)}</Text>
          {overLimit && (
            <Text size="sm">
              {`${overLimit} `}
              <Link href={ROUTES.pricing} weight="semibold">
                See the paid plan
              </Link>
            </Text>
          )}
          <Table
            aria-label="What each row of the file will do"
            data={plan.rows.map((row) => ({...row, id: String(row.line)}))}
            idKey="id"
            columns={[
              {key: 'line', header: 'Line', width: proportional(0.5, {minWidth: 48}), renderCell: (row: Row) => String(row.line)},
              {key: 'name', header: 'Application', width: proportional(1.4, {minWidth: 120}), renderCell: (row: Row) => row.name || '(no name)'},
              {key: 'action', header: 'Will', width: proportional(1.6, {minWidth: 140}), renderCell: (row: Row) => (row.errors.length > 0 ? `${ACTION_LABEL[row.action]}: ${row.errors.join(' ')}` : ACTION_LABEL[row.action])},
            ]}
          />
        </VStack>
      )}
      <FootNote>Owners are matched to People by email; someone not there yet is added with the name in the file. Contract terms other than the dates (auto-renew, time zone) are not in the file: set them on the application.</FootNote>
    </EditDialog>
  );
}
