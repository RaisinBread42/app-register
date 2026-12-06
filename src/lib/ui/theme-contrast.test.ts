import {describe, expect, it} from 'vitest';
import {colour, contrast, isSetPerMode, partColour, type Mode, type Part} from './test/theme-tokens';

/**
 * [30] The Obsidian theme's text and status colours meet WCAG AA (4.5:1 for text) on
 * the surfaces they sit on, in light and dark. Reads the built theme, so a change made
 * with the theme editor is checked too. [115] Also the shell's own colours: the side nav,
 * its selected item and counts, and the parts restyled for the redesign.
 */

const AA_TEXT = 4.5;
/** WCAG 1.4.11: a focus indicator needs 3:1 against what it sits on. */
const AA_NON_TEXT = 3;

/** A token (`--color-…`) or a part's own colour set with the theme editor. */
type Colour = string | Part;

const colourOf = (spec: Colour, mode: Mode) => (typeof spec === 'string' ? colour(spec, mode) : partColour(spec, mode));
const nameOf = (spec: Colour) => (typeof spec === 'string' ? spec : [spec.on, spec.thing, spec.state, spec.when].filter(Boolean).join(' '));

/** Text tokens and the surfaces the app puts them on (status badges, banners, body text, buttons). */
const TOKEN_PAIRS: [string, string][] = [
  ...['--color-background-body', '--color-background-card', '--color-background-surface', '--color-background-muted', '--color-background-popover'].flatMap(
    (surface): [string, string][] => [
      ['--color-text-primary', surface],
      ['--color-text-secondary', surface],
      ['--color-text-accent', surface],
    ],
  ),
  ['--color-text-green', '--color-background-green'],
  ['--color-text-success', '--color-success-muted'],
  ['--color-text-yellow', '--color-background-yellow'],
  ['--color-text-warning', '--color-warning-muted'],
  ['--color-text-red', '--color-background-red'],
  ['--color-text-error', '--color-error-muted'],
  ['--color-text-info', '--color-info-muted'],
  ['--color-text-orange', '--color-background-orange'],
  ['--color-text-purple', '--color-background-purple'],
  ['--color-text-pink', '--color-background-pink'],
  ['--color-text-accent', '--color-accent-muted'],
  ['--color-text-secondary', '--color-accent-muted'],
  ['--color-text-blue', '--color-info-muted'],
  ['--color-text-gray', '--color-background-muted'],
  ['--color-on-success-muted', '--color-success-muted'],
  ['--color-on-warning-muted', '--color-warning-muted'],
  ['--color-on-error-muted', '--color-error-muted'],
  ['--color-on-info-muted', '--color-info-muted'],
  ['--color-on-accent', '--color-accent'],
  ['--color-on-success', '--color-success'],
  ['--color-on-error', '--color-error'],
  ['--color-on-info', '--color-info'],
  ['--color-on-warning', '--color-warning'],
];

const SIDE_NAV: Part = {on: 'side-nav', thing: 'background-color'};
const SELECTED_ITEM: Part = {on: 'side-nav-item', thing: 'background-color', state: 'selected'};
const SECONDARY_BUTTON_TEXT: Part = {on: 'button', thing: 'color', when: 'variant:secondary'};
const SECONDARY_BUTTON_FILLS: Part[] = [
  {on: 'button', thing: 'background-color', when: 'variant:secondary'},
  {on: 'button', thing: 'background-color', when: 'variant:secondary', state: 'hover'},
];
/** [115] Every surface a focusable control sits on: the page, cards and lists, muted bars, selected rows and the side nav. */
const FOCUS_SURFACES: Colour[] = [
  '--color-background-body',
  '--color-background-card',
  '--color-background-surface',
  '--color-background-muted',
  '--color-accent-muted',
  SIDE_NAV,
];
/** On an inverted surface the text turns to the other scheme's: light text on a dark toast, dark text on a light one. */
const INVERTED_TEXT: Record<Mode, string> = {light: '--color-on-light', dark: '--color-on-dark'};

