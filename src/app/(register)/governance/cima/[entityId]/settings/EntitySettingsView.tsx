'use client';

import {useState} from 'react';
import {Button} from '@astryxdesign/core/Button';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {HStack} from '@astryxdesign/core/HStack';
import {Selector} from '@astryxdesign/core/Selector';
import {Table} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {VStack} from '@astryxdesign/core/VStack';
import {ENTITY_ROLE, type EntityRole} from '@/lib/constants';
import type {EntityRoleGrant, LegalEntity, PersonRef} from '@/lib/ui/api-client';
import {ENTITY_ROLE_DESCRIPTION, ENTITY_ROLE_LABEL, ENTITY_ROLE_OPTIONS, LICENCE_TYPE_LABEL, REGULATED_STATUS_LABEL, RISK_PROFILE_LABEL} from '@/lib/ui/cima';
import {NOT_SET} from '@/lib/ui/copy';
import {formatDate} from '@/lib/ui/register-view';
import {archiveLegalEntityAction, grantEntityRoleAction, removeEntityRoleAction, updateLegalEntityAction} from '../../../../actions';
import {KeyValueRows, PanelCard} from '../../../../_components/Cards';
import {EditDialog} from '../../../../_components/EditDialog';
import {FormError} from '../../../../_components/FormError';
import {useAction} from '../../../../_components/use-action';
import {EntityProfileFields, profileForm, profileToInput} from '../../EntityProfileFields';

type Props = {
  entity: LegalEntity;
  roles: EntityRoleGrant[];
  isAdmin: boolean;
  /** The compliance owner, or an Admin as tenant admin. */
  mayChange: boolean;
  people: PersonRef[];
  members: PersonRef[];
  keys: {profile: string; archive: string; grant: string; remove: Record<string, string>};
};

const names = (people: PersonRef[]) => (people.length ? people.map((person) => person.name).join(', ') : NOT_SET);

/**
 * [93] Settings of a legal entity: the profile, who holds which role and archiving. Changing the profile is the one
 * primary action; giving and removing roles and archiving are an Admin's, as tenant admin. Each change is recorded in the audit trail.
 */
