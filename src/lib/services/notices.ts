import {and, asc, desc, eq, inArray, isNotNull, isNull, notInArray, sql} from 'drizzle-orm';
import {alias} from 'drizzle-orm/pg-core';
import {
  AUDIT_ACTION,
  NOTICE_SOURCE_NAME,
  CONTRACT_COMPONENT,
  END_OF_SUPPORT_SOURCE,
  END_OF_SUPPORT_SOON_DAYS,
  INCIDENT_IMPACT,
  INCIDENT_SCOPE,
  MATCH_CONFIDENCE,
  MATCH_STATUS,
  ENTERED_NOTICE_CATEGORIES,
  NOTICE_CATEGORIES,
  NOTICE_CATEGORY,
  NOTICE_ORIGIN,
  NOTICE_SEVERITIES,
  NOTICE_SEVERITY,
  NOTICE_SOURCE,
  NOT_AFFECTED_CLOSING_NOTE,
  NOTICE_STATE,
  NOTICE_STATES,
  INDIRECT_VERSIONS_SEPARATOR,
  NOTICE_SUMMARY_MAX_LENGTH,
  NOTICE_TITLE_MAX_LENGTH,
  SCORE_CAUSE,
  type IncidentImpact,
  type MatchConfidence,
  type MatchStatus,
  type NoticeCategory,
  type NoticeOrigin,
  type NoticeSeverity,
  type NoticeSource,
  type ScoreCause,
} from '@/lib/constants';
import type {AppDatabase} from '@/lib/db/client';
import {isUuid, newId} from '@/lib/db/ids';
import {appDependencies, appHosting, appNoticeMatches, apps, notices, people, type AppNoticeMatchRow} from '@/lib/db/schema';
import {findRuntime, findService} from '@/lib/hosting-catalog';
import {addDaysIso, todayIso} from '@/lib/notice-alerts';
import {extractSummary} from '@/lib/notice-summary';
import {timeLeft} from '@/lib/source-read';
import {advisoryUrl} from './advisories';
import {activeAppsIn} from './app-scope';
import {areNoticeSummariesEnabled} from './notice-summary-settings';
import {contractSummaries, deadlineSeverity, type ContractSummary} from './contracts';
import {recordScoreChangeSafely} from './score-history';
import {affectingAdvisories, findAdvisory, foundAdvisoryIds, loadDependencies, type DependencyRecord, type NotAffectedRecord} from './dependency-advisories';
import {errorCode, NotFoundError, ValidationError} from './errors';
import {loadHosting, type HostingRecord} from './hosting-incidents';
import {countedIndirectPackages, indirectMarks, indirectVersionsOf, isCountedAdvisory, isIndirectMatch, type IndirectAdvisory, type IndirectPackageRecord} from './indirect-packages';
import {SYSTEM_ACTOR} from './actor';
import {effectiveStatus, recordMatchEvent, reopenBySource} from './notice-actions';
import {whereItRuns, type WhereItRuns} from './notice-where';

/**
 * Notices (spec §3 P0): durable, explainable records of what changed or is due,
 * derived from what the dependency and hosting checks stored. A notice exists once
 * per thing (dedupe key) and is matched to each app that has the affected component,
 * service or version, with the reason and how sure the match is. A check never
 * deletes a notice or a match: when the source stops reporting it, or the app no
 * longer has what matched, it is marked resolved and the history stays.
 */

/** What a notice says, before it is stored. */
export type NoticeFacts = {
  dedupeKey: string;
  category: NoticeCategory;
  severity: NoticeSeverity;
  title: string;
  summary: string;
  source: NoticeSource;
  sourceName: string;
  sourceUrl: string | null;
  externalId: string | null;
  origin: NoticeOrigin;
  publishedAt: Date | null;
  dueOn: string | null;
};

/** Why it concerns one app. */
export type MatchFacts = {
  component: string;
  version: string | null;
  region: string | null;
  matchReason: string;
  confidence: MatchConfidence;
};

export type DerivedNotice = NoticeFacts & {match: MatchFacts};

export const SOURCE_NAME = NOTICE_SOURCE_NAME;

const END_OF_LIFE_PAGE = 'https://endoflife.date';


const INCIDENT_SEVERITY: Record<IncidentImpact, NoticeSeverity> = {
  [INCIDENT_IMPACT.major]: NOTICE_SEVERITY.high,
  [INCIDENT_IMPACT.minor]: NOTICE_SEVERITY.medium,
  [INCIDENT_IMPACT.maintenance]: NOTICE_SEVERITY.low,
};

/** Most severe first; used to order notices. */
const SEVERITY_RANK: Record<NoticeSeverity, number> = {
  [NOTICE_SEVERITY.critical]: 0,
  [NOTICE_SEVERITY.high]: 1,
  [NOTICE_SEVERITY.medium]: 2,
  [NOTICE_SEVERITY.unknown]: 3,
  [NOTICE_SEVERITY.low]: 4,
};

