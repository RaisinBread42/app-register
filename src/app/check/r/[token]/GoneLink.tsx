'use client';

import {Button} from '@astryxdesign/core/Button';

/** [91] From an expired or unknown share link back to the free check. */
export function GoneLink({href}: {href: string}) {
  return <Button label="Run the free check" variant="primary" size="lg" href={href} />;
}
