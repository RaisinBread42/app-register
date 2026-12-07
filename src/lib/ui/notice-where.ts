import {COMMIT_SHA_PATTERN, DEPLOY_ENVIRONMENT_PRODUCTION, REPOSITORY_FIX} from '@/lib/constants';
import type {WhereItRuns} from './api-client';
import {shortCommit} from './deploys';
import {offRegistryLine} from './off-registry';
import {timeAgo} from './register-view';

/**
 * [150] One line on a dependency advisory's notice: where the affected version runs, and whether the repository already
 * has a fix. "In production (release branch, commit 859c897), deployed 8 h ago. develop already has cross-spawn 7.1.2:
 * release develop to production to clear this." Null when App Register knows neither.
 */
export function whereItRunsLine(where: WhereItRuns | null, component: string, now: Date): string | null {
  if (!where) {
    return null;
  }
  // [157] First, why the advisory database cannot tell: the package came from outside the npm registry.
  const sentences = [offRegistryLine(where.sourceHost), deploySentence(where.deploy, now), repositorySentence(where.repository, component)].filter((sentence) => sentence !== null);
  return sentences.length ? sentences.join(' ') : null;
}

function deploySentence(deploy: WhereItRuns['deploy'], now: Date): string | null {
  if (!deploy) {
    return null;
  }
  const from = [deploy.branch ? `${deploy.branch} branch` : null, COMMIT_SHA_PATTERN.test(deploy.commit) ? `commit ${shortCommit(deploy.commit)}` : null].filter((part) => part !== null);
  return `In ${deploy.environment}${from.length ? ` (${from.join(', ')})` : ''}, deployed ${timeAgo(deploy.deployedAt, now)}.`;
}

function repositorySentence(repository: WhereItRuns['repository'], component: string): string | null {
  if (!repository) {
    return null;
  }
  const where = repository.branch ?? 'The repository';
  const release = `release ${repository.branch ?? 'it'} to ${DEPLOY_ENVIRONMENT_PRODUCTION} to clear this`;
  const versions = `${component} ${repository.versions.join(', ')}`;
  switch (repository.fix) {
    case REPOSITORY_FIX.fixed:
      return `${where} already has ${versions}: ${release}.`;
    case REPOSITORY_FIX.same:
      return `${where} has it too: fix it there.`;
    case REPOSITORY_FIX.gone:
      return `${where} no longer has ${component}: ${release}.`;
    default:
      return `${where} has ${versions}; App Register cannot confirm it fixes this: check before releasing.`;
  }
}