const cut = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);
/** Collapses every kind of whitespace, so a title is never blank or multi-line. */
const clean = (text: string) => text.replace(/\s+/g, ' ').trim();
/** A title from outside text, or the fallback when that text is blank. */
const titleOf = (text: string, fallback: string) => cut(clean(text) || clean(fallback), NOTICE_TITLE_MAX_LENGTH);
/** What on the app matched: the service, plus its region so two rows on one service stay apart. */
const componentOf = (row: HostingRecord) => `${row.provider} ${row.service}${row.region ? ` (${row.region})` : ''}`;
const key = (...parts: (string | null | undefined)[]) => parts.map((part) => (part ?? '').trim().toLowerCase()).join(':');

/**
 * Every notice that concerns one app, from what is stored about it. Only what the app
 * has can produce a notice (spec §8 check 21); a provider-wide incident that does not
 * name the app's service or region is a low-confidence match (check 22).
 */
export function noticesForApp(
  app: {id: string; name: string},
  dependencies: DependencyRecord[],
  hosting: HostingRecord[],
  today: string,
  contract: ContractSummary | null = null,
  now = new Date(),
): DerivedNotice[] {
  return [
    ...dependencies.flatMap((dependency) => dependencyNotices(app, dependency)),
    ...hosting.flatMap((row) => [...endOfSupportNotices(app, row, today), ...incidentNotices(app, row)]),
    ...deadlineNotices(app, contract, now),
  ];
}

/**
 * [34] A cancellation deadline within 90 days, or passed, with no decision recorded:
 * high once it has passed (it stays until someone decides), medium within 30 days,
 * low before that. Deciding, or moving the deadline, resolves it.
 */
function deadlineNotices(app: {id: string; name: string}, contract: ContractSummary | null, now: Date): DerivedNotice[] {
  const severity = deadlineSeverity(contract, now);
  const deadline = contract?.cancellationDeadline;
  if (!contract || !deadline || !severity) {
    return [];
  }
  const renews = contract.renewalDate ? `The contract ${contract.isAutoRenew ? 'renews by itself' : 'is up for renewal'} on ${contract.renewalDate}. ` : '';
  const how = contract.isDeadlineManual ? 'a person set it by hand' : `the renewal date minus the ${contract.noticePeriodDays}-day notice period`;
  return [
    {
      dedupeKey: key('deadline', app.id, deadline),
      category: NOTICE_CATEGORY.deadline,
      severity,
      title: titleOf(
        contract.isOverdue ? `${app.name}: the cancellation deadline passed on ${deadline} with no decision` : `${app.name}: cancellation deadline on ${deadline}`,
        app.name,
      ),
      summary: `${renews}To cancel or renegotiate, give notice by the end of ${deadline} (${contract.timeZone}). Record the decision on the application's Licences tab.`,
      source: NOTICE_SOURCE.manual,
      sourceName: SOURCE_NAME.manual,
      sourceUrl: null,
      externalId: null,
      origin: NOTICE_ORIGIN.person,
      publishedAt: null,
      dueOn: deadline,
      match: {
        component: CONTRACT_COMPONENT,
        version: null,
        region: null,
        matchReason: `${app.name}'s contract has a cancellation deadline of ${deadline}: ${how}.`,
        confidence: MATCH_CONFIDENCE.high,
      },
    },
  ];
}

function dependencyNotices(app: {name: string}, dependency: DependencyRecord): DerivedNotice[] {
  const component = dependency.name;
  const version = dependency.currentVersion;
  // [129] An advisory a person marked Not affected for the version in use makes no notice: its match closes, as an upgrade would close it.
  const found = affectingAdvisories(dependency).map((advisory) => ({
    dedupeKey: key(NOTICE_SOURCE.osv, advisory.id),
    category: NOTICE_CATEGORY.security,
    severity: advisory.severity,
    title: titleOf(advisory.summary, advisory.id),
    summary: cut(clean(`${advisory.id}${advisory.aliases.length ? ` (also ${advisory.aliases.join(', ')})` : ''}: ${advisory.summary}`), NOTICE_SUMMARY_MAX_LENGTH),
    source: NOTICE_SOURCE.osv,
    sourceName: SOURCE_NAME.osv,
    sourceUrl: advisoryUrl(advisory.id),
    externalId: advisory.id,
    origin: NOTICE_ORIGIN.external,
    publishedAt: null,
    dueOn: null,
    match: {
      component,
      version,
      region: null,
      matchReason: `${app.name} uses ${component} ${version}, which OSV lists as affected by ${advisory.id}.`,
      confidence: MATCH_CONFIDENCE.high,
    },
  }));
  const foundIds = foundAdvisoryIds(dependency);
  const byHand = dependency.vulnerabilities
    .filter((id) => !foundIds.has(id.toUpperCase()))
    .map((id) => ({
      dedupeKey: key(NOTICE_SOURCE.manual, id),
      category: NOTICE_CATEGORY.security,
      severity: NOTICE_SEVERITY.unknown,
      title: titleOf(`${id} recorded on ${component}`, id),
      summary: `A person recorded advisory ${id} against ${component} ${version}. No source has rated it.`,
      source: NOTICE_SOURCE.manual,
      sourceName: SOURCE_NAME.manual,
      sourceUrl: null,
      externalId: id,
      origin: NOTICE_ORIGIN.person,
      publishedAt: null,
      dueOn: null,
      match: {
        component,
        version,
        region: null,
        matchReason: `A person recorded ${id} against ${component} ${version} on ${app.name}.`,
        confidence: MATCH_CONFIDENCE.high,
      },
    }));
  return [...found, ...byHand];
}

