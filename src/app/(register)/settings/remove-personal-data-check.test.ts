import {describe, expect, it, vi} from 'vitest';
import {HTTP_STATUS} from '@/lib/constants';
import {ACTION_MESSAGE} from '@/lib/ui/action-result';
import {ApiError} from '@/lib/ui/api-client';
import {REMOVAL_CHECK_FAILED} from '@/lib/ui/personal-data';
import {removalPreviewAction} from '../actions';

/**
 * [140] Settings › Data asks how many approved inspection reports name a person before it opens the removal's
 * confirmation. When that check fails, the Admin is told the check failed and nothing was removed, not that a save
 * failed. The API client is a fake that fails.
 */

let failure: Error;
vi.mock('next/cache', () => ({revalidatePath: vi.fn()}));
vi.mock('@/lib/ui/api-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/ui/api-client')>()),
  apiClient: () => ({
    removalPreview: async () => {
      throw failure;
    },
  }),
}));

describe('[140] the check before a personal-data removal', () => {
  it('when the count of approved inspection reports cannot be read, it says the check failed and nothing was removed', async () => {
    failure = new ApiError(HTTP_STATUS.serverError, 'Internal error');
    expect(await removalPreviewAction('a-person-id')).toEqual({ok: false, error: REMOVAL_CHECK_FAILED});
    expect(REMOVAL_CHECK_FAILED).not.toBe(ACTION_MESSAGE.unexpected);
  });

  it('a refusal the API explains (the person is gone) is shown as the API says it', async () => {
    failure = new ApiError(HTTP_STATUS.notFound, 'Person not found');
    expect(await removalPreviewAction('a-person-id')).toEqual({ok: false, error: ACTION_MESSAGE.notFound});
  });
});
