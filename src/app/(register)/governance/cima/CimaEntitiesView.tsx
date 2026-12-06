'use client';

import {useState} from 'react';
import {Button} from '@astryxdesign/core/Button';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Link} from '@astryxdesign/core/Link';
import {Selector} from '@astryxdesign/core/Selector';
import {Table} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {VStack} from '@astryxdesign/core/VStack';
import {cimaEntityRoute} from '@/lib/constants';
import type {LegalEntity, PersonRef} from '@/lib/ui/api-client';
import {LICENCE_TYPE_LABEL, REGULATED_STATUS_LABEL, myStandingLabel, profileGapsText} from '@/lib/ui/cima';
import {NOT_SET} from '@/lib/ui/copy';
import {createLegalEntityAction} from '../../actions';
import {PanelCard} from '../../_components/Cards';
import {useHasDemoData} from '../../_components/DemoBanner';
import {EditDialog} from '../../_components/EditDialog';
import {PageHeader} from '../../_components/PageHeader';
import {useAction} from '../../_components/use-action';
import {EMPTY_PROFILE, EntityProfileFields, profileToInput} from './EntityProfileFields';

type Props = {entities: LegalEntity[]; isAdmin: boolean; people: PersonRef[]; members: PersonRef[]; addKey: string};

/** [107] Why "Add legal entity" is disabled while the workspace holds demo data. */
const DEMO_NO_ENTITY = 'Remove the demo data first (on the Overview): your own legal entities never mix with it.';

/**
 * Governance › CIMA ([93]): which legal entities we keep CIMA records for, and what is still missing from each one's
 * profile. An Admin adds them (the one primary action); everyone else sees the entities they hold a role on. [107] Not
 * while the workspace holds demo data: the button is disabled and says why.
 */
export function CimaEntitiesView({entities, isAdmin, people, members, addKey}: Props) {
  const [isAdding, setAdding] = useState(false);
  const [values, setValues] = useState(EMPTY_PROFILE);
  const add = useAction();
  const input = profileToInput(values);
  const close = () => {
    setAdding(false);
    setValues(EMPTY_PROFILE);
    add.clearError();
  };
  const active = entities.filter((entity) => !entity.archivedAt).length;
  const hasDemoData = useHasDemoData() === true;

  return (
    <>
      <PageHeader
        title="CIMA"
        description="The legal entities you keep CIMA records for, and who holds which role on each."
        actions={isAdmin && <Button label="Add legal entity" variant="primary" isDisabled={hasDemoData} tooltip={hasDemoData ? DEMO_NO_ENTITY : undefined} onClick={() => setAdding(true)} />}
      />
      <PanelCard title="Legal entities" subtitle={`${active} active${entities.length > active ? `, ${entities.length - active} archived` : ''}`} isFlush>
        <Table
          aria-label="Legal entities"
          data={entities}
          idKey="id"
          emptyState={
            isAdmin ? (
              <EmptyState title="No legal entities yet" description="Add each legal entity you keep CIMA records for: its licence, its reporting contacts and who holds which role on it." isCompact />
            ) : (
              <EmptyState title="No legal entities for you yet" description="An Admin gives you a role on a legal entity; it then shows here." isCompact />
            )
          }
          columns={[
            {
              key: 'legalName',
              header: 'Legal entity',
              renderCell: (entity: LegalEntity) => (
                <VStack gap={0.5}>
                  <Link href={cimaEntityRoute(entity.id)}>{entity.legalName}</Link>
                  {entity.archivedAt && (
                    <Text type="supporting" color="secondary">
                      Archived
                    </Text>
                  )}
                </VStack>
              ),
            },
            {key: 'licenceType', header: 'Licence', renderCell: (entity: LegalEntity) => LICENCE_TYPE_LABEL[entity.licenceType]},
            {key: 'regulatedStatus', header: 'Regulated status', renderCell: (entity: LegalEntity) => (entity.regulatedStatus ? REGULATED_STATUS_LABEL[entity.regulatedStatus] : NOT_SET)},
            {key: 'profile', header: 'Profile', renderCell: (entity: LegalEntity) => profileGapsText(entity)},
            {key: 'myRole', header: 'Your role', renderCell: (entity: LegalEntity) => myStandingLabel(entity, isAdmin)},
          ]}
        />
      </PanelCard>
      <EditDialog
        title="Add legal entity"
        subtitle="Only what you record is kept: an empty detail shows as missing until someone adds it."
        isOpen={isAdding}
        onClose={close}
        onSave={() => input && add.run(() => createLegalEntityAction(addKey, input), close)}
        isSaving={add.isPending}
        error={add.error}
        saveLabel="Add legal entity"
        isSaveDisabled={!input}>
        <EntityProfileFields values={values} onChange={setValues} people={people} />
        <Selector
          label="Compliance owner"
          description="The member who keeps this entity's records up to date. You can give more roles in its Settings."
          options={members.map((member) => ({value: member.id, label: member.name}))}
          value={values.complianceOwnerUserId ?? null}
          onChange={(value) => setValues({...values, complianceOwnerUserId: value})}
          placeholder="Nobody yet"
          hasClear
          hasSearch
          isOptional
        />
      </EditDialog>
    </>
  );
}
