import {randomBytes} from 'node:crypto';
import {describe, expect, it} from 'vitest';
import {CredentialsKeyError, open, seal} from './secret-box';

/**
 * ADV42 (adversarial): secret-box.ts says "the GCM tag makes a changed ciphertext fail to open instead of yielding
 * garbage". Node accepts GCM tags shorter than 16 bytes unless authTagLength is fixed, so a stored record whose tag was
 * cut to 4 bytes still opens: integrity then rests on 32 bits instead of 128. No real secret is used.
 */

const KEY = randomBytes(32).toString('base64');
const TOKEN = 'github_pat_11FICTIONAL0000000000_abcdefghijklmnop';

describe('ADV42 secret box (adversarial)', () => {
  it('ADV42-11 (REASONED): a sealed token whose tag was cut short does not open', () => {
    const sealed = seal(TOKEN, KEY);
    const shortTag = {...sealed, tag: Buffer.from(sealed.tag, 'base64').subarray(0, 4).toString('base64')};
    expect(() => open(shortTag, KEY)).toThrow();
  });

  it('holds: a hex key, a key one byte short, whitespace and an empty key are all refused; a changed byte, IV or empty tag fails to open', () => {
    for (const raw of [randomBytes(32).toString('hex'), randomBytes(31).toString('base64'), ' ', '']) {
      expect(() => seal('secret', raw)).toThrow(CredentialsKeyError);
    }
    const sealed = seal(TOKEN, KEY);
    const bytes = Buffer.from(sealed.ciphertext, 'base64');
    bytes[0] ^= 1;
    expect(() => open({...sealed, ciphertext: bytes.toString('base64')}, KEY)).toThrow();
    expect(() => open({...sealed, iv: randomBytes(12).toString('base64')}, KEY)).toThrow();
    expect(() => open({...sealed, tag: ''}, KEY)).toThrow();
  });
});
