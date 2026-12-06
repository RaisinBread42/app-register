# Brand and design rules

Follow this for every change to the UI. App Register helps a small IT team see which applications need attention, understand why, and act. Every screen answers one question (see [screens.md](screens.md)). Design each screen so the answer is the first thing the eye lands on, the next step is the most obvious thing to press, and everything healthy stays quiet.

The exact values are in [tokens.md](tokens.md). The look comes from the Figma file `RcXNz6ovdKsPabDUqUkXk1`, "Recommended redesign" (section 30:2437), in light and dark; [screens.md](screens.md) links each screen's frame. Where the Figma frames and [redesign-handoff.md](redesign-handoff.md) disagree, Figma wins for the look and the handoff for intent and scope. The earlier mockups ("Overview Redesign", "App Register") are history.

## Principles

1. **The goal sets the hierarchy.** Before laying out a screen, write its question. The answer gets the biggest type, the strongest contrast and the top-left position; supporting facts come next; settings and history come last. If two things compete for first place, one of them moves down.
2. **Colour means state, and only state.** Red, amber and green say how urgent something is. The brand indigo says "you can press this". Nothing is coloured for decoration.
3. **Calm by default.** Healthy applications and handled notices stay visible but quiet: secondary text, and green only in a small badge with its word. A screen with nothing urgent says so in words ("Nothing needs you today", "Nothing needs attention") and shows no red.
4. **One primary action per view.** One primary button per screen or panel; everything else is secondary or quiet. The primary button names the next step ("Review notice", "Record decision"), never "Submit" or "OK".
5. **Explain, then act.** Every urgent item says what it is and which application, why we think so (with its source and freshness) and what to do before any button. In a list row that is the title, the application and the why line, then the button. In an open notice ([70]) the title and application lead, then "What to do" with its actions, then the full evidence: the next step is never below the fold.
6. **Counts lead, scores support.** A hero shows a count of what needs action ("3 need you today", "1 critical of 2 open notices"), never a composite score: a big "48 / 100" reads as "48 of 100 alerts". A score sits in a smaller card of its own, always with what lowers it ("Contributing findings" on the application page).
7. **Words carry meaning, colour reinforces it.** Every badge has a word; every icon has a label or a tooltip.

## Colour

Use theme tokens through Astryx props (`color="secondary"`, `variant="primary"`, badge `variant`) and `var(--…)` only where a prop does not exist. Never a raw colour in `src/app` (a test fails on it). Every token has a light and a dark value; the app follows the reader's system setting, so check a change in both (`e2e/shell.e2e.ts` and `e2e/screens.e2e.ts` run axe in each).

| Role | Astryx token | Rule |
| --- | --- | --- |
| Page background | `--color-background-body` | Every screen sits on it. |
| What the user reads or acts on | `--color-background-surface`, `--color-background-card` | Cards, tables, the attention queue, forms. |
| Quiet summaries, table headers | `--color-background-muted` | A well inside a surface; never for something the user must act on. |
| The side nav | its own background (`#EEF2F7` light, `#10131B` dark, set on the part) | Navigation only; data never sits on it. |
| Headings, titles, key numbers | `--color-text-primary` | |
| Meta: sources, times, counts | `--color-text-secondary` | Never for anything the user must act on. |
| Interaction | `--color-accent`, `--color-text-accent`, `--color-accent-muted` | The one primary button, links, the selected tab, selected rows. Not for state. |
| Critical, overdue | `--color-error` (fill), `--color-text-error`, `--color-error-muted` | The loudest state. |
| Due soon, medium | `--color-text-warning`, `--color-warning-muted` | |
| New, info | `--color-text-info`, `--color-info-muted` | |
| Healthy, handled | `--color-text-success`, `--color-success-muted` | Quiet by rule: no large green fills. |
| Lines | `--color-border`, `--color-border-emphasized` | Hairlines between rows, under the top bar and beside the side nav; the stronger one around controls and, in light, cards. |

