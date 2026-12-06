import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {UnrecognizedActionError} from 'next/dist/client/components/unrecognized-action-error';
import {describe, expect, it} from 'vitest';
import RegisterError from '@/app/(register)/error';
import {STALE_VERSION_COPY, staleVersionMessageOrThrow} from './stale-version';

/** [148] A page left open across a deploy: its next save names a server action the new version does not have. */

// What Next throws in the browser when the server does not know the page's save (server-action-reducer.js).
const fromOlderVersion = () => new UnrecognizedActionError('Server Action "60ca" was not found on the server.');
const render = (error: Error) => renderToStaticMarkup(createElement(RegisterError, {error, reset: () => {}}));

describe('[148] a page left open across a deploy', () => {
  it('AC1: its save says, next to the form, that App Register was updated and to reload the page', () => {
    expect(staleVersionMessageOrThrow(fromOlderVersion())).toBe(STALE_VERSION_COPY.message);
  });

  it('AC2: any other failure of a save is thrown on, exactly as before', () => {
    const failure = new TypeError('fetch failed');
    expect(() => staleVersionMessageOrThrow(failure)).toThrow(failure);
    expect(() => staleVersionMessageOrThrow(undefined)).toThrow();
  });

  it('AC3: if it reaches the error screen, the screen says the app was updated and offers to reload, not "the API did not answer"', () => {
    const html = render(fromOlderVersion());
    expect(html).toContain(STALE_VERSION_COPY.title);
    expect(html).toContain(STALE_VERSION_COPY.message);
    expect(html).toContain(STALE_VERSION_COPY.reload);
    expect(html).not.toContain('did not answer');
    expect(html).not.toContain('Try again');
  });

  it('a real failure to load still says the API did not answer, with Try again', () => {
    const html = render(new TypeError('fetch failed'));
    expect(html).toContain('This page could not load');
    expect(html).toContain('Try again');
    expect(html).not.toContain(STALE_VERSION_COPY.title);
  });

  it('an error that only looks like it (same name, not Next\'s) is not mistaken for an out-of-date page', () => {
    const lookalike = Object.assign(new Error('Server Action was not found'), {name: 'UnrecognizedActionError'});
    expect(() => staleVersionMessageOrThrow(lookalike)).toThrow(lookalike);
  });
});
