'use client';

import {useState} from 'react';
import {DropdownMenu, DropdownMenuItem} from '@astryxdesign/core/DropdownMenu';
import {TextInput} from '@astryxdesign/core/TextInput';
import {PASSWORD_MIN_LENGTH} from '@/lib/constants';
import {changePasswordAction, signOutAction} from '../actions';
import {useCurrentUser, useHasPasswordSignIn} from './current-user';
import {EditDialog} from './EditDialog';
import {useAction} from './use-action';

/** [37] The topbar's account menu: who is signed in, change password, sign out. [82] No password to change with Cognito. */
export function AccountMenu() {
  const user = useCurrentUser();
  const hasPassword = useHasPasswordSignIn();
  const [isChanging, setChanging] = useState(false);
  if (!user) {
    return null;
  }
  return (
    <>
      <DropdownMenu button={{label: user.name, variant: 'ghost', size: 'sm'}} alignment="end">
        {hasPassword && <DropdownMenuItem label="Change password" onClick={() => setChanging(true)} />}
        <DropdownMenuItem label="Sign out" onClick={() => void signOutAction()} />
      </DropdownMenu>
      {isChanging && <ChangePasswordDialog onClose={() => setChanging(false)} />}
    </>
  );
}

function ChangePasswordDialog({onClose}: {onClose: () => void}) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [isDone, setDone] = useState(false);
  const save = useAction();
  const isMismatch = again !== '' && again !== next;
  return (
    <EditDialog
      title="Change password"
      subtitle={isDone ? 'Your password is changed. Your other sessions have been signed out.' : 'Your other sessions are signed out when it changes.'}
      isOpen
      saveLabel={isDone ? 'Close' : 'Change password'}
      isSaving={save.isPending}
      error={save.error}
      onClose={onClose}
      onSave={() => (isDone ? onClose() : !isMismatch && save.run(() => changePasswordAction(current, next), () => setDone(true)))}>
      <TextInput label="Current password" type="password" value={current} onChange={setCurrent} autoComplete="current-password" isRequired />
      <TextInput
        label="New password"
        type="password"
        value={next}
        onChange={setNext}
        autoComplete="new-password"
        isRequired
        description={`At least ${PASSWORD_MIN_LENGTH} characters.`}
      />
      <TextInput
        label="New password again"
        type="password"
        value={again}
        onChange={setAgain}
        autoComplete="new-password"
        isRequired
        status={isMismatch ? {type: 'error', message: 'The two new passwords are different'} : undefined}
      />
    </EditDialog>
  );
}
