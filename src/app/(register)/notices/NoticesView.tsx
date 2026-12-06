'use client';

import {useEffect, useRef, useState} from 'react';
import {useSearchParams} from 'next/navigation';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Dialog, DialogHeader} from '@astryxdesign/core/Dialog';
import {Divider} from '@astryxdesign/core/Divider';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Heading} from '@astryxdesign/core/Heading';
import {useMediaQuery} from '@astryxdesign/core/hooks';
import {HStack} from '@astryxdesign/core/HStack';
import {Kbd} from '@astryxdesign/core/Kbd';
import {Link} from '@astryxdesign/core/Link';
import {List, ListItem} from '@astryxdesign/core/List';
import {SegmentedControl, SegmentedControlItem} from '@astryxdesign/core/SegmentedControl';
import {Selector} from '@astryxdesign/core/Selector';
import {Text} from '@astryxdesign/core/Text';
import {useToast} from '@astryxdesign/core/Toast';
import {VStack} from '@astryxdesign/core/VStack';
import {AUDIT_ACTION, FILTER_ALL, HANDLED_RECENTLY_DAYS, MATCH_STATUS, NOTICE_CATEGORIES, NOTICE_SEVERITIES, NOTICE_URGENCY, ROUTES, SOURCE_FRESH_HOURS, UI_QUERY, type NoticeUrgency} from '@/lib/constants';
import type {Notice} from '@/lib/ui/api-client';
import {NOTICE_CATEGORY_LABEL, NOTICE_SEVERITY_LABEL} from '@/lib/ui/copy';
import {
  actNowCount,
  DEFAULT_INBOX_VIEW,
  INBOX_GROUP,
  INBOX_STATUS,
  hasNarrowingFilters,
  inboxGroups,
  inboxQuery,
  inboxRows,
  inboxViewFrom,
  openCount,
  type InboxRow,
  type InboxView,
} from '@/lib/ui/notice-inbox';
import {noticePill, rowMeta} from '@/lib/ui/notice-panel';
import {changeMatchStatusAction} from '../actions';
import type {PersonOption} from '../applications/AppForm';
import {AppIcon} from '../_components/AppIdentity';
import {PageFrame} from '../_components/PageFrame';
import {PageHeader} from '../_components/PageHeader';
import {AddNoticeDialog} from './AddNoticeDialog';
import {DONE_MESSAGE, NOTICE_PANEL_TITLE_ID, NoticeDrawer, type ActiveApp} from './NoticeDrawer';
import {useConfirmWithUndo, type MatchKeys} from './use-confirm-with-undo';

/** [70] The view switch. "Handled recently" (the Governance Board's link) shows under Handled; `?status=all` under none. */
const STATUS_SEGMENTS = [
  {value: INBOX_STATUS.open, label: 'Open'},
  {value: INBOX_STATUS.snoozed, label: 'Snoozed'},
  {value: INBOX_STATUS.handled, label: 'Handled'},
];
const statusSegment = (status: InboxView['status']) => (status === INBOX_STATUS.handledRecently ? INBOX_STATUS.handled : status);
const EMPTY_VIEW: Partial<Record<InboxView['status'], string>> = {
  [INBOX_STATUS.snoozed]: 'No snoozed notices',
  [INBOX_STATUS.handled]: 'No handled notices',
};
/** [77] The list and the selected notice sit side by side from about 1024 px wide; below that a notice opens in a drawer. */
const WIDE_SCREEN = '(min-width: 64em)';
/** [77] The selected notice's panel: a stable name for assistive technology and tests. */
const PANEL_LABEL = 'Selected notice';
/** [70] Each urgency heading in its state's colour, on the list's own surface. */
const URGENCY_COLOR: Record<NoticeUrgency, string> = {
  [NOTICE_URGENCY.actNow]: 'var(--color-text-error)',
  [NOTICE_URGENCY.dueSoon]: 'var(--color-text-warning)',
  [NOTICE_URGENCY.toLookAt]: 'var(--color-text-info)',
  [NOTICE_URGENCY.notOpen]: 'var(--color-text-secondary)',
};
const SEVERITY_OPTIONS = [{value: FILTER_ALL, label: 'Any severity'}, ...NOTICE_SEVERITIES.map((value) => ({value, label: NOTICE_SEVERITY_LABEL[value]}))];
const CATEGORY_OPTIONS = [{value: FILTER_ALL, label: 'Any kind'}, ...NOTICE_CATEGORIES.map((value) => ({value, label: NOTICE_CATEGORY_LABEL[value]}))];
/** [118] "3 high-priority notices": the open critical and high ones (the High priority group), as the Figma header words it. */
const highPriorityLine = (count: number) => `${count} high-priority ${count === 1 ? 'notice' : 'notices'}`;
const GROUP_OPTIONS = [
  {value: INBOX_GROUP.urgency, label: 'By urgency'},
  {value: INBOX_GROUP.severity, label: 'Most severe first'},
  {value: INBOX_GROUP.app, label: 'Group by application'},
  {value: INBOX_GROUP.category, label: 'Group by kind'},
];

