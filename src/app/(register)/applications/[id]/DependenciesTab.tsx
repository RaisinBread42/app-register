'use client';

import {useState} from 'react';
import {useImperativeAlertDialog} from '@astryxdesign/core/AlertDialog';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Icon} from '@astryxdesign/core/Icon';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {FileInput} from '@astryxdesign/core/FileInput';
import {HStack} from '@astryxdesign/core/HStack';
import {Link} from '@astryxdesign/core/Link';
import {Table, proportional} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {Tooltip} from '@astryxdesign/core/Tooltip';
import {VStack} from '@astryxdesign/core/VStack';
import {DEPENDENCY_IMPORT_MAX_BYTES, PACKAGE_STATE} from '@/lib/constants';
import {codeLinkRepository} from '@/lib/code-link';
import type {AppDetail, Dependency, DependencyCheck, DependencyImport, Repository} from '@/lib/ui/api-client';
import {IMPORT_MAX_FILES, importBody} from '@/lib/ui/package-import';
import {isPackageAtRisk, latestNote, markableAdvisories, notAffectedNotes, packageFileWarnings, packageFixRows, packageState, packagesLine, riskiestPackagesFirst} from '@/lib/ui/app-detail';
import {ADVISORY_SEVERITY_LABEL, SEVERITY_VARIANT, orDash} from '@/lib/ui/copy';
import {fixInstructions} from '@/lib/ui/fix-instructions';
import {dependencyToForm, type DependencyFormValues} from '@/lib/ui/forms';
import type {InboxRow} from '@/lib/ui/notice-inbox';
import {flaggedReason} from '@/lib/ui/off-registry';
import {countingAdvisories, handRecordedAdvisories, statusNote, worstAdvisoriesFirst} from '@/lib/ui/register-view';
import {checkDependenciesAction, importDependenciesAction, removeDependencyAction, saveDependencyAction} from '../../actions';
import {CopyFixButton} from '../../_components/CopyFixButton';
import {FootNote} from '../../_components/Cards';
import {EditDialog} from '../../_components/EditDialog';
import {IndirectPackages} from './IndirectPackages';
import {FormError} from '../../_components/FormError';
import {CheckPill} from '../../_components/Health';
import {NotAffectedButton, WithdrawNotAffectedButton} from '../../_components/NotAffected';
import {useAction} from '../../_components/use-action';
import {CheckResult} from './CheckResult';
import {PencilIcon, TrashIcon} from '@/lib/ui/icons';

type Props = {
  app: AppDetail;
  /** The application's open notices, for each package's fix instructions (#119). */
  rows: InboxRow[];
  repository: Repository | null;
  now: Date;
  addKey: string;
  importKey: string;
  editKeys: Record<string, string>;
  isReadOnly: boolean;
};

/** Which dependency the dialog edits: `null` adds a new one; `undefined` means closed. */
type Editing = Dependency | null | undefined;

const column = (share: number) => proportional(share, {minWidth: 100});

/** How many advisory badges one row shows before "+N more". */
const ADVISORIES_SHOWN = 3;
/** [77] Rows shown before "Show all N packages"; every package at risk always shows. */
const PACKAGES_SHOWN = 5;

const IMPORT_LABEL = 'Import package file';
const PACKAGE_FILE_TYPES = '.json,.yaml,.yml,.lock,application/json,application/yaml';

/**
 * [77] The Dependencies tab, as the mockup shows it: how many packages, from where and how fresh, then the packages with
 * the riskiest first, each package at risk offering its fix instructions. Adding, editing, importing and checking stay.
 */
