'use client';

import {useEffect, useState} from 'react';
import {Button} from '@astryxdesign/core/Button';
import {Dialog, DialogHeader} from '@astryxdesign/core/Dialog';
import {HStack} from '@astryxdesign/core/HStack';
import {Text} from '@astryxdesign/core/Text';
import {VStack} from '@astryxdesign/core/VStack';
import {APP_VERSION_CHECK_INTERVAL_MS, APP_VERSION_PATH, DOCUMENT_VISIBLE, PAGE_RETURN_EVENT} from '@/lib/constants';
import {isNewVersion} from '@/lib/ui/app-version';

/** The version the server runs now, or null when it did not answer with one: never shown, the next check asks again. */
async function servedVersion(): Promise<unknown> {
  try {
    const response = await fetch(APP_VERSION_PATH, {cache: 'no-store'});
    return response.ok ? ((await response.json()) as {version?: unknown}).version : null;
  } catch {
    return null;
  }
}

/**
 * [149] Once a new version is deployed, an open page asks to be reloaded: a page from the old version cannot save
 * anything on the new one. It asks the server when the tab is shown or focused, and every minute while it is visible.
 * The dialog cannot be dismissed: Reload now is the only way on.
 */
export function NewVersionPrompt({version}: {version: string}) {
  const [isNew, setIsNew] = useState(false);

  useEffect(() => {
    if (isNew) {
      return;
    }
    let isMounted = true;
    const check = async () => {
      if (document.visibilityState !== DOCUMENT_VISIBLE) {
        return;
      }
      const served = await servedVersion();
      if (isMounted && isNewVersion(version, served)) {
        setIsNew(true);
      }
    };
    const timer = window.setInterval(check, APP_VERSION_CHECK_INTERVAL_MS);
    document.addEventListener(PAGE_RETURN_EVENT.visibilityChange, check);
    window.addEventListener(PAGE_RETURN_EVENT.focus, check);
    return () => {
      isMounted = false;
      window.clearInterval(timer);
      document.removeEventListener(PAGE_RETURN_EVENT.visibilityChange, check);
      window.removeEventListener(PAGE_RETURN_EVENT.focus, check);
    };
  }, [version, isNew]);

  // Rendered only once a new version is found: a closed dialog would still put its text on every page.
  if (!isNew) {
    return null;
  }
  return (
    <Dialog isOpen onOpenChange={() => undefined} purpose="required" width={440}>
      <VStack gap={4}>
        <DialogHeader title="A new version of App Register is ready" hasDivider={false} />
        <Text>Reload the page to use it. Anything not saved on this page will be lost: it could not be saved from the old version anyway.</Text>
        <HStack justify="end">
          <Button label="Reload now" variant="primary" onClick={() => window.location.reload()} />
        </HStack>
      </VStack>
    </Dialog>
  );
}
