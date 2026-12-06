'use client';

import {useEffect, useRef, useState} from 'react';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {DateInput} from '@astryxdesign/core/DateInput';
import {Divider} from '@astryxdesign/core/Divider';
import {Drawer} from '@astryxdesign/core/Drawer';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack} from '@astryxdesign/core/HStack';
import {Icon} from '@astryxdesign/core/Icon';
import {IconButton} from '@astryxdesign/core/IconButton';
import {Link} from '@astryxdesign/core/Link';
import {MetadataList, MetadataListItem} from '@astryxdesign/core/MetadataList';
import {MultiSelector} from '@astryxdesign/core/MultiSelector';
import {Selector} from '@astryxdesign/core/Selector';
import {Text} from '@astryxdesign/core/Text';
import {TextArea} from '@astryxdesign/core/TextArea';
import {VStack} from '@astryxdesign/core/VStack';
import {APP_TAB, AUDIT_ACTION, ENTERED_NOTICE_CATEGORIES, MATCH_STATUS, NOTICE_CATEGORY, OPEN_MATCH_STATUSES, appRoute, appTabRoute, type MatchStatus} from '@/lib/constants';
import type {Dependency, Notice} from '@/lib/ui/api-client';
import {MATCH_CONFIDENCE_LABEL} from '@/lib/ui/copy';
import {fixInstructions, isCodeFixable} from '@/lib/ui/fix-instructions';
import {whereItRunsLine} from '@/lib/ui/notice-where';
import {nextStep, notAffectedChoice, tomorrow, type InboxRow, type NotAffectedPackage} from '@/lib/ui/notice-inbox';
import {affectsDetail, alsoOnThisPackage, noticePill, otherNoticeLine, panelMeta, sourceLine} from '@/lib/ui/notice-panel';
import {formatDate} from '@/lib/ui/register-view';
import {assignMatchAction, changeMatchStatusAction, linkNoticeAction} from '../actions';
import type {PersonOption} from '../applications/AppForm';
import {AppIcon} from '../_components/AppIdentity';
import {CopyFixButton} from '../_components/CopyFixButton';
import {FormError} from '../_components/FormError';
import {NotAffectedButton} from '../_components/NotAffected';
import {isoDate} from '../_components/iso-date';
import {useAction} from '../_components/use-action';
import {useConfirmWithUndo, type MatchKeys} from './use-confirm-with-undo';

type Mode = 'snooze' | 'handle' | 'assign' | 'link' | null;

export const DONE_MESSAGE: Record<MatchStatus, string> = {
  [MATCH_STATUS.new]: 'Reopened',
  [MATCH_STATUS.reviewing]: 'Marked as reviewing',
  [MATCH_STATUS.snoozed]: 'Snoozed',
  [MATCH_STATUS.handled]: 'Marked handled',
};
/** What the note on a notice's status is, in its own words. */
const NOTE_LABEL: Partial<Record<MatchStatus, string>> = {[MATCH_STATUS.handled]: 'Evidence', [MATCH_STATUS.snoozed]: 'Why it is snoozed'};
/** [77] The panel's title, which the page focuses when a person chooses a notice. */
export const NOTICE_PANEL_TITLE_ID = 'notice-panel-title';
const PADDING = 4;

/** [77] An application the page knows, with its repository for Copy fix instructions (#119). */
/** An active app, with each package's latest known version for Copy fix instructions (#119), and [129] its advisories for "Not affected…". */
/** `iconVersion`: [80] its stored icon's version, or null for its initials. */
export type ActiveApp = {id: string; name: string; repositoryUrl: string | null; iconVersion: string | null; packages: (NotAffectedPackage & Pick<Dependency, 'latestVersion'>)[]};

type Props = {
  row: InboxRow | null;
  /** [77] On a wide screen the notice sits in a panel beside the list; on a narrow one it opens in a modal drawer. */
  isPanel: boolean;
  /** Every notice, for the other open advisories on the same package. */
  notices: Notice[];
  people: PersonOption[];
  keys: MatchKeys;
  today: string;
  now: Date;
  onClose: () => void;
  /** [36] Active applications an entered notice can also be linked to, and the key for linking. */
  activeApps: ActiveApp[];
  linkKey: string;
};

