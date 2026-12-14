# Performance and development

Performance, Appraisals and Training open different tabs of the same workspace. Each keeps its existing page permission. The employee picker filters the dashboard and report. The search box and status filter narrow the current list only.

## Permissions and workflow

| Page grant | Employee | Manager or supervisor | Administrator |
| --- | --- | --- | --- |
| Performance (`performance`) | Create personal goals, record progress and see personal results | Also set and update goals for active direct reports | Manage goals for active employees |
| Appraisals (`appraisals_beta`) | Read published reviews and acknowledge with an optional response | Also draft and publish reviews for active direct reports | Review other active employees |
| Training (`lms_beta`) | Start and complete assigned activities | Also assign training to active direct reports | Assign training to other active employees |

- Select a positive target and unit for each new goal. Progress measures an increasing quantity. Reaching the target completes the goal. A correction below target reopens it. Personal goals count alongside manager assignments. Existing goals without numeric targets remain readable and retain their status.
- Reviews start as private drafts visible only to the author while authorized. The default period is the current Riyadh quarter and can be changed before saving. Each reviewer can create one appraisal per employee and period. Publishing requires confirmation. Published ratings and comments are final. Employee acknowledgment records receipt with optional feedback. Managers cannot acknowledge on someone's behalf or review themselves.
- Training assignments include a title, due date, optional learning plan and required flag. Employee completion is self-reported. This does not certify attendance or mastery. Existing course-linked assignments also appear.
- Due dates use the Riyadh calendar. Today is still on time. Review summaries exclude private drafts.

## Reporting

Reports use the selected employee scope across all dates. They include only modules the viewer can access. The operational task score retains the earlier formula. Subtract five points per overdue task from the completion percentage, round to the nearest whole number and apply a floor of zero. Only visible task rows count. Archived and canceled statuses are excluded. A star indicates a top-three score of at least 85. Missing task history has no score. Manager ratings remain separate from this measure.

Print and Excel reports include per-employee totals and exclude review comments, employee feedback, private draft counts and task descriptions. Refresh missing data before reporting. Treat exports as employee records.

## Deployment checks

Apply the [migration](../supabase/migrations/20261214190000_performance_development.sql) on staging before releasing the bundle. It uses the existing profiles, auth users, role permissions and user permissions. It adds missing performance and training tables where necessary and extends existing records. It restricts direct client writes to goals, reviews and training assignments. New writes use `record_performance_action`. Check older integrations for direct writes before rollout.

Verify page assignments and active reporting lines with representative user accounts. Confirm that role, department, permission and manager assignments can only be changed by authorized administrators. Existing task and profile read policies determine which rows are available for reports. Check those policies against expected team membership. The separate enterprise `goals` table is unchanged. The web app uses `performance_goals`.

Run `node tests/performance-data.test.cjs` and `node tests/performance-interaction.test.cjs` from the project root. Run `psql -X -f tests/performance-database.sql` only on an empty disposable PostgreSQL cluster on 127.0.0.1 with the local test role `performance_fixture`. It creates roles, synthetic profiles and test tables.
