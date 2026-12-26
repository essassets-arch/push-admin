using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using ESS.MultiGameNotifications.Models;
using ESS.MultiGameNotifications.Utilities;
using UnityEngine;

namespace ESS.MultiGameNotifications.Core
{
    /// <summary>
    /// Adapter interface decoupling ESS.MultiGameNotifications from any specific Firebase SDK version.
    /// Guarantees FID and legacy FCM Registration Tokens remain explicitly typed and never interchanged.
    /// </summary>
    public interface IESSPushProvider
    {
        string ProviderName { get; }
        bool IsAvailable { get; }

        event Action<ESSProviderRegistration> RegistrationUpdated;
        event Action<string> RegistrationRevoked;
        event Action<ESSNotificationPayload> MessageReceived;
        event Action<ESSNotificationPermissionState> PermissionChanged;

        Task<ESSNotificationResult> InitializeAsync(
            ESSNotificationSettings settings,
            string unityCallbackGameObjectName,
            CancellationToken cancellationToken);

        Task<ESSNotificationResult> RequestRegistrationAsync(CancellationToken cancellationToken);
        ESSNotificationPermissionState GetPermissionState();
        void RequestNotificationPermission();
        void PollPendingLaunchNotification();
        void Dispose();
    }

    /// <summary>
    /// Default Android push provider backed by ESSAndroidNotificationBridge.java &amp; ESSFirebaseMessagingService.java.
    /// Supports official Firebase Android BoM 35.3.0 (firebase-messaging 26.0.3) FID registration
    /// when `firebase_messaging_installation_id_enabled = true` AND cleanly handles FCM token mode
    /// on older Firebase Android SDKs without ever mislabeling an FCM token as an FID.
    /// </summary>
    public sealed class AndroidNativeFidPushProvider : IESSPushProvider
    {
        private const string BridgeClassName = "com.ess.notifications.ESSAndroidNotificationBridge";

        public string ProviderName => "AndroidNativeFidBridge";
        public bool IsAvailable => Application.platform == RuntimePlatform.Android && !Application.isEditor;

        public event Action<ESSProviderRegistration> RegistrationUpdated;
        public event Action<string> RegistrationRevoked;
        public event Action<ESSNotificationPayload> MessageReceived;
        public event Action<ESSNotificationPermissionState> PermissionChanged;

        private bool _initialized;

        public Task<ESSNotificationResult> InitializeAsync(
            ESSNotificationSettings settings,
            string unityCallbackGameObjectName,
            CancellationToken cancellationToken)
        {
            if (!IsAvailable)
            {
                return Task.FromResult(ESSNotificationResult.Fail(
                    "PLATFORM_UNSUPPORTED",
                    "AndroidNativeFidBridge runs on Android devices only."));
            }

            try
            {
                using (var bridge = new AndroidJavaClass(BridgeClassName))
                {
                    bridge.CallStatic(
                        "initialize",
                        unityCallbackGameObjectName,
                        settings.DefaultChannelId,
                        settings.DefaultChannelName,
                        settings.DefaultChannelDescription,
                        settings.EnableDebugLogging);
                }

                _initialized = true;
                return Task.FromResult(ESSNotificationResult.Ok("INITIALIZED", "Android native notification bridge initialized."));
            }
            catch (Exception ex)
            {
                ESSNotificationLogger.Error($"Failed to initialize Android bridge: {ex.Message}");
                return Task.FromResult(ESSNotificationResult.Fail("ANDROID_BRIDGE_INIT_FAILED", ex.Message));
            }
        }

        public Task<ESSNotificationResult> RequestRegistrationAsync(CancellationToken cancellationToken)
        {
            if (!_initialized || !IsAvailable)
            {
                return Task.FromResult(ESSNotificationResult.Fail("NOT_INITIALIZED", "Android bridge is not initialized."));
            }

            try
            {
                using (var bridge = new AndroidJavaClass(BridgeClassName))
                {
                    bridge.CallStatic("requestRegistration");
                }

                return Task.FromResult(ESSNotificationResult.Ok("REQUESTED", "Registration requested from Android FirebaseMessaging."));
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
                using (var bridge = new AndroidJavaClass(BridgeClassName))
                {
                    string raw = bridge.CallStatic<string>("getNotificationPermissionState");
                    return ParsePermission(raw);
                }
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
                using (var bridge = new AndroidJavaClass(BridgeClassName))
                {
                    bridge.CallStatic("requestNotificationPermission");
                }
            }
            catch (Exception ex)
            {
                ESSNotificationLogger.Warn($"Could not invoke Android notification permission request: {ex.Message}");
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
                using (var bridge = new AndroidJavaClass(BridgeClassName))
                {
                    bridge.CallStatic("dispatchPendingLaunchNotification");
                }
            }
            catch (Exception ex)
            {
                ESSNotificationLogger.Warn($"Could not poll pending Android launch notification: {ex.Message}");
            }
        }

