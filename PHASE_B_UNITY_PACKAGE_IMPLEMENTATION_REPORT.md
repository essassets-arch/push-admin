# Phase B — Reusable Unity UPM Package Implementation Report

**Date:** 2026-12-18  
**Package ID:** `com.ess.multigame-notifications` (`v1.0.0`)  
**Namespace:** `ESS.MultiGameNotifications`  
**Package Path:** `D:\push-admin\packages\com.ess.multigame-notifications\`  
**pnpm Workspace Isolation:** Confirmed excluded from `D:\push-admin\pnpm-workspace.yaml`  
**Phase B Acceptance Status:** **PASSED (Core UPM Build, Dual-Adapter C#/Java Compilation & 24/24 Automated Checks)**

---

## 1. Architecture Summary

`com.ess.multigame-notifications` implements a decoupled dual-adapter push notification package reusable across all 17 approved ESS Unity Android games without modifying gameplay, monetization, analytics, or OAuth flows:

1. **Adapter A (Default on Android) — `AndroidNativeFidPushProvider`:**
   - Backed by `Runtime/Android/ESSAndroidNotificationBridge.java` + `Runtime/Android/ESSFirebaseMessagingService.java` + `Runtime/Android/proguard-ess-notifications.pro`.
   - Zero `androidx.*` dependency requirement (uses standard Android SDK API 23+/26+/33+ APIs to avoid AndroidX conflicts across Unity 2022.3 and Unity 6 projects).
   - Reads `<meta-data android:name="firebase_messaging_installation_id_enabled" />` at runtime:
     - When `true` (`firebase-messaging >= 25.1.0` / BoM `35.3.0` → `26.0.3`): invokes `FirebaseMessaging.getInstance().register()` reflectively (never calling disabled `getToken()`), receives `onRegistered(String installationId)` / `onUnregistered(...)`, and tags identity explicitly as `ESSRegistrationType.Fid` (`"FID"`).
     - When `false` or absent (older Firebase Android SDKs): invokes `getToken()` / `onNewToken(String token)` and tags identity explicitly as `ESSRegistrationType.FcmToken` (`"FCM_TOKEN"`).
     - Buffers cold-start registrations in memory + `SharedPreferences` so early `onRegistered(fid)` callbacks firing before Unity scene startup are never lost.
2. **Adapter B (Optional) — `FirebaseUnitySdkPushProvider` (`#if ESS_FIREBASE_UNITY_SDK`):**
   - Verified against Firebase Unity SDK `v14.3.0` (Dec 16, 2026): C# `Firebase.Messaging.FirebaseMessaging` exposes `TokenReceived` (`TokenReceivedEventArgs`) rather than C# `RegistrationReceived`.
   - Honestly emits `ESSRegistrationType.FcmToken` (`"FCM_TOKEN"`) under `ESS_FIREBASE_UNITY_SDK`; reserves `ESSRegistrationType.Fid` (`"FID"`) strictly behind `#if ESS_FIREBASE_UNITY_SDK_FID` for future Unity C# SDK releases exposing native FID callbacks. **Never mislabels an FCM registration token as an FID.**
3. **Editor Safety Provider — `EditorNoOpPushProvider`:**
   - Prevents fake registrations or crashes in Unity Editor Play Mode.
4. **Zero Embedded Secrets & Strict Runtime Identity Verification:**
   - Derives Android package identity at runtime (`Context.getPackageName()` / `Application.identifier`) and halts initialization (`PACKAGE_MISMATCH`) if it disagrees with `ESSNotificationSettings.ExpectedPackageName`.
   - Supports pluggable `IESSAttestationProvider` (Firebase App Check / Google Play Integrity) so zero static HMAC secrets or service-account private keys ever enter Unity or APKs.
   - Enforces HTTPS in Release builds, versioned payload parsing (`schemaVersion == "1"`), SSRF/unsafe-scheme deep-link rejection, and reserved non-push prefix protection (e.g., `carromclash://oauth`).

---

## 2. Complete Package File Inventory (31 Files)

| Category | Relative Path inside `packages/com.ess.multigame-notifications/` |
| :--- | :--- |
| **UPM Root (3)** | `package.json`, `README.md`, `CHANGELOG.md` |
| **Runtime C# (14)** | `Runtime/ESSMultiGameNotifications.asmdef`, `Runtime/Core/ESSNotificationManager.cs`, `Runtime/Core/ESSNotificationInitializer.cs`, `Runtime/Core/ESSNotificationSettings.cs`, `Runtime/Core/ESSFirebaseService.cs`, `Runtime/Core/ESSInstallationRegistrar.cs`, `Runtime/Models/ESSInstallationRegistration.cs`, `Runtime/Models/ESSNotificationPayload.cs`, `Runtime/Models/ESSNotificationResult.cs`, `Runtime/Networking/ESSNotificationApiClient.cs`, `Runtime/Handlers/ESSForegroundNotificationHandler.cs`, `Runtime/Handlers/ESSNotificationOpenHandler.cs`, `Runtime/Utilities/ESSNotificationLogger.cs`, `Runtime/Utilities/ESSJsonCodec.cs` *(1 `.asmdef` + 13 `.cs`)* |
| **Android Bridge (3)** | `Runtime/Android/ESSAndroidNotificationBridge.java`, `Runtime/Android/ESSFirebaseMessagingService.java`, `Runtime/Android/proguard-ess-notifications.pro` |
| **Editor Tooling (3)** | `Editor/ESSMultiGameNotifications.Editor.asmdef`, `Editor/ESSNotificationValidator.cs`, `Editor/ESSNotificationSettingsEditor.cs` |
| **Tests (4)** | `Tests/Editor/ESSMultiGameNotifications.Tests.Editor.asmdef`, `Tests/Editor/ESSNotificationValidatorTests.cs`, `Tests/Runtime/ESSMultiGameNotifications.Tests.Runtime.asmdef`, `Tests/Runtime/ESSNotificationRuntimeTests.cs` |
| **Documentation (4)** | `Documentation/INSTALLATION.md`, `Documentation/CONFIGURATION.md`, `Documentation/ARCHITECTURE.md`, `Documentation/TROUBLESHOOTING.md` |

