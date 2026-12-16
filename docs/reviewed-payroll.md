# Monthly payroll register

The web register uses the 15 columns in the payroll template. The workbook includes employee numbers and names. Payroll records are associated with the internal employee ID, so equal names do not combine loan balances.

## Enter payroll directly

1. In Payroll, choose the pay period and select **Enter payroll**. Search by employee number or name. A saved draft for this period opens automatically for the manager who created it.
2. Enter days, salary and adjustments. The form recalculates actual salary, remaining loan, net salary and the selected batch total. The opening loan is editable until the employee has a released monthly loan balance.
3. Editing selects an employee. Uncheck anyone who should stay in the draft for later. Search filters the list and does not clear selections. Use **Save draft** before leaving the page. Only saved changes persist. Reopen the month if another tab saved a newer version.
4. **Review selected** saves the private draft and shows the batch. **Edit draft** returns to the form. Only confirm release once every selected slip is correct. Release locks the published rows, leaves other draft entries private and makes no bank payments.

Apply 20261216233000_payroll_drafts.sql after the monthly register migration. Use tests/payroll-drafts.local.sql on a disposable fixture or tests/payroll-drafts.staging.sql on Security Staging. Run node tests/payroll-editor.test.cjs against the built web app.

## Prepare and review a month using Excel

1. Choose the month in Payroll and select **Get template**. The worksheet tab identifies the month. The language of the page determines the header language and worksheet direction.
2. Check employee numbers, names, monthly Basic Salary and Days. Days defaults to 30. Enter the opening loan when an employee first joins the monthly register. Leave unused adjustment cells blank or enter zero. Record new lending and repayment separately. Modad is the amount already paid through that channel. Choosing a payment method alone does not change the amount.
3. Leave the three calculated columns intact. The template calculates Actual Salary as Basic Salary × Days ÷ 30, rounded to the nearest halala. Remaining Loan equals Previous Loan + New Loan − Loan Deduction. Net Salary equals Actual Salary − Loan Deduction + Bonus − Deduction − Modad.
4. Keep the worksheet tab, headers and employee details unchanged. Remove employees outside the batch. Select **Review Excel file**. The app accepts one XLSX worksheet up to 2 MB and 1,000 employees. The register recalculates monetary results independently of cached Excel values. Resolve any invalid row and upload again.
5. Review all employees before releasing the batch. Select a name to inspect the slip. Search filters the view only. Release publishes every reviewed slip immediately, including the note. No bank payments are initiated. Released slips cannot be edited in this workflow.
6. Use **Export report** for filtered monthly register data. If earlier and current formats coexist, **Export earlier format** downloads the historical rows separately.

Previous Loan carries forward the last released Remaining Loan for each employee. A month without a release leaves that balance unchanged. Earlier releases without loan fields remain historical and do not establish an opening amount. To protect later balances, the app excludes employees who already have a later monthly release. A stale workbook must be regenerated if a new balance was released meanwhile. The separate employee loan request records are unchanged and do not automatically add amounts to payroll.

## Deployment and verification

Apply the monthly payroll migration after the reviewed payroll migration. The release function checks the existing payroll manager permission and rechecks amounts, roster and loan balances inside the transaction. For Excel uploads, release requires an up-to-date web template. Earlier released slips retain the previous breakdown. The Vercel build includes the workbook module and register styles.

Use the disposable local payroll fixture with tests/payroll-sheet.local.sql for local database testing. On HR.sys Security Staging only, tests/payroll-sheet.staging.sql exercises synthetic releases and rolls them back. Run node tests/payroll-data.test.cjs, node tests/payroll-interaction.test.cjs and node tests/payroll-sheet.test.cjs after the Vercel build. The interaction fixtures use synthetic records only.

## Original reviewed payroll deployment reference

Apply the [reviewed payroll migration](../supabase/migrations/20261214150000_reviewed_payroll.sql) to a staging copy before deploying the corresponding web bundle. It depends on the existing released payslip, attendance, payroll settings, profile, role and user permission tables. It revokes direct writes to released payslips. Older clients cannot release through direct inserts after migration. Without the migration, existing reads depend on the old policies and the template and release actions are unavailable.

Check the following against the target database before production rollout.

- Verify that role, job title, department, account status and permission assignments are controlled by trusted administrators. The service relies on those fields. Test with separate employee, finance and administrator sessions.
- Active administrators can manage payroll. Finance Manager and Accountant Manager titles require payroll page access. Other active employees with page access see their own released records. Role preview is disabled in payroll.
- Review existing policies for the separate employee loan approval flow. This migration leaves that table unchanged. The original beta SQL includes a permissive loan policy.
- Use synthetic records to check duplicate prevention, missing attendance, net amounts, and print output. Keep downloaded reports and templates in approved storage.

## Local checks

Run `node tests/payroll-data.test.cjs` and `node tests/payroll-interaction.test.cjs` from the project root. The browser test intercepts requests and uses synthetic records. For database tests, use `psql -X -f tests/payroll-database.sql` with connection settings pointing to an empty disposable PostgreSQL cluster on 127.0.0.1 owned by the local test role `payroll_fixture`. It creates test roles, tables and policies. Never run that fixture on a shared database.
