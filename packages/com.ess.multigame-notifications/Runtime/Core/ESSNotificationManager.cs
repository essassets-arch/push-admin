using System;
using System.Collections.Concurrent;
using System.Threading;
using System.Threading.Tasks;
using ESS.MultiGameNotifications.Handlers;
using ESS.MultiGameNotifications.Models;
using ESS.MultiGameNotifications.Networking;
using ESS.MultiGameNotifications.Utilities;
using UnityEngine;

namespace ESS.MultiGameNotifications.Core
{
    /// <summary>
    /// Primary entry point for ESS.MultiGameNotifications.
    /// Drop onto a bootstrap object or call ESSNotificationManager.Initialize(settings) once at startup.
    /// Marshals native Android callbacks safely onto the Unity main thread and never blocks gameplay.
    /// </summary>
    public sealed class ESSNotificationManager : MonoBehaviour
    {
        public const string DefaultGameObjectName = "ESSNotificationManager";

        private static ESSNotificationManager _instance;
        public static ESSNotificationManager Instance => _instance;

        [SerializeField]
        private ESSNotificationSettings settings;

        [SerializeField]
        private bool autoInitializeOnStart = true;

        private readonly ConcurrentQueue<Action> _mainThreadQueue = new ConcurrentQueue<Action>();
        private CancellationTokenSource _cts;

        private ESSFirebaseService _firebaseService;
        private IESSPushProvider _provider;
        private ESSAndroidAppCheckAttestationProvider _nativeAppCheckProvider;
        private ESSiOSAppCheckAttestationProvider _nativeIosAppCheckProvider;
        private string _activeAttestationName = "None";
        private ESSNotificationApiClient _apiClient;
        private ESSInstallationRegistrar _registrar;
        private ESSNotificationInitializer _initializer;
        private ESSForegroundNotificationHandler _foregroundHandler;
        private ESSNotificationOpenHandler _openHandler;
        private ESSNotificationPermissionState _lastObservedPermission = ESSNotificationPermissionState.Unknown;

        public event Action<ESSProviderRegistration> OnRegistrationUpdated;
        public event Action<ESSNotificationResult> OnRegistrationFailed;
        public event Action<ESSNotificationPayload> OnForegroundNotification;
        public event Action<ESSNotificationPayload> OnNotificationOpened;
        public event Action<string, ESSNotificationPayload> OnDeepLinkRequested;
        public event Action<ESSNotificationPermissionState> OnPermissionChanged;

        public bool IsInitialized => _initializer != null && _initializer.IsInitialized;

        public static ESSNotificationManager EnsureInstance(
            ESSNotificationSettings config = null,
            bool autoInitialize = true)
        {
            if (_instance != null)
            {
                if (config != null && _instance.settings == null)
                {
                    _instance.settings = config;
                }
                return _instance;
            }

            var go = new GameObject(DefaultGameObjectName);
            DontDestroyOnLoad(go);
            _instance = go.AddComponent<ESSNotificationManager>();
            _instance.autoInitializeOnStart = autoInitialize;
            _instance.settings = config;
            return _instance;
        }

        private void Awake()
        {
            if (_instance != null && _instance != this)
            {
                Destroy(gameObject);
                return;
            }

            _instance = this;
            gameObject.name = DefaultGameObjectName;
            DontDestroyOnLoad(gameObject);
            _cts = new CancellationTokenSource();
        }

        private void Start()
        {
            if (!autoInitializeOnStart)
            {
                return;
            }

            if (settings == null)
            {
                settings = Resources.Load<ESSNotificationSettings>("ESSNotificationSettings");
            }

            if (settings != null)
            {
                _ = InitializeAsync(settings);
            }
            else
            {
                ESSNotificationLogger.Warn("ESSNotificationSettings asset not found in Resources; call InitializeAsync(settings) explicitly.");
            }
        }

        private void Update()
        {
            while (_mainThreadQueue.TryDequeue(out Action action))
            {
                try
                {
                    action?.Invoke();
                }
                catch (Exception ex)
                {
                    ESSNotificationLogger.Error($"Notification callback error: {ex.Message}");
                }
            }
        }

        private void OnApplicationPause(bool pauseStatus)
        {
            if (!pauseStatus && IsInitialized)
            {
                NotifyAndroidHostFocusRegained();
                SyncObservedPermissionChangeIfNeeded();

                // Check for any notification tap intent, flush pending registrations/telemetry, and send throttled session heartbeat
                _provider?.PollPendingLaunchNotification();
                _ = _registrar?.FlushPendingRegistrationAsync(_cts.Token);
                _ = _registrar?.FlushPendingTelemetryAsync(_cts.Token);
                _ = SendSessionHeartbeatSafeAsync(force: false);
            }
        }

