'use client';

import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {VStack} from '@astryxdesign/core/VStack';
import {STALE_VERSION_COPY, isFromOlderVersion} from '@/lib/ui/stale-version';

/**
 * Shown when a page could not load its data from the API. Details stay in the server log. [148] A page left open across a
 * deploy says so instead, and its button reloads the page: trying again from the old page cannot work.
 */
export default function RegisterError({error, reset}: {error: Error; reset: () => void}) {
  if (isFromOlderVersion(error)) {
    return (
      <VStack gap={4} maxWidth={640}>
        <Banner
          status="info"
          title={STALE_VERSION_COPY.title}
          description={STALE_VERSION_COPY.message}
          collapsible={false}
          endContent={<Button label={STALE_VERSION_COPY.reload} variant="secondary" size="sm" onClick={() => window.location.reload()} />}
        />
      </VStack>
    );
  }
  return (
    <VStack gap={4} maxWidth={640}>
      <Banner
        status="error"
        title="This page could not load"
        description="The register's API did not answer. Try again in a moment."
        collapsible={false}
        endContent={<Button label="Try again" variant="secondary" size="sm" onClick={reset} />}
      />
    </VStack>
  );
}
