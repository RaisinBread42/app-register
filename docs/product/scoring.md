# Health scoring

**Issue:** [32] · **Spec:** §8 (checks 20–23) · **Status:** v1 is live; v2 is a **proposal**. A stakeholder must approve v2 and its weights before it is turned on in UAT or PROD.

A score is a 0–100 operational-health indicator, not a guarantee of safety. Every score is shown with:
- the deductions behind it (the top three, then "See scoring details");
- its coverage;
- whether its data is current ("Stale since …").

## Choosing the version

| | v1 (default) | v2 (proposal) |
| --- | --- | --- |
| Where | Every workspace starts here | Settings › Health scoring, after approval |
| Points per finding | Fixed by kind | v1 points weighed for the application |
| Provider-wide notice | 3 points | 0 points (low confidence) |
| Coverage below 50% | Score shown | "Insufficient data" when it would read healthy; known findings still show |

- The setting is `workspaces.scoring_version`, readable and writable through `GET` / `PATCH /api/settings/scoring`.
- Switching to v2 needs a note saying who approved it. Each switch is an audit event (`workspace.scoring_changed`, with from, to and the note). Choosing the version already in use changes nothing.
- Switching changes nothing stored: every score is worked out again from the same facts.
- The same page shows a **dry run** that scores every active application both ways. Review it before you switch.
- The version is `SCORING_VERSION` in `src/lib/constants.ts`, and every health object says which version produced it (`health.scoringVersion`).

## v1: fixed points

Start at 100 and take off, per finding (floor 0):

| Finding | Points |
| --- | --- |
| Advisory: critical / high / medium or unrated / low | 10 / 5 / 2 / 0 |
| Runtime dependency a major / minor version behind | 3 / 1 |
| Dependency version is a range | 1 |
| Hosting past end of support / within 90 days | 25 / 12 |
| Outage on the row's service or region / any other notice | 8 / 3 |
| Licensing or pricing notice entered by a person: critical / high / medium / low ([36]) | 25 / 12 / 6 / 2 |
| Cancellation deadline with no decision: passed / within 30 days / within 90 days ([36]) | 12 / 6 / 2 |

Below 80 is critical, below 95 is attention, otherwise ok.

## Licence and pricing: manual coverage ([36])

No free public source reports licensing or pricing changes, so App Register does not monitor them, and it says so wherever these dimensions show.
- **Licence** counts the licensing notices people enter, plus the app's cancellation deadline when it is within 90 days or has passed with no decision (the same severity as its Deadline notice).
- **Pricing** counts only the pricing notices people enter.
- **Nothing entered:** the dimension is **Not monitored** (`null`). It never reads healthy and adds nothing to the score.
- **On their own:** these findings lower a score and show known risk, but never call an app healthy. An app with no dependency or hosting reading whose only finding is minor (say, a deadline 60 days off) has no score; one with a high pricing notice shows 88, needs attention.
- **When it stops counting:** an entered notice counts for an app until it is marked handled for that app, since no source will ever say it is over. Reopening or undoing makes it count again. A deadline stops counting once a decision is recorded or it moves out of the 90-day window.
- **Points** use the hosting scale (`ENTERED_NOTICE_POINTS`): a critical notice makes the app critical, and a high or medium one makes it need attention.
- **History:** entering, linking or handling one of these notices records the app's score change ([33]) with the cause.
- **Never healthy:** a dimension with something entered reads at least **Needs attention**, never OK, because nobody watches it between entries.
- **v2:** these findings are weighed like any other. They are high confidence (a person linked them). Only the cancellation deadline gets the time factor; an entered notice's effective date does not, since a person already chose its severity. They are not in the coverage count, which covers only what a source can check.

## v2: weighted for the application

Each finding keeps its v1 points as the **severity** base. It is then multiplied by these factors, kept separate:

