'use client';

import {useState} from 'react';
import {Button} from '@astryxdesign/core/Button';
import {CheckboxInput} from '@astryxdesign/core/CheckboxInput';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {HStack} from '@astryxdesign/core/HStack';
import {Link} from '@astryxdesign/core/Link';
import {Selector} from '@astryxdesign/core/Selector';
import {StatusDot} from '@astryxdesign/core/StatusDot';
import {Table, proportional} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {VStack} from '@astryxdesign/core/VStack';
import {appRoute} from '@/lib/constants';
import type {AssetFactsInput, AssetOrphan, EntityAsset, EntityAssetRegister} from '@/lib/ui/api-client';
import {ASSET_GAP_LABEL, DATA_CLASSIFICATION_LABEL, ORPHAN_REASON_LABEL, hoursText} from '@/lib/ui/cima-assets';
import {CRITICALITY_LABEL, KIND_LABEL, NOT_SET} from '@/lib/ui/copy';
import {formatDate} from '@/lib/ui/register-view';
import {addAssetEvidenceAction, linkEntityAssetAction, removeEntityAssetAction, updateEntityAssetAction} from '../../../../actions';
import {PanelCard} from '../../../../_components/Cards';
import {EditDialog} from '../../../../_components/EditDialog';
import {useAction} from '../../../../_components/use-action';
import {AssetFactsFields, EMPTY_FACTS, factsOf} from './AssetFactsFields';
import {AssetImportDialog} from './AssetImportDialog';

type Props = {
  entityId: string;
  register: EntityAssetRegister;
  /** The compliance owner, a contributor or an Admin, on an entity that is not archived. */
  mayRecord: boolean;
  /** Active applications of the register not linked yet. */
  linkable: {id: string; name: string}[];
  keys: {link: string; import: string; edit: Record<string, string>; remove: Record<string, string>; evidence: Record<string, string>};
};

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** Gaps in the error colour, each in words; none is said, never assumed (colour means state). */
function Gaps({asset}: {asset: EntityAsset}) {
  if (asset.gaps.length === 0) {
    return <Text size="sm">None</Text>;
  }
  return (
    <VStack gap={1}>
      {asset.gaps.map((gap) => (
        <HStack key={gap} gap={2} vAlign="center">
          <StatusDot variant="error" label={ASSET_GAP_LABEL[gap]} aria-hidden />
          <Text size="sm">{ASSET_GAP_LABEL[gap]}</Text>
        </HStack>
      ))}
    </VStack>
  );
}

/**
 * [96] Governance › CIMA › Assets: which of the register's applications this entity relies on, and what each still lacks.
 * The answer comes first (how many assets have gaps); the applications themselves are opened and edited in the register.
 * Importing a CSV is the one primary action; linking one application, changing its facts and removing it are secondary.
 */
