# Design tokens — Obsidian theme inventory

There is one visual system: the Obsidian Astryx theme, redesigned in [115] to the Figma "Recommended redesign" frames (file `RcXNz6ovdKsPabDUqUkXk1`; the shell from 30:2598 light and 32:4382 dark; every screen's frame is listed in [screens.md](screens.md)). How to use it is in [brand.md](brand.md); what each screen puts first is in [screens.md](screens.md). It is edited with the theme editor in `themes/obsidian/` (`obsidian.settings.json` holds the source values) and compiled into `src/themes/obsidian/`. Components take tokens through props and `var(--…)`; never use raw hex or px in `src/app` (CLAUDE.md).

## Modes

The app follows the reader's system setting (`prefers-color-scheme`): `src/app/providers.tsx` pins no `mode`, so every token below resolves to its light or dark value. There is no toggle in the app.

## Surfaces, text and brand

| Token / setting | Light | Dark | Used for |
| --- | --- | --- | --- |
| `--color-background-body` | `#F7F8FB` | `#151923` | The page and the top bar |
| `--color-background-surface`, `-card`, `-popover` | `#FFFFFF` | `#1B202C` | What the user reads or acts on: cards, tables, menus |
| `--color-background-muted` | `#F0F3F8` | `#252C3B` | Table headers, secondary buttons, neutral badges, quiet summaries |
| Side nav `background-color` (set on the part) | `#EEF2F7` | `#10131B` | The side nav only; data never sits on it |
| `--color-border` | `#E3E8F2` | `#293140` | Hairlines: rows, the top bar, the side nav's edge and dividers |
| `--color-border-emphasized` | `#D9DFE9` | `#333C4D` | Control borders (inputs, secondary buttons) and, in light, card borders |
| `--color-text-primary` | `#202635` | `#F1F3FA` | Headings, titles, key numbers |
| `--color-text-secondary` | `#5A677C` | `#8C99B0` | Meta: sources, times, counts |
| `--color-text-gray` (body-secondary) | `#4F5C71` | `#ABB5C8` (nav items, tabs, neutral badges, set on each part) | Nav items, tabs, subtitles |
| `--color-accent` (fill, white text on it) | `#5863C9` | `#5863C9` | The one primary button, the brand tile |
| `--color-text-accent` | `#525DBD` | `#9AA8FA` | Links, selected tab |
| `--color-accent-muted` | `#E0E5FA` | `#282F49` | The selected nav item, avatars |

Two Figma values were darkened to meet WCAG AA, and the theme uses the darker ones: meta text `#65738A` → `#5A677C` (4.3:1 on muted surfaces in Figma), and accent text `#5863C9` → `#525DBD` (4.1:1 on accent-muted). The accent fill keeps Figma's `#5863C9`.

## Type

| Token | Value |
| --- | --- |
| `--font-family-heading`, `--font-family-body` | Inter (`next/font/google`, variable `--font-inter`), then system-ui, then sans-serif |
| `text-size` dial | 13 (body 13px, supporting 11px) |
| `--text-heading-1-size` / `-2` / `-3` | 1.5625rem (25px) / 1rem / 0.875rem, all weight 600 |
| Display number (`Text type="display-3"`) | 1.875rem, weight 600 |
| Controls, badges, tabs, nav items | weight 500 (the selected nav item 600) |

**Licensing:** Inter is published under the SIL Open Font License 1.1, which allows use, bundling and embedding (including in PDFs); the licence text travels with the font files, and the font may not be sold on its own. It is loaded through `next/font`, which self-hosts the files at build time. If it fails to load, the stacks above fall back to the system sans-serif. (The governance PDF still embeds Poppins for its headings; see ADR 0004.)

## Spacing, radius, size

- Spacing follows the Astryx 4 px scale: `--spacing-1` is 0.25rem, through `--spacing-12` at 3rem, plus `--spacing-0-5` and `--spacing-1-5`. Component props take the step number (`gap={4}` is `--spacing-4`). The page gutter is `--spacing-7` (28px).
- Radius: `--radius-container` 0.5625rem (9px, cards), `--radius-element` 0.375rem (6px, controls and the brand tile), `--radius-inner` 0.3125rem (5px, badges).
- `--size-element-md` is 2.125rem (34px), the height of buttons and inputs. The top bar is 52px tall; the side nav is 220px wide with 34px items.

## Parts restyled with the editor

Set with `npx astryx experimental theme editor set obsidian … --on <part>`; each is in `obsidian.settings.json`.

| Part | What changed |
| --- | --- |
| `app-shell` | `--color-background-body`, so the content area and every screen sit on the page background (Figma 30:2598, 32:4382); cards and tables keep their surface |
| `side-nav` | Light `#EEF2F7` / dark `#10131B`; width 220px; padding 18px 12px 16px |
| `side-nav-item` | Text and icons `#4F5C71` / `#ABB5C8`, weight 500, min-height 34px; selected: `--color-accent-muted` fill, primary text, weight 600 |
| `side-nav-section` | 2px between items; its title 11px, weight 500, secondary |
| `card` | Light: `--color-border-emphasized` border, no shadow. Dark: no border |
| `table-header-cell`, `table-cell`, `table-row`, `table-body` | Header on `--color-background-muted` in secondary text, weight 500; row lines `--color-border`; hover `#F7F8FB` / `#212736`. Inside `table-body`, `--color-background-muted` is the table's own surface (`#FFFFFF` / `#1B202C`), so a group header row sits on the list's surface, not on a muted band |
| `badge` | Weight 500; neutral on `#F0F3F8` / `#252C3B` (the muted values, set per mode so a badge in a table row keeps its fill) in `#4F5C71` / `#ABB5C8` |
| `button` | Weight 500; secondary on `#F0F3F8` / `#252C3B` (hover `#E4E9F1` / `#2C3446`) with a `--color-border-emphasized` border and primary text. The fills are set per mode, not as the token: a toast's inverted side takes the fill of its own scheme, so its Undo stays readable |
| `inputs` | `--color-border-emphasized` border |
| `tab` | `#4F5C71` / `#ABB5C8`, weight 500; selected in primary text |
| `avatar-fallback` | `--color-accent-muted` fill, accent text, weight 600 |
| `progress-bar-fill` | Dark `#9AA8FA`, so the value reads on its track |

## Status (semantic)

| Meaning | Text / icon (light / dark) | Muted background (light / dark) |
| --- | --- | --- |
| Danger / critical | `--color-text-error` `#B83249` / `#F28A94`; solid fill `--color-error` `#B83249` | `--color-error-muted` `#FCEBF0` / `#38232D` |
| Warning / due soon | `--color-text-warning` `#92600A` / `#E8C574` | `--color-warning-muted` `#FFF3DC` / `#352D23` |
| Info / new | `--color-info`, `--color-text-info` `#2556AD` / `#93B8FF` | `--color-info-muted` `#E7EEFB` / `#182641` |
| Success / healthy | `--color-success`, `--color-text-success` `#267A5B` / `#7AC8AC` | `--color-success-muted` `#E4F3EC` / `#20362F` |

The matching `--color-text-red`, `-yellow`, `-blue`, `-green` (and their icons and backgrounds) use the same values, so badges and status text agree. The order above is the urgency ramp, loudest first ([brand.md](brand.md)). Info and success-muted are not in the Figma frames; info keeps its earlier values and success-muted is derived from the success text.

Every status is shown with a word as well as a colour (spec §6). Contrast is checked by a test in [30].

## Accessibility baseline ([30])

- Colours, spacing and type in UI code come from theme tokens: `src/app/ui-boundaries.test.ts` fails on raw hex, `px`, `rgb()`/`hsl()` in `src/app` and `src/lib/ui`, and on any of them in `globals.css`. Numeric size props on Astryx components (`width={520}`) are the components' own API and stay allowed.
- `src/lib/ui/theme-contrast.test.ts` checks WCAG AA (4.5:1) for the theme's text and status tokens on their surfaces, and [115] the shell's part colours (nav items, the selected item, counts, badges, table headers, tabs, buttons), in light and dark. `src/app/providers.test.ts` checks that the app pins no mode and that each scheme resolves to this palette. axe checks the contrast of what every screen renders, at 1280 and 360 px, in light and dark (`e2e/screens.e2e.ts`, `e2e/shell.e2e.ts`).
- Status never shows by colour alone: badges carry a word (severity, status), scores sit next to a verdict.
- Motion: Astryx components honour `prefers-reduced-motion` themselves (dialogs and drawers stop sliding, spinners slow down instead of freezing), so the app adds no global rule.
- The keyboard focus ring is the Astryx default on every part, the side nav included: the accent in light, and `#9AA8FA` in dark (`--focus-outline-color`), where the accent is under 3:1 on the muted and accent-muted surfaces. `theme-contrast.test.ts` checks the ring at 3:1 (WCAG 1.4.11) on the page, cards, muted, accent-muted and the side nav, in both modes.
- Known: the resting input border is Figma's `#D9DFE9` on white (1.3:1) and `#333C4D` on `#1B202C` (1.5:1), below the 3:1 the theme editor asks of an edge. Every field has a label (visible, or read by screen readers for the compact list filters), and the field's fill differs from the page behind it.
