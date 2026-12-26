using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Threading;
using System.Threading.Tasks;
using ESS.MultiGameNotifications.Models;
using ESS.MultiGameNotifications.Utilities;
using UnityEngine;

namespace ESS.MultiGameNotifications.Core
{
    /// <summary>
    /// Native iOS push provider backed by ESSiOSNotificationBridge.mm (UNUserNotificationCenter + FIRMessaging).
    /// Explicitly tags iOS push registrations as ESSRegistrationType.FcmToken (never mislabeled as Android FID).
    /// </summary>
    public sealed class ESSiOSPushProvider : IESSPushProvider
    {
        public string ProviderName => "iOSNativeFcmBridge";
        public bool IsAvailable => Application.platform == RuntimePlatform.IPhonePlayer && !Application.isEditor;

        public event Action<ESSProviderRegistration> RegistrationUpdated;
        public event Action<string> RegistrationRevoked;
        public event Action<ESSNotificationPayload> MessageReceived;
        public event Action<ESSNotificationPermissionState> PermissionChanged;

        private bool _initialized;

#if UNITY_IOS && !UNITY_EDITOR
        [DllImport("__Internal")]
        private static extern void ESS_iOS_Initialize(string unityGameObjectName, bool debugLogging);

        [DllImport("__Internal")]
        private static extern void ESS_iOS_RequestRegistration();

        [DllImport("__Internal")]
        private static extern string ESS_iOS_GetPermissionState();

        [DllImport("__Internal")]
        private static extern void ESS_iOS_RequestNotificationPermission();

        [DllImport("__Internal")]
        private static extern void ESS_iOS_PollPendingLaunchNotification();

        [DllImport("__Internal")]
        private static extern string ESS_iOS_GetRuntimeBundleId();
#endif

        public Task<ESSNotificationResult> InitializeAsync(
            ESSNotificationSettings settings,
            string unityCallbackGameObjectName,
            CancellationToken cancellationToken)
        {
            if (!IsAvailable)
            {
                return Task.FromResult(ESSNotificationResult.Fail(
                    "PLATFORM_UNSUPPORTED",
                    "iOSNativeFcmBridge runs on iOS devices only."));
            }

            try
            {
#if UNITY_IOS && !UNITY_EDITOR
                ESS_iOS_Initialize(unityCallbackGameObjectName, settings != null && settings.EnableDebugLogging);
#endif
                _initialized = true;
                return Task.FromResult(ESSNotificationResult.Ok("INITIALIZED", "iOS native notification bridge initialized."));
            }
            catch (Exception ex)
            {
                ESSNotificationLogger.Error($"Failed to initialize iOS bridge: {ex.Message}");
                return Task.FromResult(ESSNotificationResult.Fail("IOS_BRIDGE_INIT_FAILED", ex.Message));
            }
        }

        public Task<ESSNotificationResult> RequestRegistrationAsync(CancellationToken cancellationToken)
        {
            if (!_initialized || !IsAvailable)
            {
                return Task.FromResult(ESSNotificationResult.Fail("NOT_INITIALIZED", "iOS bridge is not initialized."));
            }

            try
            {
#if UNITY_IOS && !UNITY_EDITOR
                ESS_iOS_RequestRegistration();
#endif
                return Task.FromResult(ESSNotificationResult.Ok("REQUESTED", "Registration requested from iOS FIRMessaging."));
            }
            catch (Exception ex)
            {
                return Task.FromResult(ESSNotificationResult.Fail("REGISTRATION_REQUEST_FAILED", ex.Message, 0, true));
            }
        }

        public ESSNotificationPermissionState GetPermissionState()
        {
            if (!IsAvailable)
            {
                return ESSNotificationPermissionState.Unknown;
            }

            try
            {
#if UNITY_IOS && !UNITY_EDITOR
                return ParsePermission(ESS_iOS_GetPermissionState());
#else
                return ESSNotificationPermissionState.Unknown;
#endif
            }
            catch
            {
                return ESSNotificationPermissionState.Unknown;
            }
        }

        public void RequestNotificationPermission()
        {
            if (!IsAvailable)
            {
                return;
            }

            try
            {
#if UNITY_IOS && !UNITY_EDITOR
                ESS_iOS_RequestNotificationPermission();
#endif
            }
            catch (Exception ex)
            {
                ESSNotificationLogger.Warn($"Could not invoke iOS notification permission request: {ex.Message}");
            }
        }

