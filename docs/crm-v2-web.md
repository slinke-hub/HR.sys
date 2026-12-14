# CRM V2 web pipeline

Local development build, 14 December 2026. Based on the reviewed source of PR #58 at `4bb9509c`. No remote is configured in the independent local repository. The deployed application and Android checkout have not been changed.

## What the web app shows

| Web stage | Stored states shown here | Available actions for eligible users |
| --- | --- | --- |
| Lead | LEAD | Move to Qualification |
| Qualification | QUALIFICATION, CONTACTED, CONTACT | Return to Lead or move to Discussion |
| Discussion | DISCUSSION | Return to Qualification or submit the quote and proposal |
| Discussion | NEGOTIATION | Open the Won order form or the Lost reason form |
| Discussion | PITCH, PROPOSAL, PRESENTATION | Review historical records without a stage change |
| Won | WON | Review the closed deal |
| Lost | LOST | View the loss summary |

These are five visible stages. The projection is shared by the board, list, deal lifecycle, and exported status. Unknown values appear in a review section. Opening, searching, or exporting a deal does not rewrite its stage, attachments, or history. Counts come from the authorized payload. The win rate divides won deals by all won and lost deals. The overdue filter compares open deals with today's Riyadh calendar date.

The existing document submission flow can still move a record to NEGOTIATION internally. The card remains in Discussion. No automatic close occurs. Existing order, task, upload, and loss validation stays in the host and server. The current workflow still distinguishes a design task request from submitting closing documents.

## Android boundary

Only the Vercel web output receives the V2 React entry point and CSS through `scripts/build-crm-web.mjs`. The original app shell is shared. Its optional pipeline adapter is active when the V2 bundle is loaded before the shell. The Capacitor build continues to load the original dashboard and original six-stage layout. The mobile CRM JavaScript bundle, index, service worker and CRM stylesheet were compared to the originals. There are no changes to native source, mobile build scripts, database migrations, RPCs, shared DTOs or dependencies. The separate Android checkout was not used.

Before integrating, compare the latest main and Android changes to the CRM sections of `js/app.js` and `src/crm-dashboard.jsx`. Reconcile any concurrent edits and rerun the checks below. This branch is based on the release source commit. Do not replace another checkout with this directory. A native Android build and tests against a connected staging account have not been run here.

## Reproduce locally

Use Node 24 with the project's locked dependencies and an installed Puppeteer browser.

- `node scripts/preview-crm-v2.mjs` creates `outputs/crm-v2/CRM-V2.html`. The page uses synthetic records, blocks network connections and simulates edits and closing actions in memory. Reload to reset. No real uploads, orders or CRM writes occur.
- `node tests/crm-v2-web.test.mjs` checks the five-stage projection, modal rendering, route guards, order and loss forms, read-only access, bilingual filtering, moves and failed saves, export redaction, and mobile fallback. Browser screenshots are written alongside the demo.
- `node tests/crm-v2-targets.test.mjs` builds preview, production-mode web and mobile outputs locally and checks cache versions and target separation. It uses a synthetic, unusable preview key. It does not deploy anything.

All three ran locally. The 15 selected regression scripts also passed. Five legacy tests were updated for the current upload helper, document handoff, lifecycle mapping and minimum asset versions. The release still needs authenticated staging checks for a sales user, a restricted user and an administrator, including real test-file submission, cancellation, order creation and a loss reason. Use synthetic staging records. No production migration is required for this web projection.