        private void OnApplicationFocus(bool hasFocus)
        {
            if (hasFocus && IsInitialized)
            {
                // Android 13+ translucent notification permission popups often fire OnApplicationFocus(true)
                // without firing OnApplicationPause(false) — detect Allow/Deny immediately so guest and
                // logged-in players alike sync GRANTED on their very first session!
                NotifyAndroidHostFocusRegained();
                SyncObservedPermissionChangeIfNeeded();
            }
        }

        private void SyncObservedPermissionChangeIfNeeded()
        {
            ESSNotificationPermissionState currentPerm = GetPermissionState();
            if (currentPerm != _lastObservedPermission)
            {
                _lastObservedPermission = currentPerm;
                HandleProviderPermissionChanged(currentPerm);
            }
        }

        private static void NotifyAndroidHostFocusRegained()
        {
            if (Application.platform != RuntimePlatform.Android || Application.isEditor)
            {
                return;
            }
            try
            {
                using (var bridge = new AndroidJavaClass("com.ess.notifications.ESSAndroidNotificationBridge"))
                {
                    bridge.CallStatic("notifyHostFocusRegained");
                }
            }
            catch
            {
                // Safe no-op if native bridge is absent in Editor or non-Android builds
            }
        }

        private void OnDestroy()
        {
            if (_instance == this)
            {
                _instance = null;
            }

            _cts?.Cancel();
            _cts?.Dispose();
            if (_provider != null)
            {
                _provider.RegistrationUpdated -= HandleProviderRegistrationUpdated;
                _provider.RegistrationRevoked -= HandleProviderRegistrationRevoked;
                _provider.MessageReceived -= HandleProviderMessageReceived;
                _provider.PermissionChanged -= HandleProviderPermissionChanged;
                _provider.Dispose();
            }
        }

