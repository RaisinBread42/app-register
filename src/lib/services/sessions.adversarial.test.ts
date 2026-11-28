import {eq} from 'drizzle-orm';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {SIGN_IN_MAX_FAILURES} from '@/lib/constants';
import {users} from '@/lib/db/schema';
import {createTestDb, type TestDb} from '@/lib/db/test-db';
import {changePassword, signIn} from './sessions';
import {createFirstAdmin} from './users';

/** [37] Adversarial review, kept as regression tests: the sign-in lock under parallel guesses, and on the change-password check. */

const SETUP = 'the-old-shared-ui-password';
const ADMIN = {name: 'Morgan Admin', email: 'morgan.admin@example.test', password: 'correct horse battery'};
const NOW = new Date('2026-11-28T09:00:00Z');

describe('adversarial: sign-in lock', () => {
  let t: TestDb;

  beforeEach(async () => {
    t = await createTestDb();
    await createFirstAdmin(t.db, {setupPassword: SETUP, ...ADMIN}, SETUP);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('a burst of parallel guesses cannot get past the lock: the right password after more than SIGN_IN_MAX_FAILURES wrong ones is refused', async () => {
    const guesses = 4 * SIGN_IN_MAX_FAILURES;
    const wrong = Array.from({length: guesses}, (_, i) => signIn(t.db, {email: ADMIN.email, password: `wrong guess number ${i}`}, NOW));
    // The attacker's last guess in the same burst is the right one.
    const right = signIn(t.db, {email: ADMIN.email, password: ADMIN.password}, NOW);
    const results = await Promise.allSettled([...wrong, right]);

    expect(results.slice(0, guesses).every((r) => r.status === 'rejected')).toBe(true);
    // Contract (sessions.ts): after SIGN_IN_MAX_FAILURES wrong tries in a row the account locks, even for the right password.
    expect(results[guesses].status, `${guesses} wrong guesses came first, so the lock must refuse guess ${guesses + 1}`).toBe('rejected');
  });
});

describe('adversarial: change password is a second password check', () => {
  let t: TestDb;
  let userId: string;

  beforeEach(async () => {
    t = await createTestDb();
    ({userId} = await createFirstAdmin(t.db, {setupPassword: SETUP, ...ADMIN}, SETUP));
  });

  it('wrong current passwords when changing the password count toward the same lock as signing in', async () => {
    const {token} = await signIn(t.db, {email: ADMIN.email, password: ADMIN.password}, NOW);
    for (let i = 0; i < SIGN_IN_MAX_FAILURES + 2; i++) {
      await expect(changePassword(t.db, userId, token, {currentPassword: `guess ${i} not it`, newPassword: 'attacker chosen password'}, NOW)).rejects.toThrow(/current password is wrong/);
    }
    const [row] = await t.db.select({failed: users.failedSignIns, lockedUntil: users.lockedUntil}).from(users).where(eq(users.id, userId));
    expect(row.lockedUntil, 'after more than SIGN_IN_MAX_FAILURES wrong current passwords the account should be locked').not.toBeNull();
  });
});
