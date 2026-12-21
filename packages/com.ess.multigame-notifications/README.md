# ESS Multi-Game Notifications (`com.ess.multigame-notifications`)

Reusable Unity Package Manager (UPM) package (`ESS.MultiGameNotifications`) providing centralized Firebase Cloud Messaging integration across all 17 approved Emperor Smart Solutions Android games without modifying gameplay, monetization, analytics, or OAuth flows.

## Key Capabilities

- **Dual-Adapter Push Architecture (`IESSPushProvider`):**
  - **Native Android Bridge (`AndroidNativeFidPushProvider`)**: Default Android provider backed by `ESSAndroidNotificationBridge.java` + `ESSFirebaseMessagingService.java`. Supports official Android Firebase Installation ID (**FID**) registration (`firebase-messaging >= 25.1.0` / BoM `35.3.0` with `firebase_messaging_installation_id_enabled = true`) **and** cleanly falls back to **FCM Token** mode (`onNewToken` / `getToken`) when running on older SDKs — **never mislabeling an FCM token as an FID**.
  - **Optional Firebase Unity SDK Adapter (`FirebaseUnitySdkPushProvider`)**: Enabled via scripting define `ESS_FIREBASE_UNITY_SDK` for games bundling official Firebase Unity SDK `v14.3.0` (`TokenReceived` → `FCM_TOKEN`; optional `ESS_FIREBASE_UNITY_SDK_FID` hook once official Unity C# SDK exposes FID callbacks).
- **Zero Embedded Secrets:** Never stores service-account JSON, private keys, or permanent server HMAC secrets in Unity C# or APKs. Supports pluggable `IESSAttestationProvider` (Play Integrity / Firebase App Check).
- **Strict Identity Isolation:** Derives and validates runtime Android `Application.identifier` against `ESSNotificationSettings.ExpectedPackageName` and the game's individual `Assets/Plugins/Android/google-services.json`.
- **Reliable Offline Recovery:** Persists pending registrations, suppresses duplicates, retries with bounded exponential backoff + jitter, and tracks notification permission state separately from Firebase registration state.
- **Safe Payload & Deep-Link Routing:** Versioned payload schema (`schemaVersion = 1`), deduplication cache, strict deep-link scheme allowlist, and non-destructive coexistence with existing game OAuth routes (such as `carromclash://oauth` or `inkclash://`).

## Documentation

- [Installation & Pilot Guide](Documentation/INSTALLATION.md)
- [Configuration Reference](Documentation/CONFIGURATION.md)
- [Architecture & Lifecycle](Documentation/ARCHITECTURE.md)
- [Troubleshooting](Documentation/TROUBLESHOOTING.md)
