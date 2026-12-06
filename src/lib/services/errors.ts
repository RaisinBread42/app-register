import {PG_ERROR_CODE, type PlanLimitErrorCode, type SignInError} from '@/lib/constants';
import type {MyInvitation} from './workspaces';

/** Bad input from the caller: the API answers 400 with the message. */
export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ValidationError';
  }
}

/** Unknown id, or an id from another workspace: the API answers 404. */
export class NotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NotFoundError';
  }
}

/** The request no longer fits what is stored (something changed it meanwhile): the API answers 409. */
export class ConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConflictError';
  }
}

/** An Idempotency-Key reused for a different request: the API answers 422. */
export class IdempotencyConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'IdempotencyConflictError';
  }
}

/** No valid bearer API key: the API answers 401. */
export class UnauthorizedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnauthorizedError';
  }
}

/** A scoped API key lacks permission for this route: the API answers 403. */
export class ForbiddenError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ForbiddenError';
  }
}

/** [91] An outside source gave no usable answer in time: the API answers 503 with the message. */
export class SourceUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SourceUnavailableError';
  }
}

/** [90] Too many requests from one visitor in a short time: the API answers 429 with a Retry-After. */
export class RateLimitedError extends Error {
  constructor(
    message: string,
    readonly retryAfterSeconds: number,
  ) {
    super(message);
    this.name = 'RateLimitedError';
  }
}

/**
 * [82] A Cognito sign-in refused for a reason the person can act on: the API answers 403 with the message, a `code`
 * (one of SIGN_IN_ERROR) and, for someone in no workspace yet, the email they signed in with (their own), [111] their
 * open invitations, to join with a click, and `reference`: the sealed, short-lived reference the sign-in page lists
 * their invitations with (null when the server has no CREDENTIALS_KEY to seal it).
 */
export class SignInRefusedError extends ForbiddenError {
  constructor(
    message: string,
    readonly code: SignInError,
    readonly email: string | null = null,
    readonly invitations: MyInvitation[] = [],
    readonly reference: string | null = null,
  ) {
    super(message);
    this.name = 'SignInRefusedError';
  }
}

/** [83] A free workspace is at its plan's limit: the API answers 403 with the message and a `code` (one of PLAN_LIMIT_ERROR). */
export class PlanLimitError extends ForbiddenError {
  constructor(
    message: string,
    readonly code: PlanLimitErrorCode,
  ) {
    super(message);
    this.name = 'PlanLimitError';
  }
}

export function isUniqueViolation(error: unknown): boolean {
  return errorCode(error) === PG_ERROR_CODE.uniqueViolation;
}

/** [129] A row a check constraint refused: the service's own rule should have caught it first, so it is still a 400. */
export function isCheckViolation(error: unknown): boolean {
  return errorCode(error) === PG_ERROR_CODE.checkViolation;
}

/** postgres.js and PGlite put the SQLSTATE on `code`; Drizzle may wrap it in `cause`. */
/** The database error code, wherever the error carries it (drizzle wraps a failed query; the code is on its cause). */
export function errorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) {
    return undefined;
  }
  const {code, cause} = error as {code?: unknown; cause?: unknown};
  return typeof code === 'string' ? code : errorCode(cause);
}
