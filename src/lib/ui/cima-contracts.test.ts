import {describe, expect, it} from 'vitest';
import {CLAUSE_GAP, CLAUSE_SOURCE, CLAUSE_STATUS} from '@/lib/constants';
import {clauseBadge} from './cima-contracts';

/** [98] The clause checklist's badge: colour means state, and a reading waiting for approval is never shown as a pass. */
describe('[98] clause badge', () => {
  it('an AI’s reading of a clause as in the contract is a warning until a person approves it, then a pass', () => {
    const reading = {status: CLAUSE_STATUS.present, source: CLAUSE_SOURCE.ai};
    expect(clauseBadge({...reading, gap: CLAUSE_GAP.unverified})).toEqual({label: 'In the contract (AI reading, not approved)', variant: 'warning'});
    expect(clauseBadge({...reading, gap: null})).toEqual({label: 'In the contract', variant: 'success'});
    expect(clauseBadge({status: CLAUSE_STATUS.notApplicable, source: CLAUSE_SOURCE.person, gap: CLAUSE_GAP.unverified})).toEqual({label: 'Not applicable (not approved yet)', variant: 'warning'});
  });
});
