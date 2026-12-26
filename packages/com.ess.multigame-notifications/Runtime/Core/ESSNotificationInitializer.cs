using System;
using System.Threading;
using System.Threading.Tasks;
using ESS.MultiGameNotifications.Models;
using ESS.MultiGameNotifications.Utilities;
using UnityEngine;

namespace ESS.MultiGameNotifications.Core
{
    /// <summary>
    /// Orchestrates the safe, non-blocking Firebase initialization and registration sequence:
    /// 1. Validate settings &amp; runtime Android package identity.
    /// 2. Initialize selected push provider (native Android FID bridge or optional Unity SDK).
    /// 3. Flush any pending offline registration from a previous launch.
    /// 4. Request current FID / token registration asynchronously (never blocking gameplay).
    /// 5. Optionally prompt Android 13+ notification permission ONCE if configured.
    /// </summary>
    public sealed class ESSNotificationInitializer
    {
        private const string KeyPermissionPrompted = "ess_notif_perm_prompted_v1";

        private readonly ESSNotificationSettings _settings;
        private readonly IESSPushProvider _provider;
        private readonly ESSInstallationRegistrar _registrar;
        private readonly IESSKeyValueStore _store;
        private readonly Func<bool> _isEditorRuntime;
        private readonly Func<RuntimePlatform> _getRuntimePlatform;

        public bool IsInitialized { get; private set; }
        public string RuntimePackageName { get; private set; }
        public bool PackageIdentityMatched { get; private set; }

        public ESSNotificationInitializer(
            ESSNotificationSettings settings,
            IESSPushProvider provider,
            ESSInstallationRegistrar registrar,
            IESSKeyValueStore store = null,
            Func<bool> isEditorRuntime = null,
            Func<RuntimePlatform> getRuntimePlatform = null)
        {
            _settings = settings ?? throw new ArgumentNullException(nameof(settings));
            _provider = provider ?? throw new ArgumentNullException(nameof(provider));
            _registrar = registrar ?? throw new ArgumentNullException(nameof(registrar));
            _store = store ?? new UnityPlayerPrefsStore();
            _isEditorRuntime = isEditorRuntime ?? (() => Application.isEditor);
            _getRuntimePlatform = getRuntimePlatform ?? (() => Application.platform);
        }

        public async Task<ESSNotificationResult> InitializeAsync(
            string unityCallbackGameObjectName,
            string runtimePackageOverride,
            CancellationToken cancellationToken)
        {
            if (IsInitialized)
            {
                return ESSNotificationResult.Ok("ALREADY_INITIALIZED", "ESS notifications already initialized.");
            }

            if (!_settings.EnableNotifications)
            {
                return ESSNotificationResult.Ok("DISABLED", "Notifications disabled in ESSNotificationSettings.");
            }

            RuntimePlatform runtimePlatform = _getRuntimePlatform();
            if (!_settings.ValidateBasicFieldsForPlatform(runtimePlatform, out string cfgErr))
            {
                ESSNotificationLogger.Error($"Invalid ESSNotificationSettings: {cfgErr}");
                return ESSNotificationResult.Fail("INVALID_SETTINGS", cfgErr);
            }

            RuntimePackageName = !string.IsNullOrWhiteSpace(runtimePackageOverride)
                ? runtimePackageOverride.Trim()
                : Application.identifier;

            string expectedPkg = _settings.GetExpectedPackageIdForPlatform(runtimePlatform);

            // Strict runtime package / bundle ID verification (prevents cross-game registration!)
            PackageIdentityMatched = string.Equals(
                RuntimePackageName,
                expectedPkg,
                StringComparison.Ordinal);

            if (!PackageIdentityMatched && !_isEditorRuntime())
            {
                string mismatchMsg =
                    $"Runtime package '{RuntimePackageName}' does not match expected package '{expectedPkg}'. Initialization halted.";
                ESSNotificationLogger.Error(mismatchMsg);
                return ESSNotificationResult.Fail("PACKAGE_MISMATCH", mismatchMsg);
            }

            ESSNotificationResult initRes = await _provider.InitializeAsync(
                _settings,
                unityCallbackGameObjectName,
                cancellationToken);

            if (!initRes.Success)
            {
                ESSNotificationLogger.Warn($"Push provider initialization failed cleanly (gameplay unaffected): {initRes.Message}");
                return initRes;
            }

            IsInitialized = true;

            // Recover any pending offline registration from an earlier session
            _ = _registrar.FlushPendingRegistrationAsync(cancellationToken);

            // Request active FID / token registration
            ESSNotificationResult regReq = await _provider.RequestRegistrationAsync(cancellationToken);
            if (!regReq.Success)
            {
                ESSNotificationLogger.Warn($"Initial registration request deferred: {regReq.Message}");
            }

            // Capture any notification that cold-started or resumed the app
            _provider.PollPendingLaunchNotification();

            // Optional one-time Android 13+ permission prompt (never nag repeatedly if denied!)
            if (_settings.PermissionPromptMode == ESSPermissionPromptMode.PromptOnceOnFirstInit)
            {
                TryPromptPermissionOnce();
            }

            return ESSNotificationResult.Ok("INITIALIZED", $"Initialized with provider '{_provider.ProviderName}'.");
        }

        public void TryPromptPermissionOnce()
        {
            ESSNotificationPermissionState current = _provider.GetPermissionState();
            if (current == ESSNotificationPermissionState.Granted ||
                current == ESSNotificationPermissionState.Denied)
            {
                return;
            }

            string prompted = _store.GetString(KeyPermissionPrompted, string.Empty);
            if (string.Equals(prompted, "1", StringComparison.Ordinal))
            {
                return;
            }

            _store.SetString(KeyPermissionPrompted, "1");
            _store.Save();
            _provider.RequestNotificationPermission();
        }
    }
}
