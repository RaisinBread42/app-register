'use client';

import {Button} from '@astryxdesign/core/Button';
import {VStack} from '@astryxdesign/core/VStack';
import {FormError} from '../../(register)/_components/FormError';
import {useAction} from '../../(register)/_components/use-action';
import {keepCheckAction} from '../actions';

/** [91] One primary: the checked packages become an application of this workspace, then it opens. */
export function KeepForm({token, workspaceName, idempotencyKey}: {token: string; workspaceName: string; idempotencyKey: string}) {
  const action = useAction();
  return (
    <VStack gap={3} hAlign="stretch">
      <FormError error={action.error} />
      <Button label={`Add to ${workspaceName}`} variant="primary" size="lg" isLoading={action.isPending} onClick={() => action.run(() => keepCheckAction(idempotencyKey, token))} />
    </VStack>
  );
}
