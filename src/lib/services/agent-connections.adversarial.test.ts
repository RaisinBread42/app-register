import {beforeEach, describe, expect, it} from 'vitest';
import {AGENT_DECISION, AGENT_PICKUP_STATUS, AGENT_REQUEST_MINUTES, MEMBER_ROLE} from '@/lib/constants';
import {newId} from '@/lib/db/ids';
import {agentConnections, workspaces} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {SYSTEM_ACTOR, userActor} from './actor';
import {decideAgentRequest, getAgentRequest, listAgentSessions, pickUpAgentSession, startAgentRequest} from './agent-connections';
import {addUser, createFirstAdmin} from './users';

/** [59] Adversarial: the request's lifecycle at its edges. Fictional data only. */

const SETUP = 'the-old-shared-ui-password';
const NOW = new Date('2026-11-29T09:00:00Z');
const minutes = (count: number) => new Date(NOW.getTime() + count * 60_000);

describe('[59] adversarial: AI agent requests', () => {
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

  it('ADV59-6: a double click on Approve (two answers at the same moment, the same way) is not an error, as the service promises', async () => {
    const request = await startAgentRequest(t.db, {agentName: 'Claude'}, NOW);
    const approve = () => decideAgentRequest(t.db, workspaceId, admin, request.userCode, {decision: AGENT_DECISION.approve}, actor, minutes(1));
    const results = await Promise.allSettled([approve(), approve()]);
    expect(results.map((result) => (result.status === 'fulfilled' ? result.value.status : String(result.reason)))).toEqual([AGENT_PICKUP_STATUS.approved, AGENT_PICKUP_STATUS.approved]);
  });

  it('ADV59-7: an approved request nobody collected in time reads as expired on the approval page, as the agent is told (schema: requests expire whatever their status)', async () => {
    const request = await startAgentRequest(t.db, {agentName: 'Claude'}, NOW);
    await decideAgentRequest(t.db, workspaceId, admin, request.userCode, {decision: AGENT_DECISION.approve}, actor, minutes(1));
    const late = minutes(AGENT_REQUEST_MINUTES + 1);
    const agentIsTold = (await pickUpAgentSession(t.db, {pollToken: request.pollToken}, late)).status;
    const pageShows = (await getAgentRequest(t.db, request.userCode, {userId: admin.userId, workspaceId}, late)).status;
    // The page renders "Claude is connected ... It stays connected for 60 minutes" for `approved`.
    expect({agentIsTold, pageShows}).toEqual({agentIsTold: AGENT_PICKUP_STATUS.expired, pageShows: AGENT_PICKUP_STATUS.expired});
  });

  it('ADV59-8: an agent name with a control character is refused, C1 controls included (the rule says "no control characters")', async () => {
    // U+0085 NEXT LINE and U+009B CSI are Unicode control characters (category Cc), like U+0007 which is refused.
    const attempts = ['Claude\u0085Morgan Admin approved nothing', 'Claude\u009b2J'];
    const outcomes = await Promise.all(attempts.map((agentName) => startAgentRequest(t.db, {agentName}, NOW).then(() => 'accepted', (error: Error) => error.message)));
    expect(outcomes).toEqual(attempts.map(() => expect.stringMatching(/agentName/)));
  });

  it('ADV59-9 (decided, D23): an approved request the agent has not collected yet is neither listed nor withdrawn; it lapses after its 10 minutes', async () => {
    const request = await startAgentRequest(t.db, {agentName: 'Claude'}, NOW);
    await decideAgentRequest(t.db, workspaceId, admin, request.userCode, {decision: AGENT_DECISION.approve}, actor, minutes(1));
    // The user realises it was not their agent: nothing to disconnect, and denying is refused.
    expect(await listAgentSessions(t.db, workspaceId, admin, minutes(2))).toEqual([]);
    await expect(decideAgentRequest(t.db, workspaceId, admin, request.userCode, {decision: AGENT_DECISION.deny}, actor, minutes(2))).rejects.toThrow(/already answered/);
    // Nine minutes later whoever holds the poll secret still collects a 60-minute session.
    expect((await pickUpAgentSession(t.db, {pollToken: request.pollToken}, minutes(AGENT_REQUEST_MINUTES - 0.5))).status).toBe(AGENT_PICKUP_STATUS.approved);
  });

  it('ADV59-10 (fixed): someone else opening a request another workspace already approved is told it was not their answer', async () => {
    const other = newId();
    await t.db.insert(workspaces).values({id: other, name: 'Fabrikam', slug: 'fabrikam'});
    const quinnId = await addUser(t.db, other, {name: 'Quinn Admin', email: 'quinn@example.test', password: 'a long enough password', role: MEMBER_ROLE.admin}, SYSTEM_ACTOR);
    const request = await startAgentRequest(t.db, {agentName: 'Claude'}, NOW);
    // Quinn (who saw the code) approves first, in Fabrikam; Morgan, whose agent it is, then opens the link.
    await decideAgentRequest(t.db, other, {userId: quinnId, role: MEMBER_ROLE.admin}, request.userCode, {decision: AGENT_DECISION.approve}, userActor('Quinn Admin', quinnId), minutes(1));
    const seenByMorgan = await getAgentRequest(t.db, request.userCode, {userId: admin.userId, workspaceId}, minutes(2));
    // Morgan's page warns that someone else answered, instead of "Claude is connected".
    expect(seenByMorgan).toMatchObject({status: AGENT_PICKUP_STATUS.approved, isAnsweredByYou: false});
    expect(await listAgentSessions(t.db, workspaceId, admin, minutes(2))).toEqual([]);
  });

  it('ADV59-11 (follow-up #113): anyone, with no token, can create request rows without limit, and expired ones are never removed', async () => {
    for (let i = 0; i < 200; i++) {
      await startAgentRequest(t.db, {agentName: `Flood ${i}`}, NOW);
    }
    const rows = await t.db.select({id: agentConnections.id}).from(agentConnections);
    expect(rows).toHaveLength(200);
  });
});
