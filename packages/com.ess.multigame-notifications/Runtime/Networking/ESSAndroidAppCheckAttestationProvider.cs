using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using ESS.MultiGameNotifications.Utilities;
using UnityEngine;

namespace ESS.MultiGameNotifications.Networking
{
    /// <summary>
    /// Native Android Firebase App Check (Play Integrity) attestation provider.
    /// Obtains short-lived Google-signed App Check JWTs via ESSAndroidNotificationBridge
    /// so Unity games authenticate with the central push backend with ZERO static secrets in APKs/AABs.
    /// Never logs raw JWT tokens.
    /// </summary>
    public sealed class ESSAndroidAppCheckAttestationProvider : IESSAttestationProvider
    {
        public const string AppCheckHeaderName = "X-Firebase-AppCheck";
        private const string BridgeClassName = "com.ess.notifications.ESSAndroidNotificationBridge";
        private const long ExpirySafetyBufferMs = 60_000L;

        private readonly bool _allowDebugInDebuggableBuild;
        private readonly int _timeoutMs;
        private readonly Func<long> _utcNowMs;
        private readonly Func<bool, bool> _nativeInitializer;
        private readonly Action<string, bool> _nativeTokenRequester;

        private readonly ConcurrentDictionary<string, TaskCompletionSource<NativeAppCheckCallback>> _pending =
            new ConcurrentDictionary<string, TaskCompletionSource<NativeAppCheckCallback>>();

        private readonly object _cacheLock = new object();
        private string _cachedToken;
        private long _cachedExpireTimeMs;
        private string _activeProviderName = "PlayIntegrity";
        private bool _initialized;

        public string ActiveProviderName => _activeProviderName;

        public ESSAndroidAppCheckAttestationProvider(
            bool allowDebugInDebuggableBuild = false,
            int timeoutMs = 10_000,
            Func<bool, bool> nativeInitializerOverride = null,
            Action<string, bool> nativeTokenRequesterOverride = null,
            Func<long> utcNowMsOverride = null)
        {
            _allowDebugInDebuggableBuild = allowDebugInDebuggableBuild;
            _timeoutMs = Math.Max(1_000, timeoutMs);
            _utcNowMs = utcNowMsOverride ?? (() => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
            _nativeInitializer = nativeInitializerOverride ?? DefaultNativeInitialize;
            _nativeTokenRequester = nativeTokenRequesterOverride ?? DefaultNativeRequestToken;
        }

        public bool EnsureInitialized()
        {
            if (_initialized)
            {
                return true;
            }

            try
            {
                _initialized = _nativeInitializer(_allowDebugInDebuggableBuild);
                return _initialized;
            }
            catch (Exception ex)
            {
                ESSNotificationLogger.Warn($"App Check native initialization skipped: {ex.Message}");
                return false;
            }
        }

        public async Task<ESSAttestationProof> GetAttestationProofAsync(
            string packageName,
            CancellationToken cancellationToken)
        {
            long nowMs = _utcNowMs();
            lock (_cacheLock)
            {
                if (!string.IsNullOrWhiteSpace(_cachedToken) &&
                    _cachedExpireTimeMs > nowMs + ExpirySafetyBufferMs)
                {
                    return new ESSAttestationProof
                    {
                        HeaderName = AppCheckHeaderName,
                        TokenValue = _cachedToken,
                        ProviderType = $"FIREBASE_APP_CHECK_{_activeProviderName.ToUpperInvariant()}"
                    };
                }
            }

            if (!EnsureInitialized())
            {
                return null;
            }

            string requestId = Guid.NewGuid().ToString("N");
            var tcs = new TaskCompletionSource<NativeAppCheckCallback>(TaskCreationOptions.RunContinuationsAsynchronously);
            _pending[requestId] = tcs;

            try
            {
                _nativeTokenRequester(requestId, false);

                using (var timeoutCts = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken))
                {
                    timeoutCts.CancelAfter(_timeoutMs);
                    using (timeoutCts.Token.Register(() => tcs.TrySetCanceled()))
                    {
                        NativeAppCheckCallback result = await tcs.Task.ConfigureAwait(false);
                        if (result == null || !result.Ok || string.IsNullOrWhiteSpace(result.Token))
                        {
                            string err = result != null && !string.IsNullOrWhiteSpace(result.Error)
                                ? result.Error
                                : "APP_CHECK_UNAVAILABLE";
                            ESSNotificationLogger.Warn($"Firebase App Check proof not obtained ({err}).");
                            return null;
                        }

                        if (!string.IsNullOrWhiteSpace(result.Provider))
                        {
                            _activeProviderName = result.Provider;
                        }

                        lock (_cacheLock)
                        {
                            _cachedToken = result.Token;
                            _cachedExpireTimeMs = result.ExpireTimeMs > nowMs
                                ? result.ExpireTimeMs
                                : nowMs + 300_000L;
                        }

                        ESSNotificationLogger.Debug(
                            $"Firebase App Check proof ready (provider={_activeProviderName}, len={result.Token.Length}).");

                        return new ESSAttestationProof
                        {
                            HeaderName = AppCheckHeaderName,
                            TokenValue = result.Token,
                            ProviderType = $"FIREBASE_APP_CHECK_{_activeProviderName.ToUpperInvariant()}"
                        };
                    }
                }
            }
            catch (TaskCanceledException)
            {
                ESSNotificationLogger.Warn("Firebase App Check token request timed out or cancelled.");
                return null;
            }
            catch (Exception ex)
            {
                ESSNotificationLogger.Warn($"Firebase App Check token fetch failed safely: {ex.Message}");
                return null;
            }
            finally
            {
                _pending.TryRemove(requestId, out _);
            }
        }

