# Document center

Open Documents to review uploads and non-archived employment contract dates. Calendar days use Riyadh time. An item expiring today counts as expired. Upcoming dates cover days 1 through 30. Unknown dates and open-ended contracts appear under No end date. Uploaded contracts and employment records remain separate sources, so counts describe records, not distinct employees.

## Access and decisions

Employees see their own uploads. Managers and supervisors also see active direct reports. Administrators see company records. Users need Documents access. Contract visibility also depends on the existing contract policies. Role preview cannot open records. List queries omit binary content. Opening an attachment requests a specific file and owner, checks the stored type and signature, and opens a temporary URL. Signature checks do not provide malware scanning.

Existing uploads start as pending when the migration runs. A reviewer can approve an unexpired upload or return it with a required explanation. An employee cannot approve their own document. The latest editor cannot approve their own change. Editing tracked fields creates a new pending version. Another authorized reviewer must review that version. Expiry notices do not change review status. Previous decisions remain associated with the document until its deletion, which also removes its reviews. Contract records retain the separate contract workflow.

## Reminders and reporting

Users with Schedule access can set a personal reminder at 09:00 Riyadh time. The default is 30 days before expiry or tomorrow if that date has passed. A user can have one pending reminder per record and expiry date. If the expiry changes or the record is deleted, existing Schedule items remain independent. Manage them in Schedule.

The existing document expiry notifier handles email for uploaded documents. A confirmed email indicator requires a matching notification status and a recorded delivery timestamp. The app does not assume delivery from a successful invocation alone. Email delivery and cron configuration must be checked in the target environment.

Excel exports include all matching accessible records across pages, with expiry and review states. They exclude phone numbers, email addresses, attachment content and review notes. Exports are disabled when the register could not load a required source. Treat downloaded files as personnel records.

## Release checks

1. Test the [database migration](../supabase/migrations/20261214170000_document_review.sql) in staging before publishing the web bundle. Check the tracker, notification fields, protected system fields trigger, role and user grants, manager assignments and reminders schema. Existing policies must permit legitimate uploads and edits. The new restrictive policies limit older grants.
2. Check access with separate employee, manager, supervisor and administrator accounts. Verify direct reports, returned records, edited versions and duplicate reminders. Check contract row permissions separately. On older installations records may remain visible while review and reminder controls are unavailable.
3. Run `node tests/documents-data.test.cjs` and `node tests/documents-interaction.test.cjs`. Run `psql -X -f tests/documents-database.sql` only against an empty disposable loopback PostgreSQL instance owned by `documents_fixture`. This fixture creates test roles and tables. Do not run it on a shared database.
