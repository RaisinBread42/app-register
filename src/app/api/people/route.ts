import {API_QUERY, MEMBER_ROLE, PERSON_STATUS, RESOURCE_KIND} from '@/lib/constants';
import {created, handle, jsonObject, ok} from '@/lib/api/http';
import {ForbiddenError, ValidationError} from '@/lib/services/errors';
import {createPerson, listActivePeople, listPeopleWhoLeft, type CreatePersonInput} from '@/lib/services/people';

/** GET /api/people → `{ people: Person[] }`: active people; `?status=left` lists those who left and still have their name and email ([41], Admins only). */
export function GET(request: Request): Promise<Response> {
  return handle(request, async ({db, workspaceId, session}) => {
    const status = new URL(request.url).searchParams.get(API_QUERY.status);
    if (status !== null && status !== PERSON_STATUS.active && status !== PERSON_STATUS.left) {
      throw new ValidationError(`status must be ${PERSON_STATUS.active} or ${PERSON_STATUS.left}`);
    }
    // Leavers are listed only to remove their personal data, which is an Admin's job, and never an AI agent's ([59]).
    if (status === PERSON_STATUS.left && session && (session.role !== MEMBER_ROLE.admin || session.agentName)) {
      throw new ForbiddenError('Only an Admin, signed in themselves, can list the people who have left');
    }
    return ok({people: status === PERSON_STATUS.left ? await listPeopleWhoLeft(db, workspaceId) : await listActivePeople(db, workspaceId)});
  });
}

/** POST /api/people → 201 `{ person: Person }` */
export function POST(request: Request): Promise<Response> {
  return handle(request, async ({db, workspaceId, body}) => {
    const person = await createPerson(db, workspaceId, jsonObject<CreatePersonInput>(body));
    return created({person}, {kind: RESOURCE_KIND.person, id: person.id});
  });
}
