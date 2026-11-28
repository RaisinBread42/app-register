import {SCORE_CAUSE} from '@/lib/constants';
import {handle, jsonObject, ok} from '@/lib/api/http';
import type {AppDatabase} from '@/lib/db/client';
import {compareScoringVersions} from '@/lib/services/apps';
import {recordWorkspaceScores} from '@/lib/services/score-history';
import {getScoringVersion, setScoringVersion} from '@/lib/services/scoring-settings';

/** The workspace's scoring and the dry run: every active app scored by v1 and by v2. */
async function scoringSettings(db: AppDatabase, workspaceId: string) {
  return {version: await getScoringVersion(db, workspaceId), comparison: await compareScoringVersions(db, workspaceId)};
}

/** GET /api/settings/scoring → `{ version, comparison }` */
export function GET(request: Request): Promise<Response> {
  return handle(request, async ({db, workspaceId}) => ok(await scoringSettings(db, workspaceId)));
}

/**
 * PATCH /api/settings/scoring `{ version, note }` → as GET. Switching to v2 needs a note saying who approved it;
 * the switch is an audit event. Choosing the version already in use changes nothing, so a repeat is harmless and
 * no Idempotency-Key is needed.
 */
export function PATCH(request: Request): Promise<Response> {
  return handle(
    request,
    async ({db, workspaceId, body, actor}) => {
      await setScoringVersion(db, workspaceId, jsonObject<{version?: unknown; note?: unknown}>(body), actor);
      // [33] Every app's new score goes into its history, naming the switch as the cause (no change records nothing).
      await recordWorkspaceScores(db, workspaceId, SCORE_CAUSE.scoringChange);
      return ok(await scoringSettings(db, workspaceId));
    },
    {isSafeToRepeat: true, isAdminOnly: true},
  );
}
