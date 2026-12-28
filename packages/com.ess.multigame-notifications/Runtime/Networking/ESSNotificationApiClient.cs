using System;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using ESS.MultiGameNotifications.Models;
using ESS.MultiGameNotifications.Utilities;
using UnityEngine;
using UnityEngine.Networking;

namespace ESS.MultiGameNotifications.Networking
{
    /// <summary>
    /// Optional pluggable device/app attestation provider (e.g., Firebase App Check or Google Play Integrity).
    /// Allows the backend to authenticate Unity clients without embedding any permanent secret in the APK.
    /// </summary>
    public interface IESSAttestationProvider
    {
        Task<ESSAttestationProof> GetAttestationProofAsync(string packageName, CancellationToken cancellationToken);
    }

    public sealed class ESSAttestationProof
    {
        public string HeaderName;
        public string TokenValue;
        public string ProviderType;
    }

    /// <summary>
    /// Transport abstraction so unit tests can verify registration, deduplication, and retry behavior
    /// deterministically without network calls.
    /// </summary>
    public interface IESSNotificationHttpTransport
    {
        Task<ESSNotificationResult> SendJsonAsync(
            string method,
            string absoluteUrl,
            string jsonBody,
            ESSAttestationProof attestation,
            int timeoutSeconds,
            CancellationToken cancellationToken);
    }

    /// <summary>
    /// HTTPS-enforced UnityWebRequest transport. Never logs raw FID/FCM tokens or attestation tokens.
    /// </summary>
    public sealed class UnityWebRequestNotificationTransport : IESSNotificationHttpTransport
    {
        public async Task<ESSNotificationResult> SendJsonAsync(
            string method,
            string absoluteUrl,
            string jsonBody,
            ESSAttestationProof attestation,
            int timeoutSeconds,
            CancellationToken cancellationToken)
        {
            byte[] payloadBytes = Encoding.UTF8.GetBytes(jsonBody ?? "{}");
            using (var request = new UnityWebRequest(absoluteUrl, method))
            {
                request.uploadHandler = new UploadHandlerRaw(payloadBytes);
                request.downloadHandler = new DownloadHandlerBuffer();
                request.timeout = Math.Max(5, timeoutSeconds);
                request.SetRequestHeader("Content-Type", "application/json; charset=utf-8");
                request.SetRequestHeader("Accept", "application/json");
                request.SetRequestHeader("X-ESS-SDK-Version", "1.4.1");

                if (attestation != null &&
                    !string.IsNullOrWhiteSpace(attestation.HeaderName) &&
                    !string.IsNullOrWhiteSpace(attestation.TokenValue))
                {
                    request.SetRequestHeader(attestation.HeaderName, attestation.TokenValue);
                }

                UnityWebRequestAsyncOperation op = request.SendWebRequest();
                while (!op.isDone)
                {
                    if (cancellationToken.IsCancellationRequested)
                    {
                        request.Abort();
                        return ESSNotificationResult.Fail("CANCELLED", "Request cancelled.", 0, true);
                    }

                    await Task.Delay(25);
                }

                int status = (int)request.responseCode;
                string body = request.downloadHandler != null ? request.downloadHandler.text : string.Empty;
                if (request.result == UnityWebRequest.Result.Success && status >= 200 && status < 300)
                {
                    return ESSNotificationResult.Ok("OK", "Synced cleanly.", status, body);
                }

                bool retryable =
                    request.result == UnityWebRequest.Result.ConnectionError ||
                    status == 0 ||
                    status == 408 ||
                    status == 429 ||
                    status >= 500;

                string errSummary = string.IsNullOrWhiteSpace(request.error)
                    ? $"HTTP {status}"
                    : request.error;

                return ESSNotificationResult.Fail(
                    retryable ? "NETWORK_OR_SERVER_TRANSIENT" : "REQUEST_REJECTED",
                    errSummary,
                    status,
                    retryable);
            }
        }
    }

