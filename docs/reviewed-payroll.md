# Monthly payroll register

The web register uses the 15 columns in the payroll template. The workbook includes employee numbers and names. Payroll records are associated with the internal employee ID, so equal names do not combine loan balances.

## People without a SYS.HR account

In **Enter payroll**, choose **Add payroll name**, or enter the full name in column B of the Excel file and leave column A blank. Confirm new names after reviewing them. Confirmation saves reusable payroll records immediately, even if you later discard the draft. It creates no user account or employee profile. Save amounts separately with **Save draft**.

Payroll-only rows have a PR number. An unfamiliar number supplied with a new name is retained as an import reference. Use the PR number for future imports. The last released basic salary and outstanding loan appear in the next template. Payroll managers can review and export these records. Employees see only their own regular payslips.

For an existing person, one blank identity cell can be filled from a single match on the other. Ambiguous names, conflicting numbers, duplicates and already released rows require correction. An unknown number alone cannot identify a person.

Apply 20261216235500_payroll_only_people.sql after payroll drafts. Test with tests/payroll-people.local.sql or the rollback-only tests/payroll-people.staging.sql on Security Staging.

## Enter payroll directly

1. In Payroll, choose the pay period and select **Enter payroll**. Search by employee number or name. A saved draft for this period opens automatically for the manager who created it.
2. All eligible employees appear in one editable table. Enter days, salary and adjustments in their cells. Use Tab to move across, Enter to move down and Shift+Enter to move up in a text or number column. The table recalculates actual salary, remaining loan, net salary and the selected batch total. The opening loan is editable until the employee has a released monthly loan balance.
The bottom row totals days and each monetary column for the employees shown, including unchecked employees. Search narrows these totals. If draft rows are incomplete or invalid, the subtotal counts only valid rows and shows how many were included. The selected net amount above the table covers the release selection across searches.

3. Editing selects an employee. Uncheck anyone who should stay in the draft for later. Search filters the list and does not clear selections. Use **Save draft** before leaving the page. Only saved changes persist. Reopen the month if another tab saved a newer version.

**Delete row** appears beside the employee in the editor and in the review table. Confirm the name, number and month. This immediately removes that employee’s draft amounts from totals and release, even if the list is filtered. Other unsaved edits remain unsaved. Check the new batch total again before releasing it. Removing the last reviewed row returns you to the editor.

For **Delete selected**, use the checked rows in the editor or mark rows for deletion in review. Only checked rows visible under the current search are included. Editing or importing can check rows automatically in the editor, so verify the month, count and employee list before confirming. In review, changing the search clears the deletion selection. While any row is marked for deletion, release is disabled. Confirmed removals are saved together in one version-checked update.

To include the employee again, choose the name under **Deleted rows**, select **Add back**, enter any adjustments again and save the draft. Importing a file with that employee also asks before adding the row back. Deletion stores only an unchecked employee ID for that private draft. It does not change released payslips, payroll names, employee accounts or other months.

**Delete draft** appears beside **Save draft** when the month has saved rows. Check the month and row count before confirming. Deletion clears your entire private draft for that month, including unchecked and filtered rows, and discards unsaved edits. The table returns to its starting values. Released payslips and payroll names remain intact. To discard only unsaved edits, choose **Back to register** and then **Discard changes**.
4. **Review selected** saves the private draft and shows the batch. **Edit draft** returns to the table. Only confirm release once every selected slip is correct. Release locks the published rows, leaves other draft entries private and makes no bank payments.

Apply 20261216233000_payroll_drafts.sql after the monthly register migration. Use tests/payroll-drafts.local.sql on a disposable fixture or tests/payroll-drafts.staging.sql on Security Staging. Run node tests/payroll-editor.test.cjs against the built web app.

## Prepare and review a month using Excel

The monthly template and exported report include a final **Total** row. In Excel, editing days, salary or adjustments updates the calculated employee amounts and the sums in columns C through M. The report includes only exported employees. Earlier-format reports total recorded hours and amounts in columns D through M. Editing a download has no effect on released payslips in SYS.HR.

