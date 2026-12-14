# Recruitment and onboarding

Open Recruitment (`ats_beta`) to manage vacancies, applications, interviews, approvals and onboarding in English or Arabic.

## Access

Only active profiles qualify. Administrators have company access. HR managers with the page grant have company access. Managers with the grant see only vacancies they created and the associated candidates. Other roles have no recruitment access, even with a page grant. The database checks user, role and department grants.

Contact details and interview notes load when an authorized user opens an application. The dashboard and analytics use the selected vacancy or all visible vacancies. The hire rate divides hires by applications. The Excel file lists vacancy titles, statuses and aggregate counts, excluding applicant details and notes.

## Hiring workflow

1. Save a draft or open a vacancy. Applications close after the closing date in Riyadh. Keep the vacancy open to process existing applications. Duplicate email addresses within a vacancy are rejected regardless of case.
2. Screen the application and set an interview location and time. Each interview reserves 30 minutes for the scheduler in SYS.HR. Times use Riyadh time. Arrange any calendar invitations or candidate communication separately.
3. From the interview start time, record a rating from 1 to 5 and assessment notes. Request approval. An authorized company reviewer other than the evaluator and requester can approve or return the application with a reason. Reassess returned applications before resubmitting.
4. Record an offer after approval. Once accepted, confirm the hire with a start date. Record a reason for a rejection.
5. Track the account, contract, documents, equipment and access, and orientation manually. Authorized user administrators can open Add User with the hire’s name and contact details prefilled. Completing a checklist item does not create credentials or grant access.

If another reviewer has changed a record, refresh and review the latest version before retrying.

## Rollout

- Back up the database and test `supabase/migrations/20261214210000_recruitment_onboarding.sql` in staging before publishing the web bundle. It depends on the existing auth, profile, department and permission tables. It extends or creates `jobs` and `candidates` and records successful actions in `recruitment_events`.
- Check any integrations that write directly to these tables. The migration removes direct client writes and anonymous access. Authenticated clients use `recruitment_scope` and `recruitment_action` with row-level read policies.
- Review unassigned legacy vacancies with HR. Only company users see them. Verify historical offers separately because the migration does not infer approval from an offer. Ensure an independent reviewer is available before opening recruitment.
- Verify visibility with separate manager, HR and employee sessions. Exercise the full workflow with test records before production rollout.

## Local verification

Run `node tests/recruitment-data.test.cjs` and `node tests/recruitment-interaction.test.cjs`. Set `RECRUITMENT_SCREENSHOTS=1` for desktop and mobile previews. Run `tests/recruitment-database.sql` with psql only in a fresh, disposable PostgreSQL cluster on 127.0.0.1 as the fixture superuser `recruitment_fixture`. It creates synthetic roles, tables and policies, and loads the migration. Never run the fixture against a shared database.