/** What a hosting row runs, in words: its runtime and version, or the service and version. */
function hostingSubject(row: HostingRecord): {subject: string; version: string | null} {
  if (row.runtime) {
    return {subject: [row.runtime, row.runtimeVersion].filter(Boolean).join(' '), version: row.runtimeVersion};
  }
  return {subject: [row.provider, row.service, row.version].filter(Boolean).join(' '), version: row.version};
}

function endOfLifePage(row: HostingRecord): string | null {
  const product = (row.runtime ? findRuntime(row.runtime)?.eolProduct : undefined) ?? findService(row.provider, row.service)?.eolProduct;
  return product ? `${END_OF_LIFE_PAGE}/${encodeURIComponent(product)}` : null;
}

function endOfSupportNotices(app: {name: string}, row: HostingRecord, today: string): DerivedNotice[] {
  const date = row.endOfSupportOn;
  if (!date || date > addDaysIso(today, END_OF_SUPPORT_SOON_DAYS)) {
    return [];
  }
  const isPast = date < today;
  const byPerson = row.endOfSupportSource === END_OF_SUPPORT_SOURCE.manual;
  const {subject, version} = hostingSubject(row);
  const where = componentOf(row);
  return [
    {
      // Who gave the date is part of the key: a date a person set and one endoflife.date gave are different claims (spec §9).
      dedupeKey: key('eos', byPerson ? NOTICE_SOURCE.manual : NOTICE_SOURCE.endOfLifeDate, row.provider, row.service, row.runtime, version, date),
      category: NOTICE_CATEGORY.lifecycle,
      severity: isPast ? NOTICE_SEVERITY.high : NOTICE_SEVERITY.medium,
      title: titleOf(isPast ? `${subject} is past end of support (${date})` : `${subject} reaches end of support on ${date}`, subject),
      summary: isPast
        ? `${subject} stopped getting security fixes on ${date}. Move to a supported version.`
        : `${subject} stops getting security fixes on ${date}. Plan the upgrade before then.`,
      source: byPerson ? NOTICE_SOURCE.manual : NOTICE_SOURCE.endOfLifeDate,
      sourceName: byPerson ? SOURCE_NAME.manual : SOURCE_NAME.endOfLifeDate,
      sourceUrl: byPerson ? null : endOfLifePage(row),
      externalId: null,
      origin: byPerson ? NOTICE_ORIGIN.person : NOTICE_ORIGIN.external,
      publishedAt: null,
      dueOn: date,
      match: {
        component: where,
        version,
        region: row.region,
        matchReason: byPerson
          ? `A person set the end-of-support date of ${subject} on ${app.name}'s ${where} to ${date}.`
          : `${app.name} runs ${subject} on ${where}; endoflife.date gives ${date} as its end of support${row.isVersionInexact ? ' (the version matched several releases, so this is the earliest date)' : ''}.`,
        confidence: row.isVersionInexact ? MATCH_CONFIDENCE.medium : MATCH_CONFIDENCE.high,
      },
    },
  ];
}

function incidentNotices(app: {name: string}, row: HostingRecord): DerivedNotice[] {
  const where = componentOf(row);
  return row.incidents.map((incident) => {
    const namesService = incident.scope === INCIDENT_SCOPE.service;
    const title = titleOf(incident.title, `${row.provider} incident`);
    return {
      // Some feeds link every event to one general page, so the title is part of the key too.
      dedupeKey: key('status', row.provider, incident.url, title, incident.startedAt),
      category: NOTICE_CATEGORY.outage,
      severity: INCIDENT_SEVERITY[incident.impact],
      title,
      summary: cut(`${row.provider} reports: ${title}`, NOTICE_SUMMARY_MAX_LENGTH),
      source: NOTICE_SOURCE.statusFeed,
      sourceName: `${row.provider} status`,
      sourceUrl: incident.url,
      externalId: null,
      origin: NOTICE_ORIGIN.external,
      publishedAt: incident.startedAt ? new Date(incident.startedAt) : null,
      dueOn: null,
      match: {
        component: where,
        version: null,
        region: row.region,
        matchReason: namesService
          ? `${row.provider}'s status page names ${app.name}'s service or region (${[row.service, row.region].filter(Boolean).join(', ')}).`
          : `${row.provider}'s status page reports this without naming ${app.name}'s service or region, so it may not affect it.`,
        confidence: namesService ? MATCH_CONFIDENCE.high : MATCH_CONFIDENCE.low,
      },
    };
  });
}

/**
 * [130] The notices of an app's indirect packages: one per counted advisory (Critical, High or unrated; Moderate and Low
 * ones count nowhere, nor does one marked Not affected) and package name, under the same dedupe key as a direct package's, so an advisory is one notice whatever brings it
 * in. The match names the direct packages that bring it in and the version that fixes it, or says OSV lists none, and
 * the fix is to update those, or to mark the advisory Not affected. A notice a direct package already derives for the
 * same component is left to it: counted once, as direct.
 */