export function EntitySettingsView({entity, roles, isAdmin, mayChange, people, members, keys}: Props) {
  const isOpen = !entity.archivedAt;
  const [isEditing, setEditing] = useState(false);
  const [values, setValues] = useState(() => profileForm(entity));
  const [isGranting, setGranting] = useState(false);
  const [grant, setGrant] = useState<{userId: string | null; role: EntityRole}>({userId: null, role: ENTITY_ROLE.contributor});
  const [removing, setRemoving] = useState<EntityRoleGrant | null>(null);
  const [isArchiving, setArchiving] = useState(false);
  const save = useAction();
  const give = useAction();
  const remove = useAction();
  const archive = useAction();
  const input = profileToInput(values);
  const holders = new Set(roles.map((role) => role.user.id));
  const closeEdit = () => {
    setEditing(false);
    setValues(profileForm(entity));
    save.clearError();
  };
  const closeGrant = () => {
    setGranting(false);
    setGrant({userId: null, role: ENTITY_ROLE.contributor});
    give.clearError();
  };

  return (
    <VStack gap={6}>
      <PanelCard
        title="Profile"
        subtitle="Each change is recorded in the audit trail."
        action={mayChange && isOpen && <Button label="Change profile" variant="primary" onClick={() => setEditing(true)} />}>
        <KeyValueRows
          rows={[
            {label: 'Legal name', value: entity.legalName},
            {label: 'Licence type', value: LICENCE_TYPE_LABEL[entity.licenceType]},
            {label: 'Regulated status', value: entity.regulatedStatus ? REGULATED_STATUS_LABEL[entity.regulatedStatus] : NOT_SET},
            {label: 'Reporting contacts', value: names(entity.reportingContacts)},
            {label: 'Time zone', value: entity.timeZone},
            {label: 'Risk profile', value: entity.riskProfile ? RISK_PROFILE_LABEL[entity.riskProfile] : NOT_SET},
            {label: 'Governing body', value: entity.governingBody ?? NOT_SET},
            {label: 'Compliance owner', value: names(entity.complianceOwners)},
          ]}
        />
      </PanelCard>
      <PanelCard
        title="Roles"
        subtitle="Nobody sees this entity's records without a role on it, except a workspace Admin, who is its tenant admin."
        action={isAdmin && <Button label="Give a role" variant="secondary" onClick={() => setGranting(true)} />}
        isFlush>
        <FormError error={remove.error} />
        <Table
          aria-label="Roles on this legal entity"
          data={roles}
          idKey="id"
          emptyState={<EmptyState title="Nobody holds a role yet" description="An Admin gives members of the workspace a role: compliance owner, contributor, independent reviewer or read-only auditor." isCompact />}
          columns={[
            {key: 'name', header: 'Name', renderCell: (role: EntityRoleGrant) => role.user.name},
            {
              key: 'role',
              header: 'Role',
              renderCell: (role: EntityRoleGrant) => (
                <VStack gap={0.5}>
                  <Text>{ENTITY_ROLE_LABEL[role.role]}</Text>
                  <Text type="supporting" color="secondary">
                    {ENTITY_ROLE_DESCRIPTION[role.role]}
                  </Text>
                </VStack>
              ),
            },
            {key: 'createdAt', header: 'Since', renderCell: (role: EntityRoleGrant) => formatDate(role.createdAt.slice(0, 10))},
            ...(isAdmin
              ? [
                  {
                    key: 'actions',
                    header: '',
                    renderCell: (role: EntityRoleGrant) => (
                      <HStack justify="end">
                        <Button label={`Remove ${role.user.name}'s role`} variant="ghost" size="sm" onClick={() => (remove.clearError(), setRemoving(role))} />
                      </HStack>
                    ),
                  },
                ]
              : []),
          ]}
        />
      </PanelCard>
      {isAdmin && isOpen && (
        <PanelCard title="Archive" subtitle="An archived entity keeps its records and their history, readable by those with a role. Nothing in it can be changed after.">
          <HStack>
            <Button label="Archive legal entity" variant="secondary" onClick={() => (archive.clearError(), setArchiving(true))} />
          </HStack>
        </PanelCard>
      )}

      <EditDialog
        title="Change profile"
        subtitle={entity.legalName}
        isOpen={isEditing}
        onClose={closeEdit}
        onSave={() => input && save.run(() => updateLegalEntityAction(keys.profile, entity.id, input), () => setEditing(false))}
        isSaving={save.isPending}
        error={save.error}
        saveLabel="Save profile"
        isSaveDisabled={!input}>
        <EntityProfileFields values={values} onChange={setValues} people={people} />
      </EditDialog>
      <EditDialog
        title="Give a role"
        subtitle={entity.legalName}
        isOpen={isGranting}
        onClose={closeGrant}
        onSave={() => grant.userId && give.run(() => grantEntityRoleAction(keys.grant, entity.id, {userId: grant.userId!, role: grant.role}), closeGrant)}
        isSaving={give.isPending}
        error={give.error}
        saveLabel="Give role"
        isSaveDisabled={!grant.userId}>
        <Selector
          label="Member"
          description="One role per person: remove someone's role first to give them another."
          options={members.filter((member) => !holders.has(member.id)).map((member) => ({value: member.id, label: member.name}))}
          value={grant.userId ?? undefined}
          onChange={(value) => setGrant({...grant, userId: value})}
          placeholder="Choose a member"
          emptyText="Every member already holds a role"
          hasSearch
          isRequired
        />
        <Selector label="Role" options={ENTITY_ROLE_OPTIONS} value={grant.role} onChange={(value) => setGrant({...grant, role: (value as EntityRole | null) ?? ENTITY_ROLE.contributor})} isRequired />
      </EditDialog>
      <EditDialog
        title={removing ? `Remove ${removing.user.name}'s role` : ''}
        isOpen={removing !== null}
        onClose={() => setRemoving(null)}
        onSave={() => removing && remove.run(() => removeEntityRoleAction(keys.remove[removing.id], entity.id, removing.id), () => setRemoving(null))}
        isSaving={remove.isPending}
        error={remove.error}
        saveLabel="Remove role">
        <Text color="secondary" display="block">
          They stop seeing this entity at once, unless they are a workspace Admin. What they did stays in the audit trail.
        </Text>
      </EditDialog>
      <EditDialog
        title="Archive legal entity"
        subtitle={entity.legalName}
        isOpen={isArchiving}
        onClose={() => setArchiving(false)}
        onSave={() => archive.run(() => archiveLegalEntityAction(keys.archive, entity.id), () => setArchiving(false))}
        isSaving={archive.isPending}
        error={archive.error}
        saveLabel="Archive">
        <Text color="secondary" display="block">
          Its records and their history stay readable. Nothing in it can be changed after, and it cannot be unarchived yet.
        </Text>
      </EditDialog>
    </VStack>
  );
}
