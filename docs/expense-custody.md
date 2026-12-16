# Expenses V3 • cash custody

Only the web Expenses bundle consumes the new custody data. This records physical cash. It cannot initiate a bank transfer.

## Rollout

Apply the custody migration after the private membership migration. Pause if there are unresolved legacy invoices. Existing posted receipts and spending stay in the company reserve and remain read-only. Before committing, assign duties to the verified private membership roster in the same transaction. Never publish account IDs or a live roster. Membership defaults to viewer. Apply the personal custody migration after the custody migration. Management requires full access. A custodian has personal access only, including their own invoices, handovers and weekly count. The cash summary names the managers who issued accepted cash. Remaining cash excludes pending commitments. Reporting and invoice review alone do not authorize issuing money or closing a week.

Run tests/expense-custody.staging.sql on empty Security Staging only. It uses synthetic accounts and rolls back. This supersedes the pre-custody ledger tests for the migrated database. Build the production site and run tests/expense-web.test.mjs and tests/expense-access.test.cjs with Chrome.

## Cash operations

- Select Hand Money beside the recipient. Choose existing management cash to reserve from the pool. Choose new cash only for fresh funds. The latter posts funding and delivery together when accepted. Add funds records cash held in reserve and must not also be entered as new cash.
- Confirm only after counting the cash. A rejected or cancelled request releases any hold. Record returns along the reverse path, selecting the receiving manager when returning to management.
- Company funds reserves the owner's invoice total on submission. Editing, deleting, rejecting, approving or reversing adjusts it exactly once. A different reviewer must approve. Personal reimbursements are recorded by management from the reserve after actual payment. Company cards never reduce cash.
- The company summary includes all holders. Internal transfers move custody without changing company totals. Wallet amounts are cumulative. Reports use invoice dates, transfer creation or decision dates and cash posting dates respectively. A request may appear in two reports if sent and resolved in different periods.

## Weekly closing

Weeks run Sunday through Saturday in Riyadh. After Saturday, reconcile the earliest open week. Complete outstanding requests and invoice decisions. Each holder who moved or holds cash confirms their week-end cash, including a zero balance after returning everything. A mismatch requires an explanation and a matching recount before closing. Management enters the physical reserve count and finalizes the week. Later transactions can proceed while awaiting a close. Posted money carries over automatically. A reason is mandatory to reopen the most recently closed week and the previous snapshot is retained.

Week report opens the existing Excel, PDF and Print controls. The closure snapshot is saved in the database. Files are generated on demand. Return any outstanding cash and resolve pending items before deactivating a holder.
