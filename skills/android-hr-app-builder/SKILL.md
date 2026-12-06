---
name: android-hr-app-builder
description: Build, refactor, review, and locally verify focused HR.sys Expo/React Native employee-app features under apps/hr-native, with Arabic/English RTL support and explicit preview, backend, and APK boundaries.
metadata:
  short-description: Build focused HR.sys native-app features
---

# Android HR App Builder

Use this skill for focused feature implementation, refactoring, UX review, local runtime verification, and Android build diagnosis in `apps/hr-native` from the repository root. These repository-relative paths work in Linux-based Cloud workspaces and local checkouts.

Do not use it for the root web dashboard, Supabase migrations, Adminwright audits, or Production/Staging operations. Those are separate scopes.

## Project reference

Read [references/project-reference.md](references/project-reference.md) before making architectural or command assumptions. Refresh that reference from the repository when package versions, routes, environment behavior, or build workflow change; do not guess from generic Android conventions.

## Operating rules

### Scope one user flow

Treat each request as one vertical slice, such as Profile preview, Attendance preview, or Requests preview. For broad requests, inspect the current app and propose sequential slices before editing. Preserve unrelated modified and untracked files; use `apply_patch` for source edits.

### Keep the current boundary explicit

The native app currently uses synthetic employee preview data and has no active Supabase connection. By default:

- Do not access Production or Staging, connect to Supabase, sign in as an employee, deploy, change secrets, or add a service-role credential.
- Keep preview actions local and label them as preview-only; do not create fake backend success paths.
- Treat client access checks as UX gates, never as the authorization boundary.
- If a request requires real authentication, RLS/RPC integration, hosted data, or employee records, stop and state the required environment and authorization instead of silently expanding scope.

### Follow the actual architecture

- Use Expo Router routes in `app/` and shared providers/components/features under `src/`.
- Keep pure preview/domain transformations in `src/features/*.ts`; keep shared mutable preview state in a provider when more than one screen needs it.
- Use the existing theme tokens and `Screen` component. Do not introduce a second state library or navigation pattern without evidence that the current pattern cannot support the flow.
- Put all user-facing copy in both `en` and `ar` dictionaries. Mirror layout, text alignment, control order, and directional icons for RTL.
- Keep synthetic identities clearly non-production, such as test-domain addresses, and never log PII, tokens, or sensitive payloads.

### Design for humane states

For data-capable or preview-loaded screens, model the states relevant to the flow explicitly: loading, populated/ready, empty, offline, error, and forbidden. Destructive or irreversible actions need clear confirmation and recovery language. Every interactive control needs an accessible role/label and a visible state change.

### Verification levels

Choose checks proportional to the change and report exactly what was verified:

1. Pure feature logic: run the focused tests.
2. Route/UI changes: run `npm run typecheck` and `npm test` from `apps/hr-native`.
3. Bundle changes: run `npx expo export --platform android --output-dir <diagnostics-dir>`.
4. Runtime changes: verify the current Metro bundle on the connected emulator when available, including the requested flow, English/Arabic behavior, and offline/preview boundaries.
5. Native APK changes: run Gradle/Android Studio only when an APK is explicitly required. A Metro runtime check is not APK verification; claim a new APK only when its output timestamp or hash proves it changed.

Do not run a check that would contact a live environment merely because it is customary. If Gradle, ADB, Metro, or Android Studio is unavailable, report the exact blocker without changing project configuration speculatively.

## Definition of done

Before finishing, report:

- The focused flow and role/scope it serves. The current native scope is employee preview; Admin and HR Manager workflows belong to the web/admin surface unless explicitly added.
- Exact files changed and confirmation that unrelated work was preserved.
- UI states, localization/RTL behavior, accessibility checks, and data-boundary behavior addressed.
- Tests, typecheck, export, Metro runtime, and/or APK checks actually run, with results and warnings.
- What remains unverified, especially backend/auth/RLS/RPC behavior, hosted data, employee behavior, and APK freshness.
- Any follow-up needed; do not claim production readiness from local preview evidence.