        public string GetRuntimeAndroidPackageName()
        {
            if (!IsAvailable)
            {
                return Application.identifier;
            }

            try
            {
                using (var bridge = new AndroidJavaClass(BridgeClassName))
                {
                    string pkg = bridge.CallStatic<string>("getRuntimePackageName");
                    return string.IsNullOrWhiteSpace(pkg) ? Application.identifier : pkg;
                }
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

            ESSRegistrationType regType = ESSRegistrationType.Unknown;
            if (string.Equals(registrationTypeRaw, "FID", StringComparison.OrdinalIgnoreCase))
            {
                regType = ESSRegistrationType.Fid;
            }
            else if (string.Equals(registrationTypeRaw, "FCM_TOKEN", StringComparison.OrdinalIgnoreCase))
            {
                regType = ESSRegistrationType.FcmToken;
            }

            if (regType == ESSRegistrationType.Unknown)
            {
                ESSNotificationLogger.Warn("Ignoring native registration callback with unknown registrationType.");
                return;
            }

            RegistrationUpdated?.Invoke(new ESSProviderRegistration
            {
                Identifier = identifier.Trim(),
                RegistrationType = regType,
                ProviderName = ProviderName,
                ReceivedAtUtc = DateTime.UtcNow.ToString("O")
            });
        }

        public void HandleNativeUnregistrationCallback(string reason)
        {
            RegistrationRevoked?.Invoke(string.IsNullOrWhiteSpace(reason) ? "UNREGISTERED" : reason);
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
                ESSNotificationLogger.Warn($"Dropped invalid native push payload: {err}");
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

    /// <summary>
    /// Optional official Firebase Unity SDK v14.3.0 adapter compiled ONLY when scripting define
    /// `ESS_FIREBASE_UNITY_SDK` is enabled in PlayerSettings.
    /// Verified against Firebase Unity SDK v14.3.0 (Dec 2026): standard Unity C# API exposes
    /// `TokenReceived` (FCM_TOKEN). Only if `ESS_FIREBASE_UNITY_SDK_FID` is additionally defined
    /// on a future SDK exposing C# `RegistrationReceived` / `RegisterAsync()` will FID mode be used.
    /// NEVER mislabels an FCM registration token as an FID.
    /// </summary>
    public sealed class FirebaseUnitySdkPushProvider : IESSPushProvider
    {
        public string ProviderName => "FirebaseUnitySdk";
        public bool IsAvailable
        {
            get
            {
#if ESS_FIREBASE_UNITY_SDK
                return true;
#else
                return false;
#endif
            }
        }

#if ESS_FIREBASE_UNITY_SDK
        public event Action<ESSProviderRegistration> RegistrationUpdated;
        public event Action<ESSNotificationPayload> MessageReceived;
#else
        public event Action<ESSProviderRegistration> RegistrationUpdated { add { } remove { } }
        public event Action<ESSNotificationPayload> MessageReceived { add { } remove { } }
#endif
#if ESS_FIREBASE_UNITY_SDK && ESS_FIREBASE_UNITY_SDK_FID
        public event Action<string> RegistrationRevoked;
#else
        public event Action<string> RegistrationRevoked { add { } remove { } }
#endif
        public event Action<ESSNotificationPermissionState> PermissionChanged;

        public async Task<ESSNotificationResult> InitializeAsync(
            ESSNotificationSettings settings,
            string unityCallbackGameObjectName,
            CancellationToken cancellationToken)
        {
#if ESS_FIREBASE_UNITY_SDK
            try
            {
                var status = await Firebase.FirebaseApp.CheckAndFixDependenciesAsync();
                if (status != Firebase.DependencyStatus.Available)
                {
                    return ESSNotificationResult.Fail(
                        "FIREBASE_DEPENDENCIES_UNAVAILABLE",
                        $"Firebase dependencies unavailable: {status}");
                }

                var app = Firebase.FirebaseApp.DefaultInstance;
                if (app == null)
                {
                    return ESSNotificationResult.Fail(
                        "FIREBASE_DEFAULT_APP_MISSING",
                        "FirebaseApp.DefaultInstance failed to initialize.");
                }

                Firebase.Messaging.FirebaseMessaging.MessageReceived += HandleUnitySdkMessageReceived;
#if ESS_FIREBASE_UNITY_SDK_FID
                Firebase.Messaging.FirebaseMessaging.RegistrationReceived += HandleUnitySdkFidReceived;
                Firebase.Messaging.FirebaseMessaging.UnregistrationReceived += HandleUnitySdkUnregistered;
#else
                Firebase.Messaging.FirebaseMessaging.TokenReceived += HandleUnitySdkTokenReceived;
#endif
                return ESSNotificationResult.Ok("INITIALIZED", "Firebase Unity SDK initialized.");
            }
            catch (Exception ex)
            {
                return ESSNotificationResult.Fail("FIREBASE_UNITY_INIT_FAILED", ex.Message);
            }
#else
            await Task.CompletedTask;
            return ESSNotificationResult.Fail(
                "FIREBASE_UNITY_SDK_NOT_ENABLED",
                "Define ESS_FIREBASE_UNITY_SDK after importing official Firebase Unity SDK v14.3.0.");
#endif
        }

        public async Task<ESSNotificationResult> RequestRegistrationAsync(CancellationToken cancellationToken)
        {
#if ESS_FIREBASE_UNITY_SDK
            try
            {
#if ESS_FIREBASE_UNITY_SDK_FID
                await Firebase.Messaging.FirebaseMessaging.RegisterAsync();
                return ESSNotificationResult.Ok("FID_REGISTER_REQUESTED", "Requested FID registration via Firebase Unity SDK.");
#else
                string token = await Firebase.Messaging.FirebaseMessaging.GetTokenAsync();
                if (!string.IsNullOrWhiteSpace(token))
                {
                    RegistrationUpdated?.Invoke(new ESSProviderRegistration
                    {
                        Identifier = token.Trim(),
                        RegistrationType = ESSRegistrationType.FcmToken,
                        ProviderName = ProviderName,
                        ReceivedAtUtc = DateTime.UtcNow.ToString("O")
                    });
                }
                return ESSNotificationResult.Ok("FCM_TOKEN_FETCHED", "Obtained FCM registration token via Firebase Unity SDK.");
#endif
            }
            catch (Exception ex)
            {
                return ESSNotificationResult.Fail("FIREBASE_UNITY_REG_FAILED", ex.Message, 0, true);
            }
#else
            await Task.CompletedTask;
            return ESSNotificationResult.Fail("FIREBASE_UNITY_SDK_NOT_ENABLED", "ESS_FIREBASE_UNITY_SDK is not defined.");
#endif
        }

        public ESSNotificationPermissionState GetPermissionState()
        {
            return ESSNotificationPermissionState.Unknown;
        }

        public void RequestNotificationPermission()
        {
            // Android 13+ permission is handled cleanly by ESSAndroidNotificationBridge when present.
            PermissionChanged?.Invoke(GetPermissionState());
        }

        public void PollPendingLaunchNotification()
        {
            // Handled automatically via MessageReceived on Firebase Unity SDK.
        }

        public void Dispose()
        {
#if ESS_FIREBASE_UNITY_SDK
            Firebase.Messaging.FirebaseMessaging.MessageReceived -= HandleUnitySdkMessageReceived;
#if ESS_FIREBASE_UNITY_SDK_FID
            Firebase.Messaging.FirebaseMessaging.RegistrationReceived -= HandleUnitySdkFidReceived;
            Firebase.Messaging.FirebaseMessaging.UnregistrationReceived -= HandleUnitySdkUnregistered;
#else
            Firebase.Messaging.FirebaseMessaging.TokenReceived -= HandleUnitySdkTokenReceived;
#endif
#endif
        }

#if ESS_FIREBASE_UNITY_SDK
#if ESS_FIREBASE_UNITY_SDK_FID
        private void HandleUnitySdkFidReceived(object sender, Firebase.Messaging.RegistrationReceivedEventArgs e)
        {
            if (e == null || string.IsNullOrWhiteSpace(e.InstallationId)) return;
            RegistrationUpdated?.Invoke(new ESSProviderRegistration
            {
                Identifier = e.InstallationId.Trim(),
                RegistrationType = ESSRegistrationType.Fid,
                ProviderName = ProviderName,
                ReceivedAtUtc = DateTime.UtcNow.ToString("O")
            });
        }

        private void HandleUnitySdkUnregistered(object sender, EventArgs e)
        {
            RegistrationRevoked?.Invoke("UNITY_SDK_UNREGISTERED");
        }
#else
        private void HandleUnitySdkTokenReceived(object sender, Firebase.Messaging.TokenReceivedEventArgs e)
        {
            if (e == null || string.IsNullOrWhiteSpace(e.Token)) return;
            RegistrationUpdated?.Invoke(new ESSProviderRegistration
            {
                Identifier = e.Token.Trim(),
                RegistrationType = ESSRegistrationType.FcmToken,
                ProviderName = ProviderName,
                ReceivedAtUtc = DateTime.UtcNow.ToString("O")
            });
        }
#endif

        private void HandleUnitySdkMessageReceived(object sender, Firebase.Messaging.MessageReceivedEventArgs e)
        {
            if (e?.Message == null) return;
            var msg = e.Message;
            if (ESSNotificationPayload.TryParse(
                msg.Data,
                msg.Notification?.Title,
                msg.Notification?.Body,
                true,
                msg.NotificationOpened,
                out ESSNotificationPayload parsed,
                out string err))
            {
                MessageReceived?.Invoke(parsed);
            }
            else
            {
                ESSNotificationLogger.Warn($"Dropped invalid Firebase Unity SDK message: {err}");
            }
        }
#endif
    }

    /// <summary>
    /// Safe no-op provider for Unity Editor Play Mode / non-Android desktops so developers never
    /// send fake registrations or crash when testing gameplay in the Editor.
    /// </summary>
    public sealed class EditorNoOpPushProvider : IESSPushProvider
    {
        public string ProviderName => "EditorNoOp";
        public bool IsAvailable => true;

        public event Action<ESSProviderRegistration> RegistrationUpdated { add { } remove { } }
        public event Action<string> RegistrationRevoked { add { } remove { } }
        public event Action<ESSNotificationPayload> MessageReceived { add { } remove { } }
        public event Action<ESSNotificationPermissionState> PermissionChanged { add { } remove { } }

        public Task<ESSNotificationResult> InitializeAsync(
            ESSNotificationSettings settings,
            string unityCallbackGameObjectName,
            CancellationToken cancellationToken)
        {
            ESSNotificationLogger.Info("Running in Unity Editor / non-Android runtime: push registration is safely disabled (zero fake registrations).");
            return Task.FromResult(ESSNotificationResult.Ok("EDITOR_NOOP", "Editor safe no-op active."));
        }

        public Task<ESSNotificationResult> RequestRegistrationAsync(CancellationToken cancellationToken)
        {
            return Task.FromResult(ESSNotificationResult.Ok("EDITOR_NOOP", "Skipped in Editor."));
        }

        public ESSNotificationPermissionState GetPermissionState() => ESSNotificationPermissionState.Unknown;
        public void RequestNotificationPermission() { }
        public void PollPendingLaunchNotification() { }
        public void Dispose() { }
    }

    /// <summary>
    /// Factory &amp; service facade resolving the active dual-adapter push provider.
    /// </summary>
    public sealed class ESSFirebaseService
    {
        public IESSPushProvider ActiveProvider { get; private set; }
        public AndroidNativeFidPushProvider NativeAndroidProvider { get; private set; }
        public ESSiOSPushProvider NativeIosProvider { get; private set; }

        public IESSPushProvider ResolveProvider(
            ESSNotificationSettings settings,
            IESSPushProvider customOverride = null)
        {
            if (customOverride != null)
            {
                ActiveProvider = customOverride;
                NativeAndroidProvider = customOverride as AndroidNativeFidPushProvider;
                NativeIosProvider = customOverride as ESSiOSPushProvider;
                return ActiveProvider;
            }

            var pref = settings != null ? settings.ProviderPreference : ESSPushProviderPreference.AutoDetect;

            if (pref == ESSPushProviderPreference.FirebaseUnitySdk)
            {
                var unitySdk = new FirebaseUnitySdkPushProvider();
                if (unitySdk.IsAvailable)
                {
                    ActiveProvider = unitySdk;
                    return ActiveProvider;
                }
            }

            if (pref == ESSPushProviderPreference.NativeIosBridge)
            {
                var iosOnly = new ESSiOSPushProvider();
                if (iosOnly.IsAvailable)
                {
                    NativeIosProvider = iosOnly;
                    ActiveProvider = iosOnly;
                    return ActiveProvider;
                }
            }

            var androidNative = new AndroidNativeFidPushProvider();
            if (androidNative.IsAvailable)
            {
                NativeAndroidProvider = androidNative;
                ActiveProvider = androidNative;
                return ActiveProvider;
            }

            var iosNative = new ESSiOSPushProvider();
            if (iosNative.IsAvailable)
            {
                NativeIosProvider = iosNative;
                ActiveProvider = iosNative;
                return ActiveProvider;
            }

            if (pref == ESSPushProviderPreference.AutoDetect)
            {
                var unitySdk = new FirebaseUnitySdkPushProvider();
                if (unitySdk.IsAvailable)
                {
                    ActiveProvider = unitySdk;
                    return ActiveProvider;
                }
            }

            ActiveProvider = new EditorNoOpPushProvider();
            return ActiveProvider;
        }
    }
}