/** Keyboard shortcuts: only for high-value repeat actions, listed in the help dialog (spec §6). */
const SHORTCUTS = [
  {key: 'j', action: 'Next notice'},
  {key: 'k', action: 'Previous notice'},
  {key: 'Enter', action: 'Open the notice'},
  {key: 'r', action: 'Mark a new notice under the cursor as reviewing (with Undo)'},
  {key: 'Escape', action: 'Close the open notice'},
  {key: '?', action: 'Show these shortcuts'},
] as const;

/** Shortcuts stay off while focus is in a field, a menu, a selector or a dialog, so they never fight its own keys. */
const OWN_KEYS = '[aria-haspopup],[role="listbox"],[role="option"],[role="menu"],[role="combobox"],[role="dialog"]';
const isOwnKeysTarget = (target: HTMLElement) =>
  target.isContentEditable ||
  ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) ||
  target.closest(OWN_KEYS) !== null ||
  document.querySelector('[aria-haspopup][aria-expanded="true"]') !== null;
/** The inbox rows' links, in screen order: the keyboard's targets. */
const rowLinks = () => [...document.querySelectorAll<HTMLAnchorElement>(`a[href*="${UI_QUERY.notice}="][data-inbox-row]`)];
const rowLinkFor = (matchId: string) => rowLinks().find((link) => new URL(link.href).searchParams.get(UI_QUERY.notice) === matchId);

type Props = {
  notices: Notice[];
  people: PersonOption[];
  keys: MatchKeys;
  /** Sources whose data may be out of date (the last check failed, or it is older than the freshness window). */
  staleSources: string[];
  /** False until any source has answered, so an empty inbox is not taken for an all clear. */
  hasAnySourceAnswered: boolean;
  /** [77] "checked 4 min ago": when a source last answered, worded on the server. */
  checked: string;
  today: string;
  /** [77] The server's time, so "20 min ago" reads the same in the server's HTML and the browser. */
  now: string;
  /** [36] Active applications a person can enter a licensing or pricing notice for, and the key for adding one. */
  activeApps: ActiveApp[];
  addKey: string;
  linkKey: string;
};