1. Choose the month in Payroll and select **Get template**. The worksheet tab identifies the month. The language of the page determines the header language and worksheet direction.
2. Check employee numbers, names, monthly Basic Salary and Days. The template starts with 30 days. If an imported Days cell is blank or invalid, enter the paid days for each listed employee (0 to 31, up to two decimal places). Select **Apply days and continue** to recalculate this import only. Cancel to leave the draft unchanged. Replace formulas or Excel errors in input cells in the workbook first. Enter the opening loan when an employee first joins the monthly register. Leave unused adjustment cells blank or enter zero. Excel imports accept amounts such as `1,234.50`, `1 234.50` and `١٬٢٣٤٫٥٠`. Use a dot or `٫` for decimals and group thousands in threes. If a numeric amount has extra decimal places and Excel displays two (`0.00` or `#,##0.00`), review the stored and displayed amounts before importing. Select **Use displayed amounts** to calculate with the confirmed values or **Cancel** to leave the draft unchanged. Days and carried loan balances still require exact values. If an amount is rejected, check the cell address in the message and enter a plain number with up to two decimal places. Record new lending and repayment separately. Modad is the amount already paid through that channel. Choosing a payment method alone does not change the amount.
3. Leave the three calculated columns intact. The template calculates Actual Salary as Basic Salary × Days ÷ 30, rounded to the nearest halala. Remaining Loan equals Previous Loan + New Loan − Loan Deduction. Net Salary equals Actual Salary − Loan Deduction + Bonus − Deduction − Modad.
4. Select **Import Excel** from the register or the editor. Use an XLSX file up to 2 MB. If there are multiple visible sheets, choose one in **Choose payroll worksheet**. Only that sheet is read for payroll. Use up to 1,000 employee rows and the 15 template headers in order. Formatting past the last entry is ignored. The final total can leave Days blank when all money columns have complete SUM formulas. A row with just an MQ number and no other data is listed for confirmation and skipped. For an existing person, column A can identify the employee. For example, MQ-01, MQ-1 and the number 1 match the same roster entry. A supplied name in column B must match that employee’s registered name in English or Arabic, regardless of the heading language. The import uses the roster identity and rejects duplicate employees, ambiguous numbers and released periods. Use plain values in input cells. The app ignores the generated total row, discards the results in columns E, I and M, and recalculates each employee. A blank previous loan uses the carried balance if one exists. A tab named Payroll YYYY-MM for the selected month imports directly into the editor. For other tab names, check the worksheet name and confirm the selected month. If the tab identifies a different month and year, select that period in Payroll or upload the correct file.
5. Check the imported rows in the editable table. Import replaces matching draft inputs after confirmation, including empty adjustments. Other employees retain their values and are unchecked. A cancelled or invalid import leaves the draft intact. Save or select **Review selected** to persist changes.
6. Review all employees before releasing the batch. Select a name to inspect the slip. Search filters the view only. Release publishes every reviewed slip immediately, including the note. No bank payments are initiated. Released slips cannot be edited in this workflow.
7. Use **Export report** for filtered monthly register data. If earlier and current formats coexist, **Export earlier format** downloads the historical rows separately.

Previous Loan carries forward the last released Remaining Loan for each employee. A month without a release leaves that balance unchanged. Earlier releases without loan fields remain historical and do not establish an opening amount. To protect later balances, the app excludes employees who already have a later monthly release. A stale workbook must be regenerated if a new balance was released meanwhile. The separate employee loan request records are unchanged and do not automatically add amounts to payroll.

## Deployment and verification

Apply the monthly payroll migration after the reviewed payroll migration. The release function checks the existing payroll manager permission and rechecks amounts, roster and loan balances inside the transaction. Excel uploads and direct edits use the same private draft and review step. Earlier released slips retain the previous breakdown. The Vercel build includes the workbook module and register styles.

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
