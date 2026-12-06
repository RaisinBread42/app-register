import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe, expect, it, vi} from 'vitest';
import type {EntraConnection} from '@/lib/ui/api-client';
import {EntraSection} from './EntraSection';

vi.mock('../actions', () => ({connectEntraAction: vi.fn(), disconnectEntraAction: vi.fn(), syncEntraAction: vi.fn()}));

/**
 * ADV87: Settings › Microsoft Entra ID when the first read could not reach Microsoft (the e2e test's own state: "Could
 * not check Microsoft Entra ID yet"). A failure must read as "could not check", never as "nothing found" or a 0 count.
 * Fictional ids only.
 */

const NEVER_READ_AND_FAILING: EntraConnection = {
  id: '00000000-0000-4000-8000-000000000087',
  tenantId: '11111111-2222-4333-8444-555555555555',
  clientId: '99999999-8888-4777-8666-555555555555',
  hint: 'WXYZ',
  isConnected: true,
  lastAttemptAt: '2026-12-05T05:17:00.000Z',
  lastSuccessAt: null,
  lastError: 'Microsoft sign-in did not answer in time',
  signInsCountedAt: null,
  signInsError: null,
  apps: 0,
  appsInRegister: 0,
  createdAt: '2026-12-05T05:00:00.000Z',
  updatedAt: '2026-12-05T05:17:00.000Z',
};

describe('ADV87 EntraSection: a read that never succeeded', () => {
  it('ADV87-13 says it could not check, and shows no "0 SaaS apps" count beside it', () => {
    const html = renderToStaticMarkup(createElement(EntraSection, {connection: NEVER_READ_AND_FAILING, isKeySet: true, keys: {connect: 'k1', disconnect: 'k2'}}));
    expect(html).toContain('Could not check Microsoft Entra ID yet');
    expect(html).not.toMatch(/\b0 SaaS apps/);
  });
});
