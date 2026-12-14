# SYS.HR assistant

Select the sparkles button in the top bar. Ask a question in Arabic or English, or choose a suggested topic. Suggestions prioritize the current page. Use All topics to browse the available topics. Type “in Arabic” or “بالإنجليزي” to repeat the last matched guidance in the other language.

## Answers and privacy

- The assistant uses an on-device nearest-neighbour classifier. It matches words and character trigrams against bilingual examples using TF-IDF weights. It selects one of 16 built-in guides or offers alternatives. It can misunderstand unfamiliar wording. It cannot look up company policies or make employment decisions.
- The assistant has no external model, API key, write operations or conversation database. Questions are processed locally. The dialog holds at most 20 messages. Closing, starting a new chat, changing pages or signing out clears the conversation. Avoid entering personal identifiers and secrets. The masking check only catches some common patterns.
- Select **Show my summary** to retrieve your own annual or sick leave balance, current shift status or request counts. Only the topic goes to the authenticated database function. The server derives identity from the session and returns an aggregate for that account. No name, document, salary, personnel list or prompt is included. The client checks the account, topic and Riyadh date before showing the result.
- Leave totals use the current Riyadh calendar year and subtract approved and pending days. Attendance covers the current Riyadh date. Request counts cover the records returned by the existing personal request status function. Refresh a summary to see changes. An unavailable summary does not mean a zero balance.
- Open page takes you to the matching screen. The assistant cannot submit, approve or modify anything.

## Administration

Open **Page Access Controls → Feature controls**. Features are enabled by default. Disable **HR assistant** (`hr_assistant`) to hide the entire panel or **Assistant · personal summaries** (`assistant_personal`) to keep guidance only. Restrictions apply by user, role or department. Removing one restriction leaves other applicable restrictions in effect. The standard admin roles retain access. Even admins can only summarize their own data.

The client uses existing page grants and feature permissions. Personal summaries repeat the checks in the database on every call. A fresh sign-in reloads the interface settings. To adjust the guidance, update both languages and matching examples in `js/assistant-topics.js`, then run the matching and browser tests. Keep navigation targets fixed and review new personal-data needs separately.

## Rollout and verification

1. Check the staging schema for profile allowances, page and feature permission columns, attendance, both leave sources, and the existing self-scoped `get_my_request_statuses()` function. Verify that function uses the authenticated caller. The summary function relies on it for request counts.
2. Apply `supabase/migrations/20261214220000_assistant_summary.sql` before publishing the new bundle. In staging, compare all four summaries to the same user's source pages. Test a disabled user and an unrelated account. No service key or AI provider setup is needed.
3. Run `node tests/assistant-data.test.cjs`, `node tests/assistant-interaction.test.cjs` and `node tests/header-directional-alignment.test.cjs`. Set `ASSISTANT_SCREENSHOTS=1` for previews using synthetic data.
4. For isolated migration tests, run `tests/assistant-database.sql` with psql as the fixture superuser `assistant_fixture` on a fresh disposable PostgreSQL cluster at 127.0.0.1. It creates synthetic tables, roles and an auth stub. Never run it against a shared database.

To roll back, restore the previous web bundle and revoke authenticated execution of `public.my_assistant_summary(text)`. The migration creates a read-only function and does not change employee records.
