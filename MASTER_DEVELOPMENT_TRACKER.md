# HR.sys Master Development Tracker

## Feature: Request Approval History Enhancement

- Branch: `feature/request-approval-history-enhancement`
- Base: `origin/main` at `09307357077e115294e1e4c10bb4c9ef058dbc92`
- Status: local implementation and focused validation complete; isolated from the existing security candidate worktree.
- Request and archived history tables: final approver identity and decision time are derived from completed workflow steps; missing historic actors are displayed as “Not recorded”.
- Approval dashboard: added Approved By and Approved Date fields and a stage history action for pending requests.
- Approval history: details modal distinguishes assigned approvers from recorded decision actors and includes stage, title, date, decision, and comments.
- Search: employee name, MQ employee ID, approver name/ID, request type, status, approval date range, and approval date sorting.
- Time display: `Asia/Riyadh`; date-only leave ranges retain calendar dates.
- Future audit data: migration `supabase/migrations/20261129110000_request_approval_actor_history.sql` adds `decided_by` and records `auth.uid()` in the existing decision RPC. It does not backfill historical rows.
- Tests: the synthetic approval-history test, syntax checks, diff check, and `npm run test:security` pass. The existing auth and backend-readiness suites fail on baseline fixture/API expectations outside this feature. The expired temporary npm audit exception was retired; the security gate now fails on any unapproved high/critical finding, with no exception expiry to maintain.
- PR security check follow-up: the previously failing check was caused by the temporary `picomatch` exception expiring on 2026-11-24. The current npm audit reported zero vulnerabilities; dependency and hosted-system state were not changed.
- Production web build: completed locally only.
- Staging preview build: blocked because no valid Staging public anon key is configured in this isolated workspace; no key was added or changed.
- Staging package: prepared at `docs/releases/20261129-request-approval-history-staging.md`; migration and source changes are local only.
- Production: unchanged.

## Deployment boundary

The feature request explicitly requires no Production changes, no hosted database migrations, no Security Staging mutations without separate approval, and no automatic deployment. The local migration and web changes must be reviewed and approved before any hosted application.
