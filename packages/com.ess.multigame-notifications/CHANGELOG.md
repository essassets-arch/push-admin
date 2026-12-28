# Changelog — `com.ess.multigame-notifications`

All notable changes to the reusable ESS Multi-Game Push Notification Unity UPM package are recorded here.

## [1.4.1] — 2026-12-28

### Changed
- **Auto-Prompt Default on First Launch (`PromptOnceOnFirstInit`):** `ESSNotificationSettings.PermissionPromptMode` now defaults to `ESSPermissionPromptMode.PromptOnceOnFirstInit` (preserving enum values `ManualOnly = 0`, `PromptOnceOnFirstInit = 1` for backward compatibility) so every new or updated Android 13+ and iOS game prompts automatically once at startup without requiring player login or extra boilerplate.

### Fixed
- **Zero-Login First-Launch Android 13–17 Permission Sync Race:**
  - `ESSAndroidNotificationBridge.getNotificationPermissionState()` no longer prematurely reports `DENIED` while the Android 13+ `POST_NOTIFICATIONS` system dialog is still open on screen (`sPermissionPromptInFlight` returns `NOT_DETERMINED` until the player responds).
  - Added `ESSAndroidNotificationBridge.notifyHostFocusRegained()` plus `OnApplicationFocus(bool hasFocus)` in `ESSNotificationManager` and lightweight 2s/5s post-prompt UI checks so tapping **Allow** on translucent Android 13–17 dialogs immediately syncs `GRANTED` to `/api/v1/installations/register` — even on a player's very first guest session without logging in.
  - If a player taps **Allow** before initial Firebase registration returns, `HandleProviderPermissionChanged` proactively triggers `RequestRegistrationAsync()` so the device is never missed.
- **SDK Wire Header & Tests:** Bumped `X-ESS-SDK-Version` to `1.4.1` and added NUnit coverage for guest (no-login) `NOT_DETERMINED → GRANTED` immediate registration sync.

## [1.4.0] — 2026-12-27

### Added
- **Session Activity Heartbeats (`POST /api/v1/installations/heartbeat`):**
  - Added `HeartbeatEndpointPath` and `SessionHeartbeatIntervalMinutes` (default `15`) to `ESSNotificationSettings`.
  - Added `ESSInstallationHeartbeat`, `ESSNotificationApiClient.SendHeartbeatAsync`, and throttled `ESSInstallationRegistrar.SendSessionHeartbeatAsync`.
  - `ESSNotificationManager` now sends a verified session heartbeat on initialization and throttled on app resume (`OnApplicationPause(false)`), even when the registration fingerprint is unchanged or notification permission is `DENIED`, fixing under-counted active players across all games.
- **Complete Foreground, Background, Terminated & Offline Notification Telemetry:**
  - Added `notificationId` propagation on `ESSNotificationTelemetryEvent` (matching backend `POST /api/v1/events/ingest`).
  - Added bounded offline telemetry retry queue (`20` events in `PlayerPrefs`) in `ESSInstallationRegistrar.SendOrQueueTelemetryAsync` / `FlushPendingTelemetryAsync`, flushed automatically on startup and resume with backend idempotency (`campaignId:installationId:eventType`).
  - `ESSNotificationManager` now reports both `notification_received` and `notification_displayed` on foreground arrival and `notification_opened` (with `notificationId`) on notification taps.
  - Added native Android background/terminated telemetry (`ESSAndroidNotificationBridge.configureNativeTelemetry` + `reportNativeTelemetryAsync`) so `ESSFirebaseMessagingService.onMessageReceived` and `postSystemNotification` record `notification_received` and `notification_displayed` off the main thread over HTTPS even when Unity is not running.
  - Updated `Documentation/IOS_RICH_NOTIFICATIONS.md` with iOS `UNNotificationServiceExtension` delivery receipt reporting (paired with always-on `mutable-content: 1` from the central backend).
- **SDK Wire Header & Tests:** Bumped `X-ESS-SDK-Version` header to `1.4.0` and added 3 NUnit runtime tests covering heartbeats (including permission-denied devices), throttling, offline telemetry queue recovery, and `notificationId` serialization.

## [1.3.0] — 2026-12-26

### Added
- **Full Native iOS Push Notifications & Apple App Check (`App Attest` / `DeviceCheck`):**
  - Added Objective-C++ native iOS plugin (`Runtime/Plugins/iOS/ESSiOSNotificationBridge.h` & `.mm`) handling `UNUserNotificationCenter`, `FIRMessaging` token acquisition (`FCM_TOKEN`), foreground banner presentation, cold-start/background tap payloads (preserving `notificationType`, `imageUrl`, `clickUrl`, `deepLink`, `campaignId`, `fcm_options.image`), and `FIRAppCheck` (`FIRAppAttestProvider` on iOS 14+ real devices with `FIRDeviceCheckProvider` fallback).
  - Added `ESSiOSPushProvider` (`IESSPushProvider`) and `ESSiOSAppCheckAttestationProvider` (`IESSAttestationProvider`), automatically selected on `RuntimePlatform.IPhonePlayer` by `ESSFirebaseService` and `ESSNotificationManager` with zero changes to Android behavior.
  - Extended `ESSNotificationSettings` with optional `ExpectedIosBundleId` (defaults to `ExpectedPackageName`), `ExpectedIosFirebaseAppId`, `AppleTeamId`, `EnableAppleAppCheck`, and `AutoGenerateIosPodfile`.
  - Added `ESSiOSPostProcessBuild` (`Editor/ESSiOSPostProcessBuild.cs`) to automatically embed `Assets/Plugins/iOS/GoogleService-Info.plist`, enable `Push Notifications` + `remote-notification` background mode, add `-ObjC`, and inject `Firebase/Messaging` + `Firebase/AppCheck` pods idempotently into Xcode `Podfile`.
  - Extended `ESSNotificationValidator` with XXE-safe `ValidateGoogleServiceInfoPlist`, `ValidateIosProjectSetup`, `ESSIosPushPreprocessValidator`, and forbidden `.p8` APNs key scanning in `Assets/`.
  - Bumped `X-ESS-SDK-Version` header to `1.3.0` and added dedicated iOS EditMode & PlayMode NUnit tests.

