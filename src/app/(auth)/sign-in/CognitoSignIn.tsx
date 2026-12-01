'use client';

import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {VStack} from '@astryxdesign/core/VStack';
import {signOutAction} from '../../(register)/actions';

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
 * [82] Signed in with Cognito, but in no workspace yet (sign-up is open; access needs an invitation), or removed from
 * every workspace: who they are, what to do, and Sign out, which also ends the Cognito session.
 */
export function NoWorkspace({message}: {message: string}) {
  return (
    <VStack gap={3} hAlign="stretch">
      <VStack role="status">
        <Banner status="info" title="No workspace yet" description={message} collapsible={false} />
      </VStack>
      <Button label="Sign out" variant="primary" size="lg" onClick={() => void signOutAction()} />
    </VStack>
  );
}
