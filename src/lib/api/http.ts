import {createHash, timingSafeEqual} from 'node:crypto';
import {readBytesUpTo} from '@/lib/capped-body';
import {
  API_HEADER,
  BYTES_PER_MB,
  DAILY_JOB_CALL_DEADLINE_MS,
  DAILY_JOB_NOT_REACHED,
  DAILY_JOB_PART_ERRORS,
  DAILY_JOB_PART_FAILED,
  DAILY_JOB_SCOPE,
  ENV,
  SOURCE_NOT_READ,
  HTTP_STATUS,
  IDEMPOTENT_METHODS,
  HTTP_METHOD,
  MEMBER_ROLE,
  SESSION_TOKEN_PREFIX,
  type ApiKeyScope,
  type EntityAction,
  type MemberRole,
} from '@/lib/constants';
import {getDb, type AppDatabase} from '@/lib/db/client';
import {apiKeyActor, SYSTEM_ACTOR, userActor, type Actor} from '@/lib/services/actor';
import {authenticateApiKey} from '@/lib/services/api-keys';
import {recordAgentChange} from '@/lib/services/agent-connections';
import {assertEntityAccess, type EntityCaller} from '@/lib/services/legal-entities';
import {authenticateSession} from '@/lib/services/sessions';
import {listWorkspaceIds} from '@/lib/services/workspaces';
import {timeLeft} from '@/lib/source-read';
import {
  ConflictError,
  errorCode,
  ForbiddenError,
  IdempotencyConflictError,
  NotFoundError,
  PlanLimitError,
  RateLimitedError,
  SignInRefusedError,
  SourceUnavailableError,
  UnauthorizedError,
  ValidationError,
} from '@/lib/services/errors';
import {runOnce, type ApiResult, type WrittenResource} from '@/lib/services/idempotency';
import {replayBody} from './replay';

const BEARER_TOKEN = /^bearer\s+(\S+)$/i;
/** A sign-in or setup body is a few short fields; anything bigger is refused unread. */
const PUBLIC_BODY_MAX_BYTES = 16_384;

export type ApiContext = {
  db: AppDatabase;
  workspaceId: string;
  body: string;
  /** `null` = unrestricted key, or a signed-in user. Otherwise the key may only call routes that require one of these. */
  scopes: readonly ApiKeyScope[] | null;
  /** Who is acting, for the audit trail: the signed-in user ([37]) or the API key. */
  actor: Actor;
  /** [37] The signed-in user's session (token and role), or null when an API key is calling. */
  /** `agentName`: [59] the session is an AI agent's, acting for this user with fewer rights. */
  session: {id: string; token: string; userId: string; role: MemberRole; agentName: string | null} | null;
  /** [110] On the daily job's calls only: when the call stops starting work (DAILY_JOB_CALL_DEADLINE_MS after it began). */
  deadline?: Date;
};

/** `resource`: what a POST or PATCH answered about, so a repeat with the same Idempotency-Key can read it again. */
export function ok(body: unknown, resource?: WrittenResource): ApiResult {
  return {status: HTTP_STATUS.ok, body, resource};
}

export function created(body: unknown, resource?: WrittenResource): ApiResult {
  return {status: HTTP_STATUS.created, body, resource};
}

/** [39] A text body that is not JSON, such as a CSV export. */
export function text(body: string, contentType: string): ApiResult {
  return {status: HTTP_STATUS.ok, body, contentType};
}

/** [41] A file answer (a ZIP archive, [80] an icon): the bytes as they are, with their content type and any extra headers. */
export function file(body: Uint8Array, contentType: string, headers?: Record<string, string>): ApiResult {
  return {status: HTTP_STATUS.ok, body, contentType, headers};
}

/** [55] A file answered as a stream (the workspace export ZIP): the body is passed through, never buffered. */
export function stream(body: ReadableStream<Uint8Array>, contentType: string, headers?: Record<string, string>): ApiResult {
  return {status: HTTP_STATUS.ok, body, contentType, headers};
}

export function noContent(): ApiResult {
  return {status: HTTP_STATUS.noContent, body: null};
}