## [1.2.0] — 2026-12-22

### Added
- **Rich Notification Types (`TEXT`, `IMAGE`, `IMAGE_URL`):**
  - Added bounded HTTPS `Bitmap` download and `BigPictureStyle` rendering in `ESSAndroidNotificationBridge.java` for foreground/custom Android notifications.
  - Added `AutoOpenHttpsClickUrls` support in `ESSNotificationOpenHandler.cs` for `IMAGE_URL` webpage redirects alongside custom in-game deep links.
  - Added `Documentation/IOS_RICH_NOTIFICATIONS.md` Notification Service Extension guide.

## [1.1.0] — 2026-12-18

### Added
- **Native Android Firebase App Check (Play Integrity) Integration:**
  - Added reflection-safe `initializeAppCheck(boolean)` and asynchronous `requestAppCheckToken(requestId, forceRefresh)` to `ESSAndroidNotificationBridge.java`, using `PlayIntegrityAppCheckProviderFactory` by default (zero static secrets in APKs/AABs; Debug provider strictly gated behind `FLAG_DEBUGGABLE` + explicit opt-in).
  - Added `ESSAndroidAppCheckAttestationProvider` implementing `IESSAttestationProvider` with expiry-buffered JWT caching, zero raw-JWT logging, and automatic wiring in `ESSNotificationManager` via `ESSNotificationSettings.EnablePlayIntegrityAppCheck`.
  - Updated `proguard-ess-notifications.pro` with `-keep` rules for `com.google.firebase.appcheck.*` and `PlayIntegrityAppCheckProviderFactory`.
- **Default FCM Notification Channel Metadata (`default_notification_channel_id`):**
  - `ESSAndroidNotificationBridge.initialize()` now reads `com.google.firebase.messaging.default_notification_channel_id` from `AndroidManifest.xml` metadata and ensures the matching Android 8+ notification channel is created.
  - Extended `ESSNotificationValidator` with `ValidateAndroidManifestContent(manifestXml, expectedDefaultChannelId)` and `ValidateMainGradleContent(mainGradleText, requirePlayIntegrityAppCheck, isReleaseBuild)`.
- **Expanded Automated Test Coverage:**
  - Added 4 new NUnit unit tests (total **27 NUnit tests**: 13 EditMode + 14 PlayMode) verifying App Check JWT acquisition/caching/expiry/redaction/failure handling, `default_notification_channel_id` metadata checks, and `firebase-appcheck-playintegrity` Gradle validation.
- **SDK Wire Header:** Bumped `X-ESS-SDK-Version` header to `1.1.0`.

## [1.0.0] — 2026-12-18

### Added
- **Dual-Adapter Push Architecture (`IESSPushProvider`):**
  - Default `AndroidNativeFidPushProvider` backed by `ESSAndroidNotificationBridge.java` and `ESSFirebaseMessagingService.java`, supporting official Firebase Android BoM `35.3.0` (`firebase-messaging:26.0.3` / `>= 25.1.0`) FID registration (`onRegistered`, `onUnregistered`, `FirebaseMessaging.register()`) AND clean legacy `FCM_TOKEN` mode (`onNewToken`, `getToken()`) with strict `ESSRegistrationType` typing.
  - Optional `FirebaseUnitySdkPushProvider` compiled behind `#if ESS_FIREBASE_UNITY_SDK` (and `#if ESS_FIREBASE_UNITY_SDK_FID` forward-compatibility gate), never mislabeling FCM tokens as FIDs.
  - Safe `EditorNoOpPushProvider` preventing fake registrations in Unity Editor Play Mode.
- **Core Runtime Components (`ESS.MultiGameNotifications`):**
  - `ESSNotificationManager`, `ESSNotificationInitializer`, `ESSInstallationRegistrar`, `ESSNotificationSettings`, `ESSNotificationApiClient` (HTTPS-enforced + pluggable `IESSAttestationProvider`), `ESSForegroundNotificationHandler`, `ESSNotificationOpenHandler`, `ESSNotificationLogger` (redacted), and IL2CPP-safe `ESSJsonCodec`.
- **Editor Tooling (`ESS.MultiGameNotifications.Editor`):**
  - `ESSNotificationValidator` (`google-services.json` single-client/project/package/appId validation, forbidden service-account/private-key asset scanner, AndroidManifest audit, Android `IPreprocessBuildWithReport` guard) and `ESSNotificationSettingsEditor` custom Inspector.
- **Android R8 / ProGuard Rules:**
  - `Runtime/Android/proguard-ess-notifications.pro` preserving JNI bridge, `ESSFirebaseMessagingService`, and reflective `FirebaseMessaging.register()`.
- **Automated Test Suites (`Tests/Editor` & `Tests/Runtime`):**
  - 23 deterministic NUnit tests covering validator isolation, secret-leak detection, FID vs FCM token typing, deduplication, backoff retries, offline recovery, package mismatch blocking, permission once-only prompting, payload schema checks, and reserved OAuth deep-link protection (`carromclash://oauth`).
- **Complete UPM Documentation (`Documentation/`):**
  - `INSTALLATION.md` (including prepared-but-unapplied `Block Grid Zen` pilot guide), `CONFIGURATION.md`, `ARCHITECTURE.md`, and `TROUBLESHOOTING.md`.
