# Staging package — Request approval history

This package is prepared locally on `feature/request-approval-history-enhancement`. It is not deployed.

## Included changes

- `js/app.js` — scoped approval history columns, archived history, final approver projection, modal, filters, Saudi timezone display.
- `js/data.js` — English and Arabic strings.
- `css/components.css` — responsive history tables and modal styling.
- `supabase/migrations/20261129110000_request_approval_actor_history.sql` — future authenticated decision actor capture; existing history is not backfilled.
- `package.json` and `tests/request-approval-history.test.cjs` — local regression check.

## Local validation

- `npm run test:request-approval-history`: passed with synthetic fixtures.
- `npm run test:security`: passed.
- `node --check js/app.js` and `node --check js/data.js`: passed.
- `npm run mobile:web:production`: passed locally; generated `www-production` only.
- `npm run mobile:web:preview`: blocked because the isolated workspace has no valid Staging public anon key configured. No key was added or changed.
- `npm run security:check`: the temporary dependency exception had expired and was retired; the gate now blocks on any high/critical finding. The current npm audit report showed zero vulnerabilities.

## Security check follow-up

The PR check had failed because its temporary `picomatch` risk exception expired on 2026-11-24. The exception was removed rather than extended. No dependency versions, hosted databases, Staging, or Production systems were changed.

## Apply sequence after a separate release approval

1. Configure the approved Staging build environment using its existing public client configuration.
2. Apply the included migration to the approved Staging database after database review.
3. Build and publish the app to Staging through the approved release process.
4. Validate actual and assigned approver distinctions, multi-stage history, existing request actions, role scope, Arabic/English, and mobile layout.

Production, hosted Staging, employee records, secrets, permissions, and notifications were not changed by preparing this package.