/**
 * The open notice ([118], Figma 30:3296 / 30:3388): its pill, kind, status and owner, the title and what it affects; then
 * "What to do" with its actions under it (one primary); then the evidence, each part separated by a hairline. Each
 * action confirms with a toast that offers Undo. The page mounts one per notice (keyed by match), so nothing typed for
 * one notice carries over to the next.
 */
export function NoticeDrawer({row, isPanel, notices, people, keys, today, now, onClose, activeApps, linkKey}: Props) {
  const [mode, setMode] = useState<Mode>(null);
  const [note, setNote] = useState('');
  const [until, setUntil] = useState('');
  const [assignee, setAssignee] = useState<string | null>(null);
  const [linkIds, setLinkIds] = useState<string[]>([]);
  const action = useAction();
  const confirm = useConfirmWithUndo(keys);
  const titleRef = useRef<HTMLHeadingElement>(null);
  // A drawer that opens with the page (a deep link, Back) takes focus too, so Escape and Tab work in it (WAI-ARIA dialog).
  // The panel is not modal: the page moves focus to it only when a person chooses a notice.
  useEffect(() => {
    const title = titleRef.current;
    if (!isPanel && title && !title.closest('dialog,[role="dialog"]')?.contains(document.activeElement)) {
      title.focus();
    }
  }, [isPanel]);

  if (!row) {
    return null;
  }
  const {notice, match} = row;
  const where = whereItRunsLine(match.whereItRuns, match.component, now);
  // [36] A licensing or pricing notice a person entered: no source checks it again.
  const isEntered = (ENTERED_NOTICE_CATEGORIES as readonly string[]).includes(notice.category);
  const isOpen = OPEN_MATCH_STATUSES.includes(match.status);
  // #119: a code change fixes an advisory or an end of support, so an agent can start on it.
  const canCopyFix = isOpen && isCodeFixable(notice);
  const pill = noticePill(row, today);
  const affects = affectsDetail(row);
  const alsoHere = alsoOnThisPackage(row, notices);
  const app = activeApps.find(({id}) => id === match.app.id);
  // [129] An open notice on an advisory monitoring found offers "Not affected…", as the application page does.
  const notAffected = isOpen ? notAffectedChoice(row, app?.packages ?? []) : null;
  const reset = () => {
    setMode(null);
    setNote('');
    setUntil('');
    setLinkIds([]);
    action.clearError();
  };
  const close = () => {
    reset();
    onClose();
  };
  const linkable = activeApps.filter((other) => !notice.matches.some((linked) => linked.app.id === other.id));
  const link = () =>
    action.run(
      () => linkNoticeAction(linkKey, notice.id, linkIds),
      () => reset(),
    );
  const setStatus = (status: MatchStatus, extra: {note?: string; snoozedUntil?: string} = {}) =>
    action.run(
      () => changeMatchStatusAction(keys.status[match.id], match.id, {status, ...extra}),
      () => {
        reset();
        confirm(`${DONE_MESSAGE[status]}: ${notice.title}`, match.id, {action: AUDIT_ACTION.noticeStatusChanged, toValue: status});
      },
    );
  const assign = () =>
    action.run(
      () => assignMatchAction(keys.assign[match.id], match.id, assignee),
      () => {
        reset();
        confirm(assignee ? 'Owner assigned' : 'Owner cleared', match.id, {action: AUDIT_ACTION.noticeAssigned, toValue: assignee});
      },
    );

  const body = (
    <VStack gap={0}>
      <VStack gap={3} padding={PADDING}>
        <HStack gap={2} vAlign="center" hAlign="between">
          <HStack gap={2} wrap="wrap" vAlign="center">
            <Badge label={pill.label} variant={pill.variant} />
            <Text type="supporting" color="secondary">
              {panelMeta(row)}
            </Text>
          </HStack>
          {/* The same close control every dialog has ([30]); Escape closes it too. */}
          <IconButton label="Close" icon={<Icon icon="close" />} variant="ghost" size="sm" onClick={close} />
        </HStack>
        <Heading level={2} ref={titleRef} id={isPanel ? NOTICE_PANEL_TITLE_ID : undefined} tabIndex={-1} style={{fontSize: 'var(--font-size-xl)'}}>
          {notice.title}
        </Heading>
        <HStack gap={2} vAlign="center">
          <AppIcon appId={match.app.id} name={match.app.name} version={app?.iconVersion ?? null} size="xs" />
          <Text color="secondary">
            Affects <Link href={appRoute(match.app.id)} type="inherit">{match.app.name}</Link>
            {affects ? `, ${affects}.` : '.'}
          </Text>
        </HStack>
      </VStack>

      <Divider />
      {/* [70] What to do and its actions come before the evidence: the next step is the most obvious thing here. */}
      <VStack gap={3} padding={PADDING}>
        <VStack gap={1} hAlign="start">
          <Heading level={3}>What to do</Heading>
          <Text>{nextStep(notice, match, today)}</Text>
          {canCopyFix && (
            <CopyFixButton
              label="Copy fix instructions"
              variant="ghost"
              size="sm"
              markdown={() => fixInstructions({app: {name: match.app.name, repositoryUrl: app?.repositoryUrl ?? null}, rows: [row], dependencies: app?.packages, now})}
            />
          )}
        </VStack>
        <FormError error={action.error} />

        {mode === 'snooze' && (
          <VStack gap={3}>
            <DateInput label="Snooze until" value={isoDate(until)} onChange={(value) => setUntil(value ?? '')} min={isoDate(tomorrow(today))} isRequired />
            <TextArea label="Reason" value={note} onChange={(value) => setNote(value ?? '')} isRequired />
            <HStack gap={2}>
              <Button label="Snooze" variant="primary" isLoading={action.isPending} onClick={() => setStatus(MATCH_STATUS.snoozed, {note, snoozedUntil: until})} />
              <Button label="Cancel" variant="ghost" onClick={reset} />
            </HStack>
          </VStack>
        )}
        {mode === 'handle' && (
          <VStack gap={3}>
            <TextArea label="Evidence" description="What was done, and where to see it (a change, ticket or decision)." value={note} onChange={(value) => setNote(value ?? '')} isRequired />
            <HStack gap={2}>
              <Button label="Mark handled" variant="primary" isLoading={action.isPending} onClick={() => setStatus(MATCH_STATUS.handled, {note})} />
              <Button label="Cancel" variant="ghost" onClick={reset} />
            </HStack>
          </VStack>
        )}
        {mode === 'assign' && (
          <VStack gap={3}>
            <Selector label="Owner" options={people} value={assignee} onChange={setAssignee} hasSearch hasClear placeholder="No owner" />
            <HStack gap={2}>
              <Button label="Assign owner" variant="primary" isLoading={action.isPending} onClick={assign} />
              <Button label="Cancel" variant="ghost" onClick={reset} />
            </HStack>
          </VStack>
        )}
        {mode === 'link' && (
          <VStack gap={3}>
            <MultiSelector
              label="Also affects"
              options={linkable.map(({id, name}) => ({value: id, label: name}))}
              value={linkIds}
              onChange={setLinkIds}
              triggerDisplay="labels"
              placeholder="Choose applications"
              hasSearch
              width="100%"
            />
            <HStack gap={2}>
              <Button label="Link applications" variant="primary" isDisabled={linkIds.length === 0} isLoading={action.isPending} onClick={link} />
              <Button label="Cancel" variant="ghost" onClick={reset} />
            </HStack>
          </VStack>
        )}
        {mode === null && (
          <VStack gap={2}>
            <HStack gap={2} wrap="wrap" vAlign="center">
              {/* The one primary leads: Mark reviewing, then Mark handled once reviewing (as [70] decided), or Reopen. */}
              {match.status === MATCH_STATUS.new && (
                <Button label="Mark reviewing" variant="primary" isLoading={action.isPending} onClick={() => setStatus(MATCH_STATUS.reviewing)} />
              )}
              {match.status === MATCH_STATUS.reviewing && <Button label="Mark handled" variant="primary" onClick={() => setMode('handle')} />}
              {!isOpen && <Button label="Reopen" variant="primary" isLoading={action.isPending} onClick={() => setStatus(MATCH_STATUS.new)} />}
              {notice.category === NOTICE_CATEGORY.deadline && (
                <Button label="Record decision" variant="secondary" href={appTabRoute(match.app.id, APP_TAB.licence)} />
              )}
              <Button
                label="Assign owner"
                variant="secondary"
                onClick={() => {
                  setAssignee(match.assignee?.id ?? null);
                  setMode('assign');
                }}
              />
              {isOpen && <Button label="Snooze" variant="secondary" onClick={() => setMode('snooze')} />}
              {notAffected && <NotAffectedButton appId={match.app.id} dependency={notAffected.dependency} advisories={[notAffected.advisory]} />}
              {match.status === MATCH_STATUS.new && <Button label="Mark handled" variant="secondary" onClick={() => setMode('handle')} />}
              {isEntered && linkable.length > 0 && <Button label="Link to more applications" variant="ghost" onClick={() => setMode('link')} />}
            </HStack>
            {/* [118] Only beside Copy fix instructions: there, "review" could be taken for "fix". */}
            {match.status === MATCH_STATUS.new && canCopyFix && (
              <Text type="supporting" color="secondary">
                Mark reviewing records your review; it does not apply a fix.
              </Text>
            )}
          </VStack>
        )}
      </VStack>

      <Divider />
      <VStack padding={PADDING}>
        <MetadataList label={{position: 'top'}}>
          <MetadataListItem label="What happened">
            <VStack gap={1}>
              {/* [46] Generated, extractive: the first sentences of the text below, quoted as they are, and marked so. */}
              {notice.generatedSummary && (
                <VStack gap={1}>
                  <HStack gap={2} wrap="wrap" vAlign="center">
                    <Badge label="Generated summary" variant="neutral" />
                    <Text type="supporting" color="secondary">
                      Its first sentences, quoted from the text below
                    </Text>
                  </HStack>
                  <Text weight="bold">{`“${notice.generatedSummary}”`}</Text>
                </VStack>
              )}
              <Text>{notice.summary || notice.title}</Text>
              {notice.dueOn && <Text type="supporting" color="secondary">{`${isEntered ? 'Effective' : 'Date'}: ${formatDate(notice.dueOn)}`}</Text>}
            </VStack>
          </MetadataListItem>
          <MetadataListItem label="Why we think so">
            <VStack gap={2} hAlign="start">
              <Text>{match.matchReason}</Text>
              {where && <Text weight="semibold">{where}</Text>}
              <Badge label={MATCH_CONFIDENCE_LABEL[match.confidence]} variant="neutral" />
            </VStack>
          </MetadataListItem>
          <MetadataListItem label="Source">
            {/* [118] Figma: the source sits in a quiet well of its own. */}
            <VStack gap={1} padding={3} style={{backgroundColor: 'var(--color-background-muted)', borderRadius: 'var(--radius-element)'}}>
              {notice.sourceUrl ? (
                <Link href={notice.sourceUrl} target="_blank">
                  {isEntered ? 'Open the link given' : `View source: ${notice.sourceName}`}
                </Link>
              ) : (
                <Text>{notice.sourceName}</Text>
              )}
              <Text type="supporting" color="secondary">
                {sourceLine(notice, isEntered, now)}
              </Text>
            </VStack>
          </MetadataListItem>
          {match.statusNote && (
            <MetadataListItem label={NOTE_LABEL[match.status] ?? 'Note'}>
              <Text>{match.statusNote}</Text>
            </MetadataListItem>
          )}
          {alsoHere.length > 0 && (
            <MetadataListItem label="Also on this package">
              <VStack gap={1}>
                {alsoHere.map((other) => (
                  <Text key={other.match.id}>{otherNoticeLine(other)}</Text>
                ))}
              </VStack>
            </MetadataListItem>
          )}
        </MetadataList>
      </VStack>
    </VStack>
  );

  return isPanel ? (
    <Card padding={0}>
      {body}
    </Card>
  ) : (
    <Drawer isOpen onOpenChange={(isOpen) => !isOpen && close()} label={notice.title} width={520} padding={0} purpose="form">
      {body}
    </Drawer>
  );
}
