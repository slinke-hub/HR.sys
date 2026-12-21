# SYS.HR task links

Share `https://sys.muqam.net/tasks/<task-uuid>` with the canonical hyphenated task UUID.
Browsers receive a temporary redirect to `/?view=tasks&task=<task-uuid>`. The existing
web app checks the session and access. Fresh sign-in still lands on Dashboard.
Keep using existing web URLs for all other destinations.

## Activating a signed build

The production and preview builds initially authorize zero apps. Each platform
can be enabled separately. Keep the production entry for a platform null until
the signed app supports authenticated task navigation. Keep preview empty.

1. Confirm the installed app ID is `net.muqam.hr.mobile`. Add an authorized
   task screen in the native project. Accept only the HTTPS host above and a
   single task UUID. Check the signed-in account's access before showing data.
   Never use the ID as authorization or pass credentials in a link.
2. Merge the relevant fields below into the native Expo configuration. Check
   the **final** Android release manifest and iOS signed entitlements. A
   release manifest that removes intent filters will suppress Expo's filter.
   Keep development and offline builds out of the association.

   ```json
   {
     "android": {
       "intentFilters": [{
         "action": "VIEW",
         "autoVerify": true,
         "data": [{ "scheme": "https", "host": "sys.muqam.net", "pathPrefix": "/tasks/" }],
         "category": ["BROWSABLE", "DEFAULT"]
       }]
     },
     "ios": {
       "associatedDomains": ["applinks:sys.muqam.net"]
     }
   }
   ```

3. In `scripts/app-links.mjs`, set only the corresponding public release
   value and update the expected production test. Android needs the SHA-256
   fingerprint of the **installed app signing certificate** in uppercase
   colon-separated form. Use Play App Signing's app certificate for Play
   distribution. iOS needs the App ID prefix from the signed application
   identifier and the Associated Domains capability. No signing keys belong here.
4. Run `node --test tests/app-links.test.mjs tests/vercel-config.test.cjs`.
   After deployment, verify both HTTPS responses directly under `/.well-known/`
   with status 200, JSON, no redirect and only the approved public identifiers.
5. Test from an external message on signed devices, including closed and open
   app states, unauthorized and signed-out accounts, and a browser without the app.
   Check the root website, login, recovery and original query links still use the browser.
   Revert a platform's entry to null to withdraw its association. Devices can
   cache authorization, so keep app-side permission checks in place.
