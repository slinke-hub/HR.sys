# Attendance auto-clock-out investigation

Date: 2026-12-01 (Asia/Riyadh)

## Evidence and likely cause

The submitted screenshot shows three `OUT` events marked Automatic clock-out with the same timestamp, alongside an `IN` event at that time. The local RPC `clock_in_with_previous_day_auto_clockout` takes one timestamp for a clock-in, then updates every earlier attendance row for that employee where `clock_out_time IS NULL`. It writes that same timestamp to each row. Therefore, the screenshot is consistent with one successful clock-in closing three distinct older attendance rows that were left open, rather than three OUT events being written to the one current-day attendance row. The screenshot alone does not reveal those rows' session dates or IDs, so the exact historical records are not confirmed.

The Time & Attendance UI currently renders each punch's date from `punch_time`. For an automatic OUT, this is the date the system closed the record, not the date of the attendance session. This makes closures of older sessions appear as multiple OUTs on the current day without showing which attendance dates they belong to.

## Local correction and proposed follow-up

`fetchTimePunches` now carries the source attendance `date` onto each rendered punch. Automatic OUT rows show that session date under the existing automatic-clock-out badge.

The new local migration `20261201150000_attendance_midnight_auto_clockout.sql` replaces close-on-next-login with a nightly Supabase `pg_cron` job at 21:00 UTC (00:00 Asia/Riyadh). It records the exact Riyadh midnight on the original attendance row. If the scheduled job is delayed, the employee's own clock-in RPC closes only that employee's overdue row at the same midnight boundary, rather than at the later login time.

## Data and release boundaries

- No employee record was read from or changed in a hosted database as part of this local investigation.
- No Production or Security Staging changes, deployments, migrations, or notifications were made.
- The new migration changes future behavior only. It does not rewrite existing automatic OUT records in Production; an administrator should review the original attendance dates before deciding whether historical corrections are needed.
- The migration has not been run against local PostgreSQL or hosted environments. Before hosted rollout, verify pg_cron availability, the UTC scheduling assumption, migration prerequisites and backup; then validate under the approved release process.
