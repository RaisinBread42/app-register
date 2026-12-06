'use client';

import {useState} from 'react';
import {Button} from '@astryxdesign/core/Button';
import {TextInput} from '@astryxdesign/core/TextInput';
import {VStack} from '@astryxdesign/core/VStack';
import {ENTRY_CONTROL_SIZE} from '@/lib/ui/forms';
import {FormError} from '../../(register)/_components/FormError';
import {useAction} from '../../(register)/_components/use-action';
import {signInAction} from '../actions';

/** [37] Email and password; Enter submits. A failed sign-in never says which of the two was wrong. */
export function SignInForm({next}: {next: string | null}) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const action = useAction();
  const submit = () => action.run(() => signInAction(email, password, next));
  return (
    <VStack gap={3} hAlign="stretch">
      <FormError error={action.error} />
      <TextInput label="Email" type="email" value={email} onChange={setEmail} onEnter={submit} autoComplete="username" isRequired size={ENTRY_CONTROL_SIZE} />
      <TextInput label="Password" type="password" value={password} onChange={setPassword} onEnter={submit} autoComplete="current-password" isRequired size={ENTRY_CONTROL_SIZE} />
      <Button label="Sign in" variant="primary" size={ENTRY_CONTROL_SIZE} isLoading={action.isPending} onClick={submit} />
    </VStack>
  );
}
