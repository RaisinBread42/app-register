# Screen goals

Each screen answers one question. The table says what comes first, second and third, and which treatment makes it so. Build and change screens in that order, following [brand.md](brand.md).

| Screen | Question | 1st: the hero | 2nd | 3rd, quiet |
| --- | --- | --- | --- | --- |
| Overview | What needs you today? | The count of what needs you today as the display number and the queue beside it, most severe first, each row with its next step | Coming dates (renewals, notice deadlines) in the next 30 days, beside a quiet portfolio summary | Source freshness; what happened recently |
| Applications | What do we manage, and which ones need help? | Search and the list, sorted by needs attention, grouped by state, each row's highest issue as a badge | Filters, kept to one compact row | Add and Import, top right; archived applications behind the view switch |
| Application detail | Is this application healthy, and why? | Its open notices as a count ("1 critical of 2 open notices") with a severity breakdown, and its "Needs attention" findings with next steps | Owner, type, environments, contract dates; the health score in its own card with what lowers it | Tabs for dependencies, hosting, licences, relationships and activity |
| Notices | What changed or is due, and what do I do about it? | The inbox grouped by urgency (Act now, Due soon, To look at), with the selected notice open beside it: "What to do" and its actions before the evidence | The view switch and filters; keyboard shortcuts as quiet text | Snoozed and handled notices, behind the view switch |
| Governance | Are we on top of ownership and reviews? | Items that need a decision, by owner | The board's summary and score history | Reports and exports |
| Governance › CIMA ([93], `/governance/cima`) | Which legal entities do we keep CIMA records for, and what is missing from each? | The entities as rows, each with how many profile details are missing and your role; on an entity, its Overview opens on what is missing from the profile | The tabs, one per area, each saying what goes there while it is empty | Settings: the profile, the roles and archiving; Add legal entity (Admin) is the list's one primary |
| New this week ([85], `/changes`) | What did our sources find, and what needs my OK? | The count of proposals that "need your OK" and the proposals beside it, each with why and its source; the first one's add button is the one primary | Recorded automatically: facts from builds and re-reads, one row per deploy | Notices resolved by a deploy |
| Settings | Where does data come from, and who can do what? | Sources that are failing or stale, each with how to fix it | Users, keys and AI agents | Notifications, scoring and data options |

**Counts lead, scores support.** A hero shows a count of what needs action, never a composite score. The health score sits in a smaller card of its own, always with what lowers it.

## Overview, in detail

- **Header:** the page title "Overview" with "Checked 4 min ago · all 3 sources up to date" as meta: when a source last answered, then the sources in use. When some are out of date, not checked yet, or could not be read, the second part says so instead ("1 of 3 sources out of date"), linked to Settings › Sources. No other button competes here.
- **Hero:** one raised panel. What needs you today is an open notice that is critical or high, or a notice deadline that has passed or falls within 14 days.
  - Left, on the error-muted surface when anything in it is critical or passed (muted otherwise): the count in the display style (in the error colour when loud), the words "need you today", and one line of what kind ("2 security advisories · 1 renewal decision"). At its foot, quiet: "Most severe first. 1 in review. 5 handled this week." and a "2 snoozed" link to the snoozed notices (snoozed is counted, never hidden).
  - Right, the queue with no heading of its own (a list named "Needs you today" for screen readers). Each row has a pill (the severity, or for a deadline how soon: "Due in 6 days", "Passed"), "Title · Application" with the application as a link, the why line, the source and time as meta ("GHSA-… · OSV · found 20 min ago"; "Contract" for a deadline), and one button naming the next step: "Review notice", or "Record decision" (the application's Licences tab) for a deadline. The first row's button is the screen's one primary. At the foot, "See all 7 open notices".
- **Nothing needs you today:** the hero says "Nothing needs you today", when the next thing is due, and "2 open notices to look at" when some are open but none is urgent. No red anywhere, and no primary button: there is nothing to act on.
  - It is calm only when nothing else is owed. A notice deadline that passed with no decision is the loudest state, so the hero names it instead ("1 notice deadline passed with no decision").
  - When no source has answered yet, the hero says so ("Nothing open yet, but nothing has been checked"); sources out of date or unreadable say "Nothing needs you today, but some data is out of date".
- **Below the hero, side by side:**
  - **Coming up** ("Next 30 days" beside its title): one row per date, "14 Dec", "Payroll Cloud · notice deadline" (the application first, the kind quieter), and how soon. A pill appears only within 14 days ("in 6 days"); later dates are plain text ("in 26 days"); a deadline passed with no decision comes first, in the error colour; a deadline already decided reads as quiet text. Each row opens the application's Licences tab.
  - **Portfolio** on a muted surface, with "Open Applications": three quiet figures in the Applications list's own groups (Healthy in the success colour, Need attention, Not monitored), and a footnote ("24 applications · OSV.dev and endoflife.date checked in the last hour") built from the sources in use. No charts unless a comparison over time changes a decision.
- **Source freshness:** a warning banner when sources are out of date, below Coming up and Portfolio, never above the hero.
- **Recently:** a plain section (no card), the latest few events as quiet lines, each ending in how long ago.
