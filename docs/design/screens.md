# Screen goals

Each screen answers one question. The table says what comes first, second and third, and which treatment makes it so. Build and change screens in that order, following [brand.md](brand.md).

| Screen | Question | 1st: the hero | 2nd | 3rd, quiet |
| --- | --- | --- | --- | --- |
| Overview | What needs you today? | The count of what needs you today as the display number and the queue below it, most severe first, each row with its next step | Coming dates (renewals, notice deadlines) in the next 30 days, beside a quiet portfolio summary | Source freshness; what happened recently |
| Applications | What do we manage, and which ones need help? | Search and the list, sorted by needs attention, grouped by state, each row's highest issue as a badge | Filters, kept to one compact row | Add and Import, top right; archived applications behind the view switch |
| Application detail | Is this application healthy, and why? | "Open notices": the count ("1 critical of 2 open notices") with a severity breakdown, beside the notices as rows with their next steps | Business context (what breaks if it stops, the data it holds, owners, environments, contract); the health score in its own card with its contributing findings | Tabs for dependencies, hosting, licences, relationships, people with access and activity |
| Notices | What changed or is due, and what do I do about it? | The inbox grouped by urgency (High priority, Due soon, To look at), with the selected notice open beside it: "What to do" and its actions before the evidence | The view switch and filters; keyboard shortcuts as quiet text | Snoozed and handled notices, behind the view switch |
| Governance ([120]: Figma 32:4490 / 32:5053; History 30:3536 / 30:3616) | Are we on top of ownership and reviews? | Under the Portfolio · History · CIMA link tabs (from one shared Governance layout, so focus stays on the tab strip when one is followed; they sit above the page header, which belongs to each page) and the header, one flat panel: the count that needs a decision (red when anything has no owner or has passed its date), the kinds in words, then the items by owner, "No owner" first, group headers on the panel's own surface, each row a reason badge in its own column, what and why, and one step (the first is the one primary) | The board's summary, then the figures, each an underlined link, the number in the warning or error colour when it counts that state and secondary otherwise (Portfolio health with score history, Outstanding risk), then Owners and Coming up side by side | Reports and exports, last and quiet: History on the left, the report period, Export PDF and Portfolio CSV on the right, all secondary |
| Governance › CIMA ([93], `/governance/cima`) | Which legal entities do we keep CIMA records for, and what is missing from each? | Under the Governance tabs ([120], CIMA current), the entities as rows, each with how many profile details are missing and your role; on an entity, its Overview opens on what is missing from the profile | The tabs, one per area, each saying what goes there while it is empty | Settings: the profile, the roles and archiving; Add legal entity (Admin) is the list's one primary |
| Governance › CIMA › Providers ([97], `/governance/cima/:id/providers`) | Which outside parties does this entity depend on, and what is missing from their arrangements? | How many arrangements are missing something (unknown materiality, no contract or due diligence on a material one, no exit or data-return evidence on a terminated one), then every arrangement with its gaps | Concentration by provider and by country; the register's suppliers and hosting providers to link; a provider's page with its arrangements, details and history | Add provider is the tab's one primary; Add arrangement is a provider page's; Export register (CSV) |
| Governance › CIMA › Contracts ([98], `/governance/cima/:id/contracts`) | Which agreement needs a decision first, and what is missing from each? | The next notice deadline and its agreement, then how many agreements are missing something; every agreement soonest deadline first, with its reminders and gaps | The entity's reminder offsets; an agreement's page: its notice deadline and gaps first, the current version's clause checklist, obligations, terms, earlier versions (their reviews kept) and history | Add agreement is the tab's one primary; Record a new version is an agreement page's; Record and Approve per clause, Add obligation, Change reminders (compliance owner) |
| New this week ([85], `/changes`) | What did our sources find, and what needs my OK? | The count of proposals that "need your OK" and the proposals beside it, each with why and its source; the first one's add button is the one primary | Recorded automatically: facts from builds and re-reads, one row per deploy | Notices resolved by a deploy |
| Settings | Where does data come from, and who can do what? | Sources that are failing or stale, each with how to fix it | Users, keys and AI agents | Notifications, scoring and data options |
| Connect an AI agent ([124], `/connect`) | Is this my agent, and what may it do? | The code to enter, or the agent's request with its code, workspace and Approve as the one primary | "Before you connect": verify the code, review its permissions, time-limited access, side by side | That no password or API key is shared |
| Plans ([124], `/pricing`) | Which plan are we on, and what does the other one give? | The current plan with its active applications as a figure | The two plans' cards, the current one marked "Your plan" | On the free plan, "Contact us to upgrade" as the one primary |
| Person detail ([124], `/settings/people/:id`) | What does this person still hold? | For someone who left: "N items to hand over" in the warning colour, the bar, what they are and "x of y done", and "Hand all over to one person" as the one primary | Owns or backs up, Access to remove, Assigned notices: rows, each with its own action | Active people: "Start leaver checklist" |
| Free stack check ([124], `/check`, public) | Is my stack out of date? | The input card ("Check my stack", full width, the one primary) beside "What you'll see" (advisories, end of support, available updates), or the result with its count of things to fix | Share link and "Keep watching this, free" on a result | Before a check, a quiet "Keep your applications monitored" card with a secondary "Track your apps free" |

