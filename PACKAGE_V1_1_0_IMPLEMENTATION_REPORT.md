# PACKAGE_V1_1_0_IMPLEMENTATION_REPORT.md
## `com.ess.multigame-notifications` v1.1.0 — Native Firebase App Check (Play Integrity) & Default Channel Upgrade

- **Date:** `2026-12-18`
- **Package ID:** `com.ess.multigame-notifications`
- **Namespace:** `ESS.MultiGameNotifications`
- **Location:** `D:\push-admin\packages\com.ess.multigame-notifications\` *(excluded from `pnpm-workspace.yaml`)*
- **Previous Version:** `1.0.0` → **Current Version:** **`1.1.0`**
- **Static Secrets Embedded:** **`0`** (zero service-account keys, zero permanent HMAC secrets, zero raw JWTs logged)

---

## 1. Exact Changes Implemented in `v1.1.0`

| File | Change Summary |
| :--- | :--- |
| [package.json](packages/com.ess.multigame-notifications/package.json) | Bumped UPM package version `1.0.0` → **`1.1.0`**. |
| [ESSAndroidNotificationBridge.java](packages/com.ess.multigame-notifications/Runtime/Plugins/Android/ESSAndroidNotificationBridge.java) | Added reflection-safe `initializeAppCheck(boolean)` (`PlayIntegrityAppCheckProviderFactory` default; `DebugAppCheckProviderFactory` strictly gated by `FLAG_DEBUGGABLE` + opt-in), async `requestAppCheckToken(requestId, forceRefresh)` delivering `{ requestId, ok, token, expireTimeMs, provider, error }` to Unity `OnNativeAppCheckTokenResult` without logging raw JWTs, `isAppCheckAvailable()`, `getAppCheckProviderName()`, and `getDefaultNotificationChannelMetadata()` binding `com.google.firebase.messaging.default_notification_channel_id` at channel creation time. |
| [ESSAndroidAppCheckAttestationProvider.cs](packages/com.ess.multigame-notifications/Runtime/Networking/ESSAndroidAppCheckAttestationProvider.cs) | New `IESSAttestationProvider` implementation sending `X-Firebase-AppCheck` headers with expiry-buffered JWT caching (`60s` safety margin), 10s async timeout, clean offline/unavailable fallback (`null`), and injectable delegates for deterministic NUnit tests. |
| [ESSNotificationManager.cs](packages/com.ess.multigame-notifications/Runtime/Core/ESSNotificationManager.cs) | Auto-wires `ESSAndroidAppCheckAttestationProvider` when `settings.EnablePlayIntegrityAppCheck` is `true` and no custom attestation override is passed; adds `OnNativeAppCheckTokenResult(string)` native callback entrypoint; surfaces `AppCheckProviderName` on `ESSNotificationDiagnosticsSnapshot`. |
| [ESSNotificationSettings.cs](packages/com.ess.multigame-notifications/Runtime/Core/ESSNotificationSettings.cs) | Added `EnablePlayIntegrityAppCheck = true` and `AllowDebugAppCheckInDevBuilds = false`. |
| [ESSNotificationApiClient.cs](packages/com.ess.multigame-notifications/Runtime/Networking/ESSNotificationApiClient.cs) | Updated wire header `X-ESS-SDK-Version` to **`1.1.0`**. |
| [ESSNotificationResult.cs](packages/com.ess.multigame-notifications/Runtime/Models/ESSNotificationResult.cs) | Added `AppCheckProviderName` to `ESSNotificationDiagnosticsSnapshot`. |
| [proguard-ess-notifications.pro](packages/com.ess.multigame-notifications/Runtime/Plugins/Android/proguard-ess-notifications.pro) | Added R8/ProGuard `-keep` rules for `FirebaseAppCheck`, `AppCheckToken`, `AppCheckProviderFactory`, `PlayIntegrityAppCheckProviderFactory`, and `DebugAppCheckProviderFactory`. |
| [ESSNotificationValidator.cs](packages/com.ess.multigame-notifications/Editor/ESSNotificationValidator.cs) | Extended `ValidateAndroidManifestContent(manifestXml, expectedDefaultChannelId)` to verify `com.google.firebase.messaging.default_notification_channel_id`; added `ValidateMainGradleContent(mainGradleText, requirePlayIntegrityAppCheck, isReleaseBuild)` enforcing `firebase-appcheck-playintegrity` on Release builds. |
| [ESSNotificationValidatorTests.cs](packages/com.ess.multigame-notifications/Tests/Editor/ESSNotificationValidatorTests.cs) & [ESSNotificationRuntimeTests.cs](packages/com.ess.multigame-notifications/Tests/Runtime/ESSNotificationRuntimeTests.cs) | Added 4 new NUnit tests (total **`27` package tests**: `13` EditMode + `14` PlayMode) verifying App Check JWT caching/refresh/failure/zero-leak, `default_notification_channel_id`, and Gradle App Check rules. |
| [CHANGELOG.md](packages/com.ess.multigame-notifications/CHANGELOG.md) | Documented full `v1.1.0` release notes. |

---

## 2. Observed Test & Compilation Evidence (`Unity 6000.3.29f1`)

- **EditMode Tests (`-runTests -testPlatform EditMode` in Block Grid Zen):** **`35 / 35 PASS`** (`13 / 13` package validator tests + `22 / 22` Block Grid Zen & `Emperor.Core` regression tests; `0` failed, `0` skipped).
- **PlayMode Tests (`-runTests -testPlatform PlayMode` in Block Grid Zen):** **`14 / 14 PASS`** (`14 / 14` package runtime tests including new App Check Play Integrity provider tests; `0` failed, `0` skipped).
- **Android Gradle 9.3.1 / AGP 9.1.1 Compilation (`firebase-bom:35.3.0`):** Compiled cleanly into IL2CPP ARM64 APK (`0` errors), verified via DEX inspection (`FirebaseAppCheck`, `PlayIntegrityAppCheckProviderFactory`, `IntegrityManagerFactory`, `FirebaseMessaging`, `ESSAndroidNotificationBridge`, `ESSFirebaseMessagingService` all present, `0` secret leaks).
