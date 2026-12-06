# HR.sys native app reference

Verified against the repository on 2026-12-06. Refresh this file when the app changes materially.

## Scope and boundary

- Project root: `apps/hr-native` relative to the repository root.
- This is an isolated Expo + React Native app; the root web app and root Capacitor `android/` project are separate.
- Current product behavior is an employee-facing local preview. Dashboard, Tasks, Attendance, Requests, Updates, My Day, and Profile preview screens use synthetic data.
- No Supabase client connection is created in the current foundation. Development/Staging environment selection is fail-closed configuration guidance, not a live connection.
- Admin and HR Manager workflows remain represented by the web/admin application and are not implicitly added to this mobile scope.

## Stack

- UI/language: Expo SDK `~58.0.0`, React Native `0.88.1`, TypeScript `~5.9.0`, React `19.3.0`.
- Navigation: `expo-router` `~58.0.32`, file-based routes in `app/`.
- State: React `useState`, `useMemo`, Context providers; current shared preview providers are `AttendancePreviewProvider` and `TaskPreviewProvider`.
- Styling: React Native `StyleSheet`, `src/theme/tokens.ts`, shared `src/components/Screen.tsx`.
- Localization/layout: `src/i18n/messages.ts`, `LanguageProvider`, English/Arabic, RTL mirroring via `I18nManager`.
- Backend/auth/database: no active connection in the foundation; public Supabase URL/key variables are configuration inputs only and must not contain service-role secrets.
- Native build: Expo prebuild/Android project under `apps/hr-native/android`; the repository has a known distinction between Metro runtime verification and APK freshness.

## Source-of-truth files

- `package.json`: scripts and dependency versions.
- `README.md`: local commands, environment boundary, and Android Studio/Metro workflow.
- `app.json`: Expo identity, package, router, and platform configuration.
- `tsconfig.json`: strict TypeScript and `@/*` path alias.
- `app/_layout.tsx`, `app/(tabs)/_layout.tsx`: route and tab structure.
- `src/i18n/messages.ts`: required English/Arabic copy parity.
- `src/theme/tokens.ts`, `src/components/Screen.tsx`: visual/layout conventions.
- `tests/*.test.mts`: local feature, localization, environment, and runtime-boundary expectations.

## Commands

Run from `apps/hr-native` in a Linux-based Cloud workspace:

```text
npm ci
npm run typecheck
npm test
npx expo export --platform android --output-dir /tmp/hr-native-export
```

For a local Windows emulator preview, open PowerShell in `apps/hr-native` and
run `npm start -- --lan --clear`. Android Studio and ADB checks are local
Windows workflows; they are not part of Cloud JavaScript verification.

Use `npm run android` or Gradle only when native APK work is explicitly in scope. Do not run root Capacitor commands for this app.

## Verification language

- **Local preview verified:** feature logic or UI checked with synthetic/local data.
- **Metro runtime verified:** current JavaScript bundle served by Metro and observed on an emulator/device.
- **Export verified:** Expo produced an Android bundle/output directory.
- **APK verified:** a newly produced APK is proven by changed timestamp/hash and installed/observed.
- **Backend verified:** only claim after an explicitly authorized safe environment check; repository inspection alone is not runtime authorization evidence.
