import {notFound} from 'next/navigation';
import {CIMA_RECORD_TABS} from '@/lib/ui/cima';
import {CimaEmptyTab} from '../CimaEmptyTab';

/** [93] A tab that holds records ([94]–[107] fill each one in): for now, what goes there. An unknown tab is the 404 page. */
export default async function CimaRecordTabPage({params}: {params: Promise<{tab: string}>}) {
  const {tab} = await params;
  const recordTab = CIMA_RECORD_TABS.find((value) => value === tab);
  if (!recordTab) {
    notFound();
  }
  return <CimaEmptyTab tab={recordTab} />;
}
