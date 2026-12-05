import {cache} from 'react';
import {notFound} from 'next/navigation';
import {HTTP_STATUS} from '@/lib/constants';
import {ApiError, apiClient, type LegalEntity} from '@/lib/ui/api-client';

/**
 * [93] One legal entity for the frame and the open tab, read once per request; the 404 page when the API does not know
 * it, which is also what someone without a role on it gets (it reads as an unknown id).
 */
export const loadEntity = cache(async (id: string): Promise<LegalEntity> => {
  try {
    return await apiClient().getLegalEntity(id);
  } catch (error) {
    if (error instanceof ApiError && error.status === HTTP_STATUS.notFound) {
      notFound();
    }
    throw error;
  }
});
