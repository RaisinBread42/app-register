'use client';

import {Banner} from '@astryxdesign/core/Banner';
import {HStack} from '@astryxdesign/core/HStack';
import {Link} from '@astryxdesign/core/Link';
import {Text} from '@astryxdesign/core/Text';
import {VStack} from '@astryxdesign/core/VStack';
import {REPOSITORY_PANEL_ANCHOR} from '@/lib/constants';
import type {DependencyCheck} from '@/lib/ui/api-client';
import {checkResultView} from '@/lib/ui/dependency-check';

/**
 * [131] What Check now came to, kept on the tab until the next check or dismissed: what was read, what changed, what it
 * resolved and what is still open, or that there is nothing to do. With no repository linked, it offers the two ways
 * to bring current versions: [143] the Source repository status, which says how to get the Code link read, and an import.
 */
export function CheckResult({check, codeUrl, importLabel, onImport, onDismiss}: {check: DependencyCheck; codeUrl: string | null; importLabel: string; onImport: () => void; onDismiss: () => void}) {
  const view = checkResultView(check, codeUrl);
  return (
    <VStack role="status" aria-label="Check result">
      <Banner status={view.status} title={view.title} collapsible={false} isDismissable onDismiss={onDismiss}>
        <VStack gap={3}>
          {view.sections.map((section) => (
            <VStack key={section.heading} gap={1}>
              <Text size="sm" weight="semibold">
                {section.heading}
              </Text>
              {section.lines.map((line) => (
                <Text key={line} size="sm" color="secondary">
                  {line}
                </Text>
              ))}
            </VStack>
          ))}
          {view.isOfferingSources && (
            <HStack gap={4} wrap="wrap">
              <Link href={`#${REPOSITORY_PANEL_ANCHOR}`} size="sm" weight="semibold">
                See Source repository
              </Link>
              <Link size="sm" weight="semibold" onClick={onImport}>
                {importLabel}
              </Link>
            </HStack>
          )}
        </VStack>
      </Banner>
    </VStack>
  );
}
