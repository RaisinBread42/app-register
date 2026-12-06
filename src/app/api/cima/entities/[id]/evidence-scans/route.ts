import {ENTITY_ACTION} from '@/lib/constants';
import {handle, ok} from '@/lib/api/http';
import {configuredScanner} from '@/lib/clamav';
import {scanPendingEvidence} from '@/lib/services/cima-evidence';

/**
 * POST /api/cima/entities/:id/evidence-scans → `{ scan: { isScannerSetUp, scanned, clean, infected, failed, waiting } }`
 * ([95], AC3): the compliance owner or a contributor scans the entity's files still waiting. With no scanner set up
 * (CLAMAV_ADDRESS), nothing is scanned and every file keeps waiting. Safe to repeat.
 */
export async function POST(request: Request, {params}: {params: Promise<{id: string}>}): Promise<Response> {
  const {id} = await params;
  return handle(request, async ({db, workspaceId}) => ok({scan: await scanPendingEvidence(db, workspaceId, id, configuredScanner())}), {
    entity: {id, action: ENTITY_ACTION.record},
    isSafeToRepeat: true,
  });
}