**Counts lead, scores support.** A hero shows a count of what needs action, never a composite score. The health score sits in a smaller card of its own, always with what lowers it.

## Overview, in detail

Built to Figma 32:4382 in [116].

- **Header:** the page title "Overview" with "Checked 4 min ago · all 3 sources up to date" as meta: when a source last answered, then the sources in use. When some are out of date, not checked yet, or could not be read, the second part says so instead ("1 of 3 sources out of date"), linked to Settings › Sources. When there is something new this week ([85]), a quiet second line says what ("2 changes need your OK · 3 changes were recorded this week", only the parts that are not zero) and one secondary "New this week (2)" link sits at the top right, with the count of proposals waiting. With nothing new, New this week unreadable, or no applications yet, both are left out. No primary competes here.
- **Hero:** one flat panel (not raised; Figma shows it flat). What needs you today is an open notice that is critical or high, or a notice deadline that has passed or falls within 14 days.
  - At its head: the count in the display style (in the error colour when anything in the queue is critical or passed), the words "need you today", and below them one line of what kind ("2 security advisories · 1 renewal decision"). "See all 7 open notices" sits at the top right of the panel.
  - Below a line, the queue with no heading of its own (a list named "Needs you today" for screen readers), one Priority row each (Figma 32:4377 / 32:4940): a pill in a fixed column (the severity, or for a deadline how soon: "Due in 6 days", "Passed"), "Title · Application" with the application as a link, the why line, the source and time as meta ("GHSA-… · OSV · found 20 min ago"; "Contract" for a deadline), and one button naming the next step: "Review notice", or "Record decision" (the application's Licences tab) for a deadline. The first row's button is the screen's one primary.
  - At its foot, below a line, quiet: "Most severe first · 1 in review · 5 handled this week" and a "2 snoozed" link to the snoozed notices (snoozed is counted, never hidden).
- **Nothing needs you today:** the hero says "Nothing needs you today", when the next thing is due, and "2 open notices to look at" when some are open but none is urgent. No red anywhere, and no primary button: there is nothing to act on.
  - It is calm only when nothing else is owed. A notice deadline that passed with no decision is the loudest state, so the hero names it instead ("1 notice deadline passed with no decision").
  - When no source has answered yet, the hero says so ("Nothing open yet, but nothing has been checked"); sources out of date or unreadable say "Nothing needs you today, but some data is out of date".
- **Get started** ([38]), while it is shown: just under the hero.
- **Below the hero, side by side** (4:3, each wrapping under the other on a narrow screen):
  - **Coming up** ("Next 30 days" under its title): one row per date, "14 Dec", "Payroll Cloud · notice deadline", and how soon. A pill appears only within 14 days ("in 6 days"); later dates are plain text ("in 26 days"); a deadline passed with no decision comes first, in the error colour; a deadline already decided reads as quiet text. Each row opens the application's Licences tab.
  - **Portfolio** on its own card, with "Open applications": three figures in the Applications list's own groups, each number in its state's colour when it counts something (Healthy in the success colour, Need attention in the warning colour, Not monitored in secondary text) above its word, and a footnote ("24 applications · OSV.dev and endoflife.date checked in the last hour") built from the sources in use. No charts unless a comparison over time changes a decision.
- **Source freshness:** when sources are out of date, a quiet strip on the muted surface (an amber dot, "2 sources are out of date", why, and "Review sources" to Settings › Sources), below Coming up and Portfolio, never above the hero.
- **Recently:** a card ("Latest workspace changes"), one row per event among the latest few: what happened, then how long ago on its own quieter line.
- **Reading and tab order:** the header (New this week, when shown), the hero ("See all N open notices", then each row's application link and action, the first one primary, then the snoozed link), Get started, Coming up, Portfolio, the source strip, Recently.

## Application detail and edit, in detail ([119])

Built from Figma 04 (30:2696 dark, 30:2833 light) and 05 (30:2970 dark, 30:3133 light).

- **Header:** the application's icon, its name as the page title, and "In-house · category · owner … · checked 4 min ago" as meta. At the right, "Edit details" (secondary) and the "More actions" menu (Archive). An archived application shows the Archived banner with Unarchive instead.
- **Hero, "Open notices":** a raised card. Its header: "Open notices" with the count as quiet text beside it, "Read the finding and its source before choosing an action." below, and "Copy fix instructions for all" at the right when a code change fixes any of them. Below a hairline:
  - Left, in a muted well: the count in the display style (in the error colour when one is critical) with its words, what to fix first and its next step, a hairline, the severity pills (Critical, High, Medium, Low and info), staleness when a check failed, and "N of N items checked · checked 4 min ago".
  - Right, the notices as rows with a hairline under each: the severity pill (or for a deadline how soon), the title, the why line and the source as meta, then Copy (icon) and the next step. The first row's "Review notice" (or "Record decision") is the page's one primary; the others are quiet. On a tab with its own primary, none of them is.
- **Below the hero, side by side** (stacked on phones, Business context first):
  - **Business context:** "If it stops" leads in a muted well; then "Data it holds"; a hairline; then Owner, Backup owner, Criticality, Environments, Runs on, Contract, Supplier, Website and Code as label-above-value pairs in up to three columns.
  - **Health score:** the score "/ 100" in its state's colour with its word and coverage; "Contributing findings", the three biggest deductions with their points and one line for the rest; "How the score works" opens every deduction.
- **Tabs** in one card: "Dependencies · 1 at risk" (the at-risk count in the label), "Hosting · 1", Licences, Relationships, People with access, Activity. The Dependencies tab is flush: its meta line and actions, the packages table, the source footnote, then the Source repository panel.
- **Edit application:** the page title "Edit {name}" with one line on what changing a date does; the form in a card (Identity and ownership, Licence and dates, Runtime; "Save changes" is the one primary, then Cancel); beside it (below it on phones) "On this page": a link to each section, then "Before changing contract dates" (the notice deadline is not the renewal date; work it out on the Licences tab; a new deadline reschedules its reminders).

## Settings, in detail

Built to Figma 32:4668 / 32:5231 (Sources), 30:3850 / 30:3964 (People) and 32:4785 / 32:5348 (Notifications) in [121].

- **Frame:** on a Settings page, its sections open under Settings in the side nav, in three groups: Monitoring (Sources and syncing, Health scoring, Notifications), People & access (People, Users, API keys, AI agents) and Administration (Workspace, Data, Sharing). Only the sections the person may open show ([37]); the open one is marked (a person's own page marks People; a page under Settings that does not exist marks none). The page title is the section's name, with one line on what it holds; the breadcrumb is "Settings / <section>". There are no tabs.
- **People:** with leavers to hand over, the first leaver's "Open checklist" is the one primary and "+ Add person" is secondary; with none, "+ Add person" is the primary.
- **Notifications:** the "Email is not connected yet" warning first, then Deadline reminders (Recipients, then Sending with its On/Off state) beside Weekly digest (its settings, then Digest sending), then one Delivery history card with two tabs, Reminder deliveries and Weekly digests. The one primary is the reminders' next step: "Save recipients" while they have unsaved changes, else "Run dry run" until a dry run was made, then "Turn sending on"; none once sending is on. Every save and every digest button is secondary.
- **Sources and syncing:** the layout of [88] (a failing source first with its fix, connected sources, sync on deploy, connect a source), with the public sources as one flat card ("Public sources", the counts, search and status filter above the table), the Figma "Source health" card.

## Entry screens, in detail

Built to their Figma frames in [123] (Setup 30:2438 / 30:2469, Create a workspace 30:3814 / 30:3832, Sign in 30:5476 / 30:5496, Page not found 30:5442 / 30:5459).

- **Setup, Sign in, Create a workspace** (outside the shell): on the page background, centred, one 420 wide column: the brand tile and "App Register", then one card with the title, a one-line subtitle in supporting text, the form with large (36px) fields, and the one primary button across the card. Setup ends with its quiet "This page works once" note; Create a workspace with the "Back to the register" link. The Cognito sign-in and the no-workspace states use the same card.
- **Page not found** (inside the shell): the page header "Page not found" with why, then one card with "Nothing here" and "Back to applications" as the one primary.

## Figma frames

The look of every screen is in the Figma file `RcXNz6ovdKsPabDUqUkXk1`, section "Recommended redesign" (30:2437); ignore the "Current ·" frames. Figma wins for the look; this page and [redesign-handoff.md](redesign-handoff.md) win for intent and scope. [115] built the theme (light and dark) and the shell; each screen body is restyled to its frame from [116] on. Where a screen has only one mode in Figma, the other follows from the theme.

| # | Screen | Route | Dark | Light |
| --- | --- | --- | --- | --- |
| 01 | Setup (first-run, outside the shell) | `/setup` | [30:2438](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=30-2438) | [30:2469](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=30-2469) |
| 02 | Overview | `/` | [32:4382](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=32-4382) | — |
| 03 | Applications | `/applications` | [30:2500](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=30-2500) | [30:2598](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=30-2598) |
| 04 | Application detail | `/applications/:id` | [30:2696](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=30-2696) | [30:2833](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=30-2833) |
| 05 | Application edit | `/applications/:id/edit` | [30:2970](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=30-2970) | [30:3133](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=30-3133) |
| 06 | Notices | `/notices` | [30:3296](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=30-3296) | [30:3388](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=30-3388) |
| 07 | New this week | `/changes` | [30:3480](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=30-3480) | [30:3508](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=30-3508) |
| 08 | Governance | `/governance` | [32:4490](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=32-4490) | [32:5053](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=32-5053) |
| 09 | Governance history | `/governance/history` | [30:3536](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=30-3536) | [30:3616](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=30-3616) |
| 10 | Connect an AI agent | `/connect` | [30:3696](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=30-3696) | [30:3716](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=30-3716) |
| 11 | Plans | `/pricing` | [30:3736](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=30-3736) | [30:3775](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=30-3775) |
| 12 | Create a workspace | `/workspaces/new` | [30:3814](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=30-3814) | [30:3832](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=30-3832) |
| 13 | Settings › Sources and syncing | `/settings?section=sources` | [32:4668](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=32-4668) | [32:5231](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=32-5231) |
| 14 | Settings › People | `/settings?section=people` | [30:3850](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=30-3850) | [30:3964](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=30-3964) |
| 15 | Settings › API keys | `/settings?section=api-keys` | [30:4078](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=30-4078) | [30:4125](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=30-4125) |
| 16 | Settings › AI agents | `/settings?section=ai-agents` | [30:4172](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=30-4172) | [30:4231](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=30-4231) |
| 17 | Settings › Scoring | `/settings?section=scoring` | [30:4290](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=30-4290) | [30:4481](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=30-4481) |
| 18 | Settings › Notifications | `/settings?section=notifications` | [32:4785](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=32-4785) | [32:5348](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=32-5348) |
| 19 | Settings › Users | `/settings?section=users` | [30:4672](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=30-4672) | [30:4742](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=30-4742) |
| 20 | Settings › Data | `/settings?section=data` | [30:4812](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=30-4812) | [30:4882](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=30-4882) |
| 21 | Settings › Workspace | `/settings?section=workspace` | [30:4952](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=30-4952) | [30:5049](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=30-5049) |
| 22 | Settings › Sharing | `/settings?section=sharing` | [30:5146](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=30-5146) | [30:5204](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=30-5204) |
| 23 | Person detail | `/settings/people/:id` | [30:5262](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=30-5262) | [30:5352](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=30-5352) |
| 24 | Page not found | any unknown path | [30:5442](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=30-5442) | [30:5459](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=30-5459) |
| 25 | Free stack check (public) | `/check` | [32:4895](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=32-4895) | [32:5458](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=32-5458) |
| 26 | Sign in (outside the shell) | `/sign-in` | [30:5476](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=30-5476) | [30:5496](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=30-5496) |

Reusable parts:

| Part | Dark | Light |
| --- | --- | --- |
| Shell: side nav and top bar ([115], built) | [32:4382](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=32-4382) (on Overview) | [30:2598](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=30-2598) (on Applications) |
| Settings navigation ([121], built: in the side nav under Settings) | [34:4855](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=34-4855) | [34:5079](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=34-5079) |
| Governance tabs (both modes in one range) | [51:5445](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=51-5445) to [51:5513](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=51-5513) | same range |
| Priority row (Overview queue) | [32:4377](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=32-4377) | [32:4940](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=32-4940) |
| Flat inventory row (Applications) | [40:5181](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=40-5181) | [40:5362](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=40-5362) |

### Designed, not built yet

In the Figma file but not in the app; each needs a feature issue before it is built.

| Design | Dark | Light |
| --- | --- | --- |
| CIMA readiness | [35:5090](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=35-5090) | [35:5330](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=35-5330) |
| Mobile Overview | [35:5205](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=35-5205) | [35:5445](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=35-5445) |
| Mobile Notices | [35:5247](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=35-5247) | [35:5487](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=35-5487) |
| Mobile Notice detail | [35:5296](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=35-5296) | [35:5536](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=35-5536) |
| Contract workflow (Ledgerline) | [46:5540](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=46-5540) | [46:5656](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=46-5656) |
| Contract notice | [47:5309](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=47-5309) | [47:5410](https://www.figma.com/design/RcXNz6ovdKsPabDUqUkXk1/App-Register?node-id=47-5410) |
