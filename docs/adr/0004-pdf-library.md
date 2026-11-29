# ADR 0004 — pdfkit for the board-ready PDF

**Status:** Accepted
**Date:** 2026-11-28
**Context issue:** [51] (spec §10 item 29: record why a library is added)

## Context

[51] exports the Governance Board as a board-ready PDF. It must:
- run in the existing Node container, with no headless browser in production;
- use the Obsidian fonts (Poppins headings, Inter text);
- give the same document for the same data and generation time;
- stay small and fast.

The issue allows one PDF library.

## Decision

- **pdfkit 0.20.2** (MIT, pure JavaScript, maintained) lays out the PDF in `src/lib/pdf/governance-pdf.ts`.
  - It embeds font subsets through fontkit, which reads the WOFF files shipped by **@fontsource/poppins** and **@fontsource/inter** (5.3.0, OFL-1.1).
  - Its file id is a hash of the document info. We set the creation date to the generation time, so the output repeats byte for byte; its only randomness is in encryption, which we do not use.
- **pdfjs-dist 6.5.438** (Apache-2.0) is a dev dependency only: the tests read the PDF's text back with it.
- Each version was published at least two weeks before it was added and is pinned exactly.

## Alternatives

| Option | Why not |
| --- | --- |
| Headless Chromium (Playwright or Puppeteer printing the page) | The issue rules it out for production: a browser in the container, heavier and slower |
| pdf-lib | No text layout or wrapping, and fewer releases lately; tables would be hand-built glyph by glyph |
| jsPDF | Browser-first, with weaker custom font support in Node |
| react-pdf (@react-pdf/renderer) | A second React renderer and a larger dependency tree for one document |

## Trade-offs

- The fonts are the Latin subsets: names in other scripts would show missing glyphs. Covering more scripts later means adding the matching subset files.
- Colours are copied from `docs/design/tokens.md`, because the PDF cannot read the theme's CSS variables. They live in one constant in the renderer.
