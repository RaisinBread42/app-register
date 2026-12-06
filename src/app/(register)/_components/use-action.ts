'use client';

import {useState, useTransition} from 'react';
import type {ActionResult} from '@/lib/ui/action-result';
import {staleVersionMessageOrThrow} from '@/lib/ui/stale-version';

/**
 * Runs one server action for a button or form: `isPending` blocks a second
 * click while it runs, and `error` holds the message to show next to the form.
 * [148] A page left open across a deploy says to reload it, next to the form; any other failure is thrown as before.
 */
export function useAction() {
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function run<T extends ActionResult>(action: () => Promise<T>, onDone?: (result: T) => void) {
    if (isPending) {
      return;
    }
    setError(null);
    startTransition(async () => {
      let result: T;
      try {
        result = await action();
      } catch (error) {
        setError(staleVersionMessageOrThrow(error));
        return;
      }
      if (result.ok) {
        onDone?.(result);
      } else {
        setError(result.error);
      }
    });
  }

  return {run, isPending, error, clearError: () => setError(null)};
}
