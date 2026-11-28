import {randomBytes, scryptSync} from 'node:crypto';
import {describe, expect, it} from 'vitest';
import {hashPassword, verifyPassword} from './passwords';

/** [37] Passwords are stored as slow, salted scrypt hashes that name their own cost. */

describe('passwords', () => {
  it('a new password is hashed at the OWASP scrypt minimum (N=2^14, r=8, p=5) with its own salt, and only that password matches', async () => {
    const first = await hashPassword('correct horse battery');
    const second = await hashPassword('correct horse battery');
    expect(first.startsWith('scrypt$16384$8$5$')).toBe(true);
    expect(first).not.toBe(second);
    expect(await verifyPassword('correct horse battery', first)).toBe(true);
    expect(await verifyPassword('correct horse batterY', first)).toBe(false);
  });

  it('a hash stored at an older cost still verifies, since the cost is read from the hash; a malformed one never matches', async () => {
    const salt = randomBytes(16);
    const key = scryptSync('correct horse battery', salt, 64, {N: 16384, r: 8, p: 1});
    const older = ['scrypt', 16384, 8, 1, salt.toString('base64'), key.toString('base64')].join('$');
    expect(await verifyPassword('correct horse battery', older)).toBe(true);
    expect(await verifyPassword('correct horse battery', older.replace('$8$1$', '$8$5$'))).toBe(false);
    expect(await verifyPassword('anything', 'not-a-hash')).toBe(false);
  });
});