export function indirectNotices(app: {name: string}, packages: IndirectPackageRecord[], derived: DerivedNotice[]): DerivedNotice[] {
  const taken = new Set(derived.map((notice) => key(notice.dedupeKey, notice.match.component)));
  const byNoticeAndName = new Map<string, {advisory: IndirectAdvisory; name: string; versions: string[]; via: string[]; fixes: string[]}>();
  for (const row of packages) {
    for (const advisory of row.advisories.filter(isCountedAdvisory)) {
      const id = key(key(NOTICE_SOURCE.osv, advisory.id), row.name);
      const group = byNoticeAndName.get(id) ?? {advisory, name: row.name, versions: [], via: [], fixes: []};
      group.versions.push(row.version);
      group.via.push(...row.via.filter((name) => !group.via.includes(name)));
      if (advisory.fixedVersion) group.fixes.push(advisory.fixedVersion);
      byNoticeAndName.set(id, group);
    }
  }
  return [...byNoticeAndName.entries()]
    .filter(([id]) => !taken.has(id))
    .map(([, {advisory, name, versions, via, fixes}]) => {
      const through = via.length ? via.join(', ') : 'another package';
      const fix = fixes.length ? `It needs ${name} ${fixes.join(' or ')} or later` : `OSV lists no fixed version of ${name} yet`;
      return {
        dedupeKey: key(NOTICE_SOURCE.osv, advisory.id),
        category: NOTICE_CATEGORY.security,
        severity: advisory.severity,
        title: titleOf(advisory.summary, advisory.id),
        summary: cut(clean(`${advisory.id}${advisory.aliases.length ? ` (also ${advisory.aliases.join(', ')})` : ''}: ${advisory.summary}`), NOTICE_SUMMARY_MAX_LENGTH),
        source: NOTICE_SOURCE.osv,
        sourceName: SOURCE_NAME.osv,
        sourceUrl: advisoryUrl(advisory.id),
        externalId: advisory.id,
        origin: NOTICE_ORIGIN.external,
        publishedAt: null,
        dueOn: null,
        match: {
          component: name,
          version: versions.join(INDIRECT_VERSIONS_SEPARATOR),
          region: null,
          matchReason: `${app.name} uses ${name} ${versions.join(INDIRECT_VERSIONS_SEPARATOR)} as an indirect package, brought in by ${through}, which OSV lists as affected by ${advisory.id}. ${fix}: update ${through} to a version that brings in a fixed one, or mark the advisory Not affected.`,
          confidence: MATCH_CONFIDENCE.high,
        },
      };
    });
}

/** [85] A match a sync closed because the app no longer has what it matched (an archived app's are not counted). */
export type ResolvedMatch = {noticeId: string; component: string};

/**
 * Brings one app's notices in line with what is stored about it: new notices and
 * matches are added, existing ones updated (last seen, severity, wording), and matches
 * the app no longer has are marked resolved. An archived app has nothing left, so all
 * its matches resolve. A notice with no open match left is marked resolved upstream
 * (no app is affected any more). Nothing is deleted.
 *
 * Syncs in one workspace run one at a time (a transaction-level advisory lock): notices
 * are shared between apps, so two at once could deadlock or both miss the last open match.
 * Runs in its own (sub)transaction, so a failure rolls back only the sync. Answers the matches it resolved ([85]).
 */