The urgency ramp, from loudest to quietest: **Critical** (solid red badge) → **High** (red text on its muted background) → **Due soon / Medium** (amber) → **New / Info** (blue; the Figma frames show "New" as a neutral grey badge, which the screen PRs from [116] decide) → **Healthy / Handled** (green, small) → **Unknown** (grey).

## Type

- Inter throughout. Headings at weight 600: the page title once per screen (`Heading level={1}`, 25px), section headings (`level={2}`, 16px), and one large display number per screen for the count that answers its question.
- Body text 13px; row titles at weight 600 (the Notices inbox rows at 500, as Figma 06 draws them); meta text 11px in `color="secondary"`; controls, badges, tabs, column headers and group headings inside a list at weight 500; figures with tabular numerals.
- Sentence case everywhere: buttons, badges, headings. No uppercase labels, no paragraphs of micro-labels.

## Layout

- The shell ([115], Figma 30:2598 light, 32:4382 dark) is the side nav and a top bar.
  - **Side nav** (220px, its own background, a hairline to the content): the brand tile with "App Register" and "by Obsidian Software"; a divider; the **Workspace** section with Overview, Applications, Notices and Governance (CIMA under it), each count as quiet text at the right (what needs you today in the error colour); a divider; Settings (on a Settings page its sections open under it in three groups, Monitoring; People & access; Administration, listing only the sections the person's role may open and marking only the open one, [121]); and at the foot, after a divider, the workspace and the signed-in person with their role. The selected item sits on accent-muted in primary text. On phones it collapses.
  - **Top bar** (52px, on the page background, a hairline below): the workspace name with its menu, "/", the breadcrumb; at the right the "Demo" badge while the workspace holds demo data (not on phones, where the search needs the room), the search field, the "i" help button and the account menu. The Demo banner, above the top bar so the loading and error pages show it too, still explains demo data and holds "Remove demo data" (spec Journey E).
- Each page opens, 28px from the side nav, with its title and one line saying how fresh the data is ("Checked 4 min ago"); on Notices that line also counts what is open and what is high priority ("7 open · 3 high-priority notices · checked 4 min ago", Figma 06), the high-priority count in the error colour only when it is above 0. Then comes the **hero**: the panel that answers the page's question. Cards are flat: a border in light, none in dark. The hero is flat too (Figma, from [116]): it leads by its place, its size and its display number, not by a shadow.
- Below the hero, sections in order of usefulness. Dense lists are table rows (`Table`, `List`), not stacks of cards. Rows are at least 48px tall.
- Group headers inside a list sit on the list's own surface, labelled in their state's colour; never a band in the page's background colour or the column headers' muted fill.

## Motion

- Hover and focus change quickly (about 120ms).
- When an item is handled, its row confirms in place with Undo, then leaves, so the queue visibly gets shorter. An unhandled item never vanishes.
- Drawers slide in (about 260ms). Astryx honours `prefers-reduced-motion`; add nothing that ignores it.

## Iconography

- Line icons from `src/lib/ui/icons.tsx` (drawn on a 24px grid; the nav icons follow the Figma shapes), coloured by their text colour, through Astryx `Icon`.
- The mark is a flat brand-indigo tile: "AR" in white in the side nav, the white diamond on the sign-in, setup and public pages.

## Content

- Write from the user's side: "3 need you today", "Renewal in 6 days: decide by 14 Dec", not "3 open notices with severity ≥ high".
- Buttons say what happens; a toast confirms in the past tense ("Marked reviewing").
- Errors say what went wrong and how to fix it, without apology. No emoji.

## In code

- Astryx components only, laid out with their props (no raw `div`), styled with props first, then theme tokens.
- Palette, density and the look of a kind of part are theme changes, made with the Astryx theme editor in `themes/obsidian/` (see `docs/design/tokens.md`), never page-level overrides.
- Check every change against [screens.md](screens.md): does the screen's answer come first, and is there exactly one primary action?
