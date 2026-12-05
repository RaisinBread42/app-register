'use client';

import {Card} from '@astryxdesign/core/Card';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {CIMA_TAB_EMPTY, type CimaRecordTab} from '@/lib/ui/cima';
import type {CIMA_TAB} from '@/lib/constants';

/** [93] A CIMA tab with nothing in it yet: says what goes there. */
export function CimaEmptyTab({tab}: {tab: CimaRecordTab | typeof CIMA_TAB.overview}) {
  const {title, description} = CIMA_TAB_EMPTY[tab];
  return (
    <Card padding={5}>
      <EmptyState title={title} description={description} />
    </Card>
  );
}