export async function syncAppNotices(
  db: AppDatabase,
  workspaceId: string,
  appId: string,
  now = new Date(),
  today = todayIso(),
): Promise<ResolvedMatch[]> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`notices:${workspaceId}`}))`);
    const [app] = await tx
      .select({id: apps.id, name: apps.name, archivedAt: apps.archivedAt})
      .from(apps)
      .where(and(eq(apps.workspaceId, workspaceId), eq(apps.id, appId)));
    if (!app) {
      return [];
    }
    const dependencies = app.archivedAt ? [] : await loadDependencies(tx, and(eq(appDependencies.workspaceId, workspaceId), eq(appDependencies.appId, appId)));
    const direct = app.archivedAt
      ? []
      : noticesForApp(
          app,
          dependencies,
          await loadHosting(tx, and(eq(appHosting.workspaceId, workspaceId), eq(appHosting.appId, appId))),
          today,
          (await contractSummaries(tx, workspaceId, [appId], now)).get(appId) ?? null,
          now,
        );
    const indirect = app.archivedAt ? [] : indirectNotices(app, (await countedIndirectPackages(tx, workspaceId, [appId])).get(appId) ?? [], direct);
    const derived = [...direct, ...indirect];
    // Handled matches the source had stopped reporting: if they come back, they reopen.
    const handledAndResolved = await tx
      .select()
      .from(appNoticeMatches)
      .where(
        and(
          eq(appNoticeMatches.workspaceId, workspaceId),
          eq(appNoticeMatches.appId, appId),
          eq(appNoticeMatches.status, MATCH_STATUS.handled),
          isNotNull(appNoticeMatches.resolvedAt),
        ),
      );
    // [50] Which matches are open before this sync, so each new or returning one is recorded once.
    const openBefore = await tx
      .select({noticeId: appNoticeMatches.noticeId, component: appNoticeMatches.component})
      .from(appNoticeMatches)
      .where(and(eq(appNoticeMatches.workspaceId, workspaceId), eq(appNoticeMatches.appId, appId), isNull(appNoticeMatches.resolvedAt)));
    const seenMatchIds: string[] = [];
    for (const {match, ...facts} of derived) {
      const noticeId = await upsertNotice(tx, workspaceId, facts, now);
      const matchId = await upsertMatch(tx, workspaceId, noticeId, appId, match, now);
      seenMatchIds.push(matchId);
      if (!openBefore.some((row) => row.noticeId === noticeId && row.component === match.component)) {
        const event = {action: AUDIT_ACTION.noticeOpened, actor: SYSTEM_ACTOR, fromValue: null, toValue: facts.severity, snoozedUntil: null, note: match.matchReason, now};
        await recordMatchEvent(tx, workspaceId, {id: matchId, appId, noticeId}, event);
      }
      const returning = handledAndResolved.find((row) => row.id === matchId);
      if (returning) {
        await reopenBySource(tx, workspaceId, returning, now);
      }
    }
    const resolved = await tx
      .update(appNoticeMatches)
      .set({resolvedAt: now})
      .where(
        and(
          eq(appNoticeMatches.workspaceId, workspaceId),
          eq(appNoticeMatches.appId, appId),
          isNull(appNoticeMatches.resolvedAt),
          seenMatchIds.length ? notInArray(appNoticeMatches.id, seenMatchIds) : undefined,
          // [36] A notice a person entered has no source to stop reporting it: no check resolves it.
          notInArray(
            appNoticeMatches.noticeId,
            tx
              .select({id: notices.id})
              .from(notices)
              .where(and(eq(notices.workspaceId, workspaceId), inArray(notices.category, ENTERED_NOTICE_CATEGORIES))),
          ),
        ),
      )
      .returning({id: appNoticeMatches.id, noticeId: appNoticeMatches.noticeId, component: appNoticeMatches.component, version: appNoticeMatches.version, matchReason: appNoticeMatches.matchReason, severity: sql<string>`(select ${notices.severity} from ${notices} where ${notices.id} = ${appNoticeMatches.noticeId})`});
    // An archived app's notices close because of the archiving (its own event), not because a source stopped.
    const closed = app.archivedAt || resolved.length === 0 ? [] : await tx.select().from(notices).where(inArray(notices.id, resolved.map((row) => row.noticeId)));
    const indirectNow = closed.length === 0 ? null : await indirectState(tx, workspaceId, appId, resolved.map((row) => row.component));
    for (const row of app.archivedAt ? [] : resolved) {
      const notice = closed.find((candidate) => candidate.id === row.noticeId);
      // [129] Why it closed, not why it opened; a notice other than a package's keeps its reason as before.
      const why = notice ? closingReason(app.name, row, notice, dependencies, indirectNow) : null;
      const event = {action: AUDIT_ACTION.noticeResolved, actor: SYSTEM_ACTOR, fromValue: why?.notAffectedId ?? null, toValue: row.severity, snoozedUntil: null, note: why?.note ?? row.matchReason, now};
      await recordMatchEvent(tx, workspaceId, {id: row.id, appId, noticeId: row.noticeId}, event);
    }
    await markResolvedUpstream(tx, workspaceId, [...new Set(resolved.map((row) => row.noticeId))], now);
    return app.archivedAt ? [] : resolved.map(({noticeId, component}) => ({noticeId, component}));
  });
}

/**
 * [129] Why a sync closed an app's match on a package's advisory, for its history: the package is gone, a person marked the
 * advisory Not affected for the version in use (the mark is named by its id, `notAffectedId`, and who made it is read
 * from the mark when the history is read, so personal-data removal holds; the reason's words are never copied), or the
 * version in use is one the source does not list. That last is said only when the source answered for the version in use
 * (checked, no check error); otherwise the version is "not yet checked". Null for any other notice, which keeps the
 * reason it matched on.
 */
function closingReason(
  appName: string,
  {component, version}: {component: string; version: string | null},
  notice: {category: string; source: string; sourceName: string; externalId: string | null},
  dependencies: DependencyRecord[],
  indirect: IndirectState | null,
): {note: string; notAffectedId: string | null} | null {
  if (notice.category !== NOTICE_CATEGORY.security) {
    return null;
  }
  const dependency = dependencies.find((row) => row.name.toLowerCase() === component.toLowerCase());
  const indirectVersions = indirect?.versions.get(component.toLowerCase());
  // [130] A name can be both a direct package and an indirect one at another version: the match's version says which.
  if (!dependency || isIndirectMatch(version, dependency.currentVersion, indirectVersions)) {
    return indirectClosingReason(appName, component, notice.externalId, indirect);
  }
  const record = notice.externalId ? findAdvisory(dependency, notice.externalId)?.notAffected : null;
  if (record?.isApplying) {
    return {note: `${NOT_AFFECTED_CLOSING_NOTE} on ${record.decidedAt.toISOString().slice(0, 10)}`, notAffectedId: record.id};
  }
  if (notice.source === NOTICE_SOURCE.manual) {
    return {note: `${appName}'s ${component} ${dependency.currentVersion} no longer lists ${notice.externalId}`, notAffectedId: null};
  }
  const isAnswered = dependency.checkedAt !== null && dependency.checkError === null;
  const answer = isAnswered ? `which ${notice.sourceName} does not list as affected` : `not yet checked by ${notice.sourceName}`;
  // [130] The version it matched is neither in use now, and the name is an indirect package too: say what each is now.
  const alsoIndirect = indirectVersions !== undefined && version !== dependency.currentVersion ? `, and ${component} ${indirectVersions} as an indirect package` : '';
  return {note: `${appName} now uses ${component} ${dependency.currentVersion}, ${answer}${alsoIndirect}`, notAffectedId: null};
}

