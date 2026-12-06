'use client';

import {createContext, useContext} from 'react';
import type {MyInvitation, MyWorkspace, SignedInUser, Workspace} from '@/lib/ui/api-client';

/** [37] The signed-in user, for the topbar's account menu and role-aware screens. Set once by the register layout. */
const CurrentUserContext = createContext<SignedInUser | null>(null);

export const CurrentUserProvider = CurrentUserContext.Provider;

export function useCurrentUser(): SignedInUser | null {
  return useContext(CurrentUserContext);
}

/**
 * [81] The workspace this session works in, and every workspace the person belongs to, for the top bar's switcher;
 * [111] with their open invitations, to join from there.
 */
export type CurrentWorkspace = {current: Workspace; mine: MyWorkspace[]; invitations: MyInvitation[]};

const CurrentWorkspaceContext = createContext<CurrentWorkspace | null>(null);

export const CurrentWorkspaceProvider = CurrentWorkspaceContext.Provider;

export function useCurrentWorkspace(): CurrentWorkspace | null {
  return useContext(CurrentWorkspaceContext);
}

/** [82] Whether people sign in with a password here (local sign-in); with AWS Cognito the password is Cognito's. */
const PasswordSignInContext = createContext(true);

export const PasswordSignInProvider = PasswordSignInContext.Provider;

export function useHasPasswordSignIn(): boolean {
  return useContext(PasswordSignInContext);
}
