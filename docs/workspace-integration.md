# Web workspace integration

The top bar, mobile navigation and HR workspaces share heading, focus, loading and error styles. Compact navigation labels keep the full wording in page search. Disabled page shortcuts are hidden. Dates in the notification center use the Riyadh time zone and the selected language. Unrecognized notification text is preserved in its original language.

## Notification flow

1. Open the bell to preview the six most recent notifications. Opening the preview or the center leaves the read state unchanged. Escape returns focus to the bell. The profile menu also supports the keyboard.
2. Choose **View all** or search for Notifications in navigation. Recent and Unread each load up to 100 records independently. Search filters the loaded tab by message, module, author and comment. The badge uses the full server count and displays 99+ above 99. Its accessible label includes the actual count.
3. Use the check mark to read a single item. **Mark all as read** requires confirmation and includes older notifications beyond the current filter. A failed save leaves the prior read state intact.
4. Select an accessible title to mark it read and open the destination. A request link focuses the matching row when available. Task, project to-do and CRM links use the existing detail workflows. A notification without an accessible destination remains readable. No arbitrary URL is opened as a page route.

## Permissions and performance

- The bell, page link and list require the Notifications page and feature. Check the appropriate user, role and department grants in Page Access Controls before rollout. The app keeps its existing admin access rules. Link destinations require their own page grants.
- The web app uses the existing list, unread count, individual read and bulk read database functions. This phase adds no migration. User identity for these functions comes from the authenticated session.
- The app discards old responses on account changes, clears the list when signing out and excludes the center from the page HTML cache. Background polling skips hidden tabs and attachment resolution when both views are closed. Realtime events arriving in a burst share a refresh.
- A background failure retains the last loaded list with a retry message. An unavailable count is distinct from zero.

## Release checks

Run `node tests/inbox-data.test.cjs`, `node tests/inbox-interaction.test.cjs`, `node tests/header-notifications.test.cjs`, `node tests/notification-dropdown-viewport.test.cjs` and `node tests/mobile-localization-notification-experience.test.cjs`. Set `INBOX_SCREENSHOTS=1` to save synthetic browser previews under outputs. The interactive test covers English desktop and Arabic mobile, with checks down to 320 pixels, keyboard access, request navigation, failed writes, batch updates and stale sessions.

Before production release, compare unread counts across two signed-in staging devices, test actual attachment permissions and confirm the permitted task, project, CRM and request destinations with their respective users. Verify screen-reader announcements and touch targets on physical devices. The local fixtures simulate network responses and do not send notifications.