export type HandleOptions = {
  /**
   * A POST that is safe to repeat (a re-check, not a write of the caller's data):
   * it needs no Idempotency-Key and does not run inside a write transaction.
   */
  isSafeToRepeat?: boolean;
  /** Largest request body accepted, in bytes; a longer one is a 400 and is not read to the end. */
  maxBodyBytes?: number;
  /** [39] A file upload: bytes that are not UTF-8 are refused (400), never replaced. Needs `maxBodyBytes`. */
  isStrictUtf8?: boolean;
  /**
   * Slow follow-up work (outside calls) for a successful write. It runs after the
   * write has committed, never inside its transaction, and before the response is
   * sent. If it fails the write still stands; the failure is logged by name only.
   * It does not run again when a request is repeated with the same Idempotency-Key.
   */
  afterCommit?: (context: Omit<ApiContext, 'body'>, result: ApiResult) => Promise<unknown>;
  /**
   * Scope a restricted API key needs for this route. Unrestricted keys (no scope
   * rows) and signed-in users always pass. Restricted keys without this scope get
   * 403. Omit for routes that only unrestricted keys may call (people, alerts, key management).
   */
  requiredScope?: ApiKeyScope;
  /**
   * [37] Admin only: users, sources, API keys and notification rules. A signed-in
   * Member gets 403; so does a restricted key. Unrestricted keys (scripts, the daily job) pass.
   */
  isAdminOnly?: boolean;
  /**
   * [79] A change only an Admin may make, which an Admin's AI agent may also make on their behalf (recording access it
   * found). A signed-in Member, and a Member's agent, get 403. Restricted keys are refused by the missing scope.
   */
  isAdminRole?: boolean;
  /**
   * [59] Never for an AI agent's session, whatever its user may do: the user's own password, and answering or ending
   * agent connections (an agent could otherwise keep itself connected). Agents are also refused every Admin-only
   * route and every DELETE.
   */
  isRefusedToAgents?: boolean;
  /**
   * [110] One of the daily job's five calls (safe to repeat). The operator's job credential, the bearer equal to the
   * server's own APP_REGISTER_API_KEY, runs it for every workspace, one at a time (`forEveryWorkspace`). Every other
   * key and every session acts on its own workspace, as on any route. Either way the call has a deadline
   * (`ApiContext.deadline`), after which it starts no further workspace and no further outbound read.
   */
  isDailyJob?: boolean;
  /** [110] The order the operator's run takes the workspaces in (oldest first unless said): stalest first resumes a cut run. */
  workspaceOrder?: (db: AppDatabase) => Promise<string[]>;
  /**
   * [93] A CIMA route about one legal entity: its id (from the path) and what the route does to it. The server checks the
   * caller before anything runs (`assertEntityAccess`): the entity must be in the caller's workspace, and the caller must
   * be its tenant admin or hold a role on it that allows `action` (ENTITY_ACTION_ROLES). No role on it reads like an unknown
   * id (404); a role that does not allow the action is a 403. AI agents and restricted keys are refused (`entityCaller`).
   * Every CIMA route sets this; what only a tenant admin may do sets `isAdminOnly` as well.
   */
  entity?: {id: string; action: EntityAction};
};

/**
 * Every API route goes through here:
 * 1. a bearer API key picks the workspace (401 without one);
 * 2. a restricted key without the route's scope is refused with 403;
 * 3. POST and PATCH run at most once per Idempotency-Key; a repeat answers with the
 *    first status and the resource as it is now (`replayBody`);
 * 4. service errors become `{ error }` responses.
 * [110] Except on the daily job's calls (`isDailyJob`), where the operator's job credential runs the work for every
 * workspace instead.
 */
