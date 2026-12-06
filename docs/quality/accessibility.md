# Accessibility and responsive review ([47])

Target: **WCAG 2.2 AA** (spec §11 Accessibility and Responsive). This page lists what is checked by machine on every pull request, what was checked by hand, and what still needs a person.

## Automated, on every pull request (CI `e2e` job)

- **axe on every primary screen**, at a desktop width and again at 360 px. It uses the WCAG 2 A/AA, 2.1 A/AA and 2.2 AA rules (`e2e/e2e-config.ts` `AXE_TAGS`), and any violation fails the build. The screens are in `e2e/screens.e2e.ts`:
  - Overview, Applications, Notices, application detail;
  - Governance and Governance › History;
  - every Settings section: Sources and syncing, People, API keys, Health scoring, Notifications, Users, Data;
  - Page not found.
- **axe in context.** These flows run axe with their dialog or drawer open:
  - add and archive (`add-archive.e2e.ts`);
  - the notice drawer (`notices.e2e.ts`, `zw-entered-notices.e2e.ts`);
  - CSV import (`applications-csv.e2e.ts`);
  - relationships (`relationships*.e2e.ts`);
  - contracts (`contracts.e2e.ts`);
  - sign-in and first run (`auth.e2e.ts`, `first-run.e2e.ts`);
  - Governance and its PDF and History (`governance*.e2e.ts`);
  - Settings sections (`scoring`, `notifications`, `digest`, `data`, `github-sync`);
  - score history and notice summaries (`score-history-report.e2e.ts`, `zw-notice-summaries.e2e.ts`).
- **Dialogs** (`visual-baseline.e2e.ts` AC5): every dialog has a title and a close control, passes axe, closes on Escape and returns focus to its opener.
- **Reduced motion**: the notice drawer appears without animating (`visual-baseline.e2e.ts` AC4).

## Keyboard and focus (automated)

| What | Test |
| --- | --- |
| Primary navigation by Tab, in order, current page marked | `navigation.e2e.ts` |
| Adding an application by keyboard alone, through a validation error | `add-archive.e2e.ts`, `add-archive.adversarial.e2e.ts` ADV-E3 |
| Unarchive keeps focus on the page | `add-archive.adversarial.e2e.ts` ADV-E5 |
| The inbox: j/k between notices, Enter opens, ? lists shortcuts; Escape returns focus to the row | `notices.e2e.ts`, `notices.adversarial.e2e.ts` D, M, P |
| Governance › History filters and paging by keyboard | `governance-history*.e2e.ts` |
| Recording a relationship by keyboard alone | `relationships.adversarial.e2e.ts` ADV44-40 |
| Destructive actions ask first or offer Undo (archive offers Undo; Remove asks) | `add-archive.e2e.ts`, `relationships.adversarial.e2e.ts` ADV44-42 |

## Responsive (automated)

- Every screen above is checked for sideways scroll at **360, 768 and 1280 px**, and captured at those widths (`e2e-artifacts/screenshots`, uploaded by CI).
- Long names: a long application name wraps at 360 px with the full name still available (`catalog.e2e.ts` AC6), and the deliveries table with long names fits 360, 768 and 1280 px (`zzzz-notifications.adversarial.e2e.ts` ADV35-E1).
- Empty lists: first run (`first-run.e2e.ts`), a filter with no match (`catalog.e2e.ts` AC5), and an empty inventory (`zzz-catalog.adversarial.e2e.ts` ADV23-E11).
- Crowded tables: the seeded demo data, with its applications, dependencies, hosting and notices, on every screen above.

## Manual pass: to be done by a person

No one has done the manual pass yet; this review was automated. What the automated checks already cover is marked.

| Check | Covered by machine? |
| --- | --- |
| Focus is visible on every control | Partly: axe checks contrast, not the focus ring. Tab through each screen and look |
| Dialogs and the drawer close on Escape and return focus | Yes, for every dialog (`visual-baseline.e2e.ts` AC5) and the drawer (`notices.adversarial.e2e.ts` D) |
| Tab stays inside an open dialog (focus trap) | No test presses Tab inside a dialog; Astryx's Dialog traps focus, but check it by hand |
| Tables have column headers; status is never colour alone | Partly: axe checks table markup. Check that badges read as words |
| The score always has its word and its reasons | Partly: the Health breakdown and Score history are tested; read them as a first-time user |

## Still needs a person

- **Screen-reader spot check, not done.** It needs a person with NVDA (Windows) or VoiceOver (macOS). Walk Journey A:
  1. Open the Overview.
  2. Find the top item.
  3. Open the notice.
  4. Mark it reviewing.

  Check that each step is announced with its name, role and state. Record the result here, with the date and the reader and browser versions.
- **Zoom to 200% and 400%** (WCAG 1.4.4 and 1.4.10): the 360 px checks cover most of reflow, but a person should check text spacing and zoom in a real browser.

## Visual regression ([47])

`e2e/visual-regression.e2e.ts` compares six states that do not move with the clock with baselines, allowing at most 20 pixels' difference:
- sign-in and page not found;
- the empty filtered list;
- the Add application, Add a notice and Add a relationship dialogs.

The baselines are rendered on CI's Ubuntu runner, and the comparison runs only there, because text is anti-aliased differently on other machines. To update them after an intended change, commit the "-actual.png" files from the failed run's `e2e-artifacts`.

