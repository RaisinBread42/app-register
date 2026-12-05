# App Register: context for a page redesign

**Written:** 5 December 2026. **For:** an outside design assistant (for example ChatGPT) who will suggest redesigns of App Register's pages. **What it is:** the product's purpose, where it stands today, every screen and what it is for, the design rules, and what is coming next.

---

## How to use this document (read this first)

You are being asked to suggest redesigns for the pages of a working web app called **App Register**. The app is built and in daily use on a test environment. The goal is better pages: clearer hierarchy, faster to understand, easier to act on. It is not a rebrand and not a new product.

When you suggest a redesign:

1. **Start from the screen's question** (section 5). Each screen answers one question. The answer should be the first thing the eye lands on.
2. **Keep to the design rules** (section 6), or say plainly which rule you would break and why.
3. **Describe layouts, hierarchy, content and states** (empty, loading, error, "nothing to do"). Code is not needed: the app uses its own component library (Astryx), so describe parts in plain terms (table, list, panel, drawer, tabs, badge, button) rather than giving HTML/CSS or naming shadcn, MUI or Tailwind.
4. **Plan for what's coming** (section 7), especially the CIMA compliance area. A navigation or layout that has no room for it will need redoing soon.
5. **Don't add scope.** Section 8 lists what the product deliberately does not do.

---

## 1. What the app is for

**One line:** *Know what your applications depend on, and what needs attention.*

App Register is an application health and lifecycle monitoring service for **lean IT teams (1–5 people) in organisations of about 30–500 staff**. It keeps one register of both **SaaS the company buys** and **apps its people build**, ties outside changes (security advisories, end of support, vendor notices, renewal deadlines) to the apps they affect, and shows the next useful action.

**The user** is an IT manager or sole systems administrator who owns a mixed portfolio of apps but has no time for constant manual checking. Their job on login: *"What needs my attention now, why, and who should do what?"*, answered **in under a minute**.

**The pain it solves:**
- Spreadsheets of apps go stale.
- The renewal date isn't the real deadline. The **notice deadline** (the last day to cancel) is often 60–90 days earlier, and missing it locks in another year.
- Ownership leaves with the person. When someone leaves, nobody knows what they owned.
- Dependencies and hosting go out of support, or get security advisories, and nobody notices.
- Enterprise SaaS-management tools are too expensive and slow to set up for a team this size.

**What it competes on:** relevant, portfolio-specific alerts with clear next steps; evidence and ownership; very little upkeep; covering SaaS *and* in-house apps together.

**What it doesn't compete on:** being a generic inventory database, an enterprise CMDB/ITSM suite, incident response, ticketing, a SIEM, or "AI magic" scores nobody can explain.

**Price model:** flat and published, no sales demo. There is a free plan with limits and a paid plan (upgrade is by email for now, with no payments in the app yet).

**Guiding promise:** Open, understand, act, done.

**North-star usability test:** a first-time IT manager finds the highest-priority item, understands why it matters, and takes the right next action, with no training.

---

## 2. Where things stand now

The core product is **built and running on a test (UAT) environment**. Most numbered work items up to [108] have shipped since late November 2026; the CIMA items [92]–[107] have not. Summary:

**Built and working**
- **Register of applications:** four kinds (SaaS, in-house, citizen-built, vendor service); owner and backup owner; criticality; environments; vendor; renewal date, notice deadline, cost; archive (soft delete); CSV import (with dry run) and export.
- **Health score:** 0–100 with the findings that lower it; "Not monitored" when there's no data (never shown as healthy); stale data is marked as stale. Score history per app.
- **Monitoring sources:** dependency advisories (OSV.dev), latest package versions (npm), end-of-support dates (endoflife.date), hosting provider status feeds; a daily refresh.
- **Notices:** an inbox of everything that changed or is due, each tied to the affected apps, with severity kept separate from status (new / reviewing / snoozed / handled), assign, snooze with reason, mark handled, undo, and an append-only audit trail.
- **Deadlines:** contracts with renewal and notice deadline; reminders at 90/60/30 days before the *notice* deadline; a weekly digest. (Emails go to a test "sink" until a real email provider is set up.)
- **Governance board:** an executive summary for managers and directors, a history of changes, a board-ready PDF and a portfolio CSV.
- **People and leavers:** each person's page lists what they own, back up and have access to, with a leaver checklist to hand things over. App access can be recorded.
- **Integrations:** GitHub and Azure DevOps (read-only, imports declared dependencies); Azure (Resource Graph: what runs where); Microsoft Entra ID (which SaaS apps staff sign in to, and how many). A **"New this week"** page lists what these sources found that needs a person's OK.
- **AI agents:** a user can connect an AI assistant (device-code approval, 60-minute session, limited rights) to help fill in the register; there is also an MCP server.
- **Accounts:** individual sign-in with Admin and Member roles, multiple workspaces per person, a first-run setup, demo data (clearly labelled), and AWS Cognito sign-in as an option.
- **Public pages:** a free **stack check** (no sign-in: "Is your stack out of date?") and **read-only share links** to a workspace summary.
- **Quality:** automated journeys, accessibility checks (axe) and visual baselines; CI under 4 minutes.

