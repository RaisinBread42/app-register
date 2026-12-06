'use client';

import {useState} from 'react';
import {Button} from '@astryxdesign/core/Button';
import {TextInput} from '@astryxdesign/core/TextInput';
import {VStack} from '@astryxdesign/core/VStack';
import {ENTRY_CONTROL_SIZE} from '@/lib/ui/forms';
import {WORKSPACE_NAME_MAX_LENGTH} from '@/lib/constants';
import type {ActionResult} from '@/lib/ui/action-result';
import {FormError} from '../../../(register)/_components/FormError';
import {useAction} from '../../../(register)/_components/use-action';

/**
 * [81] The new workspace's name; Enter or Create runs `create`, which opens the new workspace's Overview. `children`: the
 * quiet way out under the button. [111] The same form starts someone's own workspace from the sign-in page, where Create
 * is not the primary action when they have an invitation to join (`isPrimary` false).
 */
export function CreateWorkspaceForm({
  create,
  isPrimary = true,
  children,
}: {
  create: (name: string) => Promise<ActionResult>;
  isPrimary?: boolean;
  children: React.ReactNode;
}) {
  const [name, setName] = useState('');
  const action = useAction();
  const submit = () => name.trim() !== '' && action.run(() => create(name));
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
        size={ENTRY_CONTROL_SIZE}
      />
      <Button label="Create" variant={isPrimary ? 'primary' : 'secondary'} size={ENTRY_CONTROL_SIZE} isLoading={action.isPending} isDisabled={name.trim() === ''} onClick={submit} />
      {children}
    </VStack>
  );
}
