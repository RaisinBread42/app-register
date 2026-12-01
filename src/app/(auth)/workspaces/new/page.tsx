import {AuthCard} from '../../AuthCard';
import {CreateWorkspaceForm} from './CreateWorkspaceForm';

export const dynamic = 'force-dynamic';

/**
 * [81] Create a workspace: a name, then Create, landing on its Overview with the first-run checklist. Reached from the
 * top bar's switcher by someone signed in; it has no sidebar. (Someone with no workspace is asked to get an invitation, [82].)
 */
export default function NewWorkspacePage() {
  return (
    <AuthCard title="Create a workspace" subtitle="One workspace per client you look after. You will be its Admin.">
      <CreateWorkspaceForm idempotencyKey={crypto.randomUUID()} />
    </AuthCard>
  );
}