**Not done yet**
- The **CIMA readiness module** (section 7.1): specified and sourced, not built.
- Real email delivery (still the test sink).
- Charts (score history is a table for now; a chart library needs approval).
- A usability review with 5 real IT users (milestone M4; people run it, not an agent).
- Payments.

---

## 3. Navigation (the shell)

- A **dark plum sidebar**: logo, then **Overview**, **Applications**, **Notices**, **Governance**, and **Settings** at the bottom, with a workspace card/switcher at its foot. The sidebar shows small counts (needs you today, applications, open notices). On phones it collapses.
- **New this week** (`/changes`) is reached from the app, not the main nav.
- A **Demo** banner on every page when the workspace holds demo data.
- Content sits on light surfaces. Only the sidebar is dark.

---

## 4. The design principles in brief

1. **The goal sets the hierarchy.** The screen's answer gets the biggest type, strongest contrast, top-left position.
2. **Colour means state, and only state.** Red / amber / green say how urgent; brand purple (#612CCC) says "you can press this". Nothing is coloured for decoration.
3. **Calm by default.** Healthy things stay visible but quiet. A screen with nothing urgent says so in words and shows no red.
4. **One primary action per view**, named for the next step ("Review notice", "Record decision"), never "Submit" or "Manage".
5. **Explain, then act.** Every urgent item says what happened, which app, why we think so (source and freshness), and what to do, before any button.
6. **Counts lead, scores support.** A hero shows a count of what needs action ("3 need you today"), never a composite score. A big "48/100" reads as "48 of 100 alerts".
7. **Words carry meaning, colour reinforces it.** Every badge has a word; every icon has a label.
8. **Progressive disclosure.** Summary, impact, urgency and action first; raw evidence on demand.

Full rules in section 6.

---

## 5. The screens, and what each is for

Each screen answers one question. "1st / 2nd / 3rd" is the intended order of attention today. Treat it as the brief for the redesign, and challenge it where you think it is wrong.

### 5.1 Overview (`/`), the home page
**Question:** *What needs you today?*
- **1st (the hero):** one raised panel. Left: a large count ("3 need you today") and one line of what kind ("2 security advisories · 1 renewal decision"), on a red-tinted surface when anything is critical or passed. Right: the queue, most severe first. Each row has a severity pill (or "Due in 6 days" / "Passed"), "Title · Application", a why line, source and time ("GHSA-… · OSV · found 20 min ago"), and one button for the next step. The first row's button is the page's one primary action. Footer: "See all 7 open notices", "2 snoozed".
- **2nd:** **Coming up** (renewals and notice deadlines in the next 30 days) beside a quiet **Portfolio** summary (Healthy / Need attention / Not monitored, plus a footnote on which sources were checked).
- **3rd, quiet:** a warning banner if sources are out of date; **Recently**, the latest few events.
- **Header:** "Overview" with "Checked 4 min ago · all 3 sources up to date".
- **States that matter:** nothing needs you ("Nothing needs you today", plus when the next thing is due, with no red and no primary button); a passed deadline with no decision (the loudest state); nothing checked yet ("Nothing open yet, but nothing has been checked"); some data out of date. First run shows a three-step checklist: add apps, connect sources, configure notices.

### 5.2 Applications (`/applications`)
**Question:** *What do we manage, and which ones need help?*
- **1st:** search and a dense, sortable list, sorted by needs attention and grouped by state. Each row: name, kind, owner, health, and the highest active issue as a badge.
- **2nd:** filters in one compact row (health: needs attention / critical / stale / healthy / not monitored; kind; owner…).
- **3rd:** Add application (a dialog: SaaS or internal, name, criticality, owner; everything else optional) and Import CSV, top right; archived apps behind a view switch; CSV export; a downloadable guide for AI agents.
- **Target:** add an app manually in under 2 minutes.

### 5.3 Application detail (`/applications/:id`, edit at `/applications/:id/edit`)
**Question:** *Is this application healthy, and why?*
- **1st:** its open notices as a count ("1 critical of 2 open notices") with a severity breakdown, and its **Needs attention** findings with next steps.
- **2nd:** identity (icon, name, kind, owner, backup owner, environments, contract dates); the **health score in its own smaller card** with the top reasons it is lowered ("See scoring details").
- **3rd:** tabs:
  - **Dependencies:** packages and versions, advisories, out-of-date packages; linked GitHub/Azure DevOps repository and sync.
  - **Hosting:** providers and services, end-of-support dates, status.
  - **Licence:** contract, renewal, notice deadline, auto-renew, cost; where a deadline decision is recorded.
  - **Relationships:** what this app depends on and what depends on it (entered by a person or imported from a named source).
  - **Access:** who has access, and access removed.
  - **Activity:** audit events and score history (a table with the reason for each change).

### 5.4 Notices (`/notices`)
**Question:** *What changed or is due, and what do I do about it?*
- **1st:** an inbox grouped by urgency (**Act now**, **Due soon**, **To look at**) with the selected notice open beside it (a drawer/panel). In the open notice: title and app first, then **"What to do"** and its actions (Review / Assign / Snooze with reason / Mark handled), *then* the evidence (source link, published and detected time, advisory ID or support end date, why it matched this app, confidence).
- **2nd:** view switch and filters; keyboard shortcuts as quiet text.
- **3rd:** snoozed and handled notices behind the view switch; add a notice manually.
- **Interaction:** handling a notice confirms in place with Undo, then the row leaves, so the queue visibly gets shorter. An unhandled item never disappears.

### 5.5 New this week (`/changes`)
**Question:** *What did our sources find, and what needs my OK?*
- **1st:** the count of proposals that "need your OK" and the proposals, each with why and its source (a new SaaS app staff are signing in to, from Entra ID; a new runtime found in Azure; a package mapped to a vendor…). Accept or Ignore; accepting a new SaaS app asks who owns it.
- **2nd:** facts recorded automatically (from build/deploy reports and re-reads), one row per deploy.
- **3rd:** notices resolved by a deploy.
- **Principle:** sources keep the register current **without overwriting it**. A person approves anything new.

### 5.6 Governance (`/governance`, plus `/governance/history`)
**Question:** *Are we on top of ownership and reviews?* For IT managers, directors and executives.
- **1st:** an **executive summary** in plain sentences, then items that need a decision, grouped by owner.
- **2nd:** open notices by severity, ownership gaps (no backup owner, owner has left), overdue actions and upcoming deadlines; score history.
- **3rd:** reports: a **board-ready PDF** for a chosen period and a **portfolio CSV**.
- **History** (`/governance/history`): what changed across the portfolio over a period and who did it, filterable, a page at a time.
- **Rule:** one page, few numbers, each drilling into the lists that already exist. Not another complicated dashboard. **This is where the CIMA module will live** (section 7.1).

### 5.7 Settings (`/settings?section=…`)
**Question:** *Where does data come from, and who can do what?*
- **1st:** **Monitoring sources** that are failing or stale, each with how to fix it.
- **2nd:** **Users** (Admin/Member), **Workspace** (name, members, invitations), **API keys**, **AI agents** (connected assistants; each user sees their own), **People**.
- **3rd:** **Notifications** (deadline reminder recipients, weekly digest), **Scoring** (score version, dry run), **Notice summaries** (an optional quoted summary of long notices), **Data** (export everything as ZIP, retention), **Sharing** (read-only share links), and the integrations: **GitHub / Azure DevOps tokens**, **Azure**, **Microsoft Entra ID**.
- Members see only Sources, People and AI agents; Admins see everything.
- **Today it is one long page of many sections.** It probably needs the most structural redesign.

### 5.8 Person page (`/settings/people/:id`)
**Question:** *What does this person own, and is anything at risk if they leave?*
- What they own, back up and have access to; the **leaver checklist** to hand each item to someone else and record access removed.

### 5.9 Pricing (`/pricing`, signed in)
**Question:** *What do I get on each plan, and how do I upgrade?* Free vs paid, current usage against free limits, "Contact us to upgrade".

### 5.10 Connect an AI agent (`/connect?code=…`)
**Question:** *Should I let this agent act as me?* The signed-in user checks the code their own agent shows and approves or denies. It says to approve only a code your own agent shows you, and what the agent can and can't do.

### 5.11 Sign-in and setup (outside the shell)
- **Sign in** (`/sign-in`): email and password, or AWS Cognito.
- **Setup** (`/setup`): first run; creates the first Admin.
- **New workspace** (`/workspaces/new`): from the workspace switcher.

### 5.12 Public pages (no sign-in)
- **Free stack check** (`/check`): "Is your stack out of date?" Paste or upload a dependency file and see what's out of date or has advisories. It is a lead magnet. Results get a link (`/check/r/:token`) and can be kept in a workspace after signing in (`/check/keep`).
- **Read-only share** (`/share/:token`): a public summary of a workspace for someone without an account (for example a director). Not indexed.

---

## 6. Design rules to respect

**Visual identity ("Obsidian")**
- Brand purple **#612CCC** for interaction only: the one primary button, links, selected tab, selected rows.
- Dark plum **#130F1C** for the sidebar only; data never sits on it.
- Headings in **Poppins**; everything else in **Inter** (tabular numbers for figures). One large display number per screen, for the count that answers its question.
- Sentence case everywhere. No uppercase labels, no walls of micro-labels.
- Light, low-noise surfaces, hairline borders, restrained elevation. **Only the hero is raised.**
- Inspiration: **Linear** (restraint, hierarchy, keyboard speed) and **incident.io** (component craft, density), but not its incident vocabulary. Don't copy either pixel for pixel.

**Status colours (loudest to quietest):** Critical (solid red badge), High (red text on muted red), Due soon / Medium (amber), New / Info (blue), Healthy / Handled (small green, never big green fills), Unknown (grey). Always with a word, never colour alone.

**Layout**
- Each page: title, then one line on data freshness ("Checked 4 min ago"), then the hero, then sections in order of usefulness.
- Dense data goes in **table rows or lists, not stacks of cards.** Rows at least 48px tall.
- Drawers for quick review, full pages for deep work. No nested modals, no hover-only actions.
- Search, filter and sort persist when you come back from a detail page; deep links work.

**Content**
- Write from the user's side: "3 need you today", "Renewal in 6 days: decide by 14 Dec". Not "3 open notices with severity ≥ high".
- Standard words: Application, Finding, Notice, Source, Owner, Health, Deadline, Last checked. Avoid incident-response words (incident, war room, on-call) outside the CIMA incident register.
- Risk messages follow: what happened, which app, why we think so, what to do, source.
- Buttons are verbs; toasts confirm in the past tense ("Marked reviewing"). Errors say what went wrong and how to fix it. No emoji, no apologies.

**Charts:** only where a comparison over time changes a decision. Never decorate the Overview with graphs.

**Accessibility and responsiveness:** WCAG 2.2 AA; full keyboard use; screen-reader-meaningful structure; respect reduced motion. Design at 360px (phone), 768px (tablet) and 1280px (laptop).

**Motion:** hover and focus about 120ms; drawers slide about 260ms; handled rows confirm with Undo, then leave.

---

## 7. What's planned

### 7.1 CIMA readiness module (the next major feature)

**What:** a compliance-readiness area for businesses regulated by **CIMA, the Cayman Islands Monetary Authority** (banks, insurers, investment funds, corporate services providers, virtual-asset service providers), and the IT providers who serve them. It follows CIMA's 2023 *Rule* and *Statement of Guidance* on Cybersecurity for Regulated Entities.

**The pitch:** continuous **inspection readiness**: one register, assigned responsibilities, current evidence and reports that can be reproduced when the regulator asks.

**What it is not:** it does not claim to be a certificate, an independent review, a SIEM, a guarantee of compliance, or CIMA-endorsed. The regulated entity stays accountable. The UI must **never label an entity "compliant"**.

**Where it lives:** **Governance › CIMA**, with its own sub-navigation:

| Area | What it holds |
| --- | --- |
| Overview | Urgent incidents, overdue actions, missing evidence, upcoming deadlines, latest approved report; a readiness % (verified applicable controls ÷ all applicable controls) |
| Controls | Each clause of the regulation as a control: applicable / not applicable (with approved reason) / pending; owner, cadence, required evidence, source clause, status |
| Assets | The app register, extended with business function, data classification, recovery objectives (RTO/RPO), last review; plus physical assets |
| Providers | Outsourcing and critical-provider register: materiality, data locations, subcontractors, due diligence, exit plan; a concentration view by provider and country |
| Contracts | Versioned agreements with a clause checklist (regulator access, incident notification, exit…), renewals and notice deadlines (reusing the existing ones) |
| Risks | Likelihood × impact (1–5), inherent and residual, treatment, tolerance |
| Calendar | One calendar for assessments, provider reviews, contract notices, tests, board reporting and remediation |
| Incidents | Discovery time, classification, materiality; a **72-hour regulator-notification clock** from discovery; draft notice for a human to approve and send (never sent automatically) |
| Evidence & Findings | An evidence vault (files or links, versioned, checksummed, virus-scanned, with expiry) and findings with retest and closure approval |
| Reports | Nine report types (PDF, CSV and a ZIP inspection bundle with a manifest), draft vs approved, immutable snapshots, redaction |
| Settings | Legal entities, roles, regulation packs |

**Concepts the UI must make room for:**
- **Legal entities** under a workspace. A person sees an entity's data only with a role on that entity: compliance owner, contributor, independent reviewer, read-only auditor. An IT provider (MSP) gets no access to a client by default.
- **Status precedence** for a control: not applicable (approved), then applicability pending, then failed/overdue, then missing or stale evidence, then pending review, then verified.
- **Gaps stay visible.** Unknown is never shown as passing; an uploaded file alone doesn't satisfy a control.
- **App health and regulatory readiness are separate.** Two different measures, never merged into one.
- **Critical overdue incidents override any positive summary.**
- **Preview pack:** CIMA's October 2026 consultation proposals appear as draft controls with a watermark, excluded from the readiness figure.
- **Regulation packs are jurisdiction-neutral**, so future packs (for example Japan or ISO) can reuse the same screens.

Delivery is planned as issues [92]–[107], in vertical slices: source catalog and applicability, then the registers, contracts, risk, assessment, incident, evidence and scheduling workflows, then reports, permissions and audit, then technical evidence, continuity testing and the preview pack.

### 7.2 Other things in the works or expected

- **Real email delivery** (Azure Communication Services intended), so reminders, the digest and CIMA alerts actually send; magic-link sign-in after that.
- **Charts** for score history and trends, once a chart library is approved.
- **AI notice summaries** with an LLM (today summaries are only quoted extracts; the provider and budget are still undecided).
- **More connectors** feeding "New this week" (the sync engine is built to take more sources: cloud, identity, code hosts).
- **Payments** on the pricing page (today upgrades are by email).
- **A usability review with 5 IT users** (milestone M4) before paid pilots.
- **MSP / multi-client use** comes in partly through CIMA (an IT provider assigned per legal entity); a full MSP console is not planned.

---

## 8. Out of scope (don't design for these)

Incident command centre, universal cloud auto-discovery, ticketing, procurement, endpoint monitoring, automated remediation, usage/seat analytics, MSP billing, and a full GRC platform. (CIMA is a deliberate, bounded exception: an evidence and workflow aid, not a GRC suite.)

---

## 9. What would help most

Suggestions on these would be most useful:

1. **Navigation with CIMA in it.** How the sidebar and Governance hold an 11-area compliance module without burying the daily "what needs me today" flow. Also how a user switches legal entity.
2. **Overview.** Is the hero (count + queue) doing its job in under a minute? How should CIMA urgencies (an incident clock, overdue controls) show up for users who have the module?
3. **Settings.** It's one long page of 14 sections. Propose a structure.
4. **Application detail.** Six tabs plus findings, score and metadata. What leads, and what moves to tabs?
5. **Notices and New this week.** These are two inboxes (things that changed vs things a source proposes). Should they be one, or stay apart?
6. **Empty, first-run and "nothing to do" states** on every screen.
7. **Mobile (360px)** for Overview, Notices and a notice's detail.

For each suggestion, give: the screen's question, what comes 1st / 2nd / 3rd, the one primary action, the key states, and what you removed or moved, and why.
