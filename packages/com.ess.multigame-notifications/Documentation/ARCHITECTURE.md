# Architecture, FID Lifecycle, Permissions & Callbacks

## 1. Dual-Adapter Architecture

`ESS.MultiGameNotifications` isolates every Unity game from Firebase SDK churn through `IESSPushProvider`:

```text
Unity Game (Zero Gameplay Coupling)
        |
        v
ESSNotificationManager (MonoBehaviour + Main-Thread ConcurrentQueue)
  |-- ESSNotificationInitializer (Runtime package check + 1-time permission prompt)
  |-- ESSInstallationRegistrar (UUID + Fingerprint dedupe + Offline queue + Backoff)
  |-- ESSNotificationApiClient (HTTPS-only + Pluggable IESSAttestationProvider)
  |-- ESSForegroundNotificationHandler (LRU dedupe, zero duplicate system alerts)
  |-- ESSNotificationOpenHandler (Background/Terminated taps + Deep-link allowlist)
  `-- ESSFirebaseService (Dual-Adapter Provider Resolver)
        |-- [Default on Android] AndroidNativeFidPushProvider
        |     `-- ESSAndroidNotificationBridge.java + ESSFirebaseMessagingService.java
        |           |-- FID Mode (firebase_messaging_installation_id_enabled = true,
        |           |     firebase-messaging >= 25.1.0 / BoM 35.3.0 -> 26.0.3):
        |           |     FirebaseMessaging.register() -> onRegistered(fid) -> "FID"
        |           `-- Legacy Token Mode (manifest flag false/absent):
        |                 FirebaseMessaging.getToken() / onNewToken(tok) -> "FCM_TOKEN"
        |
        |-- [Optional behind #if ESS_FIREBASE_UNITY_SDK] FirebaseUnitySdkPushProvider
        |     |-- Verified Firebase Unity SDK v14.3.0 (Dec 2026):
        |     |     Uses TokenReceived / GetTokenAsync() -> explicitly tagged "FCM_TOKEN"
        |     `-- Future SDK behind #if ESS_FIREBASE_UNITY_SDK_FID:
        |           Uses RegistrationReceived / RegisterAsync() -> tagged "FID"
        |
        `-- [Unity Editor / Non-Android] EditorNoOpPushProvider
              `-- Safe no-op (never sends fake registrations or crashes Play Mode)
```

### Verified SDK Compatibility Facts (Live-Checked December 2026)

1. **Firebase Android BoM `35.3.0` (`firebase-messaging:26.0.3`):**
   - `firebase-messaging >= 25.1.0` introduced `FirebaseMessaging.register()`, `onRegistered(String installationId)`, and `onUnregistered(...)` gated by `<meta-data android:name="firebase_messaging_installation_id_enabled" android:value="true" />`.
   - Enabling that metadata flag **disables `getToken()` and `deleteToken()` app-wide**. `ESSAndroidNotificationBridge` inspects that manifest flag at runtime and **never** calls `getToken()` when FID mode is enabled.
2. **Firebase Unity SDK `v14.3.0` (Dec 16, 2026):**
   - Ships Android BoM `35.3.0` natively, but its C# `Firebase.Messaging.FirebaseMessaging` wrapper still exposes `TokenReceived` (`TokenReceivedEventArgs`) rather than C# `RegistrationReceived`.
   - Therefore `FirebaseUnitySdkPushProvider` honestly tags Unity SDK tokens as `ESSRegistrationType.FcmToken` (`"FCM_TOKEN"`) and reserves `ESSRegistrationType.Fid` (`"FID"`) strictly for genuine FID callbacks (`AndroidNativeFidPushProvider` or future `#if ESS_FIREBASE_UNITY_SDK_FID`). **An FCM registration token is never labeled as an FID.**

---

## 2. Complete FID Lifecycle & Token-Refresh Handling

1. **App Cold Start (Before Unity Scene Ready):**
   - Android's `FirebaseInitProvider` starts Firebase automatically. If `ESSFirebaseMessagingService.onRegistered(fid)` fires before Unity loads, `ESSAndroidNotificationBridge` caches `(fid, "FID")` in memory and `SharedPreferences` (`ess_multigame_notifications_bridge`).
2. **Unity Initialization (`ESSNotificationManager` → `ESSNotificationInitializer`):**
   - Validates `ESSNotificationSettings` basic fields.
   - Reads the OS-verified Android package name via `Context.getPackageName()` and checks exact equality against `ExpectedPackageName`. On non-Editor builds, a mismatch halts initialization (`PACKAGE_MISMATCH`) so no device can register under another game.
   - Calls `ESSAndroidNotificationBridge.initialize(...)` (creates the Android 8+ notification channel and immediately flushes any buffered cold-start registration/revocation).
   - Flushes any pending offline backend registration persisted from a prior session.
   - Calls `requestRegistration()` → invokes `FirebaseMessaging.register()` (FID mode) or `getToken()` (legacy mode).
3. **Deduplicated Backend Sync (`ESSInstallationRegistrar`):**
   - Generates one persistent random `installationUuid` (UUID v4 — **zero hardware IDs**).
   - Computes a deterministic fingerprint over `(installationUuid, packageName, firebaseAppId, registrationType, installationId, appVersion, notificationPermission)`.
   - If the fingerprint matches the last synced fingerprint, duplicate POSTs are suppressed (`DEDUPLICATED`).
   - Whenever the **FID rotates**, the **FCM token refreshes**, the **app version updates**, or **notification permission state changes**, the fingerprint changes and triggers an immediate backend sync.
4. **Offline Persistence & Bounded Backoff Retry:**
   - Before attempting HTTP, the serialized payload is saved to persistent local storage (`ess_notif_pending_reg_v1`).
   - Transient failures (`0`/network error, `408`, `429`, `5xx`) retry up to `MaxRetryAttempts` using exponential backoff (`InitialRetryDelaySeconds * 2^(attempt-1)`) with `±20%` jitter, capped at `MaxRetryDelaySeconds`.
   - Permanent `4xx` errors (e.g., `400`, `401`, `403`) stop immediately without wasting battery/bandwidth.
   - On next app resume (`OnApplicationPause(false)`) or cold restart, `FlushPendingRegistrationAsync` retries automatically until synced.
5. **Unregistration & Reinstall Cleanup:**
   - When `ESSFirebaseMessagingService.onUnregistered(...)` fires, the bridge clears its cached identifier and emits `OnNativeRegistrationRevoked`.
   - `ESSInstallationRegistrar.HandleUnregisteredAsync` clears local sync fingerprints and sends `POST /api/v1/installations/revoke` to deactivate the installation cleanly.

---

## 3. Android 13+ Notification Permission Flow

- **Android 12 and below (API ≤ 32):** No runtime dialog needed; `getNotificationPermissionState()` checks `NotificationManager.areNotificationsEnabled()` (`GRANTED` vs `DENIED` if disabled in system settings).
- **Android 13+ (API 33+):**
  - Requires `<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />` in `AndroidManifest.xml`.
  - Permission state is tracked independently of Firebase registration (`GRANTED`, `DENIED`, `NOT_DETERMINED`, `UNKNOWN`). **Firebase FID registration still succeeds even if the player denies notification permission** — the backend accurately records `notificationPermission = "DENIED"`.
  - Default `PermissionPromptMode = PromptOnceOnFirstInit`: prompts automatically once on first app launch (no player login required), or switch to `ManualOnly` to call `ESSNotificationManager.Instance.RequestNotificationPermission()` at a custom moment.
  - `TryPromptPermissionOnce()` enforces a strict **at-most-once** prompt guard (`ess_notif_perm_prompted_v1`) and never nags a player who previously denied permission.
  - When the player answers the prompt or resumes the game (`OnApplicationFocus(true)` / `OnApplicationPause(false)`), `ESSNotificationManager` detects any OS permission change immediately, raises `OnPermissionChanged`, and re-syncs the updated permission state (`GRANTED` / `DENIED`) to the backend.

---

## 4. Notification Callbacks & Deduplication Across All 3 App States

| App State | Message Delivery Path | System Tray Alert | Unity Callback Raised |
| :--- | :--- | :--- | :--- |
| **Foreground** | `ESSFirebaseMessagingService.onMessageReceived` detects `IMPORTANCE_FOREGROUND` → forwards JSON via `UnitySendMessage("OnNativeMessageReceived")` | **Suppressed** (zero duplicate tray popup!) | `ESSNotificationManager.OnForegroundNotification` (deduplicated via bounded LRU cache) + telemetry `notification_received` |
| **Background (Notification+Data)** | Android/FCM displays system tray notification automatically; player tap delivers extras via Activity `Intent` | Displayed once by Android OS | `OnApplicationPause(false)` → `dispatchPendingLaunchNotification()` → `OnNotificationOpened` + `OnDeepLinkRequested` + telemetry `notification_opened` |
| **Background (Data-Only)** | `onMessageReceived` posts one channel notification with `PendingIntent` carrying extras + `ess_opened_from_tap=true` | Displayed once by `ESSAndroidNotificationBridge` (skipped silently if API 33+ permission denied) | On tap: `OnNotificationOpened` + `OnDeepLinkRequested` + telemetry `notification_opened` |
| **Terminated (Cold Start Tap)** | Player taps notification → launches main Unity Activity with Intent extras → `ESSNotificationInitializer` invokes `PollPendingLaunchNotification()` after init | Displayed once while app was terminated | `OnNotificationOpened` + `OnDeepLinkRequested` (Intent extras cleared & deduplicated so screen rotation/resume never re-fires!) |

### Payload Validation & Deep-Link Isolation

- Enforces `schemaVersion == "1"`. Unsupported schema versions are dropped safely.
- Deep links must match `AllowedDeepLinkSchemes` and pass syntax + SSRF checks (`javascript:`, `intent:`, `file:`, `data:`, `content:`, `https://127.0.0.1`, `https://10.*`, `https://192.168.*` are all rejected).
- Reserved non-push prefixes (such as `carromclash://oauth`) are strictly ignored by `ESSNotificationOpenHandler` so game OAuth/authentication flows are never interfered with.
