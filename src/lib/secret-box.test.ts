import {randomBytes} from 'node:crypto';
import {describe, expect, it} from 'vitest';
import {CredentialsKeyError, open, seal} from './secret-box';

/** [42] Source tokens encrypted at rest with a key from the environment (D11). */

const KEY = randomBytes(32).toString('base64');

describe('secret box', () => {
  it('AC3: a sealed token opens only with the same key, and its ciphertext never contains the token', () => {
    const token = 'github_pat_11ABCDEFG0123456789_fictional';
    const sealed = seal(token, KEY);
    expect(sealed.ciphertext).not.toContain(token);
    expect(open(sealed, KEY)).toBe(token);
    expect(() => open(sealed, randomBytes(32).toString('base64'))).toThrow();
    expect(seal(token, KEY).iv).not.toBe(sealed.iv);
  });

  it('a changed ciphertext fails to open instead of giving garbage; a missing or short key is refused', () => {
    const sealed = seal('secret', KEY);
    const tampered = {...sealed, ciphertext: Buffer.from('xxxxxx').toString('base64')};
    expect(() => open(tampered, KEY)).toThrow();
    expect(() => seal('secret', '')).toThrow(CredentialsKeyError);
    expect(() => seal('secret', Buffer.from('short').toString('base64'))).toThrow(CredentialsKeyError);
  });
});
