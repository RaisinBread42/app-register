'use client';

import {createContext, useContext, useEffect, useRef, useState} from 'react';
import {usePathname} from 'next/navigation';
import {AlertDialog} from '@astryxdesign/core/AlertDialog';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {useMediaQuery} from '@astryxdesign/core/hooks';
import {MEMBER_ROLE, ROUTES} from '@/lib/constants';
import {removeDemoDataAction} from '../actions';
import {useCurrentUser} from './current-user';
import {useAction} from './use-action';

const REMOVE_LABEL = 'Remove demo data';
/** [115] Below this width (phones) the top bar keeps its room for the search; the Demo banner still says the data is fictional. */
const ROOM_FOR_BADGE = '(min-width: 40em)';

/** [115] Whether the workspace holds demo data, for the top bar's Demo badge; null when that could not be checked. */
const HasDemoDataContext = createContext<boolean | null>(false);

export const useHasDemoData = () => useContext(HasDemoDataContext);

/**
 * [38] The Demo banner on every register page while the workspace holds demo data, or a warning when that could not
 * be checked. The register layout is not drawn again when someone moves between pages, so the state is read again on
 * each page change: someone who had the app open before the demo data came, or went, never sees a stale answer.
 * [115] The same answer reaches the top bar's Demo badge through useHasDemoData.
 */
export function DemoState({initial, children}: {initial: boolean | null; children: React.ReactNode}) {
  const pathname = usePathname();
  const [hasDemoData, setHasDemoData] = useState(initial);
  const [layoutAnswer, setLayoutAnswer] = useState(initial);
  const shownPath = useRef(pathname);
  // A new answer from the layout (after demo data is loaded or removed here) replaces the one shown.
  if (initial !== layoutAnswer) {
    setLayoutAnswer(initial);
    setHasDemoData(initial);
  }
  useEffect(() => {
    // The first page comes with the layout's answer; only a later page change needs a fresh one.
    if (shownPath.current === pathname) {
      return;
    }
    shownPath.current = pathname;
    let isCurrent = true;
    fetch(ROUTES.demoState, {cache: 'no-store'})
      .then((response) => response.json() as Promise<{hasDemoData: boolean | null}>)
      .then((state) => isCurrent && setHasDemoData(state.hasDemoData))
      .catch(() => isCurrent && setHasDemoData(null));
    return () => {
      isCurrent = false;
    };
    // A new answer from the layout also ends the wait for an older page's answer, so that one cannot overwrite it.
  }, [pathname, initial]);
  return (
    <HasDemoDataContext.Provider value={hasDemoData}>
      {hasDemoData === null ? (
        <Banner
          status="warning"
          title="Demo data could not be checked"
          description="This workspace may hold fictional demo data that is not labelled on this page. Reload the page to check again."
          collapsible={false}
        />
      ) : (
        hasDemoData && <DemoBanner />
      )}
      {children}
    </HasDemoDataContext.Provider>
  );
}

/** [115] The top bar's "Demo" label while the workspace holds demo data (Figma 30:2598); the banner explains it. Not on phones. */
export function DemoBadge() {
  const hasDemoData = useHasDemoData();
  const hasRoom = useMediaQuery(ROOM_FOR_BADGE, true);
  return hasDemoData && hasRoom ? <Badge label="Demo" variant="neutral" /> : null;
}

/**
 * [38] On every register page while the workspace holds demo data (spec Journey E step 19: example data only
 * if clearly labelled "Demo"). An Admin removes it all in one action; nothing real is ever mixed in (D14). [107] It
 * includes the demo's legal entities and their CIMA records; an entity someone added is not demo, and stays.
 */
function DemoBanner() {
  const user = useCurrentUser();
  const [isConfirming, setIsConfirming] = useState(false);
  const remove = useAction();
  const isAdmin = user?.role === MEMBER_ROLE.admin;
  return (
    <>
      <Banner
        status="info"
        title="Demo data"
        description={`Every application, person and notice here is fictional, and so are the demo legal entities with their CIMA records, to show how App Register works. Anything added to it or changed in it is removed with it; your own applications and legal entities can be added once it is removed${isAdmin ? '.' : ' (an Admin removes it).'}`}
        collapsible={false}
        endContent={isAdmin ? <Button label={REMOVE_LABEL} variant="secondary" size="sm" onClick={() => setIsConfirming(true)} /> : undefined}
      />
      {remove.error && <Banner status="error" title="The demo data was not removed" description={remove.error} collapsible={false} />}
      <AlertDialog
        isOpen={isConfirming}
        onOpenChange={(open) => !open && setIsConfirming(false)}
        title="Remove demo data?"
        description="Every demo application, person and notice, and the demo legal entities with all their CIMA records, are removed, with everything recorded on them, including what was added or changed since the demo data was loaded. Legal entities you added yourself stay. Settings, users and API keys stay. This cannot be undone."
        actionLabel={REMOVE_LABEL}
        isActionLoading={remove.isPending}
        onAction={() => remove.run(() => removeDemoDataAction(), () => setIsConfirming(false))}
      />
    </>
  );
}
