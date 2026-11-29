import {handle, ok} from '@/lib/api/http';
import {syncAllRepositories} from '@/lib/services/source-sync';

/** POST /api/sources/sync → `{ sync: { synced, failed } }` ([42], Admin only): the daily job reads every linked repository, before the health refresh checks what it found. Safe to repeat. */
export function POST(request: Request): Promise<Response> {
  return handle(request, async ({db, workspaceId}) => ok({sync: await syncAllRepositories(db, workspaceId)}), {isAdminOnly: true, isSafeToRepeat: true});
}
