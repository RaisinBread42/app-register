import {GovernanceFrame} from './GovernanceTabs';

/** [120] Governance, its History and CIMA share one frame and one tab strip, so following a tab keeps focus on it. */
export default function GovernanceLayout({children}: {children: React.ReactNode}) {
  return <GovernanceFrame>{children}</GovernanceFrame>;
}
