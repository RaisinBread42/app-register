# Brand and design rules

Follow this for every change to the UI. App Register helps a small IT team see which applications need attention, understand why, and act. Every screen answers one question (see [screens.md](screens.md)). Design each screen so the answer is the first thing the eye lands on, the next step is the most obvious thing to press, and everything healthy stays quiet.

The exact values are in [tokens.md](tokens.md). The approved mockups (Overview, Applications, Notices, Application detail) and the brand kit they were made from are Claude artifacts owned by the product owner: "Overview Redesign" and "App Register".

## Principles

1. **The goal sets the hierarchy.** Before laying out a screen, write its question. The answer gets the biggest type, the strongest contrast and the top-left position; supporting facts come next; settings and history come last. If two things compete for first place, one of them moves down.
2. **Colour means state, and only state.** Red, amber and green say how urgent something is. The brand purple says "you can press this". Nothing is coloured for decoration.
3. **Calm by default.** Healthy applications and handled notices stay visible but quiet: secondary text, and green only in a small badge with its word. A screen with nothing urgent says so in words ("Nothing needs you today", "Nothing needs attention") and shows no red.
4. **One primary action per view.** One primary button per screen or panel; everything else is secondary or quiet. The primary button names the next step ("Review notice", "Record decision"), never "Submit" or "OK".
5. **Explain, then act.** Every urgent item says what it is and which application, why we think so (with its source and freshness) and what to do before any button. In a list row that is the title, the application and the why line, then the button. In an open notice ([70]) the title and application lead, then "What to do" with its actions, then the full evidence: the next step is never below the fold.
6. **Counts lead, scores support.** A hero shows a count of what needs action ("3 need you today", "1 critical of 2 open notices"), never a composite score: a big "48 / 100" reads as "48 of 100 alerts". A score sits in a smaller card of its own, always with what lowers it.
7. **Words carry meaning, colour reinforces it.** Every badge has a word; every icon has a label or a tooltip.

## Colour

Use theme tokens through Astryx props (`color="secondary"`, `variant="primary"`, badge `variant`) and `var(--…)` only where a prop does not exist. Never a raw colour in `src/app` (a test fails on it).

| Role | Astryx token (light) | Rule |
| --- | --- | --- |
| Page background | `--color-background-body` | Every screen sits on it. |
| What the user reads or acts on | `--color-background-surface`, `--color-background-card` | Cards, tables, the attention queue, forms. |
| Quiet summaries, table headers | `--color-background-muted` | A well inside a surface; never for something the user must act on. |
| The sidebar | the side nav's dark plum (`#130F1C`, set on the part) | Navigation only; data never sits on it. |
| Headings, titles, key numbers | `--color-text-primary` | |
| Meta: sources, times, counts | `--color-text-secondary` | Never for anything the user must act on. |
| Interaction | `--color-accent`, `--color-text-accent`, `--color-accent-muted` | The one primary button, links, the selected tab, selected rows. Not for state. |
| Critical, overdue | `--color-error` (fill), `--color-text-error`, `--color-error-muted` | The loudest state. |
| Due soon, medium | `--color-text-warning`, `--color-warning-muted` | |
| New, info | `--color-text-info`, `--color-info-muted` | |
| Healthy, handled | `--color-text-success`, `--color-success-muted` | Quiet by rule: no large green fills. |
| Lines | `--color-border` | Hairlines between rows and around cards. |

The urgency ramp, from loudest to quietest: **Critical** (solid red badge) → **High** (red text on its muted background) → **Due soon / Medium** (amber) → **New / Info** (blue) → **Healthy / Handled** (green, small) → **Unknown** (grey).

## Type

- Headings in Poppins (`--font-family-heading`): the page title once per screen (`Heading level={1}`), section headings (`level={2}`), and one large display number per screen for the count that answers its question.
- Everything else in Inter (`--font-family-body`): row titles at weight 600, body text, meta text in `color="secondary"`, badges and column headers small and semibold, figures with tabular numerals.
- Sentence case everywhere: buttons, badges, headings. No uppercase labels, no paragraphs of micro-labels.

## Layout

- The shell is the dark plum sidebar (logo, Overview, Applications, Notices, Governance, Settings, the workspace card at its foot); on phones it collapses.
- Each page opens with its title and one line saying how fresh the data is ("Checked 4 min ago"), then the **hero**: the panel that answers the page's question, on a surface with the large radius and the strongest elevation. Only the hero is raised that much.
- Below the hero, sections in order of usefulness. Dense lists are table rows (`Table`, `List`), not stacks of cards. Rows are at least 48px tall.
- Group headers inside a list sit on the list's own surface, labelled in their state's colour; never a band in the page's background colour.

## Motion

- Hover and focus change quickly (about 120ms).
- When an item is handled, its row confirms in place with Undo, then leaves, so the queue visibly gets shorter. An unhandled item never vanishes.
- Drawers slide in (about 260ms). Astryx honours `prefers-reduced-motion`; add nothing that ignores it.

## Iconography

- 24px line icons from `src/lib/ui/icons.tsx`, coloured by their text colour, through Astryx `Icon`.
- The mark is the white diamond on a brand-purple tile.

## Content

- Write from the user's side: "3 need you today", "Renewal in 6 days: decide by 14 Dec", not "3 open notices with severity ≥ high".
- Buttons say what happens; a toast confirms in the past tense ("Marked reviewing").
- Errors say what went wrong and how to fix it, without apology. No emoji.

## In code

- Astryx components only, laid out with their props (no raw `div`), styled with props first, then theme tokens.
- Palette, density and the look of a kind of part are theme changes, made with the Astryx theme editor in `themes/obsidian/` (see `docs/design/tokens.md`), never page-level overrides.
- Check every change against [screens.md](screens.md): does the screen's answer come first, and is there exactly one primary action?
