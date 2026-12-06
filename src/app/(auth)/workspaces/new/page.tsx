import {Link} from '@astryxdesign/core/Link';
import {ROUTES} from '@/lib/constants';
import {createWorkspaceAction} from '../../../(register)/actions';
import {AuthCard} from '../../AuthCard';
import {CreateWorkspaceForm} from './CreateWorkspaceForm';

export const dynamic = 'force-dynamic';

/**
 * [81] Create a workspace: a name, then Create, landing on its Overview with the first-run checklist. Reached from the
 * top bar's switcher by someone signed in; it has no sidebar. ([111] Someone signed in with Cognito who is in no
 * workspace yet gets the same form on the sign-in page.)
 */
export default function NewWorkspacePage() {
  return (
    <AuthCard title="Create a workspace" subtitle="One workspace per client you look after. You will be its Admin.">
      <CreateWorkspaceForm create={createWorkspaceAction.bind(null, crypto.randomUUID())}>
        <Link href={ROUTES.home}>Back to the register</Link>
      </CreateWorkspaceForm>
    </AuthCard>
  );
}