export function DependenciesTab({app, rows, repository, now, addKey, importKey, editKeys, isReadOnly}: Props) {
  const [editing, setEditing] = useState<Editing>(undefined);
  const [values, setValues] = useState<DependencyFormValues>(dependencyToForm());
  const [isImporting, setIsImporting] = useState(false);
  const [isShowingAll, setIsShowingAll] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [imported, setImported] = useState<DependencyImport | null>(null);
  const [checked, setChecked] = useState<DependencyCheck | null>(null);
  const save = useAction();
  const remove = useAction();
  const importFile = useAction();
  const refresh = useAction();
  const confirm = useImperativeAlertDialog();
  const warnings = packageFileWarnings(app.packageFile);
  const set = (key: keyof DependencyFormValues) => (value: string) => setValues((current) => ({...current, [key]: value}));
  const packages = riskiestPackagesFirst(app.dependencies);
  const shownCount = Math.max(PACKAGES_SHOWN, packages.filter((dependency) => isPackageAtRisk(dependency, rows)).length);
  const shown = isShowingAll ? packages : packages.slice(0, shownCount);

  function open(dependency: Dependency | null) {
    save.clearError();
    setValues(dependencyToForm(dependency ?? undefined));
    setEditing(dependency);
  }

  function submit() {
    const key = editing ? editKeys[editing.id] : addKey;
    save.run(() => saveDependencyAction(key, app.id, editing?.id ?? null, values), () => setEditing(undefined));
  }

  function openImport() {
    importFile.clearError();
    setFiles([]);
    setIsImporting(true);
  }

  function submitImport() {
    if (files.length === 0) {
      return;
    }
    importFile.run(
      async () => importDependenciesAction(importKey, app.id, importBody(await Promise.all(files.map(async (file) => ({name: file.name, text: await file.text()}))))),
      (result) => {
        setImported(result.summary ?? null);
        setIsImporting(false);
      },
    );
  }

  /** [131] A new check clears what earlier ones said, so the banner is only ever this check's answer or its error. */
  function checkNow() {
    setChecked(null);
    setImported(null);
    remove.clearError();
    refresh.run(() => checkDependenciesAction(app.id), (result) => setChecked(result.check ?? null));
  }

  function askToRemove(dependency: Dependency) {
    confirm.show({
      title: `Remove ${dependency.name}?`,
      description: 'It is taken off this app. You can add it again later.',
      actionLabel: 'Remove',
      onAction: () => {
        confirm.hide();
        remove.run(() => removeDependencyAction(app.id, dependency.id));
      },
    });
  }

  return (
    <VStack gap={0}>
      <HStack gap={3} hAlign="between" vAlign="center" wrap="wrap" paddingInline={5} paddingBlock={4}>
        <Text size="sm" color="secondary">
          {app.dependencies.length ? packagesLine(app.dependencies, repository, app.packageFile, now) : 'No packages recorded yet'}
        </Text>
        {!isReadOnly && (
          <HStack gap={2} wrap="wrap">
            {/* [143] A Code link a source may read is linked and read by Check now, packages or not. */}
            {(app.dependencies.length > 0 || repository !== null || codeLinkRepository(app.repositoryUrl) !== null) && (
              <Button
                label="Check now"
                size="sm"
                variant="ghost"
                isLoading={refresh.isPending}
                onClick={checkNow}
              />
            )}
            <Button label="Add dependency" size="sm" variant="ghost" onClick={() => open(null)} />
            <Button label={IMPORT_LABEL} size="sm" onClick={openImport} />
          </HStack>
        )}
      </HStack>
      {(imported || checked || remove.error || refresh.error || warnings.length > 0) && (
        <VStack gap={3} paddingInline={5} paddingBlockEnd={4}>
          {warnings.map((warning) => (
            <Banner key={warning.title} status="warning" title={warning.title} description={warning.description} collapsible={false} />
          ))}
          {checked && <CheckResult check={checked} codeUrl={app.repositoryUrl} importLabel={IMPORT_LABEL} onImport={openImport} onDismiss={() => setChecked(null)} />}
          {imported && (
            <Banner
              status="success"
              title="Import finished"
              description={`${imported.added} added, ${imported.updated} updated, ${imported.removed} removed, ${imported.unchanged} unchanged.`}
              collapsible={false}
              isDismissable
              onDismiss={() => setImported(null)}
            />
          )}
          <FormError error={refresh.error ?? remove.error} />
        </VStack>
      )}
      <Table
        data={shown}
        idKey="id"
        hasHover
        aria-label="Packages"
        emptyState={
          <EmptyState
            title="No dependencies recorded"
            description="Import this application's package-lock.json, pnpm-lock.yaml or package.json, or add packages by hand."
            isCompact
          />
        }
        columns={[
          {key: 'name', header: 'Package', width: proportional(4, {minWidth: 180}), renderCell: (d: Dependency) => <NameCell dependency={d} />},
          {key: 'currentVersion', header: 'In use', width: column(2)},
          {key: 'latestVersion', header: 'Latest', width: column(2), renderCell: (d: Dependency) => <LatestCell dependency={d} />},
          {key: 'status', header: 'Status', width: proportional(4, {minWidth: 160}), renderCell: (d: Dependency) => <StatusCell appId={app.id} dependency={d} isReadOnly={isReadOnly} />},
          {
            key: 'actions',
            header: '',
            width: column(3),
            renderCell: (d: Dependency) => (
              <RowActions app={app} dependency={d} rows={rows} isReadOnly={isReadOnly} onEdit={() => open(d)} onRemove={() => askToRemove(d)} />
            ),
          },
        ]}
      />
      {packages.length > shownCount && (
        <HStack paddingInline={5} paddingBlock={3}>
          <Link size="sm" weight="semibold" aria-expanded={isShowingAll} onClick={() => setIsShowingAll((current) => !current)}>
            {isShowingAll ? 'Show the riskiest only' : `Show all ${packages.length} packages`}
          </Link>
        </HStack>
      )}
      <VStack paddingInline={5} paddingBlock={4}>
        <FootNote>Latest versions come from the npm registry and advisories from OSV.dev, checked daily and after every change.</FootNote>
      </VStack>
      <IndirectPackages appId={app.id} summary={app.indirectPackages} now={now} isReadOnly={isReadOnly} />
      <EditDialog
        title={editing ? `Edit ${editing.name}` : 'Add dependency'}
        isOpen={editing !== undefined}
        onClose={() => setEditing(undefined)}
        onSave={submit}
        isSaving={save.isPending}
        error={save.error}>
        <TextInput label="Package" value={values.name} onChange={set('name')} placeholder="e.g. next" isRequired />
        <HStack gap={3}>
          <TextInput label="Current version" value={values.currentVersion} onChange={set('currentVersion')} isRequired />
          <TextInput
            label="Latest version"
            description="Filled in from the npm registry when the package is found there."
            value={values.latestVersion}
            onChange={set('latestVersion')}
            isOptional
          />
        </HStack>
        <TextInput
          label="Known advisories"
          description="Advisory ids separated by commas, e.g. CVE-2026-1234. Advisories OSV knows are added for you."
          value={values.vulnerabilities}
          onChange={set('vulnerabilities')}
          isOptional
        />
        <TextInput label="Recommended action" value={values.recommendedAction} onChange={set('recommendedAction')} isOptional />
      </EditDialog>
      <EditDialog
        title="Import a package file"
        isOpen={isImporting}
        onClose={() => setIsImporting(false)}
        onSave={submitImport}
        isSaving={importFile.isPending}
        error={importFile.error}
        saveLabel="Import">
        <FileInput
          label="Package file"
          description="package-lock.json or pnpm-lock.yaml gives exact installed versions and the indirect packages; a yarn.lock goes with its package.json (choose both); package.json alone works too, for direct dependencies only."
          accept={PACKAGE_FILE_TYPES}
          maxSize={DEPENDENCY_IMPORT_MAX_BYTES}
          value={files}
          onChange={(picked) => setFiles(Array.isArray(picked) ? picked : picked ? [picked] : [])}
          isMultiple
          maxFiles={IMPORT_MAX_FILES}
          mode="dropzone"
          isRequired
        />
        <FootNote>
          Packages no longer in the file are removed only if an earlier import added them. Dependencies you added by hand stay.
        </FootNote>
      </EditDialog>
      {confirm.element}
    </VStack>
  );
}

