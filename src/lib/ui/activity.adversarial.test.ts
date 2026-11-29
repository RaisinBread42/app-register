import {describe, expect, it} from 'vitest';
import {APP_KIND, AUDIT_ACTION, RELATIONSHIP_TARGET, RELATIONSHIP_VERIFICATION} from '@/lib/constants';
import {createTestDb} from '@/lib/db/test-db';
import type {Actor} from '@/lib/services/actor';
import {createApp} from '@/lib/services/apps';
import {listAuditEvents} from '@/lib/services/notice-actions';
import {createPerson} from '@/lib/services/people';
import {addRelationship, removeRelationship} from '@/lib/services/relationships';
import type {AuditEvent} from './api-client';
import {activitySummary} from './activity';

/**
 * ADV44 (adversarial): how the Activity tab and Governance › History word the two new audit events ([44] AC3,
 * "keeps ... their audit history"). The events come from the real service and are read back as the API answers
 * them. Copy under test: AUDIT_ACTION_LABEL "recorded a relationship of" / "removed a relationship of" (an app).
 * Fictional data only.
 */

const ACTOR: Actor = {name: 'Morgan Admin', keyId: null};

describe('ADV44 relationship events in the activity line (adversarial)', () => {
  it('ADV44-31: "Morgan Admin recorded a relationship of Customer Portal", not "... of a notice on Customer Portal"', async () => {
    const t = await createTestDb();
    const ownerId = (await createPerson(t.db, t.workspaceId, {name: 'Avery Owner', email: 'avery@example.test'})).id;
    const portal = (await createApp(t.db, t.workspaceId, {name: 'Customer Portal', kind: APP_KIND.inHouse, ownerId})).id;
    const billing = (await createApp(t.db, t.workspaceId, {name: 'Billing Service', kind: APP_KIND.inHouse, ownerId})).id;
    const link = await addRelationship(t.db, t.workspaceId, portal, {targetKind: RELATIONSHIP_TARGET.app, targetAppId: billing, verification: RELATIONSHIP_VERIFICATION.person}, ACTOR);
    await removeRelationship(t.db, t.workspaceId, portal, link.id, ACTOR);
    const events = JSON.parse(JSON.stringify(await listAuditEvents(t.db, t.workspaceId, {appId: portal}))) as AuditEvent[];
    const lines = events.filter((event) => event.action === AUDIT_ACTION.relationshipAdded || event.action === AUDIT_ACTION.relationshipRemoved).map(activitySummary);
    // The line names the app right after the label (as for archive); it is not about a notice.
    expect(lines.sort().map((line) => line.startsWith('Morgan Admin recorded a relationship of Customer Portal') || line.startsWith('Morgan Admin removed a relationship of Customer Portal'))).toEqual([true, true]);
    expect(lines.filter((line) => line.includes('a notice'))).toEqual([]);
  }, 60_000);
});