/** [130] The app's indirect packages as a closing note needs them: the Not affected records in force, and the versions installed by name. */
type IndirectState = {marks: NotAffectedRecord[]; versions: Map<string, string>};

async function indirectState(tx: AppDatabase, workspaceId: string, appId: string, components: string[]): Promise<IndirectState> {
  const marks = (await indirectMarks(tx, workspaceId, [appId])).map(({record}) => record);
  return {marks, versions: await indirectVersionsOf(tx, workspaceId, appId, components)};
}

/**
 * [130] Why a sync closed a match on a package that is not a direct dependency: gone, marked Not affected (AC8) on a
 * version still installed, or now at another version.
 */
function indirectClosingReason(appName: string, component: string, advisoryId: string | null, indirect: IndirectState | null): {note: string; notAffectedId: string | null} {
  const versions = indirect?.versions.get(component.toLowerCase());
  if (!indirect || !versions) {
    return {note: `${appName} no longer uses ${component}`, notAffectedId: null};
  }
  const installed = versions.split(INDIRECT_VERSIONS_SEPARATOR);
  const mark = indirect.marks.find(
    (record) => record.packageName.toLowerCase() === component.toLowerCase() && installed.includes(record.version) && record.advisoryId.toUpperCase() === advisoryId?.toUpperCase(),
  );
  if (mark) {
    return {note: `${NOT_AFFECTED_CLOSING_NOTE} on ${mark.decidedAt.toISOString().slice(0, 10)}`, notAffectedId: mark.id};
  }
  return {note: `${appName} now uses ${component} ${versions} as an indirect package`, notAffectedId: null};
}

/**
 * The sync as a follow-up to a write or a check: a failure is logged (by name only) and
 * never fails the write or the check that triggered it; the next sync tries again. [131] It answers the matches it
 * closed, or null when it failed, so a caller that reports on it (Check now) can say the notices were not updated.
 */
export async function syncAppNoticesSafely(db: AppDatabase, workspaceId: string, appId: string, cause: ScoreCause | null, now = new Date()): Promise<ResolvedMatch[] | null> {
  let resolved: ResolvedMatch[] | null = null;
  try {
    resolved = await syncAppNotices(db, workspaceId, appId, now);
  } catch (error) {
    console.error('Notice sync failed', {name: (error as Error | undefined)?.name, code: errorCode(error)});
  }
  // [33] The same follow-up records the score when it changed, naming what changed it. A run that records
  // the score once at its end (the daily job) passes no cause.
  if (cause !== null) {
    await recordScoreChangeSafely(db, workspaceId, appId, cause, now);
  }
  return resolved;
}

/**
 * Syncs every active app in the workspace (the daily job), one app at a time; one bad app never stops the rest. `apps`
 * counts the apps synced. [110] No app is started after the daily job call's `deadline`: `notRead` counts those, and
 * the next call syncs the workspace again.
 */
export async function syncWorkspaceNotices(
  db: AppDatabase,
  workspaceId: string,
  now = new Date(),
  today = todayIso(),
  deadline?: Date,
): Promise<{apps: number; notRead: number}> {
  const rows = await db.select({id: apps.id}).from(apps).where(activeAppsIn(workspaceId));
  const synced = {apps: 0, notRead: 0};
  for (const [index, row] of rows.entries()) {
    if (timeLeft(deadline) === 0) {
      synced.notRead = rows.length - index;
      break;
    }
    try {
      await syncAppNotices(db, workspaceId, row.id, now, today);
      synced.apps += 1;
    } catch (error) {
      console.error('Notice sync failed for an app', {name: (error as Error | undefined)?.name, code: errorCode(error)});
    }
    await recordScoreChangeSafely(db, workspaceId, row.id, SCORE_CAUSE.dailyCheck, new Date());
  }
  return synced;
}

/** True when the workspace has no notices yet: the start-up backfill only runs then, so a restart never bumps last-seen times. */
export async function hasNoNotices(db: AppDatabase, workspaceId: string): Promise<boolean> {
  const [row] = await db.select({id: notices.id}).from(notices).where(eq(notices.workspaceId, workspaceId)).limit(1);
  return !row;
}

async function upsertNotice(tx: AppDatabase, workspaceId: string, facts: NoticeFacts, now: Date): Promise<string> {
  const [row] = await tx
    .insert(notices)
    .values({id: newId(), workspaceId, ...facts, firstSeenAt: now, lastSeenAt: now})
    .onConflictDoUpdate({
      target: [notices.workspaceId, notices.dedupeKey],
      set: {
        severity: facts.severity,
        title: facts.title,
        summary: facts.summary,
        sourceUrl: facts.sourceUrl,
        publishedAt: facts.publishedAt,
        dueOn: facts.dueOn,
        lastSeenAt: now,
        resolvedUpstreamAt: null,
      },
    })
    .returning({id: notices.id});
  return row.id;
}

