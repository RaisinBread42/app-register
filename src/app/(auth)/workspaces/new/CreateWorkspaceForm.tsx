'use client';

import {useState} from 'react';
import {Button} from '@astryxdesign/core/Button';
import {Link} from '@astryxdesign/core/Link';
import {TextInput} from '@astryxdesign/core/TextInput';
import {VStack} from '@astryxdesign/core/VStack';
import {ROUTES, WORKSPACE_NAME_MAX_LENGTH} from '@/lib/constants';
import {createWorkspaceAction} from '../../../(register)/actions';
import {FormError} from '../../../(register)/_components/FormError';
import {useAction} from '../../../(register)/_components/use-action';

/** [81] The new workspace's name; Enter or Create makes it and opens its Overview. */
export function CreateWorkspaceForm({idempotencyKey}: {idempotencyKey: string}) {
  const [name, setName] = useState('');
  const action = useAction();
  const submit = () => name.trim() !== '' && action.run(() => createWorkspaceAction(idempotencyKey, name));
  return (
    <VStack gap={3} hAlign="stretch">
      <FormError error={action.error} />
      <TextInput
        label="Workspace name"
        value={name}
        onChange={setName}
        onEnter={submit}
        description={`For example the client's company name. At most ${WORKSPACE_NAME_MAX_LENGTH} characters.`}
        isRequired
        size="lg"
      />
      <Button label="Create" variant="primary" size="lg" isLoading={action.isPending} isDisabled={name.trim() === ''} onClick={submit} />
      <Link href={ROUTES.home}>Back to the register</Link>
    </VStack>
  );
}
