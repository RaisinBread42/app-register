import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {created, entityCaller, handle, jsonObject, ok} from '@/lib/api/http';
import {contractRegister, createAgreement} from '@/lib/services/cima-contracts';

type Context = {params: Promise<{id: string}>};

/**
 * GET /api/cima/entities/:id/agreements → `{ agreements, reminders }` ([98]): every contract agreement of the entity with
 * its current version, notice deadline, reminders, obligations and gaps, soonest notice deadline first, and the entity's
 * reminder offsets. Anyone with a role on the entity, or a tenant admin.
 */
export async function GET(request: Request, {params}: Context): Promise<Response> {
  const {id} = await params;
  return handle(request, async ({db, workspaceId}) => ok(await contractRegister(db, workspaceId, id)), {entity: {id, action: ENTITY_ACTION.read}});
}

/**
 * POST /api/cima/entities/:id/agreements `{ providerId, title, ownerId?, arrangementIds?, reference?, startsOn?, endsOn?,
 * renewalType?, noticePeriodDays?, currency?, annualCostCents? }` → 201 `{ agreement }` ([98]): an agreement with one of
 * the entity's providers, as version 1 with a pending clause checklist; an audit event.
 */
export async function POST(request: Request, {params}: Context): Promise<Response> {
  const {id} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor, session, scopes}) => {
      const agreement = await createAgreement(db, workspaceId, id, jsonObject(body), actor, entityCaller({session, scopes}));
      return created({agreement}, {kind: RESOURCE_KIND.cimaAgreement, id: agreement.id});
    },
    {entity: {id, action: ENTITY_ACTION.record}},
  );
}
