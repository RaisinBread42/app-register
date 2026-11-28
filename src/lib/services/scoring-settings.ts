import {eq} from 'drizzle-orm';
import {DEFAULT_SCORING_VERSION, SCORING_VERSIONS, type ScoringVersion} from '@/lib/constants';
import type {AppDatabase} from '@/lib/db/client';
import {workspaces} from '@/lib/db/schema';
import {ValidationError} from './errors';

/**
 * [32] Which health scoring a workspace shows (docs/product/scoring.md). v1 is the
 * default; v2 needs a stakeholder's approval before it is turned on in UAT or PROD.
 */
export async function getScoringVersion(db: AppDatabase, workspaceId: string): Promise<ScoringVersion> {
  const [row] = await db.select({version: workspaces.scoringVersion}).from(workspaces).where(eq(workspaces.id, workspaceId));
  return row?.version ?? DEFAULT_SCORING_VERSION;
}

/** Switches the workspace's scoring. Every score is worked out again when it is next read; nothing stored changes. */
export async function setScoringVersion(db: AppDatabase, workspaceId: string, input: {version?: unknown}): Promise<ScoringVersion> {
  const version = SCORING_VERSIONS.find((candidate) => candidate === input.version);
  if (!version) {
    throw new ValidationError(`version: choose ${SCORING_VERSIONS.join(' or ')}`);
  }
  await db.update(workspaces).set({scoringVersion: version}).where(eq(workspaces.id, workspaceId));
  return version;
}
