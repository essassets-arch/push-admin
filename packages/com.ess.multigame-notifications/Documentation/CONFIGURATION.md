# Configuration Reference (`ESSNotificationSettings`)

Every game configures push notifications through one non-secret `ScriptableObject` asset placed at:

`Assets/Resources/ESSNotificationSettings.asset`

> **Security Rule:** Never store Firebase service-account JSON, private keys, API admin secrets, or static HMAC signing keys inside `ESSNotificationSettings.asset` or any Unity scene/script.

---

## 1. ScriptableObject Field Reference

| Section | Field | Description |
| :--- | :--- | :--- |
| **Game Identity** | `GameDisplayName` | Human-readable game name used for diagnostics and channel descriptions. |
| | `ExpectedPackageName` | Exact Android `applicationId`. Validated at build time (`ESSNotificationValidator`) and runtime (`Context.getPackageName()`). Any mismatch halts registration to prevent cross-game leakage. |
| | `ExpectedFirebaseProjectId` | Central Firebase project ID (`ess-multigame-notifications`). |
| | `ExpectedFirebaseAppId` | Exact per-game `mobilesdk_app_id` from the game's single-client `google-services.json`. |
| **Backend Connection** | `BackendBaseUrl` | HTTPS base URL of the central ESS NestJS backend. Cleartext `http://` is blocked in Release builds. |
| | `RegistrationEndpointPath` | Default `/api/v1/installations/register` (overridable if Phase C introduces a new route version). |
| | `RevocationEndpointPath` | Default `/api/v1/installations/revoke`. |
| | `TelemetryEndpointPath` | Default `/api/v1/events/ingest`. |
| | `AllowCleartextHttpInDevBuilds` | Permits `http://` ONLY in Unity Editor or Development builds. Ignored in Release builds. |
| | `RequestTimeoutSeconds` | HTTP timeout (`5`–`60` seconds, default `15`). |
| **Controls** | `EnableNotifications` | Master runtime switch. |
| | `EnableBackendRegistration` | Controls backend installation synchronization. |
| | `EnableTelemetryReporting` | Sends truthful `notification_received` and `notification_opened` telemetry events when `campaignId` is present. |
| | `EnableDebugLogging` | Enables verbose diagnostics with automatic FID/token redaction (`abcd...wxyz (len=N)`). |
| | `ProviderPreference` | `AutoDetect` (default: Native Android FID Bridge on Android, No-Op in Editor), `NativeAndroidFidBridge`, or `FirebaseUnitySdk` (requires `ESS_FIREBASE_UNITY_SDK`). |
| **Android 13+ / iOS Permission & Channel** | `PermissionPromptMode` | `PromptOnceOnFirstInit` (default: automatically prompts once on first launch, no player login required) or `ManualOnly` (invoke `RequestNotificationPermission()` manually). |
| | `DefaultChannelId` | Android 8+ notification channel ID (default `ess_general_alerts`). |
| | `DefaultChannelName` | Visible channel name in Android App Notification Settings. |
| | `DefaultChannelDescription` | Visible channel description. |
| **Deep-Link Allowlist** | `AllowedDeepLinkSchemes` | URI schemes permitted from push notifications (default `["essgame", "https"]`). Private/loopback HTTPS IPs and unsafe schemes (`javascript:`, `intent:`, `file:`, `data:`, `content:`) are always blocked. |
| | `ReservedNonPushDeepLinkPrefixes` | Prefixes reserved for authentication/OAuth callbacks (default `["carromclash://oauth"]`) that push routing will never consume. |
| **Offline Retry Policy** | `MaxRetryAttempts` | Bounded retry attempts per sync burst (`1`–`8`, default `5`). |
| | `InitialRetryDelaySeconds` | Base exponential backoff delay (`2`–`60s`, default `5s`), plus ±20% jitter. |
| | `MaxRetryDelaySeconds` | Upper cap on backoff delay (`30`–`900s`, default `300s`). |

---

## 2. Gradle Compatibility Matrix Across Unity Versions

**Never blindly copy Gradle templates or force AGP 9.1.1 / Firebase BoM 35.3.0 onto older Unity versions.** Select dependency versions matching each game's existing Unity Editor + Gradle/AGP baseline:

| Game Unity Baseline | Typical AGP / Gradle | Recommended Firebase Messaging Setup | Registration Mode |
| :--- | :--- | :--- | :--- |
| **Unity 6 (`6000.3.x` / `6000.6.x`)** | AGP `8.7+` – `9.1.1` / Gradle `8.11+` – `9.3.1` | `firebase-bom:35.3.0` (`firebase-messaging:26.0.3`) + `firebase_messaging_installation_id_enabled = true` | **FID (`registrationType = "FID"`)** |
| **Unity `2022.3 LTS` (legacy AGP `7.x`)** | AGP `7.1` – `7.4` / Gradle `7.2` – `7.5` | Match highest `firebase-bom` compatible with `compileSdk`/AGP. Enable `firebase_messaging_installation_id_enabled = true` ONLY when resolved `firebase-messaging >= 25.1.0`; otherwise leave omitted so the bridge transparently uses `FCM_TOKEN`. | **FID** (if `>= 25.1.0`) or **FCM_TOKEN** (explicitly typed) |

---

## 3. R8 / ProGuard Configuration (`minifyRelease = true`)

For games that enable R8 code shrinking in Release builds (such as FLIPORA), append the rules from:

`Runtime/Android/proguard-ess-notifications.pro`

to the game's custom `Assets/Plugins/Android/proguard-user.txt` so JNI static methods on `ESSAndroidNotificationBridge`, `ESSFirebaseMessagingService`, and reflective `FirebaseMessaging.register()` are preserved.

---

## 4. Phase C App Attestation Hook (`IESSAttestationProvider`)

To authenticate installation registration requests without embedding static HMAC secrets in APKs, implement `IESSAttestationProvider` (e.g., backed by Firebase App Check or Google Play Integrity) and pass it into `ESSNotificationManager.InitializeAsync(settings, attestationProvider)`:

```csharp
public sealed class PlayIntegrityAttestationProvider : IESSAttestationProvider
{
    public Task<ESSAttestationProof> GetAttestationProofAsync(string packageName, CancellationToken ct)
    {
        // Obtain ephemeral server-verifiable attestation token and return header + value
        return Task.FromResult(new ESSAttestationProof
        {
            HeaderName = "X-Firebase-AppCheck",
            TokenValue = ephemeralToken,
            ProviderType = "APP_CHECK"
        });
    }
}
```
