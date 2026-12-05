'use client';

import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Text} from '@astryxdesign/core/Text';
import {VStack} from '@astryxdesign/core/VStack';
import {signOutAction} from '../../(register)/actions';
import {startOwnWorkspaceAction} from '../actions';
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
 * [111] Signed in with Cognito, but in no workspace yet (new, or removed from every workspace): the form of
 * `/workspaces/new` starts their own; someone expecting an invitation can sign out instead, which also ends the
 * Cognito session.
 */
export function NoWorkspace() {
  return (
    <CreateWorkspaceForm create={startOwnWorkspaceAction}>
      <Text size="sm" color="secondary">
        Expecting an invitation? Ask an Admin to invite this email, then sign in again.
      </Text>
      <Button label="Sign out" variant="ghost" size="lg" onClick={() => void signOutAction()} />
    </CreateWorkspaceForm>
  );
}
