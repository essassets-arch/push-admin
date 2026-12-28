using System;
using System.Collections.Generic;
using ESS.MultiGameNotifications.Utilities;

namespace ESS.MultiGameNotifications.Models
{
    /// <summary>
    /// Strictly distinguishes Firebase Installation IDs (FIDs) from legacy FCM Registration Tokens.
    /// Never cast or relabel an FCM token as an FID.
    /// </summary>
    public enum ESSRegistrationType
    {
        Unknown = 0,
        Fid = 1,
        FcmToken = 2
    }

    public enum ESSNotificationPermissionState
    {
        Unknown = 0,
        NotDetermined = 1,
        Granted = 2,
        Denied = 3
    }

    /// <summary>
    /// Normalized registration identity emitted by an IESSPushProvider.
    /// </summary>
    [Serializable]
    public sealed class ESSProviderRegistration
    {
        public string Identifier;
        public ESSRegistrationType RegistrationType;
        public string ProviderName;
        public string ReceivedAtUtc;

        public bool IsValid =>
            !string.IsNullOrWhiteSpace(Identifier) &&
            RegistrationType != ESSRegistrationType.Unknown;
    }

    /// <summary>
    /// Wire contract sent to the central ESS Push Notification backend.
    /// Never includes service-account credentials or static HMAC secrets.
    /// </summary>
    [Serializable]
    public sealed class ESSInstallationRegistration
    {
        public string installationUuid;
        public string packageName;
        public string firebaseProjectId;
        public string firebaseAppId;
        public string installationId;
        public string registrationType;
        public string platform;
        public string appVersion;
        public string osVersion;
        public string deviceModel;
        public string locale;
        public string timezone;
        public string notificationPermission;

        public static string RegistrationTypeToWireValue(ESSRegistrationType type)
        {
            switch (type)
            {
                case ESSRegistrationType.Fid:
                    return "FID";
                case ESSRegistrationType.FcmToken:
                    return "FCM_TOKEN";
                default:
                    return "UNKNOWN";
            }
        }

        public static string PermissionToWireValue(ESSNotificationPermissionState state)
        {
            switch (state)
            {
                case ESSNotificationPermissionState.Granted:
                    return "GRANTED";
                case ESSNotificationPermissionState.Denied:
                    return "DENIED";
                case ESSNotificationPermissionState.NotDetermined:
                    return "NOT_DETERMINED";
                default:
                    return "UNKNOWN";
            }
        }

        public string ToJson()
        {
            var dict = new Dictionary<string, object>(13)
            {
                ["installationUuid"] = installationUuid ?? string.Empty,
                ["packageName"] = packageName ?? string.Empty,
                ["firebaseProjectId"] = firebaseProjectId ?? string.Empty,
                ["firebaseAppId"] = firebaseAppId ?? string.Empty,
                ["installationId"] = installationId ?? string.Empty,
                ["registrationType"] = registrationType ?? "UNKNOWN",
                ["platform"] = platform ?? "ANDROID",
                ["appVersion"] = appVersion ?? "1.0.0",
                ["osVersion"] = osVersion ?? string.Empty,
                ["deviceModel"] = deviceModel ?? string.Empty,
                ["locale"] = locale ?? "en",
                ["timezone"] = timezone ?? "Asia/Kolkata",
                ["notificationPermission"] = notificationPermission ?? "UNKNOWN"
            };
            return ESSJsonCodec.SerializeObject(dict);
        }

