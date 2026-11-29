import {eq} from 'drizzle-orm';
import {beforeEach, describe, expect, it} from 'vitest';
import {AGENT_DECISION, AGENT_PICKUP_STATUS, AGENT_REQUEST_MINUTES, AGENT_SESSION_MINUTES, AUDIT_ACTION, MEMBER_ROLE} from '@/lib/constants';
import {agentConnections, auditEvents, userSessions} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {sha256Hex} from '@/lib/hash';
import {userActor} from './actor';
import {decideAgentRequest, getAgentRequest, listAgentSessions, pickUpAgentSession, revokeAgentSession, startAgentRequest} from './agent-connections';
import {authenticateSession} from './sessions';
import {createFirstAdmin} from './users';

/** [59] An AI agent's connection: asked for, approved in the browser, picked up once, short-lived. Fictional data only. */

const SETUP = 'the-old-shared-ui-password';
const NOW = new Date('2026-11-29T09:00:00Z');
const minutes = (count: number) => new Date(NOW.getTime() + count * 60_000);

describe('[59] AI agent connections', () => {
  let t: TestDb;
  let workspaceId: string;
  let admin: {userId: string; role: typeof MEMBER_ROLE.admin};
  let actor: ReturnType<typeof userActor>;

  beforeEach(async () => {
    t = await createTestDb();
    const first = await createFirstAdmin(t.db, {setupPassword: SETUP, name: 'Morgan Admin', email: 'morgan@example.test', password: 'a long enough password'}, SETUP);
    workspaceId = first.workspaceId;
    admin = {userId: first.userId, role: MEMBER_ROLE.admin};
    actor = userActor('Morgan Admin', first.userId);
  });

  it('AC2: an agent gets a session only after a signed-in user approves its code, and only once; it acts as that user for an hour', async () => {
    const request = await startAgentRequest(t.db, {agentName: 'Claude'}, NOW);
    expect(request.userCode).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(await pickUpAgentSession(t.db, {pollToken: request.pollToken}, minutes(1))).toEqual({status: AGENT_PICKUP_STATUS.pending});

    await decideAgentRequest(t.db, workspaceId, admin, request.userCode.toLowerCase().replace('-', ''), {decision: AGENT_DECISION.approve}, actor, minutes(2));
    const pickup = await pickUpAgentSession(t.db, {pollToken: request.pollToken}, minutes(3));
    expect(pickup).toMatchObject({status: AGENT_PICKUP_STATUS.approved, expiresAt: minutes(3 + AGENT_SESSION_MINUTES)});
    expect(await authenticateSession(t.db, pickup.token!, minutes(4))).toMatchObject({workspaceId, userId: admin.userId, agentName: 'Claude'});
    expect(await authenticateSession(t.db, pickup.token!, minutes(3 + AGENT_SESSION_MINUTES))).toBeNull();
    expect(await pickUpAgentSession(t.db, {pollToken: request.pollToken}, minutes(5))).toEqual({status: AGENT_PICKUP_STATUS.delivered});

    // Only hashes are stored: the poll secret and the token appear nowhere.
    const stored = JSON.stringify([await t.db.select().from(agentConnections), await t.db.select().from(userSessions)]);
    expect(stored).not.toContain(request.pollToken);
    expect(stored).not.toContain(pickup.token);
    expect(stored).toContain(sha256Hex(pickup.token!));
    const [event] = await t.db.select().from(auditEvents).where(eq(auditEvents.action, AUDIT_ACTION.agentApproved));
    expect(event).toMatchObject({toValue: 'Claude', actor: 'Morgan Admin'});
  });

  it('AC2: a denied request, or one nobody answered in time, gives no session; an expired one cannot be approved', async () => {
    const denied = await startAgentRequest(t.db, {}, NOW);
    await decideAgentRequest(t.db, workspaceId, admin, denied.userCode, {decision: AGENT_DECISION.deny}, actor, minutes(1));
    expect(await pickUpAgentSession(t.db, {pollToken: denied.pollToken}, minutes(2))).toEqual({status: AGENT_PICKUP_STATUS.denied});

    const late = await startAgentRequest(t.db, {}, NOW);
    expect((await getAgentRequest(t.db, late.userCode, {userId: admin.userId, workspaceId}, minutes(AGENT_REQUEST_MINUTES))).status).toBe(AGENT_PICKUP_STATUS.expired);
    await expect(decideAgentRequest(t.db, workspaceId, admin, late.userCode, {decision: AGENT_DECISION.approve}, actor, minutes(AGENT_REQUEST_MINUTES))).rejects.toThrow(/expired/);
    expect(await pickUpAgentSession(t.db, {pollToken: late.pollToken}, minutes(AGENT_REQUEST_MINUTES))).toEqual({status: AGENT_PICKUP_STATUS.expired});

    // Approved, but never collected in time: also no session.
    const uncollected = await startAgentRequest(t.db, {}, NOW);
    await decideAgentRequest(t.db, workspaceId, admin, uncollected.userCode, {decision: AGENT_DECISION.approve}, actor, minutes(1));
    expect(await pickUpAgentSession(t.db, {pollToken: uncollected.pollToken}, minutes(AGENT_REQUEST_MINUTES + 1))).toEqual({status: AGENT_PICKUP_STATUS.expired});
    expect(await t.db.select().from(userSessions).where(eq(userSessions.agentName, 'AI agent'))).toEqual([]);
  });

  it('AC4: the user sees their agent sessions and revoking one ends it at once, as an audit event; a repeat changes nothing', async () => {
    const request = await startAgentRequest(t.db, {agentName: 'Claude'}, NOW);
    await decideAgentRequest(t.db, workspaceId, admin, request.userCode, {decision: AGENT_DECISION.approve}, actor, minutes(1));
    const {token} = await pickUpAgentSession(t.db, {pollToken: request.pollToken}, minutes(2));
    const [listed] = await listAgentSessions(t.db, workspaceId, admin, minutes(3));
    expect(listed).toMatchObject({agentName: 'Claude', userName: 'Morgan Admin'});
    await revokeAgentSession(t.db, workspaceId, admin, listed.id, actor, minutes(4));
    await revokeAgentSession(t.db, workspaceId, admin, listed.id, actor, minutes(5));
    expect(await authenticateSession(t.db, token!, minutes(5))).toBeNull();
    expect(await listAgentSessions(t.db, workspaceId, admin, minutes(5))).toEqual([]);
    expect(await t.db.select().from(auditEvents).where(eq(auditEvents.action, AUDIT_ACTION.agentRevoked))).toHaveLength(1);
  });

  it('an unknown or malformed code, a long or control-character agent name, and an unknown poll secret are refused', async () => {
    await expect(getAgentRequest(t.db, 'ZZZZ-ZZZZ', {userId: admin.userId, workspaceId}, NOW)).rejects.toThrow(/No agent request has that code/);
    await expect(getAgentRequest(t.db, "'; drop table users; --", {userId: admin.userId, workspaceId}, NOW)).rejects.toThrow(/No agent request has that code/);
    await expect(startAgentRequest(t.db, {agentName: 'x'.repeat(61)}, NOW)).rejects.toThrow(/agentName/);
    await expect(startAgentRequest(t.db, {agentName: 'Claude\u0007'}, NOW)).rejects.toThrow(/agentName/);
    await expect(pickUpAgentSession(t.db, {pollToken: 'not-a-real-secret'}, NOW)).rejects.toThrow(/Unknown request/);
    await expect(pickUpAgentSession(t.db, {}, NOW)).rejects.toThrow(/Unknown request/);
  });

  it('a request answered once cannot be answered differently later; answering the same way again is not an error', async () => {
    const request = await startAgentRequest(t.db, {}, NOW);
    await decideAgentRequest(t.db, workspaceId, admin, request.userCode, {decision: AGENT_DECISION.deny}, actor, minutes(1));
    await expect(decideAgentRequest(t.db, workspaceId, admin, request.userCode, {decision: AGENT_DECISION.deny}, actor, minutes(2))).resolves.toMatchObject({status: AGENT_PICKUP_STATUS.denied});
    await expect(decideAgentRequest(t.db, workspaceId, admin, request.userCode, {decision: AGENT_DECISION.approve}, actor, minutes(2))).rejects.toThrow(/already answered/);
  });
});
