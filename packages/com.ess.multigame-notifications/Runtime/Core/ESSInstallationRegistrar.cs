using System;
using System.Threading;
using System.Threading.Tasks;
using ESS.MultiGameNotifications.Models;
using ESS.MultiGameNotifications.Networking;
using ESS.MultiGameNotifications.Utilities;
using UnityEngine;

namespace ESS.MultiGameNotifications.Core
{
    /// <summary>
    /// Persistence abstraction (backed by PlayerPrefs at runtime and InMemoryKeyValueStore in unit tests).
    /// </summary>
    public interface IESSKeyValueStore
    {
        string GetString(string key, string defaultValue = "");
        void SetString(string key, string value);
        void DeleteKey(string key);
        void Save();
    }

    public sealed class UnityPlayerPrefsStore : IESSKeyValueStore
    {
        public string GetString(string key, string defaultValue = "") => PlayerPrefs.GetString(key, defaultValue);
        public void SetString(string key, string value) => PlayerPrefs.SetString(key, value ?? string.Empty);
        public void DeleteKey(string key) => PlayerPrefs.DeleteKey(key);
        public void Save() => PlayerPrefs.Save();
    }

    /// <summary>
    /// Manages persistent installation UUID generation (zero hardware IDs), duplicate registration prevention,
    /// refresh syncing, offline persistence, and bounded exponential backoff + jitter retries.
    /// </summary>
    public sealed class ESSInstallationRegistrar
    {
        private const string KeyInstallUuid = "ess_notif_install_uuid_v1";
        private const string KeyLastFingerprint = "ess_notif_last_fingerprint_v1";
        private const string KeyPendingJson = "ess_notif_pending_reg_v1";
        private const string KeyLastSyncedUtc = "ess_notif_last_synced_utc_v1";
        private const string KeyScopedCredential = "ess_notif_scoped_cred_v1";
        private const string KeyPendingTelemetryQueue = "ess_notif_pending_telemetry_v1";
        private const int MaxPendingTelemetryEvents = 20;

        private readonly ESSNotificationSettings _settings;
        private readonly ESSNotificationApiClient _apiClient;
        private readonly IESSKeyValueStore _store;
        private readonly Func<int, CancellationToken, Task> _delayAsync;
        private readonly System.Random _rng = new System.Random();

        private readonly SemaphoreSlim _syncLock = new SemaphoreSlim(1, 1);
        private readonly SemaphoreSlim _telemetryLock = new SemaphoreSlim(1, 1);
        private DateTime _lastHeartbeatSentUtc = DateTime.MinValue;

        public event Action<string> ScopedCredentialUpdated;

        public string InstallationUuid { get; }
        public bool IsRegisteredWithBackend { get; private set; }
        public string LastRegistrationUtc { get; private set; }
        public int PendingRetryAttempts { get; private set; }
        public string LastError { get; private set; }
        public ESSProviderRegistration CurrentRegistration { get; private set; }
        public string ScopedInstallationCredential => _apiClient.ScopedInstallationCredential;

        public ESSInstallationRegistrar(
            ESSNotificationSettings settings,
            ESSNotificationApiClient apiClient,
            IESSKeyValueStore store = null,
            Func<int, CancellationToken, Task> delayAsync = null)
        {
            _settings = settings ?? throw new ArgumentNullException(nameof(settings));
            _apiClient = apiClient ?? throw new ArgumentNullException(nameof(apiClient));
            _store = store ?? new UnityPlayerPrefsStore();
            _delayAsync = delayAsync ?? ((ms, ct) => Task.Delay(ms, ct));

            InstallationUuid = LoadOrCreateInstallationUuid();
            LastRegistrationUtc = _store.GetString(KeyLastSyncedUtc, string.Empty);
            IsRegisteredWithBackend = !string.IsNullOrEmpty(_store.GetString(KeyLastFingerprint, string.Empty));
            string cachedCred = _store.GetString(KeyScopedCredential, string.Empty);
            if (!string.IsNullOrEmpty(cachedCred))
            {
                _apiClient.SetScopedInstallationCredential(cachedCred);
            }
        }

        private string LoadOrCreateInstallationUuid()
        {
            string existing = _store.GetString(KeyInstallUuid, string.Empty);
            if (!string.IsNullOrWhiteSpace(existing) && existing.Length >= 16)
            {
                return existing.Trim();
            }

            string generated = Guid.NewGuid().ToString("D");
            _store.SetString(KeyInstallUuid, generated);
            _store.Save();
            return generated;
        }

        public static string ComputeRegistrationFingerprint(ESSInstallationRegistration reg)
        {
            if (reg == null) return string.Empty;
            return string.Join("|",
                reg.installationUuid ?? string.Empty,
                reg.packageName ?? string.Empty,
                reg.firebaseAppId ?? string.Empty,
                reg.registrationType ?? string.Empty,
                reg.installationId ?? string.Empty,
                reg.appVersion ?? string.Empty,
                reg.notificationPermission ?? string.Empty);
        }