async function upsertMatch(
  tx: AppDatabase,
  workspaceId: string,
  noticeId: string,
  appId: string,
  match: MatchFacts,
  now: Date,
): Promise<string> {
  const [row] = await tx
    .insert(appNoticeMatches)
    .values({id: newId(), workspaceId, noticeId, appId, ...match, firstSeenAt: now, lastSeenAt: now})
    .onConflictDoUpdate({
      target: [appNoticeMatches.noticeId, appNoticeMatches.appId, appNoticeMatches.component],
      set: {
        version: match.version,
        region: match.region,
        matchReason: match.matchReason,
        confidence: match.confidence,
        lastSeenAt: now,
        resolvedAt: null,
      },
    })
    .returning({id: appNoticeMatches.id});
  return row.id;
}

/** Notices among `noticeIds` with no open match left are resolved upstream. */
async function markResolvedUpstream(tx: AppDatabase, workspaceId: string, noticeIds: string[], now: Date): Promise<void> {
  if (noticeIds.length === 0) {
    return;
  }
  await tx
    .update(notices)
    .set({resolvedUpstreamAt: now})
    .where(
      and(
        eq(notices.workspaceId, workspaceId),
        inArray(notices.id, noticeIds),
        isNull(notices.resolvedUpstreamAt),
        sql`not exists (select 1 from ${appNoticeMatches} m where m.notice_id = ${notices.id} and m.resolved_at is null)`,
      ),
    );
}

// --- Reading -----------------------------------------------------------------

export type NoticeMatchView = {
  id: string;
  app: {id: string; name: string};
  component: string;
  version: string | null;
  region: string | null;
  matchReason: string;
  confidence: MatchConfidence;
  firstSeenAt: Date;
  lastSeenAt: Date;
  resolvedAt: Date | null;
  /** Where it stands for this app; a snooze whose date has come reads as new. */
  status: MatchStatus;
  statusNote: string | null;
  snoozedUntil: string | null;
  statusChangedAt: Date | null;
  assignee: {id: string; name: string} | null;
  /** [150] An OSV advisory's: where the affected version runs and what the repository has of it; null for other notices. */
  whereItRuns: WhereItRuns | null;
};

/** JSON shape of a notice in the API: the notice, its source, and the active apps it matches. */
export type NoticeView = NoticeFacts & {
  id: string;
  firstSeenAt: Date;
  lastSeenAt: Date;
  resolvedUpstreamAt: Date | null;
  matches: NoticeMatchView[];
  /**
   * [46] When the workspace turned summaries on and the source text is long: its first sentences, quoted as they are
   * (extractive, D12). Generated, so it is labelled so; worked out on read, never stored, never used for severity,
   * matching or score.
   */
  generatedSummary: string | null;
};

export type NoticeListQuery = {appId?: string | null; severity?: string | null; category?: string | null; state?: string | null};

/**
 * Notices that concern active apps, most severe first, then the soonest date.
 * `open` (the default): not resolved upstream and still matching an app; `resolved`: the rest.
 */
export async function listNotices(db: AppDatabase, workspaceId: string, query: NoticeListQuery = {}): Promise<NoticeView[]> {
  const state = oneOf(NOTICE_STATES, query.state, 'state') ?? NOTICE_STATE.open;
  const severity = oneOf(NOTICE_SEVERITIES, query.severity, 'severity');
  const category = oneOf(NOTICE_CATEGORIES, query.category, 'category');
  if (query.appId && !isUuid(query.appId)) {
    return [];
  }
  const views = await loadNoticeViews(db, workspaceId, {
    severity,
    category,
    appId: query.appId ?? undefined,
  });
  return views.filter((view) => {
    // Filtered by app, a notice is open or resolved for that app alone.
    const relevant = query.appId ? view.matches.filter((match) => match.app.id === query.appId) : view.matches;
    const isOpen = view.resolvedUpstreamAt === null && relevant.some((match) => match.resolvedAt === null);
    return state === NOTICE_STATE.all || (state === NOTICE_STATE.open) === isOpen;
  });
}

/** One notice with its matches on active apps. 404 outside the workspace. */
export async function getNotice(db: AppDatabase, workspaceId: string, id: string): Promise<NoticeView> {
  const [view] = isUuid(id) ? await loadNoticeViews(db, workspaceId, {id}) : [];
  if (!view) {
    throw new NotFoundError('Notice not found');
  }
  return view;
}

