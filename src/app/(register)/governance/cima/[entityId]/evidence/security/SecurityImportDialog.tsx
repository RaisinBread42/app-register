'use client';

import {useState} from 'react';
import {FileInput} from '@astryxdesign/core/FileInput';
import {Table, proportional} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {VStack} from '@astryxdesign/core/VStack';
import {BYTES_PER_MB, CSV_IMPORT_MAX_BYTES, CSV_IMPORT_MAX_ROWS} from '@/lib/constants';
import type {SecurityImportPlan} from '@/lib/ui/api-client';
import {SECURITY_CSV_DESCRIPTION, SECURITY_ROW_ACTION_LABEL} from '@/lib/ui/cima-security';
import {FootNote} from '../../../../../_components/Cards';
import {EditDialog} from '../../../../../_components/EditDialog';
import {useAction} from '../../../../../_components/use-action';
import {dryRunSecurityImportAction, importSecurityResultsAction} from './actions';

type Row = SecurityImportPlan['rows'][number];

const CSV_FILE_TYPES = '.csv,text/csv';
const READ_FAILED = 'The file could not be read: choose it again.';
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** What the row will do, with its problems. */
const willText = (row: Row) => (row.errors.length > 0 ? `${SECURITY_ROW_ACTION_LABEL[row.action]}: ${row.errors.join(' ')}` : SECURITY_ROW_ACTION_LABEL[row.action]);

/**
 * [103] AC2: import outside results from a CSV file in two steps: check it (a dry run that says what each row would do),
 * then import exactly what was checked. A file with any row in error is not imported: fix the file and check it again.
 */
export function SecurityImportDialog({entityId, isOpen, onClose, idempotencyKey}: {entityId: string; isOpen: boolean; onClose: () => void; idempotencyKey: string}) {
  const [file, setFile] = useState<File | null>(null);
  // The text the dry run checked: the import sends exactly this.
  const [text, setText] = useState<string | null>(null);
  const [plan, setPlan] = useState<SecurityImportPlan | null>(null);
  const check = useAction();
  const commit = useAction();

  function resetPlan() {
    setPlan(null);
    check.clearError();
    commit.clearError();
  }

  function close() {
    setFile(null);
    setText(null);
    resetPlan();
    onClose();
  }

  async function pick(picked: File | null) {
    setFile(picked);
    resetPlan();
    setText(picked ? await picked.text().catch(() => null) : null);
  }

  function save() {
    if (text === null) {
      check.run(async () => ({ok: false as const, error: READ_FAILED}));
      return;
    }
    if (!plan) {
      check.run(
        () => dryRunSecurityImportAction(entityId, text),
        (result) => setPlan(result.plan ?? null),
      );
      return;
    }
    commit.run(
      async () => {
        const result = await importSecurityResultsAction(idempotencyKey, entityId, text, plan.planHash);
        // A refused import (the file or the register changed since the check) goes back to checking the file.
        if (!result.ok) {
          setPlan(null);
        }
        return result;
      },
      close,
    );
  }

  const errors = plan?.counts.error ?? 0;
  const toImport = plan ? plan.rows.length - errors - plan.counts.duplicate : 0;
  return (
    <EditDialog
      title="Import outside results"
      subtitle="From a CSV file. Nothing is saved until you have checked the file."
      isOpen={isOpen}
      onClose={close}
      onSave={save}
      isSaving={check.isPending || commit.isPending}
      isSaveDisabled={file === null || (plan !== null && (errors > 0 || toImport === 0))}
      error={check.error ?? commit.error}
      saveLabel={plan ? `Import ${plural(toImport, 'result', 'results')}` : 'Check file'}>
      <FileInput
        label="CSV file"
        description={`UTF-8, at most ${CSV_IMPORT_MAX_BYTES / BYTES_PER_MB} MB and ${CSV_IMPORT_MAX_ROWS} rows. ${SECURITY_CSV_DESCRIPTION}`}
        accept={CSV_FILE_TYPES}
        maxSize={CSV_IMPORT_MAX_BYTES}
        value={file}
        onChange={(picked) => void pick(Array.isArray(picked) ? (picked[0] ?? null) : picked)}
        mode="dropzone"
        isRequired
      />
      {plan && (
        <VStack gap={2}>
          <Text weight="bold">Check result</Text>
          <Text size="sm">
            {errors > 0
              ? `${plural(errors, 'row has', 'rows have')} a problem: fix the file and check it again. Nothing is imported while a row has one.`
              : `${plural(toImport, 'result', 'results')} to import${plan.counts.duplicate > 0 ? `; ${plural(plan.counts.duplicate, 'row was', 'rows were')} already imported and will be skipped` : ''}.`}
          </Text>
          <Table
            aria-label="What each row of the file will do"
            data={plan.rows.map((row) => ({...row, id: String(row.line)}))}
            idKey="id"
            columns={[
              {key: 'line', header: 'Line', width: proportional(0.4, {minWidth: 48}), renderCell: (row: Row) => String(row.line)},
              {key: 'reference', header: 'Result', width: proportional(1.2, {minWidth: 120}), renderCell: (row: Row) => `${row.reference || '(no reference)'}: ${row.result || '(no result)'}`},
              {key: 'action', header: 'Will', width: proportional(1.8, {minWidth: 160}), renderCell: willText},
            ]}
          />
        </VStack>
      )}
      <FootNote>App Register runs no scan or test: it keeps what the file says each tool reported, with your name. Cells are only ever stored as text: a cell that looks like a spreadsheet formula is never run.</FootNote>
    </EditDialog>
  );
}