    /// <summary>
    /// Versioned HTTPS client communicating with the central ESS Push Notification backend.
    /// </summary>
    public sealed class ESSNotificationApiClient
    {
        private readonly string _baseUrl;
        private readonly string _registerPath;
        private readonly string _revokePath;
        private readonly string _eventsPath;
        private readonly string _heartbeatPath;
        private readonly bool _allowInsecureHttpInDev;
        private readonly int _timeoutSeconds;
        private readonly IESSNotificationHttpTransport _transport;
        private readonly IESSAttestationProvider _attestationProvider;
        private readonly Func<bool> _isDevelopmentEnvironment;
        private string _scopedInstallationCredential;

        public string TelemetryAbsoluteUrl => _baseUrl + _eventsPath;
        public string ScopedInstallationCredential => _scopedInstallationCredential;

        public void SetScopedInstallationCredential(string credential)
        {
            _scopedInstallationCredential = string.IsNullOrWhiteSpace(credential) ? null : credential.Trim();
        }

        public ESSNotificationApiClient(
            string baseUrl,
            string registerPath,
            string revokePath,
            string eventsPath,
            bool allowInsecureHttpInDev,
            int timeoutSeconds = 15,
            IESSNotificationHttpTransport transport = null,
            IESSAttestationProvider attestationProvider = null,
            Func<bool> isDevelopmentEnvironment = null,
            string heartbeatPath = "/api/v1/installations/heartbeat")
        {
            _baseUrl = (baseUrl ?? string.Empty).Trim().TrimEnd('/');
            _registerPath = NormalizeRoutePath(registerPath, "/api/v1/installations/register");
            _revokePath = NormalizeRoutePath(revokePath, "/api/v1/installations/revoke");
            _eventsPath = NormalizeRoutePath(eventsPath, "/api/v1/events/ingest");
            _heartbeatPath = NormalizeRoutePath(heartbeatPath, "/api/v1/installations/heartbeat");
            _allowInsecureHttpInDev = allowInsecureHttpInDev;
            _timeoutSeconds = Math.Max(5, timeoutSeconds);
            _transport = transport ?? new UnityWebRequestNotificationTransport();
            _attestationProvider = attestationProvider;
            _isDevelopmentEnvironment = isDevelopmentEnvironment ?? (() => Debug.isDebugBuild || Application.isEditor);
        }

        public bool ValidateEndpointSecurity(out string error)
        {
            if (string.IsNullOrWhiteSpace(_baseUrl))
            {
                error = "BackendBaseUrl is not configured in ESSNotificationSettings.";
                return false;
            }

            if (!Uri.TryCreate(_baseUrl, UriKind.Absolute, out Uri parsed))
            {
                error = "BackendBaseUrl is not a valid absolute URI.";
                return false;
            }

            bool isHttps = string.Equals(parsed.Scheme, "https", StringComparison.OrdinalIgnoreCase);
            bool isHttp = string.Equals(parsed.Scheme, "http", StringComparison.OrdinalIgnoreCase);

            if (isHttps)
            {
                error = null;
                return true;
            }

            if (isHttp && _allowInsecureHttpInDev && _isDevelopmentEnvironment())
            {
                ESSNotificationLogger.Warn("Using cleartext HTTP backend URL in Development/Editor mode only.");
                error = null;
                return true;
            }

            error = "BackendBaseUrl must use HTTPS. Cleartext HTTP is blocked in release builds.";
            return false;
        }

        public async Task<ESSNotificationResult> RegisterInstallationAsync(
            ESSInstallationRegistration payload,
            CancellationToken cancellationToken)
        {
            if (payload == null)
            {
                return ESSNotificationResult.Fail("INVALID_PAYLOAD", "Registration payload is null.");
            }

            if (!ValidateEndpointSecurity(out string urlErr))
            {
                return ESSNotificationResult.Fail("INSECURE_ENDPOINT", urlErr);
            }

            ESSAttestationProof attestation = await ResolveAttestationAsync(payload.packageName, cancellationToken);
            string json = payload.ToJson();
            string url = _baseUrl + _registerPath;

            ESSNotificationLogger.Debug(
                $"Registering installation ({payload.registrationType}, {ESSNotificationLogger.MaskIdentifier(payload.installationId)}) -> {url}");

            return await _transport.SendJsonAsync("POST", url, json, attestation, _timeoutSeconds, cancellationToken);
        }

