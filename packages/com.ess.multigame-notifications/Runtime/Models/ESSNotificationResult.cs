using System;

namespace ESS.MultiGameNotifications.Models
{
    public sealed class ESSNotificationResult
    {
        public bool Success { get; }
        public string Code { get; }
        public string Message { get; }
        public int HttpStatusCode { get; }
        public bool IsRetryable { get; }
        public string ResponseBody { get; }

        private ESSNotificationResult(
            bool success,
            string code,
            string message,
            int httpStatusCode = 0,
            bool isRetryable = false,
            string responseBody = null)
        {
            Success = success;
            Code = code ?? string.Empty;
            Message = message ?? string.Empty;
            HttpStatusCode = httpStatusCode;
            IsRetryable = isRetryable;
            ResponseBody = responseBody ?? string.Empty;
        }

        public static ESSNotificationResult Ok(
            string code = "OK",
            string message = "",
            int httpStatus = 200,
            string responseBody = null)
        {
            return new ESSNotificationResult(true, code, message, httpStatus, false, responseBody);
        }

        public static ESSNotificationResult Fail(
            string code,
            string message,
            int httpStatus = 0,
            bool isRetryable = false,
            string responseBody = null)
        {
            return new ESSNotificationResult(false, code, message, httpStatus, isRetryable, responseBody);
        }
    }

    public sealed class ESSNotificationDiagnosticsSnapshot
    {
        public bool Initialized { get; set; }
        public string ActiveProviderName { get; set; }
        public string AppCheckProviderName { get; set; }
        public string RuntimePackageName { get; set; }
        public string ExpectedPackageName { get; set; }
        public bool PackageIdentityMatched { get; set; }
        public ESSRegistrationType RegistrationType { get; set; }
        public string MaskedIdentifier { get; set; }
        public ESSNotificationPermissionState PermissionState { get; set; }
        public bool RegisteredWithBackend { get; set; }
        public string LastRegistrationUtc { get; set; }
        public int PendingRetryAttempts { get; set; }
        public string LastError { get; set; }
    }
}
