'use client';

import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Divider} from '@astryxdesign/core/Divider';
import {Text} from '@astryxdesign/core/Text';
import {VStack} from '@astryxdesign/core/VStack';
import type {MyInvitation} from '@/lib/ui/api-client';
import {signOutAction} from '../../(register)/actions';
import {FormError} from '../../(register)/_components/FormError';
import {useAction} from '../../(register)/_components/use-action';
import {ROLE_LABEL} from '../../(register)/settings/UsersSection';
import {joinInvitedWorkspaceAction, startOwnWorkspaceAction} from '../actions';
import {CreateWorkspaceForm} from '../workspaces/new/CreateWorkspaceForm';

/** [82] With AWS Cognito: one action to Cognito's own pages, where people sign in or create an account. */
export function CognitoSignIn({href, error}: {href: string; error: string | null}) {
  return (
    <VStack gap={3} hAlign="stretch">
      {error && (
        <VStack role="alert">
          <Banner status="error" title="Not signed in" description={error} collapsible={false} />
        </VStack>
      )}
      <Button label="Sign in or create an account" variant="primary" size="lg" href={href} />
    </VStack>
  );
}

/**
 * [111] Signed in with Cognito, but in no workspace yet (new, or removed from every workspace). Their open invitations
 * come first, each with Join (the first is the one primary action); then the form of `/workspaces/new` starts their
 * own. Someone expecting an invitation can sign out instead, which also ends the Cognito session.
 */
export function NoWorkspace({invitations}: {invitations: MyInvitation[]}) {
  const join = useAction();
  return (
    <VStack gap={4} hAlign="stretch">
      {invitations.length > 0 && (
        <VStack gap={3} hAlign="stretch">
          <FormError error={join.error} />
          {invitations.map((invitation, index) => (
            <VStack key={invitation.id} gap={1} hAlign="stretch">
              <Button
                label={`Join ${invitation.workspaceName}`}
                variant={index === 0 ? 'primary' : 'secondary'}
                size="lg"
                isLoading={join.isPending}
                onClick={() => join.run(() => joinInvitedWorkspaceAction(invitation.id))}
              />
              <Text size="sm" color="secondary">
                {`You're invited as ${ROLE_LABEL[invitation.role]}.`}
              </Text>
            </VStack>
          ))}
          <Divider label="or start your own" />
        </VStack>
      )}
      <CreateWorkspaceForm create={startOwnWorkspaceAction} isPrimary={invitations.length === 0}>
        <Text size="sm" color="secondary">
          Expecting an invitation? Ask an Admin to invite this email, then sign in again.
        </Text>
        <Button label="Sign out" variant="ghost" size="lg" onClick={() => void signOutAction()} />
      </CreateWorkspaceForm>
    </VStack>
  );
}
