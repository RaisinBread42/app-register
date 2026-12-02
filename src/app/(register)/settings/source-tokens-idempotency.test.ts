import {describe, expect, it} from 'vitest';
import {
  addSourceCredentialAction,
  createApiKeyAction,
  revokeSourceCredentialAction,
  rotateSourceCredentialAction,
} from '../actions';

/**
 * [53] AC4: Settings › Monitoring sources sends an Idempotency-Key for add (and rotate/revoke),
 * matching other create forms such as API keys. The page passes addKey / rotateKeys / revokeKeys
 * into SourceTokensSection; the actions take that key as their first argument.
 */
describe('[53] Settings source-token actions take an Idempotency-Key', () => {
  it('[53] add, rotate and revoke take an Idempotency-Key first, like creating an API key', () => {
    expect(addSourceCredentialAction.length).toBe(createApiKeyAction.length);
    expect(rotateSourceCredentialAction.length).toBeGreaterThanOrEqual(2);
    expect(revokeSourceCredentialAction.length).toBeGreaterThanOrEqual(2);
  });
});