        public async Task<ESSNotificationResult> RevokeInstallationAsync(
            string installationUuid,
            string packageName,
            CancellationToken cancellationToken)
        {
            if (string.IsNullOrWhiteSpace(installationUuid))
            {
                return ESSNotificationResult.Fail("INVALID_UUID", "installationUuid is required.");
            }

            if (!ValidateEndpointSecurity(out string urlErr))
            {
                return ESSNotificationResult.Fail("INSECURE_ENDPOINT", urlErr);
            }

            ESSAttestationProof attestation = await ResolveScopedOrAttestationAsync(packageName, cancellationToken);
            string json = $"{{\"installationUuid\":\"{EscapeJson(installationUuid)}\"}}";
            string url = _baseUrl + _revokePath;

            return await _transport.SendJsonAsync("POST", url, json, attestation, _timeoutSeconds, cancellationToken);
        }

        public async Task<ESSNotificationResult> ReportTelemetryEventAsync(
            ESSNotificationTelemetryEvent evt,
            CancellationToken cancellationToken)
        {
            if (evt == null || string.IsNullOrWhiteSpace(evt.campaignId))
            {
                return ESSNotificationResult.Fail("INVALID_TELEMETRY", "campaignId is required for telemetry.");
            }

            if (!ValidateEndpointSecurity(out string urlErr))
            {
                return ESSNotificationResult.Fail("INSECURE_ENDPOINT", urlErr);
            }

            ESSAttestationProof attestation = await ResolveScopedOrAttestationAsync(evt.packageName, cancellationToken);
            string json = evt.ToJson();
            string url = _baseUrl + _eventsPath;

            return await _transport.SendJsonAsync("POST", url, json, attestation, _timeoutSeconds, cancellationToken);
        }

        public async Task<ESSNotificationResult> SendHeartbeatAsync(
            ESSInstallationHeartbeat heartbeat,
            string packageName,
            CancellationToken cancellationToken)
        {
            if (heartbeat == null || string.IsNullOrWhiteSpace(heartbeat.installationUuid))
            {
                return ESSNotificationResult.Fail("INVALID_HEARTBEAT", "installationUuid is required for heartbeat.");
            }

            if (!ValidateEndpointSecurity(out string urlErr))
            {
                return ESSNotificationResult.Fail("INSECURE_ENDPOINT", urlErr);
            }

            ESSAttestationProof attestation = await ResolveScopedOrAttestationAsync(packageName, cancellationToken);
            string json = heartbeat.ToJson();
            string url = _baseUrl + _heartbeatPath;

            return await _transport.SendJsonAsync("POST", url, json, attestation, _timeoutSeconds, cancellationToken);
        }

        private async Task<ESSAttestationProof> ResolveScopedOrAttestationAsync(
            string packageName,
            CancellationToken cancellationToken)
        {
            if (!string.IsNullOrEmpty(_scopedInstallationCredential))
            {
                return new ESSAttestationProof
                {
                    HeaderName = "Authorization",
                    TokenValue = "Bearer " + _scopedInstallationCredential,
                    ProviderType = "SCOPED_INSTALLATION_CREDENTIAL"
                };
            }

            return await ResolveAttestationAsync(packageName, cancellationToken);
        }

        private async Task<ESSAttestationProof> ResolveAttestationAsync(
            string packageName,
            CancellationToken cancellationToken)
        {
            if (_attestationProvider == null)
            {
                return null;
            }

            try
            {
                return await _attestationProvider.GetAttestationProofAsync(packageName, cancellationToken);
            }
            catch (Exception ex)
            {
                ESSNotificationLogger.Warn($"Attestation provider failed cleanly: {ex.Message}");
                return null;
            }
        }

        private static string NormalizeRoutePath(string path, string fallback)
        {
            string clean = string.IsNullOrWhiteSpace(path) ? fallback : path.Trim();
            return clean.StartsWith("/", StringComparison.Ordinal) ? clean : "/" + clean;
        }

        private static string EscapeJson(string raw)
        {
            return (raw ?? string.Empty).Replace("\\", "\\\\").Replace("\"", "\\\"");
        }
    }
}