| Factor | Values | Unknown |
| --- | --- | --- |
| Business criticality | low 0.75 · medium 1 · high 1.25 · critical 1.5 | Not set → 1 |
| Production exposure | Production recorded → 1 · only staging or development → 0.5 | No environments, or "other" → 1 |
| Time to deadline (end of support still ahead) | Within 30 days → 1.5 · 31–60 → 1 · 61–90 → 0.5 · already past → 1 | — |
| Confidence | High 1 · medium 0.75 (a date matched to several releases) · low 0 (a notice that only names the provider) | — |
| Exploitability | **Not weighed yet**: no connected source says whether a flaw is exploited. The base keeps the source's severity. | — |

- **Points:** `round(base × criticality × exposure × deadline × confidence)` for each finding, but **at least 1** when the weight is above 0, so rounding never turns known risk into "healthy". The score is 100 minus the sum, with a floor of 0, and the same status thresholds as v1.
- **Findings worth 0** (a provider-wide notice) stay in the deductions list with 0 points, so "See scoring details" still explains them.
- **Explanations:** each deduction's detail names the factors that changed it, so every point can be explained, e.g. "Base 10 × critical criticality 1.5 × not in production 0.5 = 8".
- **Coverage:** monitorable items with a reading (current or stale) out of those a source can check. Coverage is shown beside the score: in the list, on the app's page and in the dry run.
  - **Counted:** npm dependencies, and hosting rows that have an end-of-support date or a watched status feed.
  - **Not counted:** a package the registry says it does not know (a private one), since no source can check it.
  - **Counted but never covered:** a version that is a range, since its advisories cannot be checked.
  - **Below 50%** (`SCORING_MIN_COVERAGE_PERCENT`), an app that would read healthy shows **Insufficient data** instead of a number.
  - **Known findings still show:** an app whose known findings already make it critical or needing attention keeps that score and status, with its coverage beside it. Unknown never counts as healthy, and known risk is never hidden.

### Worked examples

1. **A critical advisory on a critical production app:** 10 × 1.5 × 1 = **15** (v1: 10).
2. **The same advisory on a low-criticality staging app:** 10 × 0.75 × 0.5 = 3.75, rounded to **4** (v1: 10).
3. **End of support in 22 days on a high-criticality app:** 12 × 1.25 × 1.5 = 22.5, rounded to **23** (v1: 12). At 50 days: 12 × 1.25 × 1 = **15**. At 80 days: 12 × 1.25 × 0.5 = 7.5, rounded to **8**.
4. **End of support passed, version matched several releases:** 25 × 1 × 0.75 = 18.75, rounded to **19** (v1: 25).
5. **A provider-wide incident** (not tied to the app's service or region): **0** (v1: 3). It still shows on the Hosting tab and as a notice. It just does not lower the score (§8: generic news must not silently lower health).
6. **One of three dependencies checked, nothing found** (33% coverage): **Insufficient data** under v2; v1 still shows its score.
7. **One of three dependencies checked, with a critical advisory:** 10 points. It stays visible as **90, needs attention**, with "1 of 3 checked" beside it.
8. **Twelve range versions on a low-criticality staging app:** 1 × 0.75 × 0.5 = 0.375, raised to the minimum of **1** each, so **88, needs attention** with 0 of 12 covered (v2 never calls it healthy).

## Rules every version keeps (spec §8)

- **Check 20:** the same inputs and version always give the same score (a pure function, tested run after run).
- **Check 21:** only the app's own dependencies and hosting rows count.
- **Check 22:** a provider association the feed does not confirm is low confidence and never lowers a v2 score.
- **Check 23:** a source outage keeps the last reading as **stale**, never green. A critical or attention reading keeps its colour and also says "stale since …".

Tests are in `src/lib/services/scoring-v2.test.ts` (checks 20–23 by name, plus each factor) and `src/app/api/scoring.test.ts` (setting and dry run).

## Not yet

- **Exploitability:** needs a known-exploited source, such as CISA KEV. No stored field says whether a flaw is exploited or fixed, so AC2's exploitability factor waits on that source. This is part of the stakeholder decision.
- **Enforcement:** the approval is recorded, not enforced. Anyone who can change Settings can switch, and the audit history says who did, when and who approved.