        /// <summary>
        /// Computes exponential backoff delay with +/- 20% jitter, capped cleanly at MaxRetryDelaySeconds.
        /// </summary>
        public int ComputeBackoffDelayMs(int attemptNumber)
        {
            double baseSec = Math.Max(1.0, _settings.InitialRetryDelaySeconds);
            double maxSec = Math.Max(baseSec, _settings.MaxRetryDelaySeconds);
            double rawSec = Math.Min(maxSec, baseSec * Math.Pow(2.0, Math.Max(0, attemptNumber - 1)));
            double jitterFactor = 0.8 + (_rng.NextDouble() * 0.4); // [0.8, 1.2]
            return Math.Max(500, (int)Math.Round(rawSec * jitterFactor * 1000.0));
        }

        public async Task<ESSNotificationResult> SyncRegistrationAsync(
            ESSProviderRegistration providerRegistration,
            string runtimePackageName,
            string appVersion,
            string osVersion,
            string deviceModel,
            string locale,
            string timezone,
            ESSNotificationPermissionState permissionState,
            CancellationToken cancellationToken,
            RuntimePlatform? platformOverride = null)
        {
            if (!_settings.EnableBackendRegistration)
            {
                return ESSNotificationResult.Ok("REGISTRATION_DISABLED", "Backend registration disabled in settings.");
            }

            if (providerRegistration == null || !providerRegistration.IsValid)
            {
                return ESSNotificationResult.Fail("INVALID_PROVIDER_REGISTRATION", "Missing valid FID or FCM token.");
            }

            RuntimePlatform targetPlatform = platformOverride ?? Application.platform;
            string expectedPackage = _settings.GetExpectedPackageIdForPlatform(targetPlatform);
            string expectedAppId = _settings.GetExpectedFirebaseAppIdForPlatform(targetPlatform);
            string wirePlatform = ESSNotificationSettings.GetWirePlatformName(targetPlatform);

            if (!string.Equals(runtimePackageName, expectedPackage, StringComparison.Ordinal))
            {
                string msg = $"Package mismatch blocked registration: runtime='{runtimePackageName}' expected='{expectedPackage}'.";
                LastError = msg;
                ESSNotificationLogger.Error(msg);
                return ESSNotificationResult.Fail("PACKAGE_MISMATCH", msg);
            }

            if (string.IsNullOrWhiteSpace(expectedAppId))
            {
                string msg = $"Firebase App ID for {wirePlatform} is not configured in ESSNotificationSettings.";
                LastError = msg;
                ESSNotificationLogger.Error(msg);
                return ESSNotificationResult.Fail("FIREBASE_APP_ID_MISSING", msg);
            }

            CurrentRegistration = providerRegistration;

            var payload = new ESSInstallationRegistration
            {
                installationUuid = InstallationUuid,
                packageName = runtimePackageName,
                firebaseProjectId = _settings.ExpectedFirebaseProjectId,
                firebaseAppId = expectedAppId,
                installationId = providerRegistration.Identifier,
                registrationType = ESSInstallationRegistration.RegistrationTypeToWireValue(providerRegistration.RegistrationType),
                platform = wirePlatform,
                appVersion = string.IsNullOrWhiteSpace(appVersion) ? "1.0.0" : appVersion,
                osVersion = osVersion ?? string.Empty,
                deviceModel = deviceModel ?? string.Empty,
                locale = string.IsNullOrWhiteSpace(locale) ? "en" : locale,
                timezone = string.IsNullOrWhiteSpace(timezone) ? "Asia/Kolkata" : timezone,
                notificationPermission = ESSInstallationRegistration.PermissionToWireValue(permissionState)
            };

            return await ExecuteIdempotentSyncWithRetryAsync(payload, cancellationToken);
        }

        public async Task<ESSNotificationResult> FlushPendingRegistrationAsync(CancellationToken cancellationToken)
        {
            string pendingJson = _store.GetString(KeyPendingJson, string.Empty);
            if (string.IsNullOrWhiteSpace(pendingJson))
            {
                return ESSNotificationResult.Ok("NO_PENDING", "No pending offline registration.");
            }

            ESSInstallationRegistration pending = ESSInstallationRegistration.FromJson(pendingJson);
            if (pending == null || string.IsNullOrWhiteSpace(pending.installationId))
            {
                _store.DeleteKey(KeyPendingJson);
                _store.Save();
                return ESSNotificationResult.Ok("CLEARED_CORRUPT_PENDING", "Cleared invalid cached registration.");
            }

            return await ExecuteIdempotentSyncWithRetryAsync(pending, cancellationToken);
        }

