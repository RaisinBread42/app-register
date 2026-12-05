import {
  API_KEY_PURPOSE,
  API_KEY_PURPOSES,
  APPLICATIONS_REGISTER_SCOPES,
  DEPLOY_REPORT_SCOPES,
  RESOURCE_KIND,
} from '@/lib/constants';
import {created, handle, jsonObject, ok} from '@/lib/api/http';
import {createApiKey, listApiKeys} from '@/lib/services/api-keys';
import {ValidationError} from '@/lib/services/errors';

/** GET /api/api-keys → `{ apiKeys: ListedApiKey[] }` (Admins and unrestricted keys only). */
export function GET(request: Request): Promise<Response> {
  return handle(request, async ({db, workspaceId}) => ok({apiKeys: await listApiKeys(db, workspaceId)}), {isAdminOnly: true});
}

/**
 * POST /api/api-keys → 201 `{ apiKey: CreatedApiKey }`
 * Body: `{ name, expiresOn?: YYYY-MM-DD | null, purpose?: register | deploys }`. A key gets the
 * applications-register scopes, or ([85]) with purpose `deploys` only the scope to post deploy reports.
 * The full `key` is only in this response.
 */
export function POST(request: Request): Promise<Response> {
  return handle(request, async ({db, workspaceId, body}) => {
    const input = jsonObject<{name: string; expiresOn?: string | null; purpose?: unknown}>(body);
    const purpose = input.purpose ?? API_KEY_PURPOSE.register;
    if (!(API_KEY_PURPOSES as readonly unknown[]).includes(purpose)) {
      throw new ValidationError(`purpose must be one of: ${API_KEY_PURPOSES.join(', ')}`);
    }
    const createdKey = await createApiKey(db, workspaceId, input.name, {
      expiresOn: input.expiresOn,
      scopes: purpose === API_KEY_PURPOSE.deploys ? DEPLOY_REPORT_SCOPES : APPLICATIONS_REGISTER_SCOPES,
    });
    const listed = (await listApiKeys(db, workspaceId)).find((row) => row.id === createdKey.id);
    const apiKey = {...(listed ?? createdKey), key: createdKey.key};
    return created({apiKey}, {kind: RESOURCE_KIND.apiKey, id: createdKey.id});
  }, {isAdminOnly: true});
}