        public async Task<ESSNotificationResult> InitializeAsync(
            ESSNotificationSettings config,
            IESSAttestationProvider attestationProvider = null,
            IESSPushProvider customProviderOverride = null,
            IESSNotificationHttpTransport customTransportOverride = null)
        {
            if (config == null)
            {
                return ESSNotificationResult.Fail("SETTINGS_NULL", "ESSNotificationSettings is required.");
            }

            settings = config;
            ESSNotificationLogger.DebugLoggingEnabled = settings.EnableDebugLogging;

            _firebaseService = new ESSFirebaseService();
            _provider = _firebaseService.ResolveProvider(settings, customProviderOverride);

            IESSAttestationProvider effectiveAttestation = attestationProvider;
            _nativeAppCheckProvider = null;
            _nativeIosAppCheckProvider = null;

            bool isIosRuntime = Application.platform == RuntimePlatform.IPhonePlayer && !Application.isEditor;

            if (effectiveAttestation == null && isIosRuntime && settings.EnableAppleAppCheck)
            {
                // Register Apple App Check factory BEFORE FIRApp.configure runs in _provider.InitializeAsync
                _nativeIosAppCheckProvider = new ESSiOSAppCheckAttestationProvider(
                    allowDebugInDebugBuild: settings.AllowDebugAppCheckInDevBuilds);
                bool iosAppCheckReady = _nativeIosAppCheckProvider.EnsureInitialized();
                effectiveAttestation = _nativeIosAppCheckProvider;
                _activeAttestationName = iosAppCheckReady
                    ? _nativeIosAppCheckProvider.ActiveProviderName
                    : "AppAttestPending";
            }
            else if (effectiveAttestation == null && !isIosRuntime && settings.EnablePlayIntegrityAppCheck)
            {
                _nativeAppCheckProvider = new ESSAndroidAppCheckAttestationProvider(
                    allowDebugInDebuggableBuild: settings.AllowDebugAppCheckInDevBuilds);
                bool appCheckReady = _nativeAppCheckProvider.EnsureInitialized();
                effectiveAttestation = _nativeAppCheckProvider;
                _activeAttestationName = appCheckReady
                    ? _nativeAppCheckProvider.ActiveProviderName
                    : "PlayIntegrityPending";
            }
            else if (effectiveAttestation != null)
            {
                _nativeAppCheckProvider = effectiveAttestation as ESSAndroidAppCheckAttestationProvider;
                _nativeIosAppCheckProvider = effectiveAttestation as ESSiOSAppCheckAttestationProvider;
                _activeAttestationName = effectiveAttestation.GetType().Name;
                if (_nativeAppCheckProvider != null)
                {
                    _nativeAppCheckProvider.EnsureInitialized();
                    _activeAttestationName = _nativeAppCheckProvider.ActiveProviderName;
                }
                else if (_nativeIosAppCheckProvider != null)
                {
                    _nativeIosAppCheckProvider.EnsureInitialized();
                    _activeAttestationName = _nativeIosAppCheckProvider.ActiveProviderName;
                }
                else if (isIosRuntime && settings.EnableAppleAppCheck)
                {
                    var iosProbe = new ESSiOSAppCheckAttestationProvider(settings.AllowDebugAppCheckInDevBuilds);
                    if (iosProbe.EnsureInitialized())
                    {
                        _activeAttestationName = $"{_activeAttestationName} (AppCheck:{iosProbe.ActiveProviderName})";
                    }
                }
                else if (!isIosRuntime && settings.EnablePlayIntegrityAppCheck)
                {
                    // Initialize native App Check factory cleanly in background for startup readiness diagnostics
                    // without overriding an explicitly supplied development attestation provider.
                    var probe = new ESSAndroidAppCheckAttestationProvider(settings.AllowDebugAppCheckInDevBuilds);
                    if (probe.EnsureInitialized())
                    {
                        _activeAttestationName = $"{_activeAttestationName} (AppCheck:{probe.ActiveProviderName})";
                    }
                }
            }
            else
            {
                _activeAttestationName = "None";
            }

            _apiClient = new ESSNotificationApiClient(
                settings.BackendBaseUrl,
                settings.RegistrationEndpointPath,
                settings.RevocationEndpointPath,
                settings.TelemetryEndpointPath,
                settings.AllowCleartextHttpInDevBuilds,
                settings.RequestTimeoutSeconds,
                customTransportOverride,
                effectiveAttestation,
                heartbeatPath: settings.HeartbeatEndpointPath);

            _registrar = new ESSInstallationRegistrar(settings, _apiClient);
            _registrar.ScopedCredentialUpdated += _ => SyncNativeTelemetryBridgeConfig();
            _foregroundHandler = new ESSForegroundNotificationHandler();
            _openHandler = new ESSNotificationOpenHandler(settings);
            _initializer = new ESSNotificationInitializer(settings, _provider, _registrar);

            _foregroundHandler.NotificationReceivedInForeground += p => OnForegroundNotification?.Invoke(p);
            _openHandler.NotificationOpened += p => OnNotificationOpened?.Invoke(p);
            _openHandler.DeepLinkValidated += (link, p) => OnDeepLinkRequested?.Invoke(link, p);

            _provider.RegistrationUpdated += HandleProviderRegistrationUpdated;
            _provider.RegistrationRevoked += HandleProviderRegistrationRevoked;
            _provider.MessageReceived += HandleProviderMessageReceived;
            _provider.PermissionChanged += HandleProviderPermissionChanged;

            string runtimePkg = _firebaseService.NativeAndroidProvider != null
                ? _firebaseService.NativeAndroidProvider.GetRuntimeAndroidPackageName()
                : (_firebaseService.NativeIosProvider != null
                    ? _firebaseService.NativeIosProvider.GetRuntimeIosBundleId()
                    : Application.identifier);

            _lastObservedPermission = GetPermissionState();
            SyncNativeTelemetryBridgeConfig(runtimePkg);
            ESSNotificationResult initResult = await _initializer.InitializeAsync(gameObject.name, runtimePkg, _cts.Token);
            if (initResult.Success)
            {
                _ = SendSessionHeartbeatSafeAsync(force: true);
                _ = _registrar.FlushPendingTelemetryAsync(_cts.Token);
            }
            return initResult;
        }

        /// <summary>
        /// Requests Android 13+ notification permission at an appropriate gameplay moment (e.g., after tutorial).
        /// Safe no-op on Android 12 and below or if already granted/denied.
        /// </summary>
        public void RequestNotificationPermission()
        {
            _initializer?.TryPromptPermissionOnce();
        }

        public ESSNotificationPermissionState GetPermissionState()
        {
            return _provider != null ? _provider.GetPermissionState() : ESSNotificationPermissionState.Unknown;
        }

        public ESSNotificationPermissionState GetNotificationPermissionStatus() => GetPermissionState();

        public ESSNotificationDiagnosticsSnapshot GetInstallationStatus() => GetDiagnosticsSnapshot();

