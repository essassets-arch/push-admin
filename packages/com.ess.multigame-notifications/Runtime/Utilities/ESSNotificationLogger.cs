using System;

namespace ESS.MultiGameNotifications.Utilities
{
    /// <summary>
    /// Centralized secret-redacting logger for ESS.MultiGameNotifications.
    /// Masks sensitive registration identifiers (FIDs, FCM tokens, attestation tokens)
    /// so full identifiers never leak into production Logcat or Unity logs.
    /// </summary>
    public static class ESSNotificationLogger
    {
        private const string Tag = "[ESS.Notifications]";

        public static bool DebugLoggingEnabled { get; set; }

        /// <summary>
        /// Custom sink hook for unit tests or external diagnostics.
        /// Defaults to UnityEngine.Debug logging.
        /// </summary>
        public static Action<string, string> CustomLogSink { get; set; }

        public static string MaskIdentifier(string identifier)
        {
            if (string.IsNullOrWhiteSpace(identifier))
            {
                return "<empty>";
            }

            string trimmed = identifier.Trim();
            if (trimmed.Length <= 10)
            {
                return "****";
            }

            return $"{trimmed.Substring(0, 4)}...{trimmed.Substring(trimmed.Length - 4)} (len={trimmed.Length})";
        }

        public static void Debug(string message)
        {
            if (!DebugLoggingEnabled)
            {
                return;
            }

            Emit("DEBUG", message);
        }

        public static void Info(string message)
        {
            Emit("INFO", message);
        }

        public static void Warn(string message)
        {
            Emit("WARN", message);
        }

        public static void Error(string message)
        {
            Emit("ERROR", message);
        }

        private static void Emit(string level, string message)
        {
            string formatted = $"{Tag} [{level}] {message}";
            if (CustomLogSink != null)
            {
                CustomLogSink(level, formatted);
                return;
            }

            switch (level)
            {
                case "ERROR":
                    UnityEngine.Debug.LogError(formatted);
                    break;
                case "WARN":
                    UnityEngine.Debug.LogWarning(formatted);
                    break;
                default:
                    UnityEngine.Debug.Log(formatted);
                    break;
            }
        }
    }
}
