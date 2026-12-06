import {expect, it} from 'vitest';
import {flowCookieValue, readFlowCookie} from './cognito-flow';
import {safeNextPath} from './ui-access';

/** ADV82 probe: `next` through the flow cookie round trip never leaves the site. */
const VECTORS = [
  '/\t/evil.example',
  '/.//evil.example',
  '/..//evil.example',
  '/%2e%2e//evil.example',
  '/%5Cevil.example',
  '/\\\\evil.example',
  '/\n/evil.example',
  '/./\\evil.example',
  '/ /evil.example',
  '/\u0000/evil.example',
  '/@evil.example',
  '/%09/evil.example',
];

it('ADV82 probe: next never leaves the site after the cookie round trip', () => {
  const out = VECTORS.map((vector) => {
    const flow = readFlowCookie(flowCookieValue({state: 's', nonce: 'n', verifier: 'v', next: vector, invitationId: '', workspaceName: ''}));
    const destination = safeNextPath(flow?.next, '/');
    return [JSON.stringify(vector), destination, new URL(destination, 'https://app.example.test').host];
  });
  expect(out.filter(([, , host]) => host !== 'app.example.test')).toEqual([]);
});