        public void InvalidateCache()
        {
            lock (_cacheLock)
            {
                _cachedToken = null;
                _cachedExpireTimeMs = 0L;
            }
        }

        /// <summary>
        /// Invoked by ESSNotificationManager.OnNativeAppCheckTokenResult from native Android bridge.
        /// </summary>
        public void HandleNativeAppCheckResult(string jsonPayload)
        {
            if (string.IsNullOrWhiteSpace(jsonPayload))
            {
                return;
            }

            Dictionary<string, object> parsed = ESSJsonCodec.ParseObject(jsonPayload, out _);
            if (parsed == null)
            {
                return;
            }

            string requestId = ESSJsonCodec.GetString(parsed, "requestId");
            if (string.IsNullOrWhiteSpace(requestId))
            {
                return;
            }

            long expireMs = 0L;
            if (parsed.TryGetValue("expireTimeMs", out object expObj) && expObj != null)
            {
                long.TryParse(Convert.ToString(expObj), out expireMs);
            }

            var callback = new NativeAppCheckCallback
            {
                RequestId = requestId,
                Ok = ESSJsonCodec.GetBool(parsed, "ok"),
                Token = ESSJsonCodec.GetString(parsed, "token") ?? string.Empty,
                ExpireTimeMs = expireMs,
                Provider = ESSJsonCodec.GetString(parsed, "provider") ?? "PlayIntegrity",
                Error = ESSJsonCodec.GetString(parsed, "error") ?? string.Empty
            };

            if (_pending.TryRemove(requestId, out TaskCompletionSource<NativeAppCheckCallback> tcs))
            {
                tcs.TrySetResult(callback);
            }
        }

        private static bool DefaultNativeInitialize(bool allowDebugInDebuggableBuild)
        {
#if UNITY_ANDROID && !UNITY_EDITOR
            using (var bridge = new AndroidJavaClass(BridgeClassName))
            {
                return bridge.CallStatic<bool>("initializeAppCheck", allowDebugInDebuggableBuild);
            }
#else
            return false;
#endif
        }

        private static void DefaultNativeRequestToken(string requestId, bool forceRefresh)
        {
#if UNITY_ANDROID && !UNITY_EDITOR
            using (var bridge = new AndroidJavaClass(BridgeClassName))
            {
                bridge.CallStatic("requestAppCheckToken", requestId, forceRefresh);
            }
#endif
        }

        private sealed class NativeAppCheckCallback
        {
            public string RequestId;
            public bool Ok;
            public string Token;
            public long ExpireTimeMs;
            public string Provider;
            public string Error;
        }
    }
}
