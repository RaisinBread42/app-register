import type {HandOverItem} from '@/lib/constants';

/** [79] One checklist row's key: what is handed over and its id (an app, or a notice on an app). */
export function handOverKey(kind: HandOverItem, id: string): string {
  return `${kind}:${id}`;
}