async function loadNoticeViews(
  db: AppDatabase,
  workspaceId: string,
  filter: {id?: string; severity?: NoticeSeverity; category?: NoticeCategory; appId?: string},
): Promise<NoticeView[]> {
  const rows = await db
    .select({notice: notices, match: appNoticeMatches, app: {id: apps.id, name: apps.name}, assignee: {id: assignee.id, name: assignee.name}})
    .from(notices)
    .innerJoin(appNoticeMatches, and(eq(appNoticeMatches.noticeId, notices.id), eq(appNoticeMatches.workspaceId, workspaceId)))
    .innerJoin(apps, and(eq(apps.id, appNoticeMatches.appId), activeAppsIn(workspaceId)))
    .leftJoin(assignee, eq(assignee.id, appNoticeMatches.assigneeId))
    .where(
      and(
        eq(notices.workspaceId, workspaceId),
        filter.id ? eq(notices.id, filter.id) : undefined,
        filter.severity ? eq(notices.severity, filter.severity) : undefined,
        filter.category ? eq(notices.category, filter.category) : undefined,
        filter.appId
          ? sql`exists (select 1 from ${appNoticeMatches} f where f.notice_id = ${notices.id} and f.app_id = ${filter.appId})`
          : undefined,
      ),
    )
    .orderBy(asc(notices.dueOn), desc(notices.lastSeenAt), asc(apps.name));
  const isSummarised = await areNoticeSummariesEnabled(db, workspaceId);
  const byId = new Map<string, NoticeView>();
  for (const {notice, match, app, assignee: person} of rows) {
    const view = byId.get(notice.id) ?? {...toNoticeView(notice), generatedSummary: isSummarised ? extractSummary(notice.summary) : null};
    view.matches.push(toMatchView(match, app, person));
    byId.set(notice.id, view);
  }
  const views = [...byId.values()];
  await addWhereItRuns(db, workspaceId, views.flatMap((view) => view.matches.map((match) => ({notice: view, match}))));
  return views.sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);
}

/** [150] Fills in `whereItRuns` on each match of an OSV advisory (the only notices about a package's version). */
async function addWhereItRuns(db: AppDatabase, workspaceId: string, items: {notice: Pick<NoticeView, 'source' | 'externalId'>; match: NoticeMatchView}[]): Promise<void> {
  const advisories = items.filter(({notice}) => notice.source === NOTICE_SOURCE.osv && notice.externalId !== null);
  const answers = await whereItRuns(
    db,
    workspaceId,
    advisories.map(({notice, match}) => ({key: match.id, appId: match.app.id, component: match.component, version: match.version, advisoryId: notice.externalId!})),
  );
  advisories.forEach(({match}) => (match.whereItRuns = answers.get(match.id) ?? null));
}

const assignee = alias(people, 'assignee');

function toMatchView(match: AppNoticeMatchRow, app: {id: string; name: string}, person: {id: string; name: string} | null): NoticeMatchView {
  const status = effectiveStatus(match);
  return {
    id: match.id,
    app,
    component: match.component,
    version: match.version,
    region: match.region,
    matchReason: match.matchReason,
    confidence: match.confidence as MatchConfidence,
    firstSeenAt: match.firstSeenAt,
    lastSeenAt: match.lastSeenAt,
    resolvedAt: match.resolvedAt,
    status,
    statusNote: status === match.status ? match.statusNote : null,
    snoozedUntil: status === match.status ? match.snoozedUntil : null,
    statusChangedAt: match.statusChangedAt,
    assignee: person,
    whereItRuns: null,
  };
}

/** One notice-on-an-app, as the action routes answer with. 404 outside the workspace. */
export async function getMatch(db: AppDatabase, workspaceId: string, id: string): Promise<NoticeMatchView> {
  const [row] = isUuid(id)
    ? await db
        .select({match: appNoticeMatches, app: {id: apps.id, name: apps.name}, assignee: {id: assignee.id, name: assignee.name}, notice: {source: notices.source, externalId: notices.externalId}})
        .from(appNoticeMatches)
        .innerJoin(apps, eq(apps.id, appNoticeMatches.appId))
        .innerJoin(notices, eq(notices.id, appNoticeMatches.noticeId))
        .leftJoin(assignee, eq(assignee.id, appNoticeMatches.assigneeId))
        .where(and(eq(appNoticeMatches.workspaceId, workspaceId), eq(appNoticeMatches.id, id)))
    : [];
  if (!row) {
    throw new NotFoundError('Notice match not found');
  }
  const match = toMatchView(row.match, row.app, row.assignee);
  await addWhereItRuns(db, workspaceId, [{notice: {source: row.notice.source as NoticeSource, externalId: row.notice.externalId}, match}]);
  return match;
}

function toNoticeView(notice: typeof notices.$inferSelect): Omit<NoticeView, 'generatedSummary'> {
  return {
    id: notice.id,
    dedupeKey: notice.dedupeKey,
    category: notice.category as NoticeCategory,
    severity: notice.severity as NoticeSeverity,
    title: notice.title,
    summary: notice.summary,
    source: notice.source as NoticeSource,
    sourceName: notice.sourceName,
    sourceUrl: notice.sourceUrl,
    externalId: notice.externalId,
    origin: notice.origin as NoticeOrigin,
    publishedAt: notice.publishedAt,
    dueOn: notice.dueOn,
    firstSeenAt: notice.firstSeenAt,
    lastSeenAt: notice.lastSeenAt,
    resolvedUpstreamAt: notice.resolvedUpstreamAt,
    matches: [],
  };
}

function oneOf<T extends string>(allowed: readonly T[], value: string | null | undefined, name: string): T | undefined {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }
  if (!(allowed as readonly string[]).includes(value)) {
    throw new ValidationError(`${name} must be one of: ${allowed.join(', ')}`);
  }
  return value as T;
}
