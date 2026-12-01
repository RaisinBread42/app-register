'use client';

import {DropdownMenu, DropdownMenuDivider, DropdownMenuItem} from '@astryxdesign/core/DropdownMenu';
import {Text} from '@astryxdesign/core/Text';
import {ROUTES} from '@/lib/constants';
import {switchWorkspaceAction} from '../actions';
import {useCurrentWorkspace} from './current-user';
import {FormError} from './FormError';
import {useAction} from './use-action';

/**
 * [81] The top bar's workspace: its name, always, and a menu of every workspace the person belongs to plus
 * "Create a workspace". Choosing another one moves the session there and opens its Overview.
 */
export function WorkspaceSwitcher() {
  const workspaces = useCurrentWorkspace();
  const move = useAction();
  if (!workspaces) {
    return null;
  }
  const {current, mine} = workspaces;
  return (
    <>
      <DropdownMenu button={{label: current.name, variant: 'ghost', size: 'sm', isLoading: move.isPending}} alignment="start">
        {mine.map((workspace) =>
          workspace.id === current.id ? (
            <DropdownMenuItem key={workspace.id} label={workspace.name} endContent={<Text type="supporting">Current</Text>} />
          ) : (
            <DropdownMenuItem key={workspace.id} label={workspace.name} onClick={() => move.run(() => switchWorkspaceAction(workspace.id))} />
          ),
        )}
        <DropdownMenuDivider />
        <DropdownMenuItem label="Create a workspace" href={ROUTES.workspaceNew} />
      </DropdownMenu>
      <FormError error={move.error} />
    </>
  );
}