---

## 3. Observed Build, Compile & Automated Test Evidence

All verification builds ran strictly into isolated conversation scratch storage (`scratch/ess-pkg-verify/`), leaving zero build artifacts inside `D:\push-admin`.

| Verification Gate | Exact Toolchain / Command Basis | Result |
| :--- | :--- | :--- |
| **UPM & ASMDEF JSON Schema** | PowerShell `ConvertFrom-Json` on `package.json` + 4 `.asmdef` files | **PASS (5/5 valid JSON)** |
| **C# Runtime Assembly (Default)** | Unity `6000.3.29f1` Roslyn `csc.dll` `/langversion:9.0 /warn:4 /warnaserror+` | **PASS (13 files, 0 errors, 0 warnings)** |
| **C# Editor Assembly** | Unity `6000.3.29f1` Roslyn `csc.dll` `/warnaserror+` against `UnityEditor.CoreModule.dll` | **PASS (2 files, 0 errors, 0 warnings)** |
| **C# Editor & Runtime Test Assemblies** | Unity `6000.3.29f1` Roslyn `csc.dll` `/define:UNITY_INCLUDE_TESTS /warnaserror+` | **PASS (0 errors, 0 warnings)** |
| **C# Optional Unity SDK Branch (`ESS_FIREBASE_UNITY_SDK`)** | Roslyn `/define:ESS_FIREBASE_UNITY_SDK /warnaserror+` | **PASS (0 errors, 0 warnings)** |
| **C# Future Unity FID Branch (`ESS_FIREBASE_UNITY_SDK_FID`)** | Roslyn `/define:ESS_FIREBASE_UNITY_SDK /define:ESS_FIREBASE_UNITY_SDK_FID /warnaserror+` | **PASS (0 errors, 0 warnings)** |
| **Android Java Bridge (BoM `35.3.0` FID)** | Unity OpenJDK 17 `javac -source 17 -target 17 -Xlint:unchecked` + `android-35/android.jar` + FID stubs | **PASS (0 errors, 0 unchecked warnings)** |
| **Android Java Bridge (Legacy `24.x` Token)** | Unity OpenJDK 17 `javac -source 17 -target 17 -Xlint:unchecked` + `android-35/android.jar` + legacy stubs | **PASS (0 errors, 0 unchecked warnings)** |
| **Editor Unit Tests (`ESSNotificationValidatorTests`)** | Executed via .NET 6 runner loading Unity `nunit.framework.dll` | **PASS (11/11 tests passed)** |
| **Runtime Unit Tests (`ESSNotificationRuntimeTests`)** | Executed via .NET 6 runner loading Unity `nunit.framework.dll` | **PASS (12/12 tests passed)** |
| **Real Vault 17-Game `google-services.json` Check** | Read-only run of `ESSNotificationValidator.ValidateGoogleServicesJson` across all 17 vault files | **PASS (17/17 single-client verified)** |
| **Package Secret & Credential Leak Scan** | Regex scan for PEM private keys, service-account fields, and real API keys | **PASS (0 matches outside synthetic test fixtures)** |

---

## 4. Defect Caught & Fixed During Phase B Testing

- **Unity `ScriptableObject` Overloaded `== null` Behavior in Headless CI:** During the first NUnit run, `ValidateSettingsAsset_CleartextHttpInRelease_Fails` and `ValidateSettingsAsset_PlaceholderAppId_Rejected` failed because `UnityEngine.Object.op_Equality` treats `FormatterServices.GetUninitializedObject` instances (without a native C++ `m_CachedPtr`) as `null`. Switching `ESSNotificationValidator` null guards to `ReferenceEquals(settings, null)` resolved the defect cleanly without breaking Unity Editor behavior (24/24 green on re-run).

---

## 5. Unverified / Deferred Items (Honestly Recorded)

- **Unity Editor Batchmode Import & Android APK Gradle Merge:** Not executed in Phase B (no Unity game project was touched in Phase B). Deferred to **Phase D (Block Grid Zen Pilot)**.
- **Physical Android Device Delivery / Permission / Deep-Link QA:** Deferred to **Phase D** (0 physical Android devices currently attached via `adb devices`).
- **Unity `.meta` Files:** Unity generates `.meta` files upon first Editor import in a writable local UPM checkout; before publishing via read-only Git UPM URL, `.meta` files should be committed alongside the package (with Android plugin importer flags enabled on `Runtime/Android/*.java`).
