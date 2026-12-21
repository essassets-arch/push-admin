using System;
using UnityEngine;

namespace ESS.MultiGameNotifications.Core
{
    public enum ESSPushProviderPreference
    {
        AutoDetect = 0,
        NativeAndroidFidBridge = 1,
        FirebaseUnitySdk = 2
    }

    public enum ESSPermissionPromptMode
    {
        ManualOnly = 0,
        PromptOnceOnFirstInit = 1
    }

    /// <summary>
    /// Per-game ScriptableObject configuration asset (`Assets/Resources/ESSNotificationSettings.asset`).
    /// Contains ONLY non-secret public configuration and validation metadata.
    /// NEVER place service-account JSON, private keys, or permanent server HMAC secrets in this asset.
    /// </summary>
    [CreateAssetMenu(
        fileName = "ESSNotificationSettings",
        menuName = "ESS Notifications/Notification Settings",
        order = 1)]
    public sealed class ESSNotificationSettings : ScriptableObject
    {
        [Header("Game Identity (Validated at Build & Runtime)")]
        [Tooltip("Human-readable game title used for diagnostics and channel descriptions.")]
        public string GameDisplayName = string.Empty;

        [Tooltip("Exact Android Application ID / package name (must match PlayerSettings.applicationIdentifier and google-services.json).")]
        public string ExpectedPackageName = string.Empty;

        [Tooltip("Central Firebase Project ID (expected: ess-multigame-notifications).")]
        public string ExpectedFirebaseProjectId = "ess-multigame-notifications";

        [Tooltip("Exact per-game Firebase Android App ID (mobilesdk_app_id from this game's google-services.json).")]
        public string ExpectedFirebaseAppId = string.Empty;

        [Header("Central Backend Connection (HTTPS Only in Release)")]
        [Tooltip("HTTPS base URL of the central ESS Push Notification backend (e.g. https://push-api.emperorsmartsolutions.com).")]
        public string BackendBaseUrl = string.Empty;

        [Tooltip("Registration API route path.")]
        public string RegistrationEndpointPath = "/api/v1/installations/register";

        [Tooltip("Revocation API route path.")]
        public string RevocationEndpointPath = "/api/v1/installations/revoke";

        [Tooltip("Telemetry event ingestion route path.")]
        public string TelemetryEndpointPath = "/api/v1/events/ingest";

        [Tooltip("Permits cleartext HTTP strictly inside Unity Editor or Development builds. Ignored in Release builds.")]
        public bool AllowCleartextHttpInDevBuilds = false;

        [Range(5, 60)]
        public int RequestTimeoutSeconds = 15;

        [Header("Feature & Provider Controls")]
        public bool EnableNotifications = true;
        public bool EnableBackendRegistration = true;
        public bool EnableTelemetryReporting = true;
        public bool EnableDebugLogging = false;
        public ESSPushProviderPreference ProviderPreference = ESSPushProviderPreference.AutoDetect;

        [Header("Production Attestation (Firebase App Check Play Integrity)")]
        [Tooltip("Uses native Android Firebase App Check Play Integrity provider automatically on Android when no custom attestation override is passed. Zero static secrets in APK/AAB.")]
        public bool EnablePlayIntegrityAppCheck = true;

        [Tooltip("Optional: permits DebugAppCheckProviderFactory strictly in debuggable Android builds. Strictly ignored in Release Play Store builds.")]
        public bool AllowDebugAppCheckInDevBuilds = false;

        [Header("Android 13+ Notification Permission & Channel")]
        public ESSPermissionPromptMode PermissionPromptMode = ESSPermissionPromptMode.ManualOnly;
        public string DefaultChannelId = "ess_general_alerts";
        public string DefaultChannelName = "Game Alerts & Rewards";
        public string DefaultChannelDescription = "Tournament starts, daily rewards, and special game announcements.";

        [Header("Deep-Link & Click URL Security Allowlist")]
        [Tooltip("Allowed custom URI schemes for push notification deep links (e.g. essgame, blockgrid, https). OAuth schemes like carromclash://oauth are never hijacked.")]
        public string[] AllowedDeepLinkSchemes = new[] { "essgame", "https" };

        [Tooltip("When enabled, tapping an Image + Clickable URL notification carrying a validated public https:// webpage opens it automatically in the device browser.")]
        public bool AutoOpenHttpsClickUrls = true;

        [Tooltip("Optional prefixes reserved for authentication/OAuth callbacks that push routing must never consume.")]
        public string[] ReservedNonPushDeepLinkPrefixes = new[] { "carromclash://oauth" };

        [Header("Offline Retry Policy")]
        [Range(1, 8)]
        public int MaxRetryAttempts = 5;

        [Range(2, 60)]
        public float InitialRetryDelaySeconds = 5f;

        [Range(30, 900)]
        public float MaxRetryDelaySeconds = 300f;

        public bool ValidateBasicFields(out string error)
        {
            if (string.IsNullOrWhiteSpace(GameDisplayName))
            {
                error = "GameDisplayName is empty.";
                return false;
            }

            if (string.IsNullOrWhiteSpace(ExpectedPackageName) || !ExpectedPackageName.Contains("."))
            {
                error = "ExpectedPackageName must be a valid Android package identifier.";
                return false;
            }

            if (string.IsNullOrWhiteSpace(ExpectedFirebaseAppId) || !ExpectedFirebaseAppId.Contains(":android:"))
            {
                error = "ExpectedFirebaseAppId must be a valid Firebase Android App ID (1:<projectNumber>:android:<hash>).";
                return false;
            }

            if (string.IsNullOrWhiteSpace(DefaultChannelId))
            {
                error = "DefaultChannelId is required.";
                return false;
            }

            error = null;
            return true;
        }
    }
}
