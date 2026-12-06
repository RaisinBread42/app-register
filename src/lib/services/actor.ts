import {ACTOR_DEMO_NAME, ACTOR_OPERATOR_NAME, ACTOR_SYSTEM_NAME, OPERATOR_LABEL_MAX_LENGTH} from '@/lib/constants';
import {atMost, requiredText} from './validation';

/**
 * Who did something, for the audit trail: a name to show and, for an API key or a
 * signed-in user ([37]), its id (names are not unique).
 */
export type Actor = {name: string; keyId: string | null; userId?: string | null};

/** Scheduled jobs and checks. */
export const SYSTEM_ACTOR: Actor = {name: ACTOR_SYSTEM_NAME, keyId: null};

/** [83] The service's operator, running a script such as `scripts/set-plan.ts`. */
export const OPERATOR_ACTOR: Actor = {name: ACTOR_OPERATOR_NAME, keyId: null};

/** [107] The demo seed, recording the fictional CIMA demo (src/lib/seed/cima-demo-seed.ts). */
export const DEMO_ACTOR: Actor = {name: ACTOR_DEMO_NAME, keyId: null};

/** [83] The operator, with the label they gave (`set-plan --by`, e.g. a ticket or team), as the audit trail shows it. */
export function operatorActor(label: unknown): Actor {
  const by = atMost(requiredText(label, 'by'), OPERATOR_LABEL_MAX_LENGTH, 'by');
  return {name: `${ACTOR_OPERATOR_NAME} (${by})`, keyId: null};
}

/** An API key: a script, an agent or the daily job. */
export function apiKeyActor(keyName: string, keyId: string): Actor {
  return {name: `API key "${keyName}"`, keyId};
}

/** [37] A signed-in user, by name. */
export function userActor(name: string, userId: string): Actor {
  return {name, keyId: null, userId};
}

/** The audit-event columns that say who acted. */
export function actorColumns(actor: Actor): {actor: string; actorKeyId: string | null; actorUserId: string | null} {
  return {actor: actor.name, actorKeyId: actor.keyId, actorUserId: actor.userId ?? null};
}
