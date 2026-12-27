# ESS Multi-Game Push SDK `v1.4.0` — Portable Drop-In Upgrade & Setup Guide

> **Use this kit on ANY Windows or Mac build machine** (zero secrets inside — safe to copy over USB, Drive, or Git).  
> **Central Backend (Live):** `https://push-api.emperorsmartsolutions.com`  
> **Admin Panel (Live):** `https://push.emperorsmartsolutions.com`

---

## What's New in SDK `v1.4.0`

1. **Accurate Active Players (`24h / 7d / 30d`):** Automatically sends a lightweight throttled session heartbeat (`POST /api/v1/installations/heartbeat`) on app launch and resume (every 15 minutes), even when registration is already up to date or the player denied notifications.
2. **Reliable Delivery & Click Tracking:**
   - Foreground pushes record both `notification_received` and `notification_displayed`.
   - Notification taps record `notification_opened` with exact `notificationId` (and open `IMAGE_URL` `https://` links cleanly).
   - **Offline Telemetry Queue:** Events captured while offline or right at cold launch are persisted in `PlayerPrefs` (up to 20 events) and flushed automatically when connectivity returns (backend deduplicates cleanly by `campaignId:installationId:eventType`).
   - **Native Android Background/Terminated Telemetry:** `ESSFirebaseMessagingService.java` and `ESSAndroidNotificationBridge.java` report `notification_received` and `notification_displayed` off the main thread over HTTPS even when Unity is not running.
   - **iOS `UNNotificationServiceExtension` Support:** Backend now attaches `mutable-content: 1` to every iOS notification (`TEXT`, `IMAGE`, and `IMAGE_URL`) — see `com.ess.multigame-notifications/Documentation/IOS_RICH_NOTIFICATIONS.md` for the ready-to-paste Swift extension.
3. **100% Backward-Compatible:** All new fields have production defaults — upgrading an existing game requires **zero breaking code changes**.

---

## Scenario A — Upgrading an Existing Integrated Game (e.g., Carrom Clash, InkClash, Block Grid Zen)

**Time required: ~3 minutes · Zero changes to gameplay, ads, `google-services.json`, `GoogleService-Info.plist`, Gradle, Manifest, or keystores.**

1. Unzip `ESS_Push_SDK_v1.4.0_Portable_Kit.zip` on your build PC/Mac.
2. Locate the `com.ess.multigame-notifications` folder referenced by your game's `Packages/manifest.json`:
   ```json
   "com.ess.multigame-notifications": "file:../path/to/com.ess.multigame-notifications"
   ```
3. Replace that folder's contents with the new `com.ess.multigame-notifications/` (`v1.4.0`) folder from this kit.
4. Open the game in Unity and verify it compiles with **0 errors**.
5. *(Recommended for Android + iOS games like Carrom Clash):* In your game's `ESSGamePushBootstrap.cs`, confirm:
   - `settings.ProviderPreference = ESSPushProviderPreference.AutoDetect;`
   - `settings.HeartbeatEndpointPath = "/api/v1/installations/heartbeat";` *(already defaults to this in `v1.4.0`)*
   - `settings.AutoOpenHttpsClickUrls = true;` *(already defaults to this in `v1.4.0`)*
6. Run **Emperor → Push Notifications → 2. Validate Push Setup Or Throw**.
7. Bump `versionName` + `versionCode` (Android) / `CFBundleVersion` (iOS), build your signed `.aab` / Xcode archive, and upload to Google Play Internal Testing / TestFlight.
8. Verify on a real phone:
   - Open the updated game → confirm `sdkVersion` updates to **`1.4.0`** and `lastHeartbeatAt` populates in [Devices](https://push.emperorsmartsolutions.com/devices).
   - Send a single-game test notification from [Send Notification](https://push.emperorsmartsolutions.com/send) in foreground, background, and closed states → confirm tap opens the game and increments **Unique Clicks** on [Analytics](https://push.emperorsmartsolutions.com/analytics).

---

## Scenario B — Adding Push Notifications to a Game for the First Time

Follow **`MASTER_GAME_PUSH_INTEGRATION_GUIDE.md`** (Android + all 17–19 game constants) and **`IOS_PUSH_SETUP_GUIDE.md`** (iOS APNs + App Attest + Xcode postprocessor), both included inside this kit:

1. Reference `com.ess.multigame-notifications` (`v1.4.0`) in `Packages/manifest.json`.
2. Add the game's **own** `google-services.json` (`Assets/Plugins/Android/`) and/or `GoogleService-Info.plist` (`Assets/Plugins/iOS/`). *(Never share one game's Firebase config with another game!)*
3. Merge the 4 AndroidManifest blocks + Gradle Firebase lines (`firebase-bom:35.3.0`, `firebase-messaging`, `firebase-appcheck-playintegrity`, `google-services:4.6.0`) while preserving AdMob, UMP, audio, and signing configs.
4. Drop in `ESSGamePushBootstrap.cs` + `ESSGamePushEditorHelper.cs` with the game's exact 6 constants from Section 2 of `MASTER_GAME_PUSH_INTEGRATION_GUIDE.md`.
5. Validate, build, test on Internal Testing / TestFlight, then promote to Production.

---

## Security Reminders (Non-Negotiable)

- **NEVER** place `firebase-service-account.json`, `.p8` APNs keys, `.keystore`/`.jks` files, or plaintext passwords inside Unity `Assets/` or Git.
- **NEVER** reuse another game's `google-services.json` or `GoogleService-Info.plist`.
- **NEVER** modify existing AdMob App IDs, gameplay scenes, or release signing keys.