        /// <summary>
        /// Sends a lightweight, throttled session heartbeat so verified active players are tracked
        /// accurately even when registration fingerprint is unchanged or notifications are denied.
        /// </summary>
        public async Task<ESSNotificationResult> SendSessionHeartbeatAsync(
            string runtimePackageName,
            string appVersion,
            ESSNotificationPermissionState permissionState,
            string timezone,
            CancellationToken cancellationToken,
            bool force = false)
        {
            if (!_settings.EnableBackendRegistration || !IsRegisteredWithBackend)
            {
                return ESSNotificationResult.Ok("HEARTBEAT_SKIPPED", "Installation not registered yet.");
            }

            int intervalMin = Math.Max(1, _settings.SessionHeartbeatIntervalMinutes);
            if (!force && _lastHeartbeatSentUtc != DateTime.MinValue &&
                (DateTime.UtcNow - _lastHeartbeatSentUtc).TotalMinutes < intervalMin)
            {
                return ESSNotificationResult.Ok("HEARTBEAT_THROTTLED", "Heartbeat already sent recently.");
            }

            var hb = new ESSInstallationHeartbeat
            {
                installationUuid = InstallationUuid,
                appVersion = string.IsNullOrWhiteSpace(appVersion) ? "1.0.0" : appVersion,
                sdkVersion = "1.4.1",
                permissionStatus = ESSInstallationRegistration.PermissionToWireValue(permissionState),
                timezone = string.IsNullOrWhiteSpace(timezone) ? "Asia/Kolkata" : timezone
            };

            ESSNotificationResult res = await _apiClient.SendHeartbeatAsync(hb, runtimePackageName, cancellationToken);
            if (res.Success)
            {
                _lastHeartbeatSentUtc = DateTime.UtcNow;
            }
            return res;
        }

        /// <summary>
        /// Reports a telemetry event immediately and persists to a bounded offline queue if delivery fails
        /// due to transient connectivity, relying on backend idempotency (`campaignId:installationId:eventType`).
        /// </summary>
        public async Task<ESSNotificationResult> SendOrQueueTelemetryAsync(
            ESSNotificationTelemetryEvent evt,
            CancellationToken cancellationToken)
        {
            if (evt == null || string.IsNullOrWhiteSpace(evt.campaignId))
            {
                return ESSNotificationResult.Fail("INVALID_TELEMETRY", "Missing campaignId.");
            }

            ESSNotificationResult direct = await _apiClient.ReportTelemetryEventAsync(evt, cancellationToken);
            if (direct.Success)
            {
                return direct;
            }

            if (direct.IsRetryable)
            {
                await _telemetryLock.WaitAsync(cancellationToken);
                try
                {
                    var queued = LoadQueuedTelemetryLines();
                    string serialized = evt.ToJson();
                    if (!queued.Contains(serialized))
                    {
                        queued.Add(serialized);
                        while (queued.Count > MaxPendingTelemetryEvents)
                        {
                            queued.RemoveAt(0);
                        }
                        SaveQueuedTelemetryLines(queued);
                    }
                }
                finally
                {
                    _telemetryLock.Release();
                }
            }

            return direct;
        }

        public async Task FlushPendingTelemetryAsync(CancellationToken cancellationToken)
        {
            await _telemetryLock.WaitAsync(cancellationToken);
            try
            {
                var queued = LoadQueuedTelemetryLines();
                if (queued.Count == 0)
                {
                    return;
                }

                var remaining = new System.Collections.Generic.List<string>();
                foreach (string line in queued)
                {
                    if (cancellationToken.IsCancellationRequested)
                    {
                        remaining.Add(line);
                        continue;
                    }

                    ESSNotificationTelemetryEvent parsed = ESSNotificationTelemetryEvent.FromJson(line);
                    if (parsed == null || string.IsNullOrWhiteSpace(parsed.campaignId))
                    {
                        continue;
                    }

                    ESSNotificationResult res = await _apiClient.ReportTelemetryEventAsync(parsed, cancellationToken);
                    if (!res.Success && res.IsRetryable)
                    {
                        remaining.Add(line);
                    }
                }

                SaveQueuedTelemetryLines(remaining);
            }
            finally
            {
                _telemetryLock.Release();
            }
        }

        private System.Collections.Generic.List<string> LoadQueuedTelemetryLines()
        {
            string raw = _store.GetString(KeyPendingTelemetryQueue, string.Empty);
            var list = new System.Collections.Generic.List<string>();
            if (string.IsNullOrWhiteSpace(raw)) return list;
            string[] lines = raw.Split(new[] { '\n' }, StringSplitOptions.RemoveEmptyEntries);
            foreach (string line in lines)
            {
                string trimmed = line.Trim();
                if (!string.IsNullOrEmpty(trimmed)) list.Add(trimmed);
            }
            return list;
        }