export async function handle(
  request: Request,
  run: (context: ApiContext) => Promise<ApiResult>,
  options: HandleOptions = {},
): Promise<Response> {
  try {
    const db = getDb();
    const deadline = options.isDailyJob ? new Date(Date.now() + DAILY_JOB_CALL_DEADLINE_MS) : undefined;
    if (deadline && (await isOperatorCredential(db, request))) {
      const body = await readBody(request, options.maxBodyBytes, options.isStrictUtf8);
      const workspaceIds = await (options.workspaceOrder ?? listWorkspaceIds)(db);
      return toResponse(await forEveryWorkspace(workspaceIds, deadline, (workspaceId) => run({db, workspaceId, body, scopes: null, actor: SYSTEM_ACTOR, session: null, deadline})));
    }
    const auth = await authenticate(db, request);
    assertScope(auth.scopes, options.requiredScope);
    if ((options.isAdminOnly || options.isAdminRole) && auth.session && auth.session.role !== MEMBER_ROLE.admin) {
      throw new ForbiddenError('Only an Admin can do that');
    }
    if (auth.session?.agentName && (options.isAdminOnly || options.isRefusedToAgents || request.method === HTTP_METHOD.delete)) {
      throw new ForbiddenError('An AI agent cannot do that: sign in and do it yourself');
    }
    if (options.entity) {
      await assertEntityAccess(db, auth.workspaceId, options.entity.id, entityCaller(auth), options.entity.action);
    }
    const body = await readBody(request, options.maxBodyBytes, options.isStrictUtf8);
    const {actor, session} = auth;
    const context: ApiContext = {db, workspaceId: auth.workspaceId, body, scopes: auth.scopes, actor, session, deadline};
    const isWrite = (IDEMPOTENT_METHODS as readonly string[]).includes(request.method);
    const followUp = async (result: ApiResult) => {
      if (!options.afterCommit) {
        return;
      }
      await options.afterCommit({db, workspaceId: auth.workspaceId, scopes: auth.scopes, actor, session}, result).catch((error: unknown) => {
        console.error('API follow-up failed', {name: (error as Error | undefined)?.name, code: errorCode(error)});
      });
    };
    const url = new URL(request.url);
    // [59] Every change an AI agent saves is an audit event, in the same transaction as the change.
    const recordIfAgent = async (writer: AppDatabase) => {
      if (session?.agentName) {
        await recordAgentChange(writer, auth.workspaceId, session.userId, actor, `${request.method} ${url.pathname}`);
      }
    };
    if (!isWrite || options.isSafeToRepeat) {
      const result = await run(context);
      // [42] A write that is safe to repeat runs its follow-up too (a sync's dependency check), once it has committed.
      if (isWrite) {
        await recordIfAgent(db);
        await followUp(result);
      }
      return toResponse(result);
    }
    const once = await runOnce(
      db,
      auth.workspaceId,
      request.headers.get(API_HEADER.idempotencyKey),
      {method: request.method, path: url.pathname + url.search, body},
      async (tx) => {
        const result = await run({db: tx, workspaceId: auth.workspaceId, body, scopes: auth.scopes, actor, session});
        await recordIfAgent(tx);
        return result;
      },
    );
    if (once.isReplay) {
      return toResponse({status: once.status, body: await replayBody(db, auth.workspaceId, once.resource, session?.userId ?? null)});
    }
    await followUp(once.result);
    return toResponse(once.result);
  } catch (error) {
    return errorResponse(error);
  }
}

/**
 * [84] Whether the caller has an Admin's full rights, as an Admin-only route lets through: an Admin signed in themselves,
 * or an unrestricted key. A Member, an AI agent and a restricted key do not.
 */
export function hasAdminRights({scopes, session}: Pick<ApiContext, 'scopes' | 'session'>): boolean {
  if (scopes !== null) {
    return false;
  }
  return !session || (session.role === MEMBER_ROLE.admin && !session.agentName);
}

/** [81] The session of a person signed in themselves: an API key or an AI agent's session is refused (403). */
export function signedInPerson(session: ApiContext['session']): NonNullable<ApiContext['session']> {
  if (!session || session.agentName) {
    throw new ForbiddenError('Only a person signed in to App Register can do that, not an API key or an AI agent');
  }
  return session;
}

/**
 * [93] Who asks for CIMA records (C1): a workspace Admin, or an unrestricted API key (an Admin's script, the daily job),
 * is the tenant admin of every entity; any other signed-in person goes by their entity roles. An AI agent's session and a
 * restricted API key are refused: CIMA has no key scope, and an agent never acts as a tenant admin.
 */
export function entityCaller({session, scopes}: Pick<ApiContext, 'session' | 'scopes'>): EntityCaller {
  if (session?.agentName) {
    throw new ForbiddenError('An AI agent cannot read or change CIMA records: sign in and do it yourself');
  }
  if (!session) {
    assertScope(scopes, undefined);
    return {userId: null, isTenantAdmin: true};
  }
  return {userId: session.userId, isTenantAdmin: session.role === MEMBER_ROLE.admin};
}

