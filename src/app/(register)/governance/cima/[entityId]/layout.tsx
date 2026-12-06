import {CimaEntityFrame} from './CimaEntityFrame';
import {loadEntity} from './load-entity';

/** [93] Every tab of a legal entity: its name, licence and the signed-in person's role, then the tabs. */
export default async function CimaEntityLayout({children, params}: {children: React.ReactNode; params: Promise<{entityId: string}>}) {
  const {entityId} = await params;
  return <CimaEntityFrame entity={await loadEntity(entityId)}>{children}</CimaEntityFrame>;
}
