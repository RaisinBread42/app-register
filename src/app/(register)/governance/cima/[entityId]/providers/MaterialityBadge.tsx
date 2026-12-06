'use client';

import {Badge} from '@astryxdesign/core/Badge';
import {MATERIALITY, type Materiality} from '@/lib/constants';
import {MATERIALITY_LABEL, UNKNOWN} from '@/lib/ui/cima-providers';

/** [97] The materiality decision: unknown is a gap (amber), material is named; not material is quiet. Never a pass by default. */
export function MaterialityBadge({materiality}: {materiality: Materiality | null}) {
  if (materiality === null) {
    return <Badge label={UNKNOWN} variant="warning" />;
  }
  return <Badge label={MATERIALITY_LABEL[materiality]} variant={materiality === MATERIALITY.material ? 'info' : 'neutral'} />;
}
