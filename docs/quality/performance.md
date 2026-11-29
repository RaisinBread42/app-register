# Performance budgets ([47])

Spec §11 Performance: "Measure real page interactions; set budgets before launch; avoid loading all detail data on Overview."

## Budgets

| Measure | Budget | Why |
| --- | --- | --- |
| Server response (request to first byte) | ≤ 1,000 ms | A page starts at once. Overview and Applications stream a loading state first ([38]) |
| Largest Contentful Paint | ≤ 2,500 ms | Google's "good" threshold for LCP |
| Opening a notice (click in the inbox → its drawer shows) | ≤ 1,000 ms | The daily triage interaction (Journey A, C) |

The page budgets apply to the Overview, Applications and Notices, the screens of the daily check-in (Journey A). `e2e/zzzzzz-performance.e2e.ts` enforces every budget on every pull request.
- It runs on the seeded demo data against the production build (`next start`).
- Each page loads twice and the second load is measured, so a cold database connection doesn't count.
- The largest paint is read once the network is idle and the page has settled. It is the last entry the browser reports, so a smaller early paint such as the side navigation's never stands in for the page.
- CI writes the numbers to `e2e-artifacts/performance.json`.

## Results

Two runs on 29 November 2026, on the [47] branch, in the cloud development container. That is a shared virtual machine, so expect a little slower in CI, and the paint varies by a few hundred milliseconds between runs. The production build and Postgres 16 ran locally, with the seeded demo data.

| Page | Server response | Largest Contentful Paint |
| --- | --- | --- |
| Overview | 80 ms / 122 ms | 464 ms / 264 ms |
| Applications | 69 ms / 101 ms | 144 ms / 468 ms |
| Notices | 87 ms / 137 ms | 460 ms / 224 ms |

Opening a notice from the inbox took 123 ms and 272 ms.

Everything is well inside its budget. The seeded data is small (about a dozen applications), so these numbers say little about a portfolio of hundreds. Before a paid pilot, measure again with that many applications in UAT ([48] checklist). The page that grows fastest with portfolio size is the Overview, which works out every application's health.

## What keeps pages light

- The Applications list never sends notice text, match reasons or assignees to the browser (`zzz-catalog.adversarial.e2e.ts` ADV23-E10).
- An application's page loads at most 50 score changes ([45]) and 50 activity events.
- Pages stream a loading state first, so the browser draws something before the data arrives.
