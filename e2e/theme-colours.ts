import {colour, partColour, type Mode, type Part} from '../src/lib/ui/test/theme-tokens';

/**
 * [115] The theme's colours as the browser reports them (`rgb(r, g, b)`), read from the built Obsidian theme, so a test
 * that checks "the one primary is the accent" or "this score is red" follows the theme instead of a copy of its old
 * values. A test helper, not app code: it reads the built theme file. Light is the e2e default.
 */

/** A token's colour in one mode, as the browser reports it. */
export function tokenRgb(token: string, mode: Mode = 'light'): string {
  return rgb(colour(token, mode), token);
}

/** A part's own colour set with the theme editor, in one mode, as the browser reports it. */
export function partRgb(part: Part, mode: Mode = 'light'): string {
  return rgb(partColour(part, mode), `${part.on} ${part.thing}`);
}

function rgb(hex: string | null, name: string): string {
  if (!hex) throw new Error(`${name} is not an opaque colour in the theme`);
  const full = hex.length === 4 ? hex.replace(/^#(.)(.)(.)$/, '#$1$1$2$2$3$3') : hex;
  const [red, green, blue] = [1, 3, 5].map((offset) => parseInt(full.slice(offset, offset + 2), 16));
  return `rgb(${red}, ${green}, ${blue})`;
}

export const THEME = {
  /** The primary button's fill. */
  accent: tokenRgb('--color-accent'),
  /** A link's text. */
  textAccent: tokenRgb('--color-text-accent'),
  textPrimary: tokenRgb('--color-text-primary'),
  textError: tokenRgb('--color-text-error'),
  /** The error fill (a critical badge). */
  error: tokenRgb('--color-error'),
  errorMuted: tokenRgb('--color-error-muted'),
  textWarning: tokenRgb('--color-text-warning'),
  textInfo: tokenRgb('--color-text-info'),
  textSuccess: tokenRgb('--color-text-success'),
  backgroundMuted: tokenRgb('--color-background-muted'),
  /** What the user reads or acts on: cards, tables, menus. */
  backgroundSurface: tokenRgb('--color-background-surface'),
};

/** Every colour that says "error": its text, its fill and its muted fill. */
export const ERROR_COLOURS = [THEME.textError, THEME.error, THEME.errorMuted];