function NameCell({dependency}: {dependency: Dependency}) {
  return (
    <VStack gap={0.5}>
      <HStack gap={2} vAlign="center">
        <Text weight="bold" size="sm">
          {dependency.name}
        </Text>
        {dependency.isDev && <Badge label="dev" variant="neutral" />}
      </HStack>
      {dependency.recommendedAction && (
        <Text type="supporting" color="secondary">
          {dependency.recommendedAction}
        </Text>
      )}
    </VStack>
  );
}

/** [129] The registry's latest; when the version in use is newer, a note says so, so it never reads as an upgrade target. */
function LatestCell({dependency}: {dependency: Dependency}) {
  const note = latestNote(dependency);
  if (!note) {
    return orDash(dependency.latestVersion);
  }
  return (
    <VStack gap={0.5}>
      <Text size="sm">{orDash(dependency.latestVersion)}</Text>
      <Text type="supporting" color="secondary">
        {note}
      </Text>
    </VStack>
  );
}

/**
 * [129] The package's status, then each Not affected record on its advisories: one in force is a neutral "Not affected"
 * (never a severity colour) with its reason, who and when, and can be withdrawn; one for another version has lapsed.
 */
function StatusCell({appId, dependency, isReadOnly}: {appId: string; dependency: Dependency; isReadOnly: boolean}) {
  const notes = notAffectedNotes(dependency);
  return (
    <VStack gap={1}>
      <PackageStatus dependency={dependency} />
      {notes.map(({advisory, record, text}) => (
        <HStack key={record.id} gap={1} vAlign="center" wrap="wrap">
          {record.isApplying && <Badge label="Not affected" variant="neutral" />}
          <Text type="supporting" color="secondary" maxLines={2}>
            {text}
          </Text>
          {record.isApplying && !isReadOnly && <WithdrawNotAffectedButton appId={appId} dependency={dependency} advisory={advisory} />}
        </HStack>
      ))}
    </VStack>
  );
}

