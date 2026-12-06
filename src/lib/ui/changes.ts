import {CHANGE_KIND, DEPLOY_ENVIRONMENT_PRODUCTION, ENTRA_SIGN_IN_WINDOW_DAYS, PROPOSAL_KIND, SYNC_SOURCE} from '@/lib/constants';
import type {ChangeFact, Proposal, ResolvedChange} from './api-client';
import {NOTICE_SEVERITY_LABEL, indirectChangeWords} from './copy';

/** [85] The words of New this week, kept out of the components. */

/** One row of "Recorded automatically": the facts one source recorded for one app at one time (a deploy, a re-read). */
export type FactGroup = {key: string; app: ChangeFact['app']; source: ChangeFact['source']; sourceLabel: string; buildId: string | null; environment: string | null; occurredAt: string; facts: ChangeFact[]};

/** How many fact rows the page shows before "See all". */
export const FACT_GROUPS_SHOWN = 4;

/** Facts grouped by app, source, build and time, newest first (as the API lists them). */
export function groupFacts(facts: ChangeFact[]): FactGroup[] {
  const groups = new Map<string, FactGroup>();
  for (const fact of facts) {
    const key = [fact.app.id, fact.source, fact.buildId ?? '', fact.occurredAt].join('|');
    const group = groups.get(key) ?? {key, app: fact.app, source: fact.source, sourceLabel: fact.sourceLabel, buildId: fact.buildId, environment: fact.environment, occurredAt: fact.occurredAt, facts: []};
    group.facts.push(fact);
    groups.set(key, group);
  }
  return [...groups.values()];
}

/**
 * What happened, after the app's name: "deployed build 412:", "deployed build 900 to staging:" (what staging runs
 * differently from production; it changed nothing) or "repository re-read:".
 */
export function groupHeadline(group: FactGroup): string {
  if (group.source === SYNC_SOURCE.entraId) {
    return `people who signed in, last ${ENTRA_SIGN_IN_WINDOW_DAYS} days:`;
  }
  if (group.source === SYNC_SOURCE.azure) {
    return 'runtime changed:';
  }
  if (group.source !== SYNC_SOURCE.deployReport) {
    return 'repository re-read:';
  }
  return group.environment === DEPLOY_ENVIRONMENT_PRODUCTION ? `deployed build ${group.buildId}:` : `deployed build ${group.buildId} to ${group.environment}:`;
}

/** One fact in a few words, for its inline code chip: "added twilio 5.3.0" is said as the verb, then the chip. */
export function factWords(fact: Pick<ChangeFact, 'kind' | 'subject' | 'fromValue' | 'toValue'>): {verb: string | null; code: string} {
  switch (fact.kind) {
    case CHANGE_KIND.packageAdded:
      return {verb: 'added', code: `${fact.subject} ${fact.toValue}`};
    case CHANGE_KIND.packageRemoved:
      return {verb: 'removed', code: fact.subject};
    case CHANGE_KIND.signInPeopleChanged:
      return {verb: null, code: `${fact.fromValue} → ${fact.toValue}`};
    case CHANGE_KIND.runtimeChanged:
      return {verb: fact.subject, code: `${fact.fromValue} → ${fact.toValue}`};
    case CHANGE_KIND.indirectPackagesChanged:
      return {verb: null, code: indirectChangeWords(fact.toValue)};
    case CHANGE_KIND.advisoryFound:
      return {verb: `advisory found on ${fact.subject} (indirect):`, code: fact.toValue ?? ''};
    default:
      return {verb: null, code: `${fact.subject} ${fact.fromValue} → ${fact.toValue}`};
  }
}

/** The meta line under a fact row: the source, where or how, and when. */
export function groupMeta(group: FactGroup, ago: string): string {
  const how = group.source === SYNC_SOURCE.deployReport ? group.environment : group.source === SYNC_SOURCE.entraId ? null : group.source === SYNC_SOURCE.azure ? 'nightly read' : 'nightly re-read';
  return [group.sourceLabel, how, ago].filter(Boolean).join(' · ');
}

/**
 * The proposal's question, its reason and its button. The question of a third-party service ends with the app it is
 * about (linked by the page); [87] a new SaaS app's question is about no app yet.
 */
export function proposalWords(proposal: Proposal): {question: string; why: string; addLabel: string} {
  if (proposal.kind === PROPOSAL_KIND.saasApp || !proposal.app) {
    return {
      question: `New Entra app: ${proposal.subjectName}. Add it to the register?`,
      why: `${proposal.subjectDetail ?? 'Microsoft Entra ID lists it as an enterprise application; who uses it could not be counted'}. Nobody has recorded an owner or a contract for it yet.`,
      addLabel: `Add ${proposal.subjectName}`,
    };
  }
  // [86] An Azure resource: its evidence already says where it runs and why it points at the app.
  if (proposal.kind === PROPOSAL_KIND.azureEnvironment) {
    return {question: `Azure: new ${proposal.subjectDetail} ${proposal.subjectName}. Add it as an environment of`, why: proposal.evidence, addLabel: 'Add environment'};
  }
  if (proposal.kind === PROPOSAL_KIND.azureLink) {
    return {question: `Azure: new ${proposal.subjectDetail} ${proposal.subjectName}. Link it to`, why: proposal.evidence, addLabel: 'Link'};
  }
  const what = proposal.subjectDetail ? `${proposal.subjectName} (${proposal.subjectDetail})` : proposal.subjectName;
  const arrived = proposal.buildId ? `arrived in build ${proposal.buildId}` : `arrived in the ${proposal.sourceLabel} repository`;
  return {
    question: `Add ${what} as a third-party service of`,
    why: `The ${proposal.evidence} package ${arrived}. ${proposal.app.name} now sends data to ${proposal.subjectName}, so its contract and data processing belong in the register.`,
    addLabel: `Add ${proposal.subjectName}`,
  };
}

export function proposalMeta(proposal: Proposal, ago: string): string {
  return [proposal.sourceLabel, proposal.buildId ? `build ${proposal.buildId}` : null, ago].filter(Boolean).join(' · ');
}

/** "Critical advisory in xlsx closed:" and what the app runs now. */
export function resolvedWords(change: ResolvedChange): {title: string; now: string} {
  return {
    title: `${NOTICE_SEVERITY_LABEL[change.notice.severity]} advisory in ${change.subject} closed:`,
    now: change.toValue ? `now runs ${change.toValue}` : `no longer uses ${change.subject}`,
  };
}

export function resolvedMeta(change: ResolvedChange, ago: string): string {
  return [change.notice.externalId, change.notice.sourceName, `closed by build ${change.buildId}`, ago].filter(Boolean).join(' · ');
}

/** "From GitHub and Deploy report": each source that said something this week. */
export function sourcesLine(labels: string[]): string {
  const unique = [...new Set(labels)];
  return unique.length > 1 ? `From ${unique.slice(0, -1).join(', ')} and ${unique[unique.length - 1]}` : `From ${unique[0]}`;
}
