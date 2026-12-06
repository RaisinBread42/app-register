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
import {INVITATION_DAYS, MEMBER_ROLE, WORKSPACE_NAME_MAX_LENGTH, type MemberRole} from '@/lib/constants';
import {INVITATIONS_NEED_COGNITO} from '@/lib/invitations-mode';
import type {Invitation, InviteInput, WorkspaceUser} from '@/lib/ui/api-client';
import {formatDate} from '@/lib/ui/register-view';
import {inviteMemberAction, renameWorkspaceAction, revokeInvitationAction} from '../actions';
import {EditDialog} from '../_components/EditDialog';
import {FormError} from '../_components/FormError';
import {PanelCard} from '../_components/Cards';
import {useAction} from '../_components/use-action';
import {ROLE_LABEL, ROLE_OPTIONS} from './UsersSection';

export type WorkspaceKeys = {rename: string; invite: string; revoke: Record<string, string>};

type Props = {name: string; members: WorkspaceUser[]; invitations: Invitation[]; currentUserId: string; canInvite: boolean; keys: WorkspaceKeys};

const EMPTY_INVITE: InviteInput = {email: '', role: MEMBER_ROLE.member};
const day = (timestamp: string) => formatDate(timestamp.slice(0, 10));

/** An invitation past its expiry can no longer be accepted. */
const isExpired = (invitation: Invitation) => new Date(invitation.expiresAt).getTime() <= Date.now();

/**
 * [81] Settings › Workspace (Admins only): the workspace's name, its members, and the invitations not yet accepted.
 * An invitation becomes a membership when someone signs in with that email through Cognito, which checks it, within
 * INVITATION_DAYS; with password sign-in there are no invitations, and people are added in Settings › Users.
 */
export function WorkspaceSection({name, members, invitations, currentUserId, canInvite, keys}: Props) {
  const [isInviting, setInviting] = useState(false);
  const [invite, setInvite] = useState(EMPTY_INVITE);
  const send = useAction();
  const revoke = useAction();
  const close = () => {
    setInviting(false);
    setInvite(EMPTY_INVITE);
    send.clearError();
  };

  return (
    <VStack gap={5}>
      <RenamePanel name={name} saveKey={keys.rename} />
      <HStack gap={4} vAlign="center" hAlign="between" wrap="wrap">
        <Text color="secondary">
          {canInvite
            ? `Invite someone by email. They join when they sign in with that email, within ${INVITATION_DAYS} days.`
            : INVITATIONS_NEED_COGNITO}
        </Text>
        {canInvite && <Button label="+ Invite" variant="primary" onClick={() => setInviting(true)} />}
      </HStack>
      <PanelCard title="Workspace members" subtitle={`${members.length} with access`} isFlush>
        <Table
          aria-label="Workspace members"
          data={members}
          idKey="id"
          columns={[
            {key: 'name', header: 'Name', renderCell: (member: WorkspaceUser) => (member.id === currentUserId ? `${member.name} (you)` : member.name)},
            {key: 'email', header: 'Email'},
            {key: 'role', header: 'Role', renderCell: (member: WorkspaceUser) => <Badge label={ROLE_LABEL[member.role]} variant="neutral" />},
            {key: 'createdAt', header: 'Since', renderCell: (member: WorkspaceUser) => day(member.createdAt)},
          ]}
        />
      </PanelCard>
      <FormError error={revoke.error} />
      <PanelCard title="Pending invitations" subtitle={`${invitations.length} not yet accepted`} isFlush>
        <Table
          aria-label="Pending invitations"
          data={invitations}
          idKey="id"
          emptyState={<EmptyState title="No pending invitations" description="Everyone you invited has joined." isCompact />}
          columns={[
            {key: 'email', header: 'Email'},
            {key: 'role', header: 'Role', renderCell: (invitation: Invitation) => <Badge label={ROLE_LABEL[invitation.role]} variant="neutral" />},
            {
              key: 'expiresAt',
              header: 'Expires',
              renderCell: (invitation: Invitation) => (isExpired(invitation) ? <Text color="secondary">Expired</Text> : day(invitation.expiresAt)),
            },
            {key: 'invitedBy', header: 'Invited by', renderCell: (invitation: Invitation) => invitation.invitedBy ?? ''},
            {key: 'createdAt', header: 'Invited', renderCell: (invitation: Invitation) => day(invitation.createdAt)},
            {
              key: 'actions',
              header: '',
              renderCell: (invitation: Invitation) => (
                <HStack justify="end">
                  <Button
                    label="Revoke"
                    variant="ghost"
                    size="sm"
                    isLoading={revoke.isPending}
                    onClick={() => revoke.run(() => revokeInvitationAction(keys.revoke[invitation.id], invitation.id))}
                  />
                </HStack>
              ),
            },
          ]}
        />
      </PanelCard>
      <EditDialog
        title="Invite to this workspace"
        isOpen={isInviting}
        onClose={close}
        onSave={() => send.run(() => inviteMemberAction(keys.invite, invite), close)}
        isSaving={send.isPending}
        error={send.error}
        saveLabel="Invite">
        <TextInput label="Email" type="email" value={invite.email} onChange={(email) => setInvite((current) => ({...current, email}))} isRequired />
        <Selector
          label="Role"
          options={ROLE_OPTIONS}
          value={invite.role}
          onChange={(role) => setInvite((current) => ({...current, role: (role as MemberRole | null) ?? MEMBER_ROLE.member}))}
        />
      </EditDialog>
    </VStack>
  );
}

/** The workspace's name, as the top bar and the switcher show it. */
function RenamePanel({name, saveKey}: {name: string; saveKey: string}) {
  const [value, setValue] = useState(name);
  const save = useAction();
  const [isSaved, setSaved] = useState(false);
  return (
    <PanelCard title="Name" subtitle="Shown in the top bar and the workspace switcher.">
      <VStack gap={3} hAlign="start">
        <HStack gap={2} vAlign="end" wrap="wrap">
          <TextInput
            label="Workspace name"
            value={value}
            onChange={(next) => (setValue(next), setSaved(false))}
            description={`At most ${WORKSPACE_NAME_MAX_LENGTH} characters.`}
            isRequired
          />
          <Button
            label="Save name"
            variant="secondary"
            isLoading={save.isPending}
            isDisabled={value.trim() === '' || value.trim() === name}
            onClick={() => save.run(() => renameWorkspaceAction(saveKey, value), () => setSaved(true))}
          />
        </HStack>
        {isSaved && <Text color="secondary">Renamed.</Text>}
        <FormError error={save.error} />
      </VStack>
    </PanelCard>
  );
}