export function EntityAssetsView({entityId, register, mayRecord, linkable, keys}: Props) {
  const [isImporting, setImporting] = useState(false);
  const [isLinking, setLinking] = useState(false);
  const [appId, setAppId] = useState<string | null>(null);
  const [facts, setFacts] = useState<AssetFactsInput>(EMPTY_FACTS);
  const [editing, setEditing] = useState<EntityAsset | null>(null);
  const [evidence, setEvidence] = useState({url: '', label: ''});
  const [removing, setRemoving] = useState<EntityAsset | null>(null);
  const [isGapsOnly, setGapsOnly] = useState(false);
  const link = useAction();
  const save = useAction();
  const remove = useAction();
  const withGaps = register.assets.filter((asset) => asset.gaps.length > 0);
  const shown = isGapsOnly ? withGaps : register.assets;

  const closeLink = () => {
    setLinking(false);
    setAppId(null);
    setFacts(EMPTY_FACTS);
    link.clearError();
  };
  const openEdit = (asset: EntityAsset) => {
    setEditing(asset);
    setFacts(factsOf(asset));
    setEvidence({url: '', label: ''});
  };
  const closeEdit = () => {
    setEditing(null);
    setFacts(EMPTY_FACTS);
    save.clearError();
  };

  function saveEdit() {
    if (!editing) return;
    const asset = editing;
    save.run(async () => {
      const changed = await updateEntityAssetAction(keys.edit[asset.id], entityId, asset.id, facts);
      if (!changed.ok || evidence.url.trim() === '') return changed;
      return addAssetEvidenceAction(keys.evidence[asset.id], entityId, asset.id, evidence);
    }, closeEdit);
  }

  const actions = mayRecord ? (
    <HStack gap={2}>
      <Button label="Link an application" variant="secondary" onClick={() => setLinking(true)} isDisabled={linkable.length === 0} />
      <Button label="Import from CSV" variant="primary" onClick={() => setImporting(true)} />
    </HStack>
  ) : undefined;

  return (
    <VStack gap={5}>
      <PanelCard
        title={register.assets.length === 0 ? 'Assets' : `${plural(withGaps.length, 'asset has', 'assets have')} gaps, of ${register.assets.length}`}
        subtitle="Applications, infrastructure, physical assets and interfaces from the register that this entity relies on. Open one to change its owner, criticality, environments or hosting."
        action={actions}
        isFlush>
        {register.assets.length === 0 ? (
          <EmptyState title="No assets yet" description="Link applications of the register, or import a CSV file of them with their business function, classification and recovery objectives." />
        ) : (
          <VStack gap={3}>
            <HStack paddingInline={5}>
              <CheckboxInput label="Only assets with gaps" value={isGapsOnly} onChange={setGapsOnly} />
            </HStack>
            <Table
              aria-label="Assets of this entity"
              data={shown}
              idKey="id"
              columns={[
                {
                  key: 'name',
                  header: 'Asset',
                  width: proportional(1.6, {minWidth: 160}),
                  renderCell: (asset: EntityAsset) => (
                    <VStack gap={0.5}>
                      <Link href={appRoute(asset.app.id)} weight="semibold">
                        {asset.app.name}
                      </Link>
                      <Text size="sm" color="secondary">
                        {[KIND_LABEL[asset.app.kind], asset.app.archivedAt ? `archived ${formatDate(asset.app.archivedAt)}` : null, asset.businessFunction].filter(Boolean).join(' · ')}
                      </Text>
                    </VStack>
                  ),
                },
                {key: 'criticality', header: 'Criticality', width: proportional(0.8, {minWidth: 90}), renderCell: (asset: EntityAsset) => (asset.app.criticality ? CRITICALITY_LABEL[asset.app.criticality] : NOT_SET)},
                {key: 'owner', header: 'Owner', width: proportional(1, {minWidth: 110}), renderCell: (asset: EntityAsset) => asset.app.ownerName},
                {key: 'data', header: 'Data', width: proportional(0.8, {minWidth: 90}), renderCell: (asset: EntityAsset) => (asset.dataClassification ? DATA_CLASSIFICATION_LABEL[asset.dataClassification] : NOT_SET)},
                {key: 'recovery', header: 'RTO / RPO', width: proportional(0.8, {minWidth: 90}), renderCell: (asset: EntityAsset) => `${hoursText(asset.rtoHours) ?? NOT_SET} / ${hoursText(asset.rpoHours) ?? NOT_SET}`},
                {key: 'reviewed', header: 'Last reviewed', width: proportional(0.8, {minWidth: 100}), renderCell: (asset: EntityAsset) => (asset.lastReviewedOn ? formatDate(asset.lastReviewedOn) : NOT_SET)},
                {key: 'gaps', header: 'Gaps', width: proportional(1.3, {minWidth: 150}), renderCell: (asset: EntityAsset) => <Gaps asset={asset} />},
                ...(mayRecord
                  ? [
                      {
                        key: 'actions',
                        header: '',
                        width: proportional(1, {minWidth: 150}),
                        renderCell: (asset: EntityAsset) => (
                          <HStack gap={1}>
                            <Button label="Edit" aria-label={`Edit ${asset.app.name}`} variant="ghost" size="sm" onClick={() => openEdit(asset)} />
                            <Button label="Remove" aria-label={`Remove ${asset.app.name}`} variant="ghost" size="sm" onClick={() => setRemoving(asset)} />
                          </HStack>
                        ),
                      },
                    ]
                  : []),
              ]}
            />
          </VStack>
        )}
      </PanelCard>

      <PanelCard title={register.orphans.length === 0 ? 'Orphans' : `${plural(register.orphans.length, 'orphan', 'orphans')}`} subtitle="Items without an owner, linked to no legal entity, or related to an archived item." isFlush>
        {register.orphans.length === 0 ? (
          <EmptyState title="No orphans found" description="Checked: no asset of this entity has an owner who has left or a relationship with an archived application, and every active application is linked to a legal entity." />
        ) : (
          <Table
            aria-label="Orphans"
            data={register.orphans.map((orphan) => ({...orphan, id: orphan.app.id}))}
            idKey="id"
            columns={[
              {
                key: 'name',
                header: 'Item',
                width: proportional(1.4, {minWidth: 160}),
                renderCell: (orphan: AssetOrphan) => (
                  <Link href={appRoute(orphan.app.id)} weight="semibold">
                    {orphan.app.name}
                  </Link>
                ),
              },
              {key: 'kind', header: 'Kind', width: proportional(0.8, {minWidth: 100}), renderCell: (orphan: AssetOrphan) => KIND_LABEL[orphan.app.kind]},
              {key: 'why', header: 'Why', width: proportional(1.6, {minWidth: 180}), renderCell: (orphan: AssetOrphan) => orphan.reasons.map((reason) => ORPHAN_REASON_LABEL[reason]).join('; ')},
            ]}
          />
        )}
      </PanelCard>

      <AssetImportDialog entityId={entityId} isOpen={isImporting} onClose={() => setImporting(false)} idempotencyKey={keys.import} />

      <EditDialog
        title="Link an application"
        subtitle="An application of the register this entity relies on. Its owner and criticality stay in the register."
        isOpen={isLinking}
        onClose={closeLink}
        onSave={() => appId && link.run(() => linkEntityAssetAction(keys.link, entityId, {appId, ...facts}), closeLink)}
        isSaving={link.isPending}
        isSaveDisabled={appId === null}
        error={link.error}
        saveLabel="Link">
        <Selector label="Application" options={linkable.map((app) => ({value: app.id, label: app.name}))} value={appId ?? undefined} onChange={(value) => setAppId(value ?? null)} placeholder="Choose an application" hasSearch isRequired />
        <AssetFactsFields values={facts} onChange={setFacts} />
      </EditDialog>

      <EditDialog title={editing ? `Edit ${editing.app.name}` : 'Edit'} subtitle="What this entity records about the asset." isOpen={editing !== null} onClose={closeEdit} onSave={saveEdit} isSaving={save.isPending} error={save.error}>
        <AssetFactsFields values={facts} onChange={setFacts} />
        {editing && editing.evidence.length > 0 && (
          <VStack gap={1}>
            <Text weight="bold">Evidence</Text>
            {editing.evidence.map((item) => (
              <Link key={item.id} href={item.url}>
                {item.label}
              </Link>
            ))}
          </VStack>
        )}
        <TextInput label="Add an evidence link" description="A link to a recovery test, a review record or similar." value={evidence.url} onChange={(url) => setEvidence({...evidence, url})} isOptional />
        <TextInput label="What it shows" value={evidence.label} onChange={(label) => setEvidence({...evidence, label})} isOptional />
      </EditDialog>

      <EditDialog
        title={removing ? `Remove ${removing.app.name}?` : 'Remove'}
        subtitle="It stops being this entity's asset. It stays in the register, and reports that named it keep it."
        isOpen={removing !== null}
        onClose={() => setRemoving(null)}
        onSave={() => removing && remove.run(() => removeEntityAssetAction(keys.remove[removing.id], entityId, removing.id), () => setRemoving(null))}
        isSaving={remove.isPending}
        error={remove.error}
        saveLabel="Remove">
        <Text size="sm">Its facts and evidence links are kept as history.</Text>
      </EditDialog>
    </VStack>
  );
}