/**
 * [97] Who reads CIMA records shown beside other data (a leaver's footprint): as `entityCaller`, except that an AI agent
 * or a restricted key is not refused, it reads no entity's records.
 */
export function entityReader({session, scopes}: Pick<ApiContext, 'session' | 'scopes'>): EntityCaller {
  const mayReadNone = Boolean(session?.agentName) || (!session && scopes !== null);
  return mayReadNone ? {userId: null, isTenantAdmin: false} : entityCaller({session, scopes});
}

/** Refuses a restricted key that lacks `requiredScope`. Unrestricted keys always pass. */
export function assertScope(
  scopes: readonly ApiKeyScope[] | null,
  requiredScope: ApiKeyScope | undefined,
): void {
  if (scopes === null) {
    return;
  }
  if (!requiredScope || !scopes.includes(requiredScope)) {
    throw new ForbiddenError('This API key does not allow that action');
  }
}

/** The request body as a plain JSON object, or a 400. */
export function jsonObject<T>(body: string): T {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    throw new ValidationError('Request body must be JSON');
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new ValidationError('Request body must be a JSON object');
  }
  return parsed as T;
}

/**
 * The body as text. With a cap, an oversized body is refused from its Content-Length or as soon as too much has
 * arrived. With `isStrictUtf8` ([39] a file upload), bytes that are not UTF-8 are a 400 instead of being replaced.
 */
async function readBody(request: Request, maxBytes?: number, isStrictUtf8 = false): Promise<string> {
  if (maxBytes === undefined) {
    return request.text();
  }
  const isDeclaredTooLarge = Number(request.headers.get(API_HEADER.contentLength)) > maxBytes;
  const bytes = isDeclaredTooLarge ? null : await readBytesUpTo(request, maxBytes);
  if (bytes === null) {
    throw new ValidationError(`The request body is larger than ${maxBytes / BYTES_PER_MB} MB`);
  }
  if (!isStrictUtf8) {
    return Buffer.from(bytes).toString();
  }
  try {
    return new TextDecoder('utf-8', {fatal: true}).decode(bytes);
  } catch {
    throw new ValidationError('The file is not UTF-8 text: save it as CSV UTF-8 and try again');
  }
}

/**
 * [89] For a route that checks rights on each call it makes (MCP): the 401 a request without a valid session or API key
 * gets from every route, or null when its token is good. Nothing else runs here.
 */
export async function refuseSignedOut(request: Request): Promise<Response | null> {
  try {
    await authenticate(getDb(), request);
    return null;
  } catch (error) {
    return errorResponse(error);
  }
}

/**
 * [110] The operator's job credential: the bearer token equal to the server's own APP_REGISTER_API_KEY, compared in
 * constant time, that is still an active full-access key, so revoking or expiring it stops this path too. Never while
 * the server's value is unset or empty.
 */
async function isOperatorCredential(db: AppDatabase, request: Request): Promise<boolean> {
  const expected = process.env[ENV.apiKey];
  const match = BEARER_TOKEN.exec(request.headers.get(API_HEADER.authorization) ?? '');
  if (!expected || !match || !sameSecret(match[1], expected)) {
    return false;
  }
  return (await authenticateApiKey(db, match[1]))?.scopes === null;
}

/** Constant-time compare: hashing first makes both sides the same length. */
function sameSecret(a: string, b: string): boolean {
  const digest = (value: string) => createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(a), digest(b));
}

/**
 * [110] One workspace's part of a daily job call, by id only: its own answer, or what its own call would have answered
 * when it failed (the status and the message, as `errorResponse` gives them) with the error's name.
 */
type WorkspaceRun =
  | {workspaceId: string; isOk: true; answer: unknown}
  | {workspaceId: string; isOk: false; status: number; error: string; message: string; answer?: unknown};

/** [110] What a workspace's entry says when the call's deadline passed before its turn. */
const NOT_REACHED_MESSAGE = 'Not started: the call reached its deadline first';

/**
 * [110] Where an answer says the call's deadline left work undone: each "notRead" marker by its path, and each
 * `notRead` count above 0 by its parent's path with the count (the count's key has the marker's name).
 */
