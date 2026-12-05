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
import {invitationDetail} from '../../(register)/_components/invitation-copy';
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
 * come first, newest first, each with Join and who invited them. One invitation's Join is the primary action; with
 * several, none is, so no stranger's invitation stands out. `more`: invitations that did not fit, said in words. Then
 * the form of `/workspaces/new` starts their own. Someone expecting an invitation can sign out instead, which also ends
 * the Cognito session.
 */
export function NoWorkspace({invitations, more}: {invitations: MyInvitation[]; more: number}) {
  const join = useAction();
  const isOnlyOne = invitations.length === 1;
  return (
    <VStack gap={4} hAlign="stretch">
      {invitations.length > 0 && (
        <VStack gap={3} hAlign="stretch">
          <FormError error={join.error} />
          {invitations.map((invitation) => (
            <VStack key={invitation.id} gap={1} hAlign="stretch">
              <Button
                label={`Join ${invitation.workspaceName}`}
                variant={isOnlyOne ? 'primary' : 'secondary'}
                size="lg"
                isLoading={join.isPending}
                onClick={() => join.run(() => joinInvitedWorkspaceAction(invitation.id))}
              />
              <Text size="sm" color="secondary">
                {invitationDetail(invitation)}
              </Text>
            </VStack>
          ))}
          {more > 0 && (
            <Text size="sm" color="secondary">
              {`${more} more ${more === 1 ? 'invitation is' : 'invitations are'} waiting. Once you are in a workspace, the workspace switcher lists them all.`}
            </Text>
          )}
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
