'use client';

import {useState} from 'react';
import {CheckboxInput} from '@astryxdesign/core/CheckboxInput';
import {FileInput} from '@astryxdesign/core/FileInput';
import {Selector} from '@astryxdesign/core/Selector';
import {Table, proportional} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {VStack} from '@astryxdesign/core/VStack';
import {APP_CSV_REQUIRED, ASSET_CSV_COLUMNS, BYTES_PER_MB, CSV_IMPORT_MAX_BYTES, CSV_IMPORT_MAX_ROWS, IMPORT_ROW_ACTION, ON_DUPLICATE, type ImportRowAction} from '@/lib/constants';
import type {ImportPlan} from '@/lib/ui/api-client';
import {IGNORED_COLUMN, fileHeader, guessMapping, remapColumns} from '@/lib/ui/cima-assets';
import {dryRunAssetImportAction, importAssetsAction} from '../../../../actions';
import {FootNote} from '../../../../_components/Cards';
import {EditDialog} from '../../../../_components/EditDialog';
import {useAction} from '../../../../_components/use-action';

type Row = ImportPlan['rows'][number];

/** What the row will do, with its problems or the recorded facts it changes. */
function willText(row: Row): string {
  if (row.errors.length > 0) {
    return `${ACTION_LABEL[row.action]}: ${row.errors.join(' ')}`;
  }
  const changes = row.factChanges ?? [];
  return changes.length > 0 ? `${ACTION_LABEL[row.action]} (changes ${changes.join(', ')})` : ACTION_LABEL[row.action];
}

const ACTION_LABEL: Record<ImportRowAction, string> = {
  [IMPORT_ROW_ACTION.create]: 'Add to the register and link',
  [IMPORT_ROW_ACTION.update]: 'Update and link',
  [IMPORT_ROW_ACTION.skip]: 'Already registered: link',
  [IMPORT_ROW_ACTION.error]: 'Cannot import',
};
const CSV_FILE_TYPES = '.csv,text/csv';
const READ_FAILED = 'The file could not be read: choose it again.';
const COLUMN_OPTIONS = [{value: IGNORED_COLUMN, label: 'Leave out'}, ...ASSET_CSV_COLUMNS.map((column) => ({value: column, label: column}))];

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/**
 * [96] Import assets from a CSV file in three steps: map the file's columns, check it (a dry run that says what each row
 * would do, and why a row cannot be imported), then save only the rows the person ticks. A row with an error cannot be
 * ticked. Applications already in the register (same name and supplier) are linked, not added again.
 */