function notReadIn(value: unknown, path: string): string[] {
  if (value === SOURCE_NOT_READ) {
    return [path];
  }
  if (typeof value !== 'object' || value === null) {
    return [];
  }
  return Object.entries(value).flatMap(([key, inner]) => {
    if (key === SOURCE_NOT_READ) {
      return typeof inner === 'number' && inner > 0 ? [`${path} (${inner})`] : [];
    }
    return notReadIn(inner, path === '' ? key : `${path}.${key}`);
  });
}

/** [102] Where an answer counts parts of its work that failed (`errors` above 0): each by its parent's path with the count. */
function failedPartsIn(value: unknown, path: string): string[] {
  if (typeof value !== 'object' || value === null) {
    return [];
  }
  return Object.entries(value).flatMap(([key, inner]) => {
    if (key === DAILY_JOB_PART_ERRORS && typeof inner === 'number') {
      return inner > 0 ? [`${path} (${inner})`] : [];
    }
    return failedPartsIn(inner, path === '' ? key : `${path}.${key}`);
  });
}

/**
 * [110] Runs a daily job call's work for each workspace in `workspaceIds`, one after another. An error in one is logged
 * by workspace id, name and code only, and the others still run. Once `deadline` has passed no further workspace is
 * started, and a workspace whose answer says the deadline left work undone is not done either: both read `NotReached`
 * (503). [102] A workspace whose answer counts parts that failed reads `PartFailed` (500), with its answer. The answer is 500 when any workspace failed or was not reached, so the job fails visibly. It says
 * `scope: all` and how many workspaces it covered, so the job's log shows the operator path.
 */
async function forEveryWorkspace(workspaceIds: string[], deadline: Date, work: (workspaceId: string) => Promise<ApiResult>): Promise<ApiResult> {
  const runs: WorkspaceRun[] = [];
  for (const workspaceId of workspaceIds) {
    if (timeLeft(deadline) === 0) {
      runs.push({workspaceId, isOk: false, status: HTTP_STATUS.serviceUnavailable, error: DAILY_JOB_NOT_REACHED, message: NOT_REACHED_MESSAGE});
      continue;
    }
    try {
      const answer = (await work(workspaceId)).body;
      const notRead = notReadIn(answer, '');
      const failedParts = failedPartsIn(answer, '');
      if (failedParts.length > 0) {
        runs.push({workspaceId, isOk: false, status: HTTP_STATUS.serverError, error: DAILY_JOB_PART_FAILED, message: `Part of its work failed: ${failedParts.join(', ')}`, answer});
        continue;
      }
      runs.push(
        notRead.length === 0
          ? {workspaceId, isOk: true, answer}
          : {workspaceId, isOk: false, status: HTTP_STATUS.serviceUnavailable, error: DAILY_JOB_NOT_REACHED, message: `Stopped by the call's deadline: ${notRead.join(', ')}`},
      );
    } catch (error) {
      const {name = 'Error'} = (error ?? {}) as {name?: string};
      console.error('Daily job failed for a workspace', {workspaceId, name, code: errorCode(error)});
      const answered = errorResponse(error);
      const {error: message} = (await answered.json()) as {error: string};
      runs.push({workspaceId, isOk: false, status: answered.status, error: name, message});
    }
  }
  const notReached = runs.filter((run) => !run.isOk && run.error === DAILY_JOB_NOT_REACHED).length;
  if (notReached > 0) {
    console.error('Daily job call reached its deadline', {notReached});
  }
  const isAllOk = runs.every((run) => run.isOk);
  const body = {scope: DAILY_JOB_SCOPE.all, workspaceCount: runs.length, workspaces: runs};
  return {status: isAllOk ? HTTP_STATUS.ok : HTTP_STATUS.serverError, body};
}

