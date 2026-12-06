import {ENTITY_ACTION, RESOURCE_KIND} from '@/lib/constants';
import {created, entityCaller, handle, jsonObject} from '@/lib/api/http';
import {addAgreementVersion} from '@/lib/services/cima-contracts';

/**
 * POST /api/cima/entities/:id/agreements/:agreementId/versions `{ reference?, startsOn?, endsOn?, renewalType?,
 * noticePeriodDays?, currency?, annualCostCents? }` → 201 `{ agreement }` ([98], T04): a new version of the terms, fields
 * left out kept from the current one, with a pending clause checklist; the earlier version and its review stay.
 */
export async function POST(request: Request, {params}: {params: Promise<{id: string; agreementId: string}>}): Promise<Response> {
  const {id, agreementId} = await params;
  return handle(
    request,
    async ({db, workspaceId, body, actor, session, scopes}) =>
      created({agreement: await addAgreementVersion(db, workspaceId, id, agreementId, body ? jsonObject(body) : {}, actor, entityCaller({session, scopes}))}, {kind: RESOURCE_KIND.cimaAgreement, id: agreementId}),
    {entity: {id, action: ENTITY_ACTION.record}},
  );
}
