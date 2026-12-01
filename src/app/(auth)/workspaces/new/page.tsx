import {AuthCard} from '../../AuthCard';
import {CreateWorkspaceForm} from './CreateWorkspaceForm';

export const dynamic = 'force-dynamic';

/**
 * [81] Create a workspace: a name, then Create, landing on its Overview with the first-run checklist. Reached from the
 * top bar's switcher, and where sign-in sends someone who belongs to no workspace yet (#82), so it has no sidebar.
 */
export default function NewWorkspacePage() {
  return (
    <AuthCard title="Create a workspace" subtitle="One workspace per client you look after. You will be its Admin.">
      <CreateWorkspaceForm idempotencyKey={crypto.randomUUID()} />
    </AuthCard>
  );
}