/** The inbox: one row per notice on one app (status belongs to the app), filtered by the URL. */
export function NoticesView({notices, people, keys, staleSources, hasAnySourceAnswered, checked, today, now, activeApps, addKey, linkKey}: Props) {
  const searchParams = useSearchParams();
  const view = inboxViewFrom(Object.fromEntries(searchParams.entries()));
  const rows = inboxRows(notices, view);
  const allRows = inboxRows(notices, {...view, status: INBOX_STATUS.all, severity: FILTER_ALL, category: FILTER_ALL, app: FILTER_ALL});
  const open = allRows.find((row) => row.match.id === view.notice) ?? null;
  // Wide first on the server, so a desktop paints its two panes at once; a phone moves to the drawer as it starts.
  const isWide = useMediaQuery(WIDE_SCREEN, true);
  const [isPanelClosed, setPanelClosed] = useState(false);
  // [77] On a wide screen the first row shows beside the list until a person chooses one (the URL stays as it is).
  const selected = isWide ? (open ?? (!view.notice && !isPanelClosed ? (rows[0] ?? null) : null)) : null;
  const [isHelpOpen, setHelpOpen] = useState(false);
  const [isAddOpen, setAddOpen] = useState(false);
  const apps = [...new Map(allRows.map(({match}) => [match.app.id, match.app.name])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const iconOf = (appId: string) => activeApps.find((app) => app.id === appId)?.iconVersion ?? null;
  const appOptions = [{value: FILTER_ALL, label: 'All applications'}, ...apps.map(([value, label]) => ({value, label}))];
  const confirm = useConfirmWithUndo(keys);
  const showToast = useToast();
  const nowDate = new Date(now);
  /** True while the open notice is an entry this page pushed, so closing it goes Back instead of adding another entry. */
  const pushed = useRef(false);
  const isMarking = useRef(false);
  /** The notice a person chose (or a deep link named): focus moves to the panel's title once the panel shows it. */
  const focusPanelFor = useRef(view.notice);

  /** Filters replace the URL; opening a notice adds an entry, so Back closes it and returns to the same list. */
  const go = (change: Partial<InboxView>, isNewEntry = false) => {
    const url = `${ROUTES.notices}${inboxQuery({...view, ...change})}`;
    if (isNewEntry) {
      pushed.current = true;
      window.history.pushState(null, '', url);
    } else {
      window.history.replaceState(null, '', url);
    }
  };
  /** Choosing another notice while one is open replaces it, so one Back still returns to the list. */
  const choose = (matchId: string) => {
    setPanelClosed(false);
    focusPanelFor.current = isWide ? matchId : '';
    if (matchId === view.notice) {
      document.getElementById(NOTICE_PANEL_TITLE_ID)?.focus();
      return;
    }
    go({notice: matchId}, !view.notice);
  };
  const closeNotice = () => {
    if (pushed.current) {
      pushed.current = false;
      window.history.back();
    } else {
      go({notice: ''});
    }
  };
  /** Closing the panel leaves the list on its own, with focus back on the notice's row. */
  const closePanel = (matchId: string) => {
    setPanelClosed(true);
    closeNotice();
    rowLinkFor(matchId)?.focus();
  };

  useEffect(() => {
    const onPop = () => {
      pushed.current = false;
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    if (focusPanelFor.current && selected?.match.id === focusPanelFor.current) {
      focusPanelFor.current = '';
      document.getElementById(NOTICE_PANEL_TITLE_ID)?.focus();
    }
  });

  /** `r` acts only on a new notice (the one step that needs no reason or evidence), once at a time, and confirms with Undo. */
  const markReviewing = (row: InboxRow) => {
    if (row.match.status !== MATCH_STATUS.new) {
      showToast({body: `Only new notices can be marked reviewing with r. Open “${row.notice.title}” to change it.`});
      return;
    }
    if (isMarking.current) {
      return;
    }
    isMarking.current = true;
    void changeMatchStatusAction(keys.status[row.match.id], row.match.id, {status: MATCH_STATUS.reviewing}).then((result) => {
      isMarking.current = false;
      if (result.ok) {
        confirm(`${DONE_MESSAGE[MATCH_STATUS.reviewing]}: ${row.notice.title}`, row.match.id, {
          action: AUDIT_ACTION.noticeStatusChanged,
          toValue: MATCH_STATUS.reviewing,
        });
      } else {
        showToast({body: `Could not mark reviewing: ${result.error}`, type: 'error'});
      }
    });
  };

  // The shortcuts work beside the panel (it is not modal); only the drawer and the dialogs hold the keys for themselves.
  useEffect(() => {
    if ((open && !isWide) || isHelpOpen || isAddOpen) {
      return;
    }
    const byMatch = new Map(rows.map((row) => [row.match.id, row]));
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || isOwnKeysTarget(event.target as HTMLElement)) {
        return;
      }
      if (event.key === '?') {
        setHelpOpen(true);
        return;
      }
      // Escape closes the panel, as it closes the drawer; a field, a menu or a dialog keeps Escape for itself.
      if (event.key === 'Escape' && selected && !event.defaultPrevented) {
        closePanel(selected.match.id);
        return;
      }
      const list = rowLinks();
      const at = list.indexOf(document.activeElement as HTMLAnchorElement);
      if (event.key === 'j' || event.key === 'k') {
        event.preventDefault();
        const next = event.key === 'j' ? Math.min(at + 1, list.length - 1) : Math.max(at - 1, 0);
        list[next]?.focus();
      } else if (event.key === 'r' && at >= 0) {
        const row = byMatch.get(new URL(list[at].href).searchParams.get(UI_QUERY.notice) ?? '');
        if (row) {
          markReviewing(row);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const nothingOpen = view.status === INBOX_STATUS.open && !hasNarrowingFilters(view) && rows.length === 0;
  const openRows = openCount(notices);
  const actNow = actNowCount(notices);
  const snoozedRows = inboxRows(notices, {...DEFAULT_INBOX_VIEW, status: INBOX_STATUS.snoozed}).length;
  const segmentCount: Partial<Record<InboxView['status'], number>> = {[INBOX_STATUS.open]: openRows, [INBOX_STATUS.snoozed]: snoozedRows};
  const isStale = staleSources.length > 0 || !hasAnySourceAnswered;
  const groups = inboxGroups(rows, view.group);
  // [38] With no applications nothing is watched: an empty inbox must not read as all clear.
  const emptyState = activeApps.length === 0 ? (
    <EmptyState
      title="No applications yet, so nothing is watched"
      description="Notices come from your applications' dependencies, hosting and dates. Add applications first; this inbox fills as the sources check them."
      actions={<Button label="Go to Applications" variant="secondary" href={ROUTES.applications} />}
      isCompact
    />
  ) : nothingOpen ? (
    <EmptyState
      title={!hasAnySourceAnswered ? 'Nothing open yet, but nothing has been checked' : isStale ? 'Nothing open, but some data is out of date' : 'Nothing needs attention'}
      description={
        !hasAnySourceAnswered
          ? 'No source has answered yet, so there may be notices still to find.'
          : isStale
            ? 'Some sources did not answer or are not up to date, so this may change after the next check.'
            : `Every notice on your applications is handled or snoozed, and every source answered in the last ${SOURCE_FRESH_HOURS} hours.`
      }
      isCompact
    />
  ) : hasNarrowingFilters(view) ? (
    <EmptyState title="No notices match your filters" description="Change or clear the filters to see more." isCompact />
  ) : (
    // [70] The view switch is not a filter: an empty Snoozed or Handled view says so, with nothing to clear.
    <EmptyState title={EMPTY_VIEW[statusSegment(view.status)] ?? 'No notices here'} description="Open notices are on the Open view." isCompact />
  );

  const rowLink = (row: InboxRow) => (
    <Link
      href={`${ROUTES.notices}${inboxQuery({...view, notice: row.match.id})}`}
      data-inbox-row=""
      color="primary"
      weight="medium"
      onClick={(event) => {
        // A modified or middle click opens the notice in a new tab, as any link does.
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
          return;
        }
        event.preventDefault();
        choose(row.match.id);
      }}>
      {row.notice.title}
    </Link>
  );

  return (
    <PageFrame crumbs={[{label: 'Notices'}]}>
      <PageHeader
        title="Notices"
        description={
          openRows > 0 ? (
            <>
              {`${openRows} open · `}
              {/* Colour means state: the high-priority count is red only when there is something to act on. */}
              <Text type="inherit" color="inherit" style={actNow > 0 ? {color: 'var(--color-text-error)'} : undefined}>
                {highPriorityLine(actNow)}
              </Text>
              {` · ${checked}`}
            </>
          ) : (
            `Nothing open · ${checked}`
          )
        }
        actions={
          <HStack gap={4} wrap="wrap" vAlign="center">
            {/* At every width, so the header keeps its height once the page knows the screen's width. */}
            <HStack gap={1} wrap="wrap" vAlign="center">
              <Text type="supporting" color="secondary">
                Keys:
              </Text>
              <Kbd keys="j" />
              <Kbd keys="k" />
              <Text type="supporting" color="secondary">
                move ·
              </Text>
              <Kbd keys="r" />
              <Text type="supporting" color="secondary">
                reviewing ·
              </Text>
              <Kbd keys="?" />
              <Text type="supporting" color="secondary">
                all
              </Text>
            </HStack>
            <Button label="Add a notice" variant="secondary" size="sm" isDisabled={activeApps.length === 0} onClick={() => setAddOpen(true)} />
          </HStack>
        }
      />
      {staleSources.length > 0 && (
        <Banner
          status="warning"
          title="Some data is out of date"
          description={`${staleSources.join(', ')} did not answer on the last check or last answered more than ${SOURCE_FRESH_HOURS} hours ago, so notices from them may be missing or out of date.`}
          collapsible={false}
        />
      )}
      {view.notice && !open && (
        <Banner
          status="info"
          title="That notice is not here"
          description="It may have been resolved by the source, or its application archived. The list below is current."
          collapsible={false}
          endContent={<Button label="Dismiss" variant="secondary" size="sm" onClick={() => go({notice: ''})} />}
        />
      )}
      <VStack gap={3}>
        <HStack gap={2} wrap="wrap" vAlign="center">
          <SegmentedControl label="Notices view" value={statusSegment(view.status)} onChange={(value) => go({status: value as InboxView['status']})}>
            {STATUS_SEGMENTS.map(({value, label}) => (
              <SegmentedControlItem key={value} value={value} label={segmentCount[value] === undefined ? label : `${label} ${segmentCount[value]}`} />
            ))}
          </SegmentedControl>
          <Selector label="Application" isLabelHidden variant="secondary" size="sm" options={appOptions} value={view.app} onChange={(value) => go({app: value ?? FILTER_ALL})} />
          <Selector label="Kind" isLabelHidden variant="secondary" size="sm" options={CATEGORY_OPTIONS} value={view.category} onChange={(value) => go({category: value as InboxView['category']})} />
          <Selector label="Severity" isLabelHidden variant="secondary" size="sm" options={SEVERITY_OPTIONS} value={view.severity} onChange={(value) => go({severity: value as InboxView['severity']})} />
          <Selector label="Order" isLabelHidden variant="secondary" size="sm" options={GROUP_OPTIONS} value={view.group} onChange={(value) => go({group: value as InboxView['group']})} />
        </HStack>
        <Divider />
        {view.status === INBOX_STATUS.handledRecently && (
          <HStack gap={2} wrap="wrap" vAlign="center">
            <Text size="sm" color="secondary">{`Showing notices handled in the last ${HANDLED_RECENTLY_DAYS} days.`}</Text>
            <Link href={`${ROUTES.notices}${inboxQuery({...view, status: INBOX_STATUS.handled})}`} size="sm">
              Show every handled notice
            </Link>
          </HStack>
        )}
        {view.status === INBOX_STATUS.all && (
          <HStack gap={2} wrap="wrap" vAlign="center">
            <Text size="sm" color="secondary">
              Showing every notice: open, snoozed and handled.
            </Text>
            <Link href={`${ROUTES.notices}${inboxQuery({...view, status: INBOX_STATUS.open})}`} size="sm">
              Show open notices
            </Link>
          </HStack>
        )}
      </VStack>
      <HStack gap={5} wrap="wrap" vAlign="start">
        <VStack style={{flex: '1 1 18rem', minWidth: 0}}>
          <Card padding={0} style={{overflow: 'hidden'}}>
            <VStack as="section" aria-label="Notices list" gap={0}>
              {groups.map((group) => (
                <List
                  key={group.key}
                  hasDividers
                  edge="bleed"
                  header={
                    group.label ? (
                      // [118] Figma: each group opens on a muted band inside the list, never the page background.
                      <HStack paddingInline={4} paddingBlock={2} style={{backgroundColor: 'var(--color-background-muted)'}}>
                        <Heading
                          level={2}
                          weight="medium"
                          style={{fontSize: 'var(--text-body-size)', color: view.group === INBOX_GROUP.urgency ? URGENCY_COLOR[group.key as NoticeUrgency] : 'var(--color-text-secondary)'}}>
                          {`${group.label} · ${group.rows.length}`}
                        </Heading>
                      </HStack>
                    ) : undefined
                  }>
                  {group.rows.map((row) => {
                    const pill = noticePill(row, today);
                    return (
                      <ListItem
                        key={row.match.id}
                        itemKey={row.match.id}
                        isSelected={selected?.match.id === row.match.id}
                        align="first-line"
                        startContent={<Badge label={pill.label} variant={pill.variant} />}
                        label={rowLink(row)}
                        description={
                          <HStack gap={2} vAlign="center">
                            <AppIcon appId={row.match.app.id} name={row.match.app.name} version={iconOf(row.match.app.id)} size="xs" />
                            <Text type="supporting" color="secondary">
                              {rowMeta(row, nowDate)}
                            </Text>
                          </HStack>
                        }
                      />
                    );
                  })}
                </List>
              ))}
              {rows.length === 0 && <VStack padding={4}>{emptyState}</VStack>}
            </VStack>
          </Card>
        </VStack>
        {selected && (
          <VStack
            as="section"
            aria-label={PANEL_LABEL}
            style={{flex: '1.25 1 24rem', minWidth: 0}}
            // Working in the notice the page showed by itself chooses it, so it stays here after an action moves it off the list.
            onFocus={() => !view.notice && go({notice: selected.match.id})}>
            <NoticeDrawer
              key={selected.match.id}
              isPanel
              row={selected}
              notices={notices}
              people={people}
              keys={keys}
              today={today}
              now={nowDate}
              onClose={() => closePanel(selected.match.id)}
              activeApps={activeApps}
              linkKey={linkKey}
            />
          </VStack>
        )}
      </HStack>
      {!isWide && (
        <NoticeDrawer
          key={open?.match.id ?? ''}
          isPanel={false}
          row={open}
          notices={notices}
          people={people}
          keys={keys}
          today={today}
          now={nowDate}
          onClose={closeNotice}
          activeApps={activeApps}
          linkKey={linkKey}
        />
      )}
      <AddNoticeDialog apps={activeApps} saveKey={addKey} isOpen={isAddOpen} onClose={() => setAddOpen(false)} />
      <Dialog isOpen={isHelpOpen} onOpenChange={setHelpOpen} purpose="info" width={420} padding={4}>
        <VStack gap={4}>
          <DialogHeader title="Keyboard shortcuts" onOpenChange={setHelpOpen} />
          {SHORTCUTS.map((shortcut) => (
            <HStack key={shortcut.key} gap={3} vAlign="center">
              <Kbd keys={shortcut.key} />
              <Text>{shortcut.action}</Text>
            </HStack>
          ))}
          <Text type="supporting" color="secondary">
            Shortcuts are off while you type in a field.
          </Text>
          <HStack hAlign="end">
            <Button label="Close" variant="primary" onClick={() => setHelpOpen(false)} />
          </HStack>
        </VStack>
      </Dialog>
    </PageFrame>
  );
}
