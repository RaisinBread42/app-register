'use server';

import {headers} from 'next/headers';
import {redirect} from 'next/navigation';
import {API_HEADER, ROUTES, STACK_CHECK_UNKNOWN_ADDRESS} from '@/lib/constants';
import {visitorAddress} from '@/lib/rate-limit';
import {runAction, type ActionResult} from '@/lib/ui/action-result';
import {apiClient, publicApiClient, type StackCheck} from '@/lib/ui/api-client';

/** [91] The free stack check's actions: run a check (signed out), and keep watching a result (signed in). */

export type CheckActionResult = ActionResult & {token?: string; check?: StackCheck};

/** Runs the check for the visitor; their address (the platform proxy's entry) goes to the API for the rate limit only. */
export async function runCheckAction(input: string): Promise<CheckActionResult> {
  const address = visitorAddress((await headers()).get(API_HEADER.forwardedFor)) ?? STACK_CHECK_UNKNOWN_ADDRESS;
  let answer: {token: string; check: StackCheck} | undefined;
  const result = await runAction(async () => {
    answer = await publicApiClient().runStackCheck(input, address);
  });
  return result.ok && answer ? {...result, ...answer} : result;
}

/** Keeps watching a checked stack: it becomes an application of the workspace, and the browser opens it. */
export async function keepCheckAction(idempotencyKey: string, token: string): Promise<ActionResult> {
  let appId: string | undefined;
  const result = await runAction(async () => {
    appId = (await apiClient().keepStackCheck(idempotencyKey, token)).id;
  });
  if (!result.ok || !appId) {
    return result;
  }
  redirect(`${ROUTES.applications}/${appId}`);
}
