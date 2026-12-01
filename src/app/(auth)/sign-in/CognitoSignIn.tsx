'use client';

import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {VStack} from '@astryxdesign/core/VStack';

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
