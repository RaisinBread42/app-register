# Screen goals

Each screen answers one question. The table says what comes first, second and third, and which treatment makes it so. Build and change screens in that order, following [brand.md](brand.md).

| Screen | Question | 1st: the hero | 2nd | 3rd, quiet |
| --- | --- | --- | --- | --- |
| Overview | What needs attention today? | The urgent count as the display number and the attention queue, most severe first, each row with its next step | Coming dates (renewals, notice deadlines, end of support) in the next 30 days | Portfolio summary on a muted surface; source freshness; recent activity |
| Applications | What do we manage, and which ones need help? | Search and the list, sorted by needs attention, grouped by state, each row's highest issue as a badge | Filters, kept to one compact row | Add and Import, top right; archived applications behind the view switch |
| Application detail | Is this application healthy, and why? | Its open notices as a count ("1 critical of 2 open notices") with a severity breakdown, and its "Needs attention" findings with next steps | Owner, type, environments, contract dates; the health score in its own card with what lowers it | Tabs for dependencies, hosting, licences, relationships and activity |
| Notices | What changed or is due, and what do I do about it? | The inbox grouped by urgency (Act now, Due soon, To look at), with the selected notice open beside it: "What to do" and its actions before the evidence | The view switch and filters; keyboard shortcuts as quiet text | Snoozed and handled notices, behind the view switch |
| Governance | Are we on top of ownership and reviews? | Items that need a decision, by owner | The board's summary and score history | Reports and exports |
| Settings | Where does data come from, and who can do what? | Sources that are failing or stale, each with how to fix it | Users, keys and AI agents | Notifications, scoring and data options |

**Counts lead, scores support.** A hero shows a count of what needs action, never a composite score. The health score sits in a smaller card of its own, always with what lowers it.

## Overview, in detail

- **Header:** the page title "Overview" with "Checked 4 min ago" as meta. No other button competes here.
- **Hero:** one raised panel.
  - The count leads in the display style: in the error colour when anything is critical, in the primary text colour otherwise.
  - Then the sentence "need you today", and one line of what kind ("2 security advisories, 1 renewal decision").
  - Beside it, the attention queue. Each row has a severity badge, the title, the application, the why line, the source and time as meta, and one button naming the next step. The first row's button is the screen's one primary.
- **Nothing urgent:** the hero says "Nothing needs you today", and when the next thing is due. No red anywhere.
- **Coming up:** a compact list of dates in the next 30 days, each with "in 6 days", and a badge only within 14 days.
- **Portfolio:** quiet counts on a muted surface (healthy, need attention, not monitored), with a link to Applications. No charts unless a comparison over time changes a decision.