/** [115] The shell's parts: nav items, the selected item, counts (secondary; Overview's in the error colour), the brand and footer text. */
const PART_PAIRS: [Colour, Colour][] = [
  [{on: 'side-nav-item', thing: 'color'}, SIDE_NAV],
  [{on: 'side-nav-item', thing: 'color', state: 'selected'}, SELECTED_ITEM],
  ['--color-text-primary', SIDE_NAV],
  ['--color-text-secondary', SIDE_NAV],
  ['--color-text-error', SIDE_NAV],
  ['--color-text-secondary', SELECTED_ITEM],
  ['--color-text-error', SELECTED_ITEM],
  [{on: 'badge', thing: 'color', when: 'variant:neutral'}, {on: 'badge', thing: 'background-color', when: 'variant:neutral'}],
  [{on: 'table-header-cell', thing: 'color'}, {on: 'table-header-cell', thing: 'background-color'}],
  ['--color-text-secondary', {on: 'table-row', thing: 'background-color', state: 'hover'}],
  [{on: 'tab', thing: 'color'}, '--color-background-body'],
  [{on: 'tab', thing: 'color'}, '--color-background-surface'],
  ...SECONDARY_BUTTON_FILLS.map((fill): [Colour, Colour] => [SECONDARY_BUTTON_TEXT, fill]),
  [{on: 'avatar-fallback', thing: 'color'}, {on: 'avatar-fallback', thing: 'background-color'}],
];

const PAIRS: [Colour, Colour][] = [...TOKEN_PAIRS, ...PART_PAIRS];

describe('theme contrast', () => {
  it('reads the theme tokens it checks', () => {
    for (const [text, surface] of TOKEN_PAIRS) {
      expect(colour(text, 'light'), text).not.toBeNull();
      expect(colour(surface, 'light'), surface).not.toBeNull();
    }
  });

  it('[115] AC3: reads every shell colour it checks, in both modes (a part colour the theme no longer sets fails here, not silently)', () => {
    for (const mode of ['light', 'dark'] as const) {
      for (const spec of PART_PAIRS.flat()) {
        expect(colourOf(spec, mode), `${nameOf(spec)} (${mode})`).not.toBeNull();
      }
    }
  });

  it('[115] a secondary button on a toast (its Undo) keeps readable text: its fill is saved per mode, so the toast\'s inverted side takes the fill its text is made for', () => {
    for (const fill of SECONDARY_BUTTON_FILLS) {
      expect(isSetPerMode(fill), `${nameOf(fill)} is saved for light and for dark`).toBe(true);
      for (const mode of ['light', 'dark'] as const) {
        const ratio = contrast(colour(INVERTED_TEXT[mode], mode)!, partColour(fill, mode)!);
        expect(ratio, `${INVERTED_TEXT[mode]} on ${nameOf(fill)} (${mode})`).toBeGreaterThanOrEqual(AA_TEXT);
      }
    }
  });

  for (const mode of ['light', 'dark'] as const) {
    it(`[115] the keyboard focus ring is at least ${AA_NON_TEXT}:1 on every surface a control sits on in ${mode} mode`, () => {
      const ring = colour('--focus-outline-color', mode);
      expect(ring, '--focus-outline-color').not.toBeNull();
      const failures = FOCUS_SURFACES.flatMap((surface) => {
        const background = colourOf(surface, mode)!;
        const ratio = contrast(ring!, background);
        return ratio < AA_NON_TEXT ? [`${ring} on ${nameOf(surface)} ${background}: ${ratio.toFixed(2)}`] : [];
      });
      expect(failures).toEqual([]);
    });
  }

  for (const mode of ['light', 'dark'] as const) {
    it(`AC2: every text and status colour with an opaque value meets WCAG AA (${AA_TEXT}:1) on its surface in ${mode} mode (axe checks what each screen renders)`, () => {
      const failures = PAIRS.flatMap(([text, surface]) => {
        const [foreground, background] = [colourOf(text, mode), colourOf(surface, mode)];
        if (!foreground || !background) return [];
        const ratio = contrast(foreground, background);
        return ratio < AA_TEXT ? [`${nameOf(text)} ${foreground} on ${nameOf(surface)} ${background}: ${ratio.toFixed(2)}`] : [];
      });
      expect(failures).toEqual([]);
    });
  }
});
