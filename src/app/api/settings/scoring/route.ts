import {handle, jsonObject, ok} from '@/lib/api/http';
import type {AppDatabase} from '@/lib/db/client';
import {compareScoringVersions} from '@/lib/services/apps';
import {getScoringVersion, setScoringVersion} from '@/lib/services/scoring-settings';

/** The workspace's scoring and the dry run: every active app scored by v1 and by v2. */
async function scoringSettings(db: AppDatabase, workspaceId: string) {
  return {version: await getScoringVersion(db, workspaceId), comparison: await compareScoringVersions(db, workspaceId)};
}

/** GET /api/settings/scoring → `{ version, comparison }` */
export function GET(request: Request): Promise<Response> {
  return handle(request, async ({db, workspaceId}) => ok(await scoringSettings(db, workspaceId)));
}

/** PATCH /api/settings/scoring `{ version }` → as GET. It sets a value, so repeating it is safe (no Idempotency-Key needed). */
export function PATCH(request: Request): Promise<Response> {
  return handle(
    request,
    async ({db, workspaceId, body}) => {
      await setScoringVersion(db, workspaceId, jsonObject<{version?: unknown}>(body));
      return ok(await scoringSettings(db, workspaceId));
    },
    {isSafeToRepeat: true},
  );
}
