'use client';

import {Banner} from '@astryxdesign/core/Banner';
import {Link} from '@astryxdesign/core/Link';
import {Text} from '@astryxdesign/core/Text';
import {VStack} from '@astryxdesign/core/VStack';
import {REPOSITORY_PANEL_ANCHOR} from '@/lib/constants';
import type {Repository, SourceCredential} from '@/lib/ui/api-client';
import {repositoryStatus, type RepositoryStatusApp} from '@/lib/ui/app-detail';
import {formatDateTime} from '@/lib/ui/register-view';
import {PanelCard} from '../../_components/Cards';

/**
 * [42][43] The GitHub or Azure DevOps repository an application's dependencies come from. [143] One status, never a link
 * form: the repository the Code link names is linked and read by itself once a connected token can read it, so this
 * says which repository is read, with which source and when; or why none is, with where to fix it (the Code link in
 * Edit details, or Sources and syncing). [131] The tab's Check now reads it.
 */
export function RepositoryPanel({app, repository, credentials}: {app: RepositoryStatusApp; repository: Repository | null; credentials: SourceCredential[]}) {
  const status = repositoryStatus(app, repository, credentials);
  const metadata = repository
    ? [
        repository.defaultBranch ? `Default branch ${repository.defaultBranch}` : null,
        repository.lastPushAt ? `last push ${formatDateTime(repository.lastPushAt)}` : null,
        repository.isArchived ? 'archived or disabled on the code host' : null,
      ]
        .filter(Boolean)
        .join(' · ')
    : '';
  return (
    <VStack id={REPOSITORY_PANEL_ANCHOR}>
      <PanelCard title={status.title} subtitle="Read-only: its metadata and its package-lock.json or package.json, every day and on Check now.">
        <VStack gap={2}>
          {repository?.syncError && <Banner status="warning" title="The last read did not bring dependencies" description={repository.syncError} collapsible={false} />}
          {status.lines.map((line) => (
            <Text key={line} size="sm">
              {line}
            </Text>
          ))}
          {metadata && (
            <Text size="sm" color="secondary">
              {metadata}
            </Text>
          )}
          {status.fix && (
            <Link href={status.fix.href} size="sm" weight="semibold">
              {status.fix.label}
            </Link>
          )}
        </VStack>
      </PanelCard>
    </VStack>
  );
}
