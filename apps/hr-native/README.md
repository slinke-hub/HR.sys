# HR.sys Native

Isolated Expo + React Native application for Android and iOS. The existing web
application and root Capacitor `android/` project remain separate and unchanged.

## Current scope

- Native Expo Router navigation with Dashboard, Tasks, Attendance, Requests, and
  Updates tabs, plus My Day, Profile, and synthetic Documents & Policies preview
  screens.
- English/Arabic interface with right-to-left layout support.
- Employee screens use synthetic preview data. Document cards and details are
  local examples, are not downloaded from HR.sys, and support local read state
  only. Task actions and attendance clock-in/out are local previews and do not
  reach HR.sys.
- Development/Staging-only environment selection. The app fails closed when
  the mode, project, URL, or public key is missing or inconsistent.
- No Supabase connection is created in this foundation phase.

## Environment variables

Copy `.env.example` to an ignored local environment file and provide an
explicit Development or Staging configuration. Do not put a service-role key,
Production endpoint, or Production credential in the app. Development currently
accepts only the local Supabase stack (`hr-sys`), because the dedicated remote
Development project has not yet been verified.
Staging configuration and secrets are managed separately and were not changed
by this phase.

The public app configuration variables are:

- `EXPO_PUBLIC_SUPABASE_URL`
- `EXPO_PUBLIC_SUPABASE_ANON_KEY`

## Commands

From the repository root in a Linux-based Cloud environment:

```sh
cd "$(git rev-parse --show-toplevel)/apps/hr-native"
npm ci
npm run typecheck
npm test
npx expo export --platform android --output-dir /tmp/hr-native-export
```

For local development, run `npm start` from this directory to start Metro.
`npm run prebuild:android` generates the Android project inside this folder.

## Android Studio preview

On Windows, run `npm start -- --lan --clear` from this folder in PowerShell and
leave that window open. In the installed **HR.sys Native** development app
on the emulator, open **Home > Connect** and enter the `exp://...` URL printed
by Expo. The app appears after it connects to Metro and downloads the current
JavaScript preview. If Metro is already running in another PowerShell window,
stop that server there with Ctrl+C before starting a fresh one.

Expo SDK 58 / React Native 0.88 are used. The generated Android project has
its own Gradle wrapper and build outputs under this directory. Do not run the
root Capacitor build scripts for this app. Android APK builds require a native
Android environment and are a separate verification step from the Cloud JS
checks above.