        public async Task<ESSNotificationResult> RegisterInstallationAsync()
        {
            if (!IsInitialized || _provider == null)
            {
                var err = ESSNotificationResult.Fail("NOT_INITIALIZED", "Call InitializeAsync before RegisterInstallationAsync.");
                OnRegistrationFailed?.Invoke(err);
                return err;
            }

            ESSNotificationResult req = await _provider.RequestRegistrationAsync(_cts.Token);
            if (!req.Success)
            {
                OnRegistrationFailed?.Invoke(req);
            }

            if (_registrar != null)
            {
                await _registrar.FlushPendingRegistrationAsync(_cts.Token);
            }

            return req;
        }

        public async Task<ESSNotificationResult> UnregisterInstallationAsync()
        {
            if (_registrar == null)
            {
                return ESSNotificationResult.Fail("NOT_INITIALIZED", "Registrar is not initialized.");
            }

            return await _registrar.HandleUnregisteredAsync(
                _initializer?.RuntimePackageName ?? Application.identifier,
                _cts.Token);
        }

        public ESSNotificationDiagnosticsSnapshot GetDiagnosticsSnapshot()
        {
            return new ESSNotificationDiagnosticsSnapshot
            {
                Initialized = IsInitialized,
                ActiveProviderName = _provider?.ProviderName ?? "None",
                AppCheckProviderName = _activeAttestationName ?? "None",
                RuntimePackageName = _initializer?.RuntimePackageName ?? Application.identifier,
                ExpectedPackageName = settings?.GetExpectedPackageIdForPlatform(Application.platform) ?? string.Empty,
                PackageIdentityMatched = _initializer != null && _initializer.PackageIdentityMatched,
                RegistrationType = _registrar?.CurrentRegistration?.RegistrationType ?? ESSRegistrationType.Unknown,
                MaskedIdentifier = ESSNotificationLogger.MaskIdentifier(_registrar?.CurrentRegistration?.Identifier),
                PermissionState = GetPermissionState(),
                RegisteredWithBackend = _registrar != null && _registrar.IsRegisteredWithBackend,
                LastRegistrationUtc = _registrar?.LastRegistrationUtc ?? string.Empty,
                PendingRetryAttempts = _registrar?.PendingRetryAttempts ?? 0,
                LastError = _registrar?.LastError ?? string.Empty
            };
        }

        // === Native Android & iOS UnitySendMessage Entrypoints ===

        public void OnNativeRegistrationReceived(string jsonPayload)
        {
            _mainThreadQueue.Enqueue(() =>
            {
                _firebaseService?.NativeAndroidProvider?.HandleNativeRegistrationCallback(jsonPayload);
                _firebaseService?.NativeIosProvider?.HandleNativeRegistrationCallback(jsonPayload);
            });
        }

        public void OnNativeRegistrationRevoked(string reason)
        {
            _mainThreadQueue.Enqueue(() =>
            {
                _firebaseService?.NativeAndroidProvider?.HandleNativeUnregistrationCallback(reason);
                _firebaseService?.NativeIosProvider?.HandleNativeUnregistrationCallback(reason);
            });
        }

        public void OnNativePermissionChanged(string permissionState)
        {
            _mainThreadQueue.Enqueue(() =>
            {
                _firebaseService?.NativeAndroidProvider?.HandleNativePermissionCallback(permissionState);
                _firebaseService?.NativeIosProvider?.HandleNativePermissionCallback(permissionState);
            });
        }

        public void OnNativeMessageReceived(string jsonPayload)
        {
            _mainThreadQueue.Enqueue(() =>
            {
                _firebaseService?.NativeAndroidProvider?.HandleNativeMessageCallback(jsonPayload);
                _firebaseService?.NativeIosProvider?.HandleNativeMessageCallback(jsonPayload);
            });
        }

        public void OnNativeAppCheckTokenResult(string jsonPayload)
        {
            _nativeAppCheckProvider?.HandleNativeAppCheckResult(jsonPayload);
            _nativeIosAppCheckProvider?.HandleNativeAppCheckResult(jsonPayload);
        }

        // === Internal Event Handlers ===

        private void HandleProviderRegistrationUpdated(ESSProviderRegistration reg)
        {
            _mainThreadQueue.Enqueue(() =>
            {
                OnRegistrationUpdated?.Invoke(reg);
                _ = SyncRegistrationNowAsync(reg);
            });
        }

        private void HandleProviderRegistrationRevoked(string reason)
        {
            _mainThreadQueue.Enqueue(() =>
            {
                ESSNotificationLogger.Info($"Registration revoked ({reason}); syncing revocation with backend.");
                _ = _registrar?.HandleUnregisteredAsync(_initializer?.RuntimePackageName ?? Application.identifier, _cts.Token);
            });
        }

