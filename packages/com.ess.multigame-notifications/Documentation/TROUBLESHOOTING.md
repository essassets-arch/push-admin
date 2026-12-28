# Troubleshooting Guide (`ESS.MultiGameNotifications`)

## 1. `FirebaseMessaging.getToken()` Fails with "API Disabled"
- **Cause:** `<meta-data android:name="firebase_messaging_installation_id_enabled" android:value="true" />` disables `getToken()` and `deleteToken()` process-wide in `firebase-messaging >= 25.1.0`.
- **Fix:** Ensure `ESSNotificationSettings.ProviderPreference` is set to `AutoDetect` or `NativeAndroidFidBridge` (NOT legacy token mode) and that no third-party SDK inside the game is still invoking `FirebaseMessaging.getToken()`. If a legacy SDK requires `getToken()`, remove `firebase_messaging_installation_id_enabled` from that game's manifest so `ESSAndroidNotificationBridge` cleanly uses `FCM_TOKEN` mode until the third-party SDK supports FID.

## 2. `FirebaseMessaging.register() method not found` Warning in Logcat
- **Cause:** `firebase_messaging_installation_id_enabled = true` is set in `AndroidManifest.xml`, but the Gradle build resolved an older `firebase-messaging` library (`< 25.1.0`).
- **Fix:** Upgrade `mainTemplate.gradle` to `implementation platform('com.google.firebase:firebase-bom:35.3.0')` + `implementation 'com.google.firebase:firebase-messaging'` (on AGP 8/9), OR remove `firebase_messaging_installation_id_enabled` on older Unity 2022.3 / AGP 7 projects to operate honestly in `FCM_TOKEN` mode.

## 3. Build Fails with `GS_MULTI_CLIENT_VIOLATION` or `GS_PACKAGE_MISMATCH`
- **Cause:** `Assets/Plugins/Android/google-services.json` either contains multiple games or belongs to a different game package ID.
- **Fix:** Copy ONLY the game's verified single-client `google-services.json` from `C:\Users\SYSTEM3\.ess-vault\push-firebase\per-game\<game_slug>\google-services.json` and re-run **Tools → ESS Notifications → Validate Push Setup**.

## 4. Build Fails with `FORBIDDEN_SERVICE_ACCOUNT_FILE` or `SECRET_LEAK_IN_GS`
- **Cause:** A Firebase Admin service-account JSON or private key was accidentally placed inside `Assets/`.
- **Fix:** Delete that file from `Assets/` immediately, confirm it was never committed to Git, and keep `firebase-service-account.json` strictly on the NestJS backend vault.

## 5. `PACKAGE_MISMATCH` Error at Android Runtime
- **Cause:** `ESSNotificationSettings.ExpectedPackageName` does not match Android's actual `Context.getPackageName()`.
- **Fix:** Update `ExpectedPackageName` in `Assets/Resources/ESSNotificationSettings.asset` to match **Project Settings → Player → Android → Identification → Package Name** exactly (case-sensitive, never alter the game's live Play Store package ID!).

## 6. `INSECURE_ENDPOINT` or Cleartext Traffic Blocked on Device
- **Cause:** `BackendBaseUrl` uses `http://` in a Release build, OR the game's `AndroidManifest.xml` enforces `android:usesCleartextTraffic="false"` (e.g., Block Grid Zen).
- **Fix:** Configure a TLS-secured `https://` backend domain in `ESSNotificationSettings.BackendBaseUrl`. Never relax `usesCleartextTraffic="false"` in production APKs.

## 7. R8 / ProGuard Strips Bridge Methods in Release Builds (`NoSuchMethodError` / JNI Warning)
- **Cause:** `minifyRelease = true` obfuscated or stripped `com.ess.notifications.ESSAndroidNotificationBridge` or `ESSFirebaseMessagingService`.
- **Fix:** Include all rules from `Runtime/Android/proguard-ess-notifications.pro` in the game's `Assets/Plugins/Android/proguard-user.txt`.

## 8. Notifications Do Not Appear on Android 13+ (API 33+)
- **Cause:** `POST_NOTIFICATIONS` permission was not declared in `AndroidManifest.xml`, `PermissionPromptMode` was overridden to `ManualOnly` without calling `RequestNotificationPermission()`, or was denied by the player.
- **Fix:**
  1. Confirm `<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />` is in `AndroidManifest.xml`.
  2. Keep the default `PermissionPromptMode = PromptOnceOnFirstInit` (or call `ESSNotificationManager.Instance.RequestNotificationPermission()` if using `ManualOnly`).
  3. Inspect `ESSNotificationManager.Instance.GetDiagnosticsSnapshot()` — if `PermissionState == Denied`, guide the player cleanly to Android App Notification Settings only if they tap an in-game "Enable Notifications" toggle.

## 9. Checking Live Diagnostics Safely (Zero Secret Leakage)
Call `ESSNotificationManager.Instance.GetDiagnosticsSnapshot()` in a QA overlay or debug command to verify:
- `ActiveProviderName` (`AndroidNativeFidBridge` vs `FirebaseUnitySdk` vs `EditorNoOp`)
- `PackageIdentityMatched` (`true`)
- `RegistrationType` (`Fid` vs `FcmToken`)
- `MaskedIdentifier` (always redacted: `abcd...wxyz (len=N)`)
- `RegisteredWithBackend`, `LastRegistrationUtc`, `PendingRetryAttempts`, `LastError`