        private void SaveQueuedTelemetryLines(System.Collections.Generic.List<string> lines)
        {
            if (lines == null || lines.Count == 0)
            {
                _store.DeleteKey(KeyPendingTelemetryQueue);
            }
            else
            {
                _store.SetString(KeyPendingTelemetryQueue, string.Join("\n", lines));
            }
            _store.Save();
        }

        public async Task<ESSNotificationResult> HandleUnregisteredAsync(
            string runtimePackageName,
            CancellationToken cancellationToken)
        {
            ESSNotificationResult revokeRes = _settings.EnableBackendRegistration
                ? await _apiClient.RevokeInstallationAsync(InstallationUuid, runtimePackageName, cancellationToken)
                : ESSNotificationResult.Ok("UNREGISTERED_LOCAL", "Cleared local registration state.");

            _store.DeleteKey(KeyLastFingerprint);
            _store.DeleteKey(KeyPendingJson);
            _store.DeleteKey(KeyScopedCredential);
            _store.Save();
            _apiClient.SetScopedInstallationCredential(null);
            IsRegisteredWithBackend = false;

            return revokeRes;
        }

        private async Task<ESSNotificationResult> ExecuteIdempotentSyncWithRetryAsync(
            ESSInstallationRegistration payload,
            CancellationToken cancellationToken)
        {
            await _syncLock.WaitAsync(cancellationToken);
            try
            {
                string fingerprint = ComputeRegistrationFingerprint(payload);
                string lastSyncedFingerprint = _store.GetString(KeyLastFingerprint, string.Empty);
                if (string.Equals(fingerprint, lastSyncedFingerprint, StringComparison.Ordinal))
                {
                    ESSNotificationLogger.Debug("Skipping duplicate backend registration (unchanged installation state).");
                    IsRegisteredWithBackend = true;
                    PendingRetryAttempts = 0;
                    return ESSNotificationResult.Ok("DEDUPLICATED", "Registration already up to date.");
                }

                // Persist pending registration immediately so app restarts or offline mode recover cleanly
                _store.SetString(KeyPendingJson, payload.ToJson());
                _store.Save();

                int maxAttempts = Math.Max(1, _settings.MaxRetryAttempts);
                ESSNotificationResult lastResult = ESSNotificationResult.Fail("UNKNOWN", "No attempt executed.");

                for (int attempt = 1; attempt <= maxAttempts; attempt++)
                {
                    PendingRetryAttempts = attempt - 1;
                    lastResult = await _apiClient.RegisterInstallationAsync(payload, cancellationToken);

                    if (lastResult.Success)
                    {
                        string nowUtc = DateTime.UtcNow.ToString("O");
                        _store.SetString(KeyLastFingerprint, fingerprint);
                        _store.SetString(KeyLastSyncedUtc, nowUtc);
                        _store.DeleteKey(KeyPendingJson);

                        if (!string.IsNullOrWhiteSpace(lastResult.ResponseBody))
                        {
                            var respObj = ESSJsonCodec.ParseObject(lastResult.ResponseBody, out _);
                            string issuedCred = ESSJsonCodec.GetString(respObj, "installationCredential");
                            if (!string.IsNullOrWhiteSpace(issuedCred))
                            {
                                string cleanCred = issuedCred.Trim();
                                _store.SetString(KeyScopedCredential, cleanCred);
                                _apiClient.SetScopedInstallationCredential(cleanCred);
                                ScopedCredentialUpdated?.Invoke(cleanCred);
                            }
                        }

                        _store.Save();

                        IsRegisteredWithBackend = true;
                        LastRegistrationUtc = nowUtc;
                        PendingRetryAttempts = 0;
                        LastError = null;

                        ESSNotificationLogger.Info(
                            $"Registered {payload.registrationType} ({ESSNotificationLogger.MaskIdentifier(payload.installationId)}) for {payload.packageName}.");
                        return lastResult;
                    }

                    LastError = $"{lastResult.Code}: {lastResult.Message}";
                    if (!lastResult.IsRetryable || attempt >= maxAttempts || cancellationToken.IsCancellationRequested)
                    {
                        ESSNotificationLogger.Warn($"Backend registration deferred after attempt {attempt}/{maxAttempts}: {LastError}");
                        break;
                    }

                    int delayMs = ComputeBackoffDelayMs(attempt);
                    ESSNotificationLogger.Debug($"Retrying registration in {delayMs}ms (attempt {attempt + 1}/{maxAttempts}).");
                    await _delayAsync(delayMs, cancellationToken);
                }

                return lastResult;
            }
            finally
            {
                _syncLock.Release();
            }
        }
    }
}
