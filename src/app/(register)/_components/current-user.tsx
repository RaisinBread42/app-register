'use client';

import {createContext, useContext} from 'react';
import type {SignedInUser} from '@/lib/ui/api-client';

/** [37] The signed-in user, for the topbar's account menu and role-aware screens. Set once by the register layout. */
const CurrentUserContext = createContext<SignedInUser | null>(null);

export const CurrentUserProvider = CurrentUserContext.Provider;

export function useCurrentUser(): SignedInUser | null {
  return useContext(CurrentUserContext);
}

/** [82] Whether people sign in with a password here (local sign-in); with AWS Cognito the password is Cognito's. */
const PasswordSignInContext = createContext(true);

export const PasswordSignInProvider = PasswordSignInContext.Provider;

export function useHasPasswordSignIn(): boolean {
  return useContext(PasswordSignInContext);
}
