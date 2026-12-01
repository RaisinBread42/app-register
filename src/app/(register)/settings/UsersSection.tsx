'use client';

import {useState} from 'react';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {HStack} from '@astryxdesign/core/HStack';
import {Selector} from '@astryxdesign/core/Selector';
import {Table} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {VStack} from '@astryxdesign/core/VStack';
import {MEMBER_ROLE, MEMBER_ROLES, PASSWORD_MIN_LENGTH, type MemberRole} from '@/lib/constants';
import type {NewUserInput, WorkspaceUser} from '@/lib/ui/api-client';
import {formatDate} from '@/lib/ui/register-view';
import {addUserAction, changeRoleAction, removeUserAction} from '../actions';
import {EditDialog} from '../_components/EditDialog';
import {FormError} from '../_components/FormError';
import {PanelCard} from '../_components/Cards';
import {useAction} from '../_components/use-action';

export type UsersKeys = {add: string; role: Record<string, string>};

export const ROLE_LABEL: Record<MemberRole, string> = {[MEMBER_ROLE.admin]: 'Admin', [MEMBER_ROLE.member]: 'Member'};
export const ROLE_OPTIONS = MEMBER_ROLES.map((value) => ({value, label: ROLE_LABEL[value]}));
const EMPTY: NewUserInput = {name: '', email: '', password: '', role: MEMBER_ROLE.member};

/**
 * [37] Settings › Users (Admins only): who can sign in to this workspace and their role.
 * Admins manage users, sources, API keys and notification rules; Members work on notices and apps.
 * [82] With AWS Cognito sign-in nobody sets a password for someone else: no Add user here ([81] invites by email).
 */
export function UsersSection({
  users,
  currentUserId,
  keys,
  canAddWithPassword,
}: {
  users: WorkspaceUser[];
  currentUserId: string;
  keys: UsersKeys;
  canAddWithPassword: boolean;
}) {
  const [isAdding, setAdding] = useState(false);
  const [values, setValues] = useState(EMPTY);
  const [removing, setRemoving] = useState<WorkspaceUser | null>(null);
  const add = useAction();
  const role = useAction();
  const remove = useAction();
  const set = (key: keyof NewUserInput) => (value: string) => setValues((current) => ({...current, [key]: value}));
  const close = () => {
    setAdding(false);
    setValues(EMPTY);
    add.clearError();
  };

  return (
    <VStack gap={5}>
      <HStack gap={4} vAlign="center" hAlign="between" wrap="wrap">
        <Text color="secondary">Admins manage users, sources, API keys and notification rules. Members work on notices and applications.</Text>
        {canAddWithPassword && <Button label="+ Add user" variant="primary" onClick={() => setAdding(true)} />}
      </HStack>
      <FormError error={role.error} />
      <PanelCard title="Users" subtitle={`${users.length} with access`} isFlush>
        <Table
          aria-label="Users"
          data={users}
          idKey="id"
          emptyState={<EmptyState title="No users" description="Add the people who sign in to the register." isCompact />}
          columns={[
            {key: 'name', header: 'Name', renderCell: (user: WorkspaceUser) => (user.id === currentUserId ? `${user.name} (you)` : user.name)},
            {key: 'email', header: 'Email'},
            {key: 'role', header: 'Role', renderCell: (user: WorkspaceUser) => <Badge label={ROLE_LABEL[user.role]} variant="neutral" />},
            {key: 'createdAt', header: 'Since', renderCell: (user: WorkspaceUser) => formatDate(user.createdAt.slice(0, 10))},
            {
              key: 'actions',
              header: '',
              renderCell: (user: WorkspaceUser) => {
                const other = user.role === MEMBER_ROLE.admin ? MEMBER_ROLE.member : MEMBER_ROLE.admin;
                return (
                  <HStack gap={1} justify="end">
                    <Button
                      label={`Make ${ROLE_LABEL[other]}`}
                      variant="ghost"
                      size="sm"
                      isLoading={role.isPending}
                      onClick={() => role.run(() => changeRoleAction(keys.role[user.id], user.id, other))}
                    />
                    <Button label="Remove" variant="ghost" size="sm" onClick={() => (remove.clearError(), setRemoving(user))} />
                  </HStack>
                );
              },
            },
          ]}
        />
      </PanelCard>
      <EditDialog title="Add user" isOpen={isAdding} onClose={close} onSave={() => add.run(() => addUserAction(keys.add, values), close)} isSaving={add.isPending} error={add.error} saveLabel="Add user">
        <TextInput label="Name" value={values.name} onChange={set('name')} isRequired />
        <TextInput label="Email" type="email" value={values.email} onChange={set('email')} isRequired />
        <TextInput
          label="Starting password"
          type="password"
          value={values.password}
          onChange={set('password')}
          autoComplete="new-password"
          isRequired
          description={`At least ${PASSWORD_MIN_LENGTH} characters. Give it to them privately; they change it after signing in.`}
        />
        <Selector label="Role" options={ROLE_OPTIONS} value={values.role} onChange={(value) => set('role')((value as MemberRole | null) ?? MEMBER_ROLE.member)} />
      </EditDialog>
      <EditDialog
        title={removing ? `Remove ${removing.name}` : ''}
        isOpen={removing !== null}
        onClose={() => setRemoving(null)}
        onSave={() => removing && remove.run(() => removeUserAction(removing.id), () => setRemoving(null))}
        isSaving={remove.isPending}
        error={remove.error}
        saveLabel="Remove access">
        <Text color="secondary" display="block">
          They are signed out at once and can no longer sign in to this workspace. What they did stays in the history.
        </Text>
      </EditDialog>
    </VStack>
  );
}
