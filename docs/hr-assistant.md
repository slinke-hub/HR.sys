# SYS.HR assistant

Select the sparkles button in the top bar. Ask a question in Arabic or English, or choose a suggested topic. Suggestions prioritize the current page. Use All topics to browse the available topics. Type “in Arabic” or “بالإنجليزي” to repeat the last matched guidance in the other language.

## Answers and privacy

- The assistant combines bilingual phrase matching and a nearest-neighbour classifier using words and character trigrams. It selects among 30 reviewed guides and can ask for clarification. Try “What can I do here?” or “اشرح هذه الصفحة”. Suggestions, related topics and links use the current account’s page and feature permissions. Old replies are discarded on session changes.
- After asking for an annual or sick balance, try “What if I take three days?” or “لو أخذت ٣ أيام”. Choose **Calculate with my balance** to read the current balance and estimate the effect locally. The estimate assumes these days would all count this year. It does not apply for leave. After asking about pending requests, try “Can I cancel it?”.
- Built-in tools work without a model. Try “Write a follow-up email”, “اكتب رسالة طلب إجازة”, “15% of 200” or “من ٨:٣٠ إلى ١٦:٠٠”. Times use a 24-hour clock. An earlier end time means the next day. Calculations show elapsed time before breaks and do not determine payable time.
- For general questions outside these guides, the assistant checks whether a browser language model is already available in the question’s language. The app never initiates a model download. Each call starts a new session with a fixed instruction and just the current question. No tools, page contents, permissions, previous messages or HR records are supplied. Only plain text can be displayed. The assistant labels generated answers and cannot turn them into actions or links. If the model is absent, blocked or uncertain, the assistant offers available topics. Model answers may be wrong.
- Questions involving other people’s records, backend information or restricted pages should receive a neutral refusal. Policy decisions belong to HR. Language checks and masking are best-effort. The actual data boundary is the server’s authenticated self-only summary function. Static guides contain no private data and must be safe to ship in public web assets.
- The assistant has no external model, API key, write operations or conversation database. Questions are processed locally. The dialog holds at most 20 messages. Closing, starting a new chat, changing pages or signing out clears the conversation. Avoid entering personal identifiers and secrets. The masking check only catches some common patterns.
- Select **Show my summary** to retrieve your own annual or sick leave balance, current shift status or request counts. Only the topic goes to the authenticated database function. The server derives identity from the session and returns an aggregate for that account. No name, document, salary, personnel list or prompt is included. The client checks the account, topic and Riyadh date before showing the result.
- Leave totals use the current Riyadh calendar year and subtract approved and pending days. Attendance covers the current Riyadh date. Request counts cover the records returned by the existing personal request status function. Refresh a summary to see changes. An unavailable summary does not mean a zero balance.
- Open page takes you to the matching screen. The assistant cannot submit, approve or modify anything.

## Administration

Open **Page Access Controls → Feature controls**. Features are enabled by default. Disable **HR assistant** (`hr_assistant`) to hide the entire panel or **Assistant · personal summaries** (`assistant_personal`) to keep guidance only. Restrictions apply by user, role or department. Removing one restriction leaves other applicable restrictions in effect. The standard admin roles retain access. Even admins can only summarize their own data.

The client uses existing page grants and feature permissions. Personal summaries repeat the checks in the database on every call. A fresh sign-in reloads the interface settings. Role preview disables the assistant. To adjust guidance, update both languages in `js/assistant-topics.js` and review the routing in `js/assistant-help.js`. Run the matching and browser tests. Keep navigation targets fixed and review new personal-data needs separately.

## Rollout and verification

1. Check the staging schema for profile allowances, page and feature permission columns, attendance, both leave sources, and the existing self-scoped `get_my_request_statuses()` function. Verify that function uses the authenticated caller. The summary function relies on it for request counts.
2. Fresh environments require `supabase/migrations/20261214220000_assistant_summary.sql` once. This assistant update requires no new database migration. In staging, compare all four summaries to the same user's source pages. Test a disabled user and an unrelated account. No service key or AI provider setup is needed.
3. Run `node tests/assistant-data.test.cjs`, `node tests/assistant-interaction.test.cjs` and `node tests/header-directional-alignment.test.cjs`. Set `ASSISTANT_SCREENSHOTS=1` for previews using synthetic data.
4. For isolated migration tests, run `tests/assistant-database.sql` with psql as the fixture superuser `assistant_fixture` on a fresh disposable PostgreSQL cluster at 127.0.0.1. It creates synthetic tables, roles and an auth stub. Never run it against a shared database.

To roll back this web update, restore the previous web bundle including its service worker. The previous version uses the same read-only summary function.
