import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe, expect, it} from 'vitest';
import {colour, partColour} from '@/lib/ui/test/theme-tokens';
import {Providers} from './providers';

/**
 * [115] The app follows the reader's system light or dark setting (prefers-color-scheme), with no toggle: the Theme
 * pins no mode, the page declares both schemes, and each scheme resolves to the redesign's palette (Figma 30:2598
 * light, 32:4382 dark). The browser half (emulated prefers-color-scheme) is in e2e/shell.e2e.ts.
 */

const SIDE_NAV = {on: 'side-nav', thing: 'background-color'};

describe('[115] light and dark follow the system', () => {
  it('AC2: the theme wrapper pins no scheme, so prefers-color-scheme decides', () => {
    const html = renderToStaticMarkup(createElement(Providers, null, createElement('p', null, 'Register')));
    expect(html).toMatch(/data-astryx-theme="obsidian"/);
    expect(html).not.toMatch(/data-theme=/);
  });

  it('AC2: the page declares both schemes while no data-theme is set, so a dark system turns the light-dark() tokens dark', () => {
    const reset = readFileSync(createRequire(import.meta.url).resolve('@astryxdesign/core/reset.css'), 'utf8');
    expect(reset).toMatch(/:where\(html:not\(\[data-theme\]\)\)\s*\{\s*color-scheme:\s*light dark;/);
  });

  it('AC2: under prefers-color-scheme: dark the redesign dark palette applies to the page, text, accent and side nav', () => {
    expect({
      body: colour('--color-background-body', 'dark'),
      card: colour('--color-background-card', 'dark'),
      text: colour('--color-text-primary', 'dark'),
      meta: colour('--color-text-secondary', 'dark'),
      accentText: colour('--color-text-accent', 'dark'),
      accentFill: colour('--color-accent', 'dark'),
      border: colour('--color-border', 'dark'),
      sideNav: partColour(SIDE_NAV, 'dark'),
    }).toEqual({
      body: '#151923',
      card: '#1B202C',
      text: '#F1F3FA',
      meta: '#8C99B0',
      accentText: '#9AA8FA',
      accentFill: '#5863C9',
      border: '#293140',
      sideNav: '#10131B',
    });
  });

  it('AC1: under prefers-color-scheme: light the redesign light palette applies (meta and accent text darkened to meet AA)', () => {
    expect({
      body: colour('--color-background-body', 'light'),
      card: colour('--color-background-card', 'light'),
      text: colour('--color-text-primary', 'light'),
      meta: colour('--color-text-secondary', 'light'),
      accentText: colour('--color-text-accent', 'light'),
      accentFill: colour('--color-accent', 'light'),
      border: colour('--color-border', 'light'),
      sideNav: partColour(SIDE_NAV, 'light'),
    }).toEqual({
      body: '#F7F8FB',
      card: '#FFFFFF',
      text: '#202635',
      meta: '#5A677C',
      accentText: '#525DBD',
      accentFill: '#5863C9',
      border: '#E3E8F2',
      sideNav: '#EEF2F7',
    });
  });
});