/** The bearer token is a signed-in user's session ([37]) or an API key; either picks the workspace. */
async function authenticate(
  db: AppDatabase,
  request: Request,
): Promise<{workspaceId: string; scopes: readonly ApiKeyScope[] | null; actor: Actor; session: ApiContext['session']}> {
  const match = BEARER_TOKEN.exec(request.headers.get(API_HEADER.authorization) ?? '');
  if (!match) {
    throw new UnauthorizedError('Send an API key or a session token as: Authorization: Bearer <token>');
  }
  const token = match[1];
  if (token.startsWith(SESSION_TOKEN_PREFIX)) {
    const session = await authenticateSession(db, token);
    if (!session) {
      throw new UnauthorizedError('Your session has ended: sign in again');
    }
    return {
      workspaceId: session.workspaceId,
      scopes: null,
      // [59] An agent's changes are recorded as its user's, naming the agent: "Ada Admin via Claude".
      actor: userActor(session.agentName ? `${session.userName} via ${session.agentName}` : session.userName, session.userId),
      session: {id: session.sessionId, token, userId: session.userId, role: session.role, agentName: session.agentName},
    };
  }
  const auth = await authenticateApiKey(db, token);
  if (!auth) {
    throw new UnauthorizedError('Invalid, revoked or expired API key');
  }
  return {workspaceId: auth.workspaceId, scopes: auth.scopes, actor: apiKeyActor(auth.keyName, auth.keyId), session: null};
}

/**
 * [37] The few routes anyone may call without a token (signing in, first-run setup, [91] the free stack check):
 * the body is read (up to `maxBodyBytes`) and errors are answered as everywhere else, with no workspace.
 */
export async function handlePublic(
  request: Request,
  run: (context: {db: AppDatabase; body: string}) => Promise<ApiResult>,
  maxBodyBytes = PUBLIC_BODY_MAX_BYTES,
): Promise<Response> {
  try {
    return toResponse(await run({db: getDb(), body: await readBody(request, maxBodyBytes)}));
  } catch (error) {
    return errorResponse(error);
  }
}

function toResponse(result: ApiResult): Response {
  if (result.status === HTTP_STATUS.noContent) {
    return new Response(null, {status: result.status});
  }
  if (result.contentType) {
    // [55] A streamed file (workspace export): pass the body through. [41]/[80] buffered bytes are copied once into the Response.
    const body =
      result.body instanceof ReadableStream
        ? result.body
        : result.body instanceof Uint8Array
          ? new Uint8Array(result.body)
          : String(result.body);
    return new Response(body, {status: result.status, headers: {...result.headers, [API_HEADER.contentType]: result.contentType}});
  }
  return Response.json(result.body, {status: result.status, headers: result.headers});
}

/**
 * Maps service errors to `{ error }` responses. Unexpected errors are logged by
 * name and code only: database messages can quote the row, including emails.
 */
function errorResponse(error: unknown): Response {
  if (error instanceof ValidationError) {
    return Response.json({error: error.message}, {status: HTTP_STATUS.badRequest});
  }
  if (error instanceof UnauthorizedError) {
    return Response.json(
      {error: error.message},
      {status: HTTP_STATUS.unauthorized, headers: {[API_HEADER.wwwAuthenticate]: 'Bearer'}},
    );
  }
  if (error instanceof SignInRefusedError) {
    return Response.json(
      {error: error.message, code: error.code, ...(error.email ? {email: error.email, invitations: error.invitations, reference: error.reference} : {})},
      {status: HTTP_STATUS.forbidden},
    );
  }
  if (error instanceof PlanLimitError) {
    return Response.json({error: error.message, code: error.code}, {status: HTTP_STATUS.forbidden});
  }
  if (error instanceof ForbiddenError) {
    return Response.json({error: error.message}, {status: HTTP_STATUS.forbidden});
  }
  if (error instanceof NotFoundError) {
    return Response.json({error: error.message}, {status: HTTP_STATUS.notFound});
  }
  if (error instanceof RateLimitedError) {
    return Response.json({error: error.message}, {status: HTTP_STATUS.tooManyRequests, headers: {[API_HEADER.retryAfter]: String(error.retryAfterSeconds)}});
  }
  if (error instanceof ConflictError) {
    return Response.json({error: error.message}, {status: HTTP_STATUS.conflict});
  }
  if (error instanceof IdempotencyConflictError) {
    return Response.json({error: error.message}, {status: HTTP_STATUS.unprocessable});
  }
  if (error instanceof SourceUnavailableError) {
    return Response.json({error: error.message}, {status: HTTP_STATUS.serviceUnavailable});
  }
  // The name and the database code only: a failed query's message holds its SQL and values, which can be personal data.
  const {name} = (error ?? {}) as {name?: string};
  console.error('API request failed', {name, code: errorCode(error)});
  return Response.json({error: 'Internal error'}, {status: HTTP_STATUS.serverError});
}
