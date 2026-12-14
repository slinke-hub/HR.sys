# CRM V2 web pipeline

Local release candidate, 14 December 2026. Based on the reviewed source of PR #58 at `4bb9509c`. No remote is configured in the independent local repository. The deployed application and Android checkout have not been changed.

## Release checks on 14 December 2026

The [main comparison](https://github.com/slinke-hub/HR.sys/compare/4bb9509ceec7cece2a02a834280bb43a162084e4..e9811013322b0691b6bdda4fe60f5fef62f373c0) showed the same source at merge commit `e9811013` as at the reviewed base `4bb9509c`. The base Git tree is `a52ade25017667062971ff5028af041835c18d54`. The local preview and production-mode builds produced CRM revision `6035f08a6cde`. The web builds now use temporary output directories. Both preserved the content and timestamps of all 74 existing Capacitor output files and the standalone production output. A separate mobile build used another temporary directory.

| Signed-in check on Security Staging | Result |
| --- | --- |
| Individual CRM access, without Schedule | Five stages visible. The reminder action was hidden. |
| Sales insights for the last 30 days | One Discussion deal, zero closed deals, no win rate. Stage and owner links opened the matching record. |
| Cancel and then save a personal meeting | Cancel left zero records. Saving created one meeting for 15 December at 09:00 Riyadh time. CRM and Schedule agreed after reload. |
| Complete in Arabic | The reminder was completed. The deal retained its stored stage and closing date and returned to the undated queue. |
| Remove temporary access | CRM and Schedule disappeared on reload. Sign-out and cleanup left zero active sessions and zero pending reminders for the tester. |

The signed-in test used the local web build connected to staging. One completed synthetic meeting remains alongside the earlier staging deal. The temporary profile and department are inactive, the individual grants were removed and the login was blocked for one year. The earlier fixture details appear below.

CRM now uses a user-scoped Schedule read that distinguishes a failed query from an empty result. A failed duplicate check blocks insertion. The web tests cover a failed check and the case where the server saves a reminder but the response is lost.

All 35 CRM CommonJS scripts excluding browser, rendered and runtime suites passed. The release base passed 24 of these. Eight checks were updated in this phase to cover the actual stage adapter, order form timing, assignment and attachment controls, current screening rules, retired approval controls and versioned assets. The separate V2 browser, host form, sales and build tests passed, as did the Vercel configuration, runtime isolation and security checks.

## Integration and rollback

1. Start the web release branch from clean main. Recheck its tree against the reviewed base. A local comparison found overlapping edits in the other checkout in `js/app.js`, `src/crm-dashboard.jsx` and three CRM tests. Keep its working files and native project separate. If main advances, review the new changes and rerun the checks before merging.
2. Confirm the release diff excludes native sources, mobile build scripts, database migrations and dependency changes. The web release uses existing CRM and Schedule functions. No new production migration is part of this candidate.
3. On the hosted staging preview, verify the staging endpoint, five stages, language switch, permissions, one reminder across reload and the document handoff. Check a returning browser after its service worker updates. Keep real customer records out of acceptance tests.
4. After release approval, record the current production deployment, merge the reviewed web change and verify production configuration and read-only navigation. If the release fails, restore the previous web deployment, reload with the previous service worker and verify CRM and Schedule access. Restoring web assets leaves saved business records in place.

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

The Next action filter separates deals awaiting documents, deals ready for a closing decision and records that need review. The document handoff moves the stored record to NEGOTIATION while keeping the card in Discussion. The seller then chooses Won or Lost. The upload form requires a quote and at least one JPEG proposal image with a description. Additional PDF and spreadsheet files are allowed. A separate Design task request has different requirements.

The web forms prevent repeat submissions and wait for the server before moving the card. A failed loss keeps the reason for retry. Once an order succeeds, a later attachment or notification error shows a warning and leaves the deal Won. The staging web build skips the deal-won webhook.

## Deal creator and card interaction

The board, list and follow-ups show the employee who created the deal separately from its assignees and the client creator. Deal details and the Lost summary use the same attribution. Search matches English and Arabic creator names. The recorded creator may be inactive. A missing creator displays as unknown. Older records may reflect the assignee copied into the creator field by the historical September 2026 migration.

Select the card body to open the existing details or Lost summary. Keyboard users can still focus the title and press Enter or Space. Moving the card, selecting text, editing, deleting, submitting documents, opening tasks and managing reminders keep their own behavior.

For consistent attribution across CRM viewers, the deal list must supply `created_by_employee` with the creator's English and Arabic names. The web app can also match the recorded creator ID against the existing employee list, which can exclude inactive employees or be limited by profile visibility.

## Excel downloads

In the pipeline, select **Download Excel**. Choose Today, Last 7 days, Last 30 days, This month, Last month or All dates. Edit From and To for a custom interval. Use the same date in both fields for a single day. Dates follow deal creation in Riyadh, including both endpoints. This month is the default and ends today. The rolling periods include today.

The count reflects the rows that will appear in the workbook. When pipeline filters are active they apply by default. Clear **Apply current pipeline filters** to include other authorized deals within the interval. Empty, incomplete, reversed and future ranges cannot be downloaded. The existing financial visibility rules and five stage names also apply in the workbook.

## Sales insights and follow-ups

Sales insights uses the same authorized deals as the board. Search and owner filters carry across views. The period filter selects deals by creation date in Riyadh, using the current month, the last 30 or 90 days including today, or all dates. The charts show the current state of that group. Selecting a stage or an owner opens the matching list. The primary owner receives credit once for each shared deal, with the first assignee used when the primary owner is absent. The owner filter includes secondary assignments. Unknown stages are counted separately. Financial amounts appear only when the host grants financial visibility. The Won total is deal value and does not establish cash collected.

Follow-ups sorts open, actionable deals by the earliest closing date, active assigned task due date or pending personal reminder. Each deal appears once. The next seven days start tomorrow. Closed deals and historical records awaiting review stay out of this queue. The board's Overdue button continues to refer specifically to the expected closing date. Links to assigned tasks require Tasks access.

Personal reminders require a matching signed-in user with both CRM and Schedule access. They use the existing Schedule API. The stored action and deal reference omit the client name and amount. A reminder never changes a deal, assigns work or sends an email from CRM. Existing Schedule notification preferences apply. The web app checks for an existing pending reminder before inserting and reads the record back before confirming the change. If confirmation fails, Check Schedule performs a read only. Simultaneous saves from separate devices are not subject to a new database uniqueness constraint. A reminder on a closed deal can still be managed in Schedule.

## Android boundary

The Vercel web output and isolated staging preview receive the V2 React entry point and CSS through `scripts/build-crm-web.mjs`. The original app shell is shared. Its optional pipeline adapter is active when the V2 bundle loads before the shell. The Capacitor build continues to load the original dashboard and original six-stage layout. The mobile CRM JavaScript bundle, index, service worker and CRM stylesheet matched the originals. The shared shell includes session checks during background refresh and form submission. Native source, mobile build scripts, migration files, shared data formats and dependencies are unchanged. Development took place in an independent checkout.

Before integrating, compare the latest main and Android changes to the CRM sections of `js/app.js` and `src/crm-dashboard.jsx`. Reconcile any concurrent edits and rerun the checks below. This branch is based on the release source commit. The mobile verification covers the web assets packaged for Capacitor. A native Android build was outside this phase.

## Reproduce locally

Use Node 24 with the project's locked dependencies and an installed Puppeteer browser.

- `node tests/crm-v2-export.test.mjs` loads production styles and the bundled Excel library with synthetic data, checks both themes and languages, and reads serialized workbooks back to verify date boundaries, filters and redaction.

- `node scripts/preview-crm-v2.mjs` creates `outputs/crm-v2/CRM-V2.html`. The page uses synthetic records, blocks network connections and simulates edits and closing actions in memory. Reload to reset. No real uploads, orders or CRM writes occur.
- `node tests/crm-v2-web.test.mjs` checks the five-stage projection, modal rendering, route guards, order and loss forms, read-only access, bilingual filtering, moves and failed saves, export redaction, and mobile fallback. Browser screenshots are written alongside the demo.
- `node tests/crm-v2-targets.test.mjs` builds preview, production-mode web and mobile outputs locally and checks cache versions and target separation. It uses a synthetic, unusable preview key. It does not deploy anything.

- `node tests/crm-v2-host.test.mjs` runs the actual HTML forms and event handlers with offline persistence doubles. It covers loss recovery, upload cancellation and duplicate prevention, missing JPEG validation, order creation, financial field omission and follow-up failures.
- `node tests/crm-v2-sales.test.mjs` checks Riyadh date boundaries, selected periods, team credit, redacted totals, active task selection and user-specific reminders. The web browser suite also exercises chart navigation, filtered views, missing page grants and recovery from an unconfirmed reminder insert.
- `node scripts/serve-crm-staging.mjs` uses the staging public client key from `HR_SYS_STAGING_ANON_KEY`, builds in a temporary directory and serves the preview on loopback port 4398 for up to 30 minutes. Stop with Ctrl+C. The preview checks for the staging project and excludes the production project from its connection policy.

For the broader regression check, run each `tests/crm*.test.cjs` file whose name excludes `browser`, `rendered` and `runtime` with Node. Run `node tests/vercel-config.test.cjs` and `node tests/runtime-config-isolation.test.cjs` separately.

## HR.sys Security Staging validation, 14 December 2026

For the sales insights and follow-ups phase, `tests/crm-v2-reminders-staging.sql` verified reminder creation, owner readback, isolation from a second authenticated user and completion. The transaction rolled back. A separate query found zero test users, profiles and CRM reminders. Browser interaction tests used synthetic data and simulated Schedule persistence. No schema, grant or Android changes were made in this phase.

The empty staging CRM received 19 existing release migrations, from the previous-stage change through the client source update, after a rollback rehearsal. Readback confirmed 19 checksums, grants on 10 functions, row-level security on four new public tables and two task triggers limited to the quote and proposal workflow. Legacy XLS passed the CRM metadata check and was rejected for task attachments. The historical production conversion was excluded. The repository has two migrations dated `20261213100000`. Only the CRM source update was applied in this batch. Check the migration history before any future bulk synchronization.

Run all of `tests/crm-v2-staging.sql` together in the Security Staging SQL editor. The guard accepts an empty CRM or the dedicated inactive upload fixture. The script uses temporary identities with the authenticated database role and rolls back. It verified sales transitions, missing document rejection, restricted access, owner-managed watchers, admin visibility, a required loss reason and project creation. Results were three identities, one Won, one Lost, four attachment records and two contact tasks. No automatic Design task was created. A separate read confirmed the temporary users and orders were gone.

The browser check used a dedicated employee with an individual CRM page grant. It uploaded two synthetic JPEG files with project sharing off, verified both private objects, reloaded the Discussion card, canceled both closing dialogs and verified the English and Arabic stages. After sign-out, the page grant was removed and the profile and test department deactivated. The account had zero sessions and no CRM access. One synthetic client, one deal, one linked contact task and two private sample files remain on staging for inspection. The restricted and administrator checks ran at the database layer. No production data or deployment changed.
