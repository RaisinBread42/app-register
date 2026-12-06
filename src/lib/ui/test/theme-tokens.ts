import {readFileSync} from 'node:fs';
import path from 'node:path';

/**
 * Reads the built Obsidian theme for tests: its tokens (`src/themes/obsidian/obsidian.css`) and the part colours set
 * with the theme editor (`themes/obsidian/obsidian.settings.json`), resolved for light or dark mode.
 */

const THEME_CSS = path.join(process.cwd(), 'src/themes/obsidian/obsidian.css');
const THEME_SETTINGS = path.join(process.cwd(), 'themes/obsidian/obsidian.settings.json');

export type Mode = 'light' | 'dark';

/** A part's own colour, as the theme editor stores it: `set obsidian <thing> <value> --on <on> [--state] [--when]`. */
export type Part = {on: string; thing: string; state?: string; when?: string};

type Setting = Part & {value: string; mode?: Mode};

/** The theme's token block: the first `:scope { … }` in the astryx-theme layer. */
function themeTokens(): Map<string, string> {
  const css = readFileSync(THEME_CSS, 'utf8');
  const start = css.indexOf(':scope {', css.indexOf('@layer astryx-theme'));
  const block = css.slice(start, css.indexOf('}', start));
  const tokens = new Map<string, string>();
  for (const [, name, value] of block.matchAll(/(--[\w-]+):\s*([^;]+);/g)) {
    if (!tokens.has(name)) tokens.set(name, value.trim());
  }
  return tokens;
}

const TOKENS = themeTokens();
const SETTINGS = (JSON.parse(readFileSync(THEME_SETTINGS, 'utf8')) as {settings: Setting[]}).settings;

/** A token's colour in one mode, following var() and light-dark(); null for anything that is not an opaque hex colour. */
export function colour(name: string, mode: Mode): string | null {
  const value = TOKENS.get(name);
  if (!value) return null;
  return resolve(value, mode);
}

/** A part's colour in one mode: its value for that mode, else its value for both; null when it is not set. */
export function partColour(part: Part, mode: Mode): string | null {
  const matches = settingsOf(part);
  const setting = matches.find((candidate) => candidate.mode === mode) ?? matches.find((candidate) => !candidate.mode);
  return setting ? resolve(setting.value, mode) : null;
}

/**
 * Whether a part's colour is saved for light and for dark, and not for both at once. An inverted surface (a toast) takes
 * the value saved for its own scheme; a value saved for both modes is resolved there in the page's scheme instead.
 */
export function isSetPerMode(part: Part): boolean {
  const modes = settingsOf(part).map((setting) => setting.mode);
  return modes.includes('light') && modes.includes('dark') && !modes.includes(undefined);
}

function settingsOf({on, thing, state, when}: Part): Setting[] {
  return SETTINGS.filter((setting) => setting.on === on && setting.thing === thing && setting.state === state && setting.when === when);
}

function resolve(value: string, mode: Mode): string | null {
  const pair = value.match(/^light-dark\((.+)\)$/);
  if (pair) {
    const [light, dark] = splitTopLevel(pair[1]);
    return resolve(mode === 'light' ? light : dark, mode);
  }
  const reference = value.match(/^var\((--[\w-]+)\)$/);
  if (reference) return colour(reference[1], mode);
  return /^#([0-9a-f]{6}|[0-9a-f]{3})$/i.test(value) ? value.toUpperCase() : null;
}

/** Splits "a, b" at the comma that is not inside parentheses. */
function splitTopLevel(text: string): [string, string] {
  let depth = 0;
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] === '(') depth += 1;
    if (text[index] === ')') depth -= 1;
    if (text[index] === ',' && depth === 0) return [text.slice(0, index).trim(), text.slice(index + 1).trim()];
  }
  return [text.trim(), text.trim()];
}

function luminance(hex: string): number {
  const full = hex.length === 4 ? hex.replace(/^#(.)(.)(.)$/, '#$1$1$2$2$3$3') : hex;
  const [r, g, b] = [1, 3, 5].map((offset) => parseInt(full.slice(offset, offset + 2), 16) / 255);
  const channel = (value: number) => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** The WCAG contrast ratio of two hex colours. */
export function contrast(foreground: string, background: string): number {
  const [lighter, darker] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (lighter + 0.05) / (darker + 0.05);
}