/**
 * The package's status: the severity of each advisory that counts (worst first, linked to OSV and named by its id), a
 * count of the rest and ids recorded by hand, then [157] why it is flagged (installed from outside the npm registry, or
 * no fixed version listed); otherwise "Update available", "Up to date", or the status pill and why.
 */
function PackageStatus({dependency}: {dependency: Dependency}) {
  const state = packageState(dependency);
  if (state === PACKAGE_STATE.updateAvailable) {
    return <Badge label="Update available" variant="blue" />;
  }
  if (state === PACKAGE_STATE.upToDate) {
    return (
      <Text size="sm" color="secondary">
        Up to date
      </Text>
    );
  }
  if (state === PACKAGE_STATE.check) {
    const note = statusNote(dependency);
    return (
      <HStack gap={1} vAlign="center" wrap="wrap">
        <CheckPill status={dependency.status} />
        {note && <Badge label={note} variant="neutral" />}
      </HStack>
    );
  }
  const counting = countingAdvisories(dependency);
  const shown = worstAdvisoriesFirst(counting).slice(0, ADVISORIES_SHOWN);
  const hidden = counting.length - shown.length;
  const reason = flaggedReason(dependency);
  return (
    <HStack gap={1} vAlign="center" wrap="wrap">
      {shown.map((advisory) => (
        <Link
          key={advisory.id}
          href={advisory.url}
          target="_blank"
          rel="noreferrer"
          label={`${ADVISORY_SEVERITY_LABEL[advisory.severity]} advisory ${advisory.id}`}
          tooltip={`${advisory.id}: ${advisory.summary}`}>
          <Badge label={ADVISORY_SEVERITY_LABEL[advisory.severity]} variant={SEVERITY_VARIANT[advisory.severity]} />
        </Link>
      ))}
      {hidden > 0 && <Badge label={`+${hidden} more`} variant="neutral" />}
      {handRecordedAdvisories(dependency).map((id) => (
        <Tooltip key={id} content="Recorded by hand">
          <Badge label={id} variant="yellow" />
        </Tooltip>
      ))}
      {reason && (
        <Text type="supporting" color="secondary">
          {reason}
        </Text>
      )}
    </HStack>
  );
}

/**
 * A package at risk copies its own fix instructions (#119); [129] one with an advisory monitoring found offers "Not
 * affected…"; editing and removing stay quiet beside them.
 */
function RowActions({app, dependency, rows, isReadOnly, onEdit, onRemove}: {app: AppDetail; dependency: Dependency; rows: InboxRow[]; isReadOnly: boolean; onEdit: () => void; onRemove: () => void}) {
  const fixRows = packageFixRows(rows, dependency.name);
  const markable = markableAdvisories(dependency);
  return (
    <HStack gap={1} hAlign="end" vAlign="center">
      {fixRows.length > 0 && (
        <CopyFixButton
          label={`Copy fix instructions for ${dependency.name}`}
          variant="ghost"
          size="sm"
          isIconOnly
          markdown={() => fixInstructions({app, rows: fixRows, dependencies: app.dependencies})}
        />
      )}
      {!isReadOnly && markable.length > 0 && <NotAffectedButton appId={app.id} dependency={dependency} advisories={markable} />}
      {!isReadOnly && <Button label={`Edit ${dependency.name}`} tooltip="Edit" icon={<Icon icon={PencilIcon} />} isIconOnly variant="ghost" size="sm" onClick={onEdit} />}
      {!isReadOnly && <Button label={`Remove ${dependency.name}`} tooltip="Remove" icon={<Icon icon={TrashIcon} />} isIconOnly variant="ghost" size="sm" onClick={onRemove} />}
    </HStack>
  );
}
