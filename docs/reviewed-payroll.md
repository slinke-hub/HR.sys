# Payroll review and release

## Operating the register

Select a month in Payroll. Export report downloads the filtered released rows in SAR. A dash means the corresponding breakdown was unavailable. Older releases retain their stored net values. The register flags incomplete breakdowns and duplicate employee months.

1. Download the current template for the chosen month. It lists active employees without releases. Check base salaries against the applicable contracts.
2. Keep the headers, employee IDs, names, month and recorded hours unchanged. Remove employees outside this batch. Split large rosters into separate workbooks of up to 1,000 employees each.
3. Fill every monetary cell, including explicit zeros. Use numeric values with up to two decimal places. Enter approved commission, overtime pay, allowances and total deductions manually. Sales, loans, absence records and estimates do not automatically alter pay.
4. Review one XLSX worksheet at a time, up to 2 MB. Inspect each draft and verify the full batch count and net total. Searching narrows the display. Release always covers the entire batch.
5. Confirm only after checking all employees. Release makes payslips visible immediately. If confirmation fails, check the refreshed register before trying again. The app has no edit or reversal action for released slips.

Recorded overtime sums closed shifts on their original attendance dates. An incomplete or automatically closed shift makes that employee’s hours unavailable for the month. Positive overtime pay requires recorded hours above zero and an enabled setting. The service validates hours again when releasing. No rate is assumed.

## Deployment

Apply the [reviewed payroll migration](../supabase/migrations/20261214150000_reviewed_payroll.sql) to a staging copy before deploying the corresponding web bundle. It depends on the existing released payslip, attendance, payroll settings, profile, role and user permission tables. It revokes direct writes to released payslips. Older clients cannot release through direct inserts after migration. Without the migration, existing reads depend on the old policies and the template and release actions are unavailable.

Check the following against the target database before production rollout.

- Verify that role, job title, department, account status and permission assignments are controlled by trusted administrators. The service relies on those fields. Test with separate employee, finance and administrator sessions.
- Active administrators can manage payroll. Finance Manager and Accountant Manager titles require payroll page access. Other active employees with page access see their own released records. Role preview is disabled in payroll.
- Review existing policies for the separate employee loan approval flow. This migration leaves that table unchanged. The original beta SQL includes a permissive loan policy.
- Use synthetic records to check duplicate prevention, missing attendance, net amounts, and print output. Keep downloaded reports and templates in approved storage.

## Local checks

Run `node tests/payroll-data.test.cjs` and `node tests/payroll-interaction.test.cjs` from the project root. The browser test intercepts requests and uses synthetic records. For database tests, use `psql -X -f tests/payroll-database.sql` with connection settings pointing to an empty disposable PostgreSQL cluster on 127.0.0.1 owned by the local test role `payroll_fixture`. It creates test roles, tables and policies. Never run that fixture on a shared database.