export function AssetImportDialog({entityId, isOpen, onClose, idempotencyKey}: {entityId: string; isOpen: boolean; onClose: () => void; idempotencyKey: string}) {
  const [file, setFile] = useState<File | null>(null);
  const [original, setOriginal] = useState<string | null>(null);
  const [mapping, setMapping] = useState<string[]>([]);
  // The text the dry run checked: the import sends exactly this.
  const [checked, setChecked] = useState<string | null>(null);
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [accepted, setAccepted] = useState<number[]>([]);
  const check = useAction();
  const commit = useAction();
  const header = original === null ? [] : fileHeader(original);

  function resetPlan() {
    setPlan(null);
    setChecked(null);
    setAccepted([]);
    check.clearError();
    commit.clearError();
  }

  function close() {
    setFile(null);
    setOriginal(null);
    setMapping([]);
    resetPlan();
    onClose();
  }

  async function pick(picked: File | null) {
    setFile(picked);
    resetPlan();
    const text = picked ? await picked.text().catch(() => null) : null;
    setOriginal(text);
    setMapping(text === null ? [] : guessMapping(fileHeader(text)));
  }

  function save() {
    if (original === null) {
      check.run(async () => ({ok: false as const, error: READ_FAILED}));
      return;
    }
    if (!plan || checked === null) {
      const text = remapColumns(original, mapping);
      check.run(
        async () => {
          setChecked(text);
          return dryRunAssetImportAction(entityId, text, ON_DUPLICATE.skip);
        },
        (result) => {
          setPlan(result.plan ?? null);
          setAccepted((result.plan?.rows ?? []).filter((row) => row.action !== IMPORT_ROW_ACTION.error).map((row) => row.line));
        },
      );
      return;
    }
    commit.run(
      async () => {
        const result = await importAssetsAction(idempotencyKey, entityId, checked, {onDuplicate: ON_DUPLICATE.skip, planHash: plan.planHash, acceptedLines: accepted});
        // A refused import (the register changed since the check) goes back to checking the file.
        if (!result.ok) {
          resetPlan();
        }
        return result;
      },
      close,
    );
  }

  const errors = plan?.counts.error ?? 0;
  return (
    <EditDialog
      title="Import assets"
      subtitle="From a CSV file. Nothing is saved until you have checked the file and chosen the rows."
      isOpen={isOpen}
      onClose={close}
      onSave={save}
      isSaving={check.isPending || commit.isPending}
      isSaveDisabled={file === null || (plan !== null && accepted.length === 0)}
      error={check.error ?? commit.error}
      saveLabel={plan ? `Import ${plural(accepted.length, 'row', 'rows')}` : 'Check file'}>
      <FileInput
        label="CSV file"
        description={`UTF-8, at most ${CSV_IMPORT_MAX_BYTES / BYTES_PER_MB} MB and ${CSV_IMPORT_MAX_ROWS} rows. ${APP_CSV_REQUIRED.join(', ')} are required.`}
        accept={CSV_FILE_TYPES}
        maxSize={CSV_IMPORT_MAX_BYTES}
        value={file}
        onChange={(picked) => void pick(Array.isArray(picked) ? (picked[0] ?? null) : picked)}
        mode="dropzone"
        isRequired
      />
      {header.length > 0 && !plan && (
        <VStack gap={2}>
          <Text weight="bold">Columns</Text>
          {header.map((name, index) => (
            <Selector
              key={`${index}-${name}`}
              label={name || `Column ${index + 1}`}
              options={COLUMN_OPTIONS}
              value={mapping[index] ?? IGNORED_COLUMN}
              onChange={(value) => setMapping(mapping.map((column, at) => (at === index ? (value ?? IGNORED_COLUMN) : column)))}
            />
          ))}
        </VStack>
      )}
      {plan && (
        <VStack gap={2}>
          <Text weight="bold">Check result</Text>
          <Text size="sm">{`${plural(plan.rows.length - errors, 'row can', 'rows can')} be imported${errors > 0 ? `; ${plural(errors, 'row has', 'rows have')} a problem and will not be saved` : ''}. Tick the rows to save.`}</Text>
          <Table
            aria-label="What each row of the file will do"
            data={plan.rows.map((row) => ({...row, id: String(row.line)}))}
            idKey="id"
            columns={[
              {
                key: 'accept',
                header: 'Save',
                width: proportional(0.5, {minWidth: 56}),
                renderCell: (row: Row) => (
                  <CheckboxInput
                    label={`Save line ${row.line}`}
                    isLabelHidden
                    value={accepted.includes(row.line)}
                    isDisabled={row.action === IMPORT_ROW_ACTION.error}
                    onChange={(isOn) => setAccepted(isOn ? [...accepted, row.line] : accepted.filter((line) => line !== row.line))}
                  />
                ),
              },
              {key: 'line', header: 'Line', width: proportional(0.4, {minWidth: 48}), renderCell: (row: Row) => String(row.line)},
              {key: 'name', header: 'Asset', width: proportional(1.2, {minWidth: 120}), renderCell: (row: Row) => row.name || '(no name)'},
              {key: 'action', header: 'Will', width: proportional(1.8, {minWidth: 160}), renderCell: (row: Row) => willText(row)},
            ]}
          />
        </VStack>
      )}
      <FootNote>Owners are matched to People by email. Cells are only ever stored as text: a cell that looks like a spreadsheet formula is never run.</FootNote>
    </EditDialog>
  );
}