        public static ESSInstallationRegistration FromJson(string json)
        {
            Dictionary<string, object> obj = ESSJsonCodec.ParseObject(json, out _);
            if (obj == null)
            {
                return null;
            }

            return new ESSInstallationRegistration
            {
                installationUuid = ESSJsonCodec.GetString(obj, "installationUuid") ?? string.Empty,
                packageName = ESSJsonCodec.GetString(obj, "packageName") ?? string.Empty,
                firebaseProjectId = ESSJsonCodec.GetString(obj, "firebaseProjectId") ?? string.Empty,
                firebaseAppId = ESSJsonCodec.GetString(obj, "firebaseAppId") ?? string.Empty,
                installationId = ESSJsonCodec.GetString(obj, "installationId") ?? string.Empty,
                registrationType = ESSJsonCodec.GetString(obj, "registrationType") ?? "UNKNOWN",
                platform = ESSJsonCodec.GetString(obj, "platform") ?? "ANDROID",
                appVersion = ESSJsonCodec.GetString(obj, "appVersion") ?? "1.0.0",
                osVersion = ESSJsonCodec.GetString(obj, "osVersion") ?? string.Empty,
                deviceModel = ESSJsonCodec.GetString(obj, "deviceModel") ?? string.Empty,
                locale = ESSJsonCodec.GetString(obj, "locale") ?? "en",
                timezone = ESSJsonCodec.GetString(obj, "timezone") ?? "Asia/Kolkata",
                notificationPermission = ESSJsonCodec.GetString(obj, "notificationPermission") ?? "UNKNOWN"
            };
        }
    }

    /// <summary>
    /// Telemetry event contract reported back to the central backend when a notification
    /// is genuinely received, displayed, or opened on the device.
    /// </summary>
    [Serializable]
    public sealed class ESSNotificationTelemetryEvent
    {
        public string campaignId;
        public string installationUuid;
        public string packageName;
        public string eventType;
        public string notificationId;
        public string payloadVersion;
        public string occurredAtUtc;

        public string ToJson()
        {
            var dict = new Dictionary<string, object>(7)
            {
                ["campaignId"] = campaignId ?? string.Empty,
                ["installationUuid"] = installationUuid ?? string.Empty,
                ["packageName"] = packageName ?? string.Empty,
                ["eventType"] = eventType ?? string.Empty,
                ["payloadVersion"] = payloadVersion ?? "1",
                ["occurredAtUtc"] = occurredAtUtc ?? string.Empty
            };
            if (!string.IsNullOrWhiteSpace(notificationId))
            {
                dict["notificationId"] = notificationId.Trim();
            }
            return ESSJsonCodec.SerializeObject(dict);
        }

        public static ESSNotificationTelemetryEvent FromJson(string json)
        {
            Dictionary<string, object> obj = ESSJsonCodec.ParseObject(json, out _);
            if (obj == null) return null;
            return new ESSNotificationTelemetryEvent
            {
                campaignId = ESSJsonCodec.GetString(obj, "campaignId") ?? string.Empty,
                installationUuid = ESSJsonCodec.GetString(obj, "installationUuid") ?? string.Empty,
                packageName = ESSJsonCodec.GetString(obj, "packageName") ?? string.Empty,
                eventType = ESSJsonCodec.GetString(obj, "eventType") ?? string.Empty,
                notificationId = ESSJsonCodec.GetString(obj, "notificationId") ?? string.Empty,
                payloadVersion = ESSJsonCodec.GetString(obj, "payloadVersion") ?? "1",
                occurredAtUtc = ESSJsonCodec.GetString(obj, "occurredAtUtc") ?? string.Empty
            };
        }
    }

    /// <summary>
    /// Lightweight session heartbeat contract updating verified player activity timestamps
    /// regardless of notification permission state.
    /// </summary>
    [Serializable]
    public sealed class ESSInstallationHeartbeat
    {
        public string installationUuid;
        public string appVersion;
        public string sdkVersion;
        public string permissionStatus;
        public string timezone;

        public string ToJson()
        {
            var dict = new Dictionary<string, object>(5)
            {
                ["installationUuid"] = installationUuid ?? string.Empty,
                ["appVersion"] = appVersion ?? "1.0.0",
                ["sdkVersion"] = sdkVersion ?? "1.4.1",
                ["permissionStatus"] = permissionStatus ?? "UNKNOWN",
                ["timezone"] = timezone ?? "Asia/Kolkata"
            };
            return ESSJsonCodec.SerializeObject(dict);
        }
    }
}
