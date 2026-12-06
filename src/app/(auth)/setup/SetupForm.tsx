'use client';

import {useState} from 'react';
import {Button} from '@astryxdesign/core/Button';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {VStack} from '@astryxdesign/core/VStack';
import {ENTRY_CONTROL_SIZE} from '@/lib/ui/forms';
import {PASSWORD_MIN_LENGTH} from '@/lib/constants';
import type {FirstAdminInput} from '@/lib/ui/api-client';
import {FormError} from '../../(register)/_components/FormError';
import {useAction} from '../../(register)/_components/use-action';
import {setUpAction} from '../actions';

const EMPTY: FirstAdminInput = {setupPassword: '', name: '', email: '', password: ''};

/** [37] The first Admin: proved by the old shared password, then their own name, email and password. */
export function SetupForm({next}: {next: string | null}) {
  const [values, setValues] = useState(EMPTY);
  const action = useAction();
  const set = (key: keyof FirstAdminInput) => (value: string) => setValues((current) => ({...current, [key]: value}));
  const submit = () => action.run(() => setUpAction(values, next));
  return (
    <VStack gap={3} hAlign="stretch">
      <FormError error={action.error} />
      <TextInput
        label="Setup password"
        type="password"
        value={values.setupPassword}
        onChange={set('setupPassword')}
        autoComplete="off"
        isRequired
        size={ENTRY_CONTROL_SIZE}
        description="The shared password the register used before sign-in (UI_PASSWORD)."
      />
      <TextInput label="Your name" value={values.name} onChange={set('name')} autoComplete="name" isRequired size={ENTRY_CONTROL_SIZE} />
      <TextInput label="Your email" type="email" value={values.email} onChange={set('email')} autoComplete="username" isRequired size={ENTRY_CONTROL_SIZE} />
      <TextInput
        label="Your password"
        type="password"
        value={values.password}
        onChange={set('password')}
        onEnter={submit}
        autoComplete="new-password"
        isRequired
        size={ENTRY_CONTROL_SIZE}
        description={`At least ${PASSWORD_MIN_LENGTH} characters.`}
      />
      <Button label="Create Admin and sign in" variant="primary" size={ENTRY_CONTROL_SIZE} isLoading={action.isPending} onClick={submit} />
      <Text type="supporting" color="secondary">
        This page works once. Afterwards everyone signs in with their own account, and the shared password can be removed.
      </Text>
    </VStack>
  );
}
