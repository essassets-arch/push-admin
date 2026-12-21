# Changelog — `com.ess.multigame-notifications`

All notable changes to the reusable ESS Multi-Game Push Notification Unity UPM package are recorded here.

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