        private void HandleProviderPermissionChanged(ESSNotificationPermissionState state)
        {
            _mainThreadQueue.Enqueue(() =>
            {
                _lastObservedPermission = state;
                OnPermissionChanged?.Invoke(state);
                if (_registrar?.CurrentRegistration != null)
                {
                    _ = SyncRegistrationNowAsync(_registrar.CurrentRegistration);
                }
                else if (state == ESSNotificationPermissionState.Granted && _provider != null && _cts != null && !_cts.IsCancellationRequested)
                {
                    // Player tapped Allow before initial Firebase registration finished — ensure registration syncs immediately
                    _ = _provider.RequestRegistrationAsync(_cts.Token);
                }
            });
        }

        private void HandleProviderMessageReceived(ESSNotificationPayload payload)
        {
            _mainThreadQueue.Enqueue(() =>
            {
                if (payload.OpenedFromTap)
                {
                    if (_openHandler != null && _openHandler.HandleNotificationOpen(payload))
                    {
                        ReportTelemetryIfEnabled(payload, "notification_opened");
                    }
                }
                else
                {
                    if (_foregroundHandler != null && _foregroundHandler.HandleForegroundMessage(payload))
                    {
                        ReportTelemetryIfEnabled(payload, "notification_received");
                        ReportTelemetryIfEnabled(payload, "notification_displayed");
                    }
                }
            });
        }

        private async Task SyncRegistrationNowAsync(ESSProviderRegistration reg)
        {
            if (_registrar == null || _initializer == null) return;
            ESSNotificationResult result = await _registrar.SyncRegistrationAsync(
                reg,
                _initializer.RuntimePackageName,
                Application.version,
                SystemInfo.operatingSystem,
                SystemInfo.deviceModel,
                Application.systemLanguage.ToString(),
                TimeZoneInfo.Local.Id,
                GetPermissionState(),
                _cts.Token);

            if (!result.Success)
            {
                OnRegistrationFailed?.Invoke(result);
            }
            else
            {
                SyncNativeTelemetryBridgeConfig();
                _ = SendSessionHeartbeatSafeAsync(force: false);
                _ = _registrar.FlushPendingTelemetryAsync(_cts.Token);
            }
        }

        private async Task SendSessionHeartbeatSafeAsync(bool force)
        {
            if (_registrar == null || _initializer == null || _cts == null || _cts.IsCancellationRequested)
            {
                return;
            }
            try
            {
                await _registrar.SendSessionHeartbeatAsync(
                    _initializer.RuntimePackageName,
                    Application.version,
                    GetPermissionState(),
                    TimeZoneInfo.Local.Id,
                    _cts.Token,
                    force: force);
            }
            catch
            {
                // Heartbeats are non-fatal and must never affect gameplay
            }
        }

        private void SyncNativeTelemetryBridgeConfig(string explicitPackageName = null)
        {
            if (settings == null || !settings.EnableTelemetryReporting || _apiClient == null || _registrar == null)
            {
                return;
            }
            if (Application.platform != RuntimePlatform.Android || Application.isEditor)
            {
                return;
            }
            try
            {
                using (var bridge = new AndroidJavaClass("com.ess.notifications.ESSAndroidNotificationBridge"))
                {
                    bridge.CallStatic(
                        "configureNativeTelemetry",
                        _apiClient.TelemetryAbsoluteUrl ?? string.Empty,
                        _registrar.InstallationUuid ?? string.Empty,
                        explicitPackageName ?? _initializer?.RuntimePackageName ?? Application.identifier,
                        _registrar.ScopedInstallationCredential ?? string.Empty);
                }
            }
            catch
            {
                // Safe fallback when native bridge class is absent in Editor or non-Android runtimes
            }
        }

        private void ReportTelemetryIfEnabled(ESSNotificationPayload payload, string eventType)
        {
            if (settings == null || !settings.EnableTelemetryReporting || _apiClient == null || _registrar == null)
            {
                return;
            }

            if (string.IsNullOrWhiteSpace(payload.CampaignId))
            {
                return;
            }

            var evt = new ESSNotificationTelemetryEvent
            {
                campaignId = payload.CampaignId,
                installationUuid = _registrar.InstallationUuid,
                packageName = _initializer?.RuntimePackageName ?? Application.identifier,
                eventType = eventType,
                notificationId = payload.DeduplicationId,
                payloadVersion = payload.SchemaVersion ?? ESSNotificationPayload.SupportedSchemaVersion,
                occurredAtUtc = DateTime.UtcNow.ToString("O")
            };

            _ = _registrar.SendOrQueueTelemetryAsync(evt, _cts.Token);
        }
    }
}