        public void PollPendingLaunchNotification()
        {
            if (!_initialized || !IsAvailable)
            {
                return;
            }

            try
            {
#if UNITY_IOS && !UNITY_EDITOR
                ESS_iOS_PollPendingLaunchNotification();
#endif
            }
            catch (Exception ex)
            {
                ESSNotificationLogger.Warn($"Could not poll pending iOS launch notification: {ex.Message}");
            }
        }

        public string GetRuntimeIosBundleId()
        {
            if (!IsAvailable)
            {
                return Application.identifier;
            }

            try
            {
#if UNITY_IOS && !UNITY_EDITOR
                string bundleId = ESS_iOS_GetRuntimeBundleId();
                return string.IsNullOrWhiteSpace(bundleId) ? Application.identifier : bundleId;
#else
                return Application.identifier;
#endif
            }
            catch
            {
                return Application.identifier;
            }
        }

        public void HandleNativeRegistrationCallback(string jsonPayload)
        {
            if (string.IsNullOrWhiteSpace(jsonPayload))
            {
                return;
            }

            Dictionary<string, object> env = ESSJsonCodec.ParseObject(jsonPayload, out _);
            if (env == null)
            {
                return;
            }

            string identifier = ESSJsonCodec.GetString(env, "identifier");
            string registrationTypeRaw = ESSJsonCodec.GetString(env, "registrationType");
            if (string.IsNullOrWhiteSpace(identifier))
            {
                return;
            }

            // iOS FIRMessaging always issues FCM Registration Tokens; reject mislabeled types strictly.
            if (!string.Equals(registrationTypeRaw, "FCM_TOKEN", StringComparison.OrdinalIgnoreCase))
            {
                ESSNotificationLogger.Warn($"Ignoring iOS registration callback with unsupported registrationType '{registrationTypeRaw}'.");
                return;
            }

            RegistrationUpdated?.Invoke(new ESSProviderRegistration
            {
                Identifier = identifier.Trim(),
                RegistrationType = ESSRegistrationType.FcmToken,
                ProviderName = ProviderName,
                ReceivedAtUtc = DateTime.UtcNow.ToString("O")
            });
        }

        public void HandleNativeUnregistrationCallback(string reason)
        {
            RegistrationRevoked?.Invoke(string.IsNullOrWhiteSpace(reason) ? "IOS_UNREGISTERED" : reason);
        }

        public void HandleNativePermissionCallback(string rawState)
        {
            PermissionChanged?.Invoke(ParsePermission(rawState));
        }

        public void HandleNativeMessageCallback(string jsonPayload)
        {
            if (string.IsNullOrWhiteSpace(jsonPayload))
            {
                return;
            }

            Dictionary<string, object> env = ESSJsonCodec.ParseObject(jsonPayload, out _);
            if (env == null)
            {
                return;
            }

            var data = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            List<object> keys = ESSJsonCodec.GetArray(env, "keys");
            List<object> values = ESSJsonCodec.GetArray(env, "values");
            if (keys != null && values != null)
            {
                int count = Math.Min(keys.Count, values.Count);
                for (int i = 0; i < count; i++)
                {
                    string k = keys[i] as string;
                    if (!string.IsNullOrWhiteSpace(k))
                    {
                        data[k] = values[i] as string ?? string.Empty;
                    }
                }
            }

            string title = ESSJsonCodec.GetString(env, "title") ?? string.Empty;
            string body = ESSJsonCodec.GetString(env, "body") ?? string.Empty;
            bool foreground = ESSJsonCodec.GetBool(env, "foreground", false);
            bool openedFromTap = ESSJsonCodec.GetBool(env, "openedFromTap", false);

            if (ESSNotificationPayload.TryParse(
                data,
                title,
                body,
                foreground,
                openedFromTap,
                out ESSNotificationPayload parsed,
                out string err))
            {
                MessageReceived?.Invoke(parsed);
            }
            else
            {
                ESSNotificationLogger.Warn($"Dropped invalid iOS push payload: {err}");
            }
        }

        public void Dispose()
        {
            _initialized = false;
        }

        private static ESSNotificationPermissionState ParsePermission(string raw)
        {
            if (string.Equals(raw, "GRANTED", StringComparison.OrdinalIgnoreCase))
                return ESSNotificationPermissionState.Granted;
            if (string.Equals(raw, "DENIED", StringComparison.OrdinalIgnoreCase))
                return ESSNotificationPermissionState.Denied;
            if (string.Equals(raw, "NOT_DETERMINED", StringComparison.OrdinalIgnoreCase))
                return ESSNotificationPermissionState.NotDetermined;
            return ESSNotificationPermissionState.Unknown;
        }
    }
}
