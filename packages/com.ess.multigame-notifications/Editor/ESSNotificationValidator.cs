using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Xml;
using ESS.MultiGameNotifications.Core;
using ESS.MultiGameNotifications.Utilities;
using UnityEditor;
using UnityEditor.Build;
using UnityEditor.Build.Reporting;
#if UNITY_ANDROID
using UnityEditor.Android;
#endif
using UnityEngine;

namespace ESS.MultiGameNotifications.Editor
{
    public enum ESSValidationSeverity
    {
        Info = 0,
        Warning = 1,
        Error = 2
    }

    public sealed class ESSValidationIssue
    {
        public ESSValidationSeverity Severity { get; }
        public string Code { get; }
        public string Message { get; }

        public ESSValidationIssue(ESSValidationSeverity severity, string code, string message)
        {
            Severity = severity;
            Code = code ?? string.Empty;
            Message = message ?? string.Empty;
        }
    }

    public sealed class ESSValidationReport
    {
        public List<ESSValidationIssue> Issues { get; } = new List<ESSValidationIssue>();
        public string DetectedProjectId { get; set; }
        public string DetectedProjectNumber { get; set; }
        public string DetectedPackageName { get; set; }
        public string DetectedFirebaseAppId { get; set; }
        public int ClientCount { get; set; }

        public bool HasErrors => Issues.Any(i => i.Severity == ESSValidationSeverity.Error);
        public bool HasWarnings => Issues.Any(i => i.Severity == ESSValidationSeverity.Warning);
        public bool IsValid => !HasErrors;

        public void AddError(string code, string message) => Issues.Add(new ESSValidationIssue(ESSValidationSeverity.Error, code, message));
        public void AddWarning(string code, string message) => Issues.Add(new ESSValidationIssue(ESSValidationSeverity.Warning, code, message));
        public void AddInfo(string code, string message) => Issues.Add(new ESSValidationIssue(ESSValidationSeverity.Info, code, message));

        public void Merge(ESSValidationReport other)
        {
            if (other == null) return;
            Issues.AddRange(other.Issues);
            if (!string.IsNullOrEmpty(other.DetectedProjectId)) DetectedProjectId = other.DetectedProjectId;
            if (!string.IsNullOrEmpty(other.DetectedProjectNumber)) DetectedProjectNumber = other.DetectedProjectNumber;
            if (!string.IsNullOrEmpty(other.DetectedPackageName)) DetectedPackageName = other.DetectedPackageName;
            if (!string.IsNullOrEmpty(other.DetectedFirebaseAppId)) DetectedFirebaseAppId = other.DetectedFirebaseAppId;
            if (other.ClientCount > 0) ClientCount = other.ClientCount;
        }
    }

    /// <summary>
    /// Validates per-game google-services.json isolation, Android package identity,
    /// AndroidManifest FID declarations, HTTPS backend settings, and guarantees zero
    /// Firebase service-account private keys ever enter a Unity project or APK.
    /// </summary>
    public static class ESSNotificationValidator
    {
        private static readonly string[] PlaceholderMarkers =
        {
            "ACTUAL_",
            "YOUR_",
            "PLACEHOLDER",
            "VERIFIED_FIREBASE",
            "CHANGE_ME",
            "EXAMPLE_"
        };

        public static ESSValidationReport ValidateGoogleServicesJson(
            string jsonContent,
            string expectedPackageName,
            string expectedProjectId,
            string expectedAppId)
        {
            var report = new ESSValidationReport();

            if (string.IsNullOrWhiteSpace(jsonContent))
            {
                report.AddError("GS_EMPTY", "google-services.json content is empty.");
                return report;
            }

            // Guard against accidentally pasting a Firebase Admin service account JSON here!
            if (jsonContent.IndexOf("BEGIN PRIVATE KEY", StringComparison.OrdinalIgnoreCase) >= 0 ||
                jsonContent.IndexOf("\"service_account\"", StringComparison.OrdinalIgnoreCase) >= 0)
            {
                report.AddError("SECRET_LEAK_IN_GS",
                    "CRITICAL: google-services.json appears to contain a Firebase Admin service-account private key! Remove immediately.");
                return report;
            }

            Dictionary<string, object> root = ESSJsonCodec.ParseObject(jsonContent, out string parseError);
            if (root == null)
            {
                report.AddError("GS_INVALID_JSON", $"google-services.json is not valid JSON: {parseError}");
                return report;
            }

            Dictionary<string, object> projectInfo = ESSJsonCodec.GetObject(root, "project_info");
            if (projectInfo == null)
            {
                report.AddError("GS_MISSING_PROJECT_INFO", "google-services.json is missing 'project_info'.");
                return report;
            }

            string projectId = ESSJsonCodec.GetString(projectInfo, "project_id") ?? string.Empty;
            string projectNumber = ESSJsonCodec.GetString(projectInfo, "project_number") ?? string.Empty;
            report.DetectedProjectId = projectId;
            report.DetectedProjectNumber = projectNumber;

            if (!string.IsNullOrWhiteSpace(expectedProjectId) &&
                !string.Equals(projectId, expectedProjectId.Trim(), StringComparison.Ordinal))
            {
                report.AddError("GS_PROJECT_MISMATCH",
                    $"google-services.json project_id '{projectId}' does not match expected '{expectedProjectId}'.");
            }

            List<object> clients = ESSJsonCodec.GetArray(root, "client");
            if (clients == null || clients.Count == 0)
            {
                report.AddError("GS_NO_CLIENTS", "google-services.json contains no Android client entries.");
                return report;
            }

            report.ClientCount = clients.Count;
            if (clients.Count > 1)
            {
                report.AddError("GS_MULTI_CLIENT_VIOLATION",
                    $"google-services.json contains {clients.Count} client entries. Use the scoped single-client per-game JSON from the ESS vault to preserve per-game isolation.");
            }

            var matchedClient = FindClientByPackageOrFirst(clients, expectedPackageName);
            Dictionary<string, object> clientInfo = ESSJsonCodec.GetObject(matchedClient, "client_info");
            Dictionary<string, object> androidInfo = ESSJsonCodec.GetObject(clientInfo, "android_client_info");

            string actualAppId = ESSJsonCodec.GetString(clientInfo, "mobilesdk_app_id") ?? string.Empty;
            string actualPackage = ESSJsonCodec.GetString(androidInfo, "package_name") ?? string.Empty;
            report.DetectedFirebaseAppId = actualAppId;
            report.DetectedPackageName = actualPackage;

            if (string.IsNullOrWhiteSpace(actualPackage))
            {
                report.AddError("GS_MISSING_PACKAGE", "google-services.json client is missing android_client_info.package_name.");
            }
            else if (!string.IsNullOrWhiteSpace(expectedPackageName) &&
                     !string.Equals(actualPackage, expectedPackageName.Trim(), StringComparison.Ordinal))
            {
                report.AddError("GS_PACKAGE_MISMATCH",
                    $"google-services.json package_name '{actualPackage}' does not match expected game package '{expectedPackageName}'. Never copy another game's config!");
            }

            if (string.IsNullOrWhiteSpace(actualAppId) || !actualAppId.Contains(":android:"))
            {
                report.AddError("GS_INVALID_APP_ID", $"google-services.json has an invalid mobilesdk_app_id '{actualAppId}'.");
            }
            else if (!string.IsNullOrWhiteSpace(expectedAppId) &&
                     !string.Equals(actualAppId, expectedAppId.Trim(), StringComparison.Ordinal))
            {
                report.AddError("GS_APP_ID_MISMATCH",
                    $"google-services.json mobilesdk_app_id '{actualAppId}' does not match expected '{expectedAppId}'.");
            }

            if (report.IsValid)
            {
                report.AddInfo("GS_VERIFIED",
                    $"Verified single-client google-services.json ({actualPackage} -> {actualAppId} in {projectId}).");
            }

            return report;
        }

        public static ESSValidationReport ValidateSettingsAsset(
            ESSNotificationSettings settings,
            string unityPlayerPackageName,
            bool isReleaseBuild = false)
        {
            var report = new ESSValidationReport();

            if (ReferenceEquals(settings, null))
            {
                report.AddError("SETTINGS_MISSING", "ESSNotificationSettings asset is null.");
                return report;
            }

            if (!settings.ValidateBasicFields(out string basicErr))
            {
                report.AddError("SETTINGS_INVALID", basicErr);
            }

            CheckNoPlaceholderOrSecret(report, "ExpectedPackageName", settings.ExpectedPackageName);
            CheckNoPlaceholderOrSecret(report, "ExpectedFirebaseAppId", settings.ExpectedFirebaseAppId);
            CheckNoPlaceholderOrSecret(report, "BackendBaseUrl", settings.BackendBaseUrl);

            if (!string.IsNullOrWhiteSpace(unityPlayerPackageName) &&
                !string.Equals(settings.ExpectedPackageName?.Trim(), unityPlayerPackageName.Trim(), StringComparison.Ordinal))
            {
                report.AddError("PLAYER_PACKAGE_MISMATCH",
                    $"ESSNotificationSettings.ExpectedPackageName ('{settings.ExpectedPackageName}') does not match Unity PlayerSettings Android applicationIdentifier ('{unityPlayerPackageName}').");
            }

            if (string.IsNullOrWhiteSpace(settings.BackendBaseUrl))
            {
                report.AddError("BACKEND_URL_MISSING", "BackendBaseUrl must be configured.");
            }
            else if (!Uri.TryCreate(settings.BackendBaseUrl.Trim(), UriKind.Absolute, out Uri uri))
            {
                report.AddError("BACKEND_URL_INVALID", $"BackendBaseUrl '{settings.BackendBaseUrl}' is not a valid URL.");
            }
            else if (string.Equals(uri.Scheme, "http", StringComparison.OrdinalIgnoreCase))
            {
                if (isReleaseBuild || !settings.AllowCleartextHttpInDevBuilds)
                {
                    report.AddError("BACKEND_URL_INSECURE",
                        "BackendBaseUrl uses cleartext HTTP. HTTPS is mandatory for production builds (or enable AllowCleartextHttpInDevBuilds for local dev only).");
                }
                else
                {
                    report.AddWarning("BACKEND_URL_DEV_HTTP",
                        "BackendBaseUrl uses HTTP in development mode. Switch to HTTPS before Release builds.");
                }
            }
            else if (!string.Equals(uri.Scheme, "https", StringComparison.OrdinalIgnoreCase))
            {
                report.AddError("BACKEND_URL_SCHEME", $"Unsupported BackendBaseUrl scheme '{uri.Scheme}'. Use https://.");
            }

            return report;
        }

        public static ESSValidationReport ScanDirectoryForForbiddenSecrets(string assetsFolderPath)
        {
            var report = new ESSValidationReport();
            if (string.IsNullOrWhiteSpace(assetsFolderPath) || !Directory.Exists(assetsFolderPath))
            {
                return report;
            }

            try
            {
                foreach (string p8Path in Directory.EnumerateFiles(assetsFolderPath, "*.p8", SearchOption.AllDirectories))
                {
                    report.AddError("FORBIDDEN_APNS_P8_KEY",
                        $"SECURITY VIOLATION: Apple APNs private key (.p8) detected inside Unity Assets: {p8Path}. Upload .p8 ONLY to Firebase Console; never bundle it in Unity.");
                }

                foreach (string filePath in Directory.EnumerateFiles(assetsFolderPath, "*.json", SearchOption.AllDirectories))
                {
                    string fileName = Path.GetFileName(filePath);
                    if (fileName.IndexOf("service-account", StringComparison.OrdinalIgnoreCase) >= 0 ||
                        fileName.IndexOf("service_account", StringComparison.OrdinalIgnoreCase) >= 0 ||
                        fileName.IndexOf("firebase-adminsdk", StringComparison.OrdinalIgnoreCase) >= 0)
                    {
                        report.AddError("FORBIDDEN_SERVICE_ACCOUNT_FILE",
                            $"SECURITY VIOLATION: Forbidden Firebase service-account file detected inside Unity Assets: {filePath}");
                        continue;
                    }

                    var info = new FileInfo(filePath);
                    if (info.Length > 0 && info.Length <= 512 * 1024)
                    {
                        string content = File.ReadAllText(filePath);
                        if (content.IndexOf("BEGIN PRIVATE KEY", StringComparison.OrdinalIgnoreCase) >= 0 ||
                            content.IndexOf("\"type\": \"service_account\"", StringComparison.OrdinalIgnoreCase) >= 0 ||
                            content.IndexOf("\"type\":\"service_account\"", StringComparison.OrdinalIgnoreCase) >= 0)
                        {
                            report.AddError("FORBIDDEN_PRIVATE_KEY_CONTENT",
                                $"SECURITY VIOLATION: Private key or service-account credential detected inside Unity Assets file: {filePath}");
                        }
                    }
                }
            }
            catch (Exception ex)
            {
                report.AddWarning("SECRET_SCAN_PARTIAL", $"Could not scan all JSON files under Assets/: {ex.Message}");
            }

            return report;
        }

        public static ESSValidationReport ValidateAndroidManifestContent(
            string manifestXml,
            string expectedDefaultChannelId = null)
        {
            var report = new ESSValidationReport();
            if (string.IsNullOrWhiteSpace(manifestXml))
            {
                report.AddWarning("MANIFEST_MISSING",
                    "Custom Assets/Plugins/Android/AndroidManifest.xml not found yet. Add POST_NOTIFICATIONS, ESSFirebaseMessagingService, default_notification_channel_id, and firebase_messaging_installation_id_enabled before Android build.");
                return report;
            }

            if (manifestXml.IndexOf("android.permission.POST_NOTIFICATIONS", StringComparison.Ordinal) < 0)
            {
                report.AddWarning("MANIFEST_MISSING_POST_NOTIF",
                    "AndroidManifest.xml does not declare android.permission.POST_NOTIFICATIONS (required for Android 13+ / API 33+).");
            }

            if (manifestXml.IndexOf("com.ess.notifications.ESSFirebaseMessagingService", StringComparison.Ordinal) < 0)
            {
                report.AddWarning("MANIFEST_MISSING_SERVICE",
                    "AndroidManifest.xml does not declare com.ess.notifications.ESSFirebaseMessagingService with com.google.firebase.MESSAGING_EVENT intent filter.");
            }

            if (manifestXml.IndexOf("firebase_messaging_installation_id_enabled", StringComparison.Ordinal) >= 0)
            {
                report.AddInfo("MANIFEST_FID_DECLARED",
                    "AndroidManifest.xml declares firebase_messaging_installation_id_enabled (ensure firebase-messaging >= 25.1.0 / BoM 35.3.0 is present in Gradle).");
            }
            else
            {
                report.AddWarning("MANIFEST_FID_NOT_DECLARED",
                    "firebase_messaging_installation_id_enabled metadata not found in AndroidManifest.xml. Add it for FID mode (firebase-messaging >= 25.1.0) or remain explicitly in FCM_TOKEN mode.");
            }

            if (!string.IsNullOrWhiteSpace(expectedDefaultChannelId))
            {
                string trimmedChannel = expectedDefaultChannelId.Trim();
                bool hasDefaultChannelMeta = manifestXml.IndexOf(
                    "com.google.firebase.messaging.default_notification_channel_id",
                    StringComparison.Ordinal) >= 0;

                if (!hasDefaultChannelMeta)
                {
                    report.AddWarning("MANIFEST_MISSING_DEFAULT_CHANNEL",
                        $"AndroidManifest.xml does not declare com.google.firebase.messaging.default_notification_channel_id (expected '{trimmedChannel}'). Background/terminated FCM tray alerts will fall back to fcm_fallback_notification_channel.");
                }
                else if (manifestXml.IndexOf($"\"{trimmedChannel}\"", StringComparison.Ordinal) >= 0)
                {
                    report.AddInfo("MANIFEST_DEFAULT_CHANNEL_VERIFIED",
                        $"AndroidManifest.xml binds default FCM notification channel '{trimmedChannel}'.");
                }
                else
                {
                    report.AddWarning("MANIFEST_DEFAULT_CHANNEL_MISMATCH",
                        $"AndroidManifest.xml declares default_notification_channel_id, but value does not match ESSNotificationSettings.DefaultChannelId ('{trimmedChannel}').");
                }
            }

            return report;
        }

        public static ESSValidationReport ValidateMainGradleContent(
            string mainGradleText,
            bool requirePlayIntegrityAppCheck,
            bool isReleaseBuild = false)
        {
            var report = new ESSValidationReport();
            if (string.IsNullOrWhiteSpace(mainGradleText))
            {
                report.AddWarning("GRADLE_MAIN_MISSING",
                    "Assets/Plugins/Android/mainTemplate.gradle not found. Ensure Firebase Messaging & App Check Play Integrity dependencies are declared.");
                return report;
            }

            if (mainGradleText.IndexOf("firebase-messaging", StringComparison.Ordinal) >= 0)
            {
                report.AddInfo("GRADLE_FCM_DECLARED", "mainTemplate.gradle declares firebase-messaging.");
            }
            else
            {
                report.AddWarning("GRADLE_FCM_MISSING", "mainTemplate.gradle is missing com.google.firebase:firebase-messaging.");
            }

            if (requirePlayIntegrityAppCheck)
            {
                if (mainGradleText.IndexOf("firebase-appcheck-playintegrity", StringComparison.Ordinal) >= 0)
                {
                    report.AddInfo("GRADLE_APP_CHECK_DECLARED",
                        "mainTemplate.gradle declares com.google.firebase:firebase-appcheck-playintegrity.");
                }
                else if (isReleaseBuild)
                {
                    report.AddError("GRADLE_APP_CHECK_MISSING",
                        "Release build has EnablePlayIntegrityAppCheck=true, but mainTemplate.gradle is missing implementation 'com.google.firebase:firebase-appcheck-playintegrity'.");
                }
                else
                {
                    report.AddWarning("GRADLE_APP_CHECK_MISSING",
                        "mainTemplate.gradle is missing implementation 'com.google.firebase:firebase-appcheck-playintegrity' (required for production Play Store App Check attestation).");
                }
            }

            return report;
        }

        public static ESSValidationReport ValidateProjectSetup(
            ESSNotificationSettings settings,
            string projectRootPath,
            string unityPlayerPackageName,
            bool isReleaseBuild = false)
        {
            var report = new ESSValidationReport();
            report.Merge(ValidateSettingsAsset(settings, unityPlayerPackageName, isReleaseBuild));

            if (string.IsNullOrWhiteSpace(projectRootPath))
            {
                return report;
            }

            string assetsDir = Path.Combine(projectRootPath, "Assets");
            report.Merge(ScanDirectoryForForbiddenSecrets(assetsDir));

            string gsPath = Path.Combine(assetsDir, "Plugins", "Android", "google-services.json");
            if (!File.Exists(gsPath))
            {
                report.AddError("GS_FILE_MISSING",
                    $"Missing game-specific google-services.json at '{gsPath}'. Copy ONLY this game's verified file from the ESS vault.");
            }
            else if (!ReferenceEquals(settings, null))
            {
                report.Merge(ValidateGoogleServicesJson(
                    File.ReadAllText(gsPath),
                    settings.ExpectedPackageName,
                    settings.ExpectedFirebaseProjectId,
                    settings.ExpectedFirebaseAppId));
            }

            string manifestPath = Path.Combine(assetsDir, "Plugins", "Android", "AndroidManifest.xml");
            string manifestXml = File.Exists(manifestPath) ? File.ReadAllText(manifestPath) : null;
            string expectedChannel = !ReferenceEquals(settings, null) ? settings.DefaultChannelId : null;
            report.Merge(ValidateAndroidManifestContent(manifestXml, expectedChannel));

            string mainGradlePath = Path.Combine(assetsDir, "Plugins", "Android", "mainTemplate.gradle");
            string mainGradleText = File.Exists(mainGradlePath) ? File.ReadAllText(mainGradlePath) : null;
            bool requireAppCheck = !ReferenceEquals(settings, null) && settings.EnablePlayIntegrityAppCheck;
            report.Merge(ValidateMainGradleContent(mainGradleText, requireAppCheck, isReleaseBuild));

            return report;
        }

        public static ESSValidationReport ValidateGoogleServiceInfoPlist(
            string plistXml,
            string expectedBundleId,
            string expectedProjectId,
            string expectedIosAppId)
        {
            var report = new ESSValidationReport();

            if (string.IsNullOrWhiteSpace(plistXml))
            {
                report.AddError("PLIST_EMPTY", "GoogleService-Info.plist content is empty.");
                return report;
            }

            if (plistXml.IndexOf("BEGIN PRIVATE KEY", StringComparison.OrdinalIgnoreCase) >= 0 ||
                plistXml.IndexOf("service_account", StringComparison.OrdinalIgnoreCase) >= 0)
            {
                report.AddError("SECRET_LEAK_IN_PLIST",
                    "CRITICAL: GoogleService-Info.plist appears to contain a private key! Remove immediately.");
                return report;
            }

            var values = new Dictionary<string, string>(StringComparer.Ordinal);
            try
            {
                var readerSettings = new XmlReaderSettings
                {
                    DtdProcessing = DtdProcessing.Ignore,
                    XmlResolver = null,
                    IgnoreComments = true,
                    IgnoreWhitespace = true
                };

                var doc = new XmlDocument { XmlResolver = null };
                using (var sr = new StringReader(plistXml))
                using (var reader = XmlReader.Create(sr, readerSettings))
                {
                    doc.Load(reader);
                }

                XmlNode dictNode = doc.SelectSingleNode("/plist/dict");
                if (dictNode != null)
                {
                    string currentKey = null;
                    foreach (XmlNode child in dictNode.ChildNodes)
                    {
                        if (child.NodeType != XmlNodeType.Element)
                        {
                            continue;
                        }

                        if (string.Equals(child.Name, "key", StringComparison.Ordinal))
                        {
                            currentKey = child.InnerText?.Trim();
                        }
                        else if (!string.IsNullOrEmpty(currentKey))
                        {
                            if (string.Equals(child.Name, "string", StringComparison.Ordinal))
                            {
                                values[currentKey] = child.InnerText?.Trim() ?? string.Empty;
                            }
                            else if (string.Equals(child.Name, "true", StringComparison.Ordinal) ||
                                     string.Equals(child.Name, "false", StringComparison.Ordinal))
                            {
                                values[currentKey] = child.Name;
                            }
                            currentKey = null;
                        }
                    }
                }
            }
            catch (Exception ex)
            {
                report.AddError("PLIST_INVALID_XML", $"GoogleService-Info.plist is not valid XML: {ex.Message}");
                return report;
            }

            values.TryGetValue("PROJECT_ID", out string projectId);
            values.TryGetValue("GCM_SENDER_ID", out string senderId);
            values.TryGetValue("BUNDLE_ID", out string bundleId);
            values.TryGetValue("GOOGLE_APP_ID", out string googleAppId);

            report.DetectedProjectId = projectId ?? string.Empty;
            report.DetectedProjectNumber = senderId ?? string.Empty;
            report.DetectedPackageName = bundleId ?? string.Empty;
            report.DetectedFirebaseAppId = googleAppId ?? string.Empty;
            report.ClientCount = string.IsNullOrWhiteSpace(bundleId) ? 0 : 1;

            if (string.IsNullOrWhiteSpace(projectId))
            {
                report.AddError("PLIST_MISSING_PROJECT_ID", "GoogleService-Info.plist is missing PROJECT_ID.");
            }
            else if (!string.IsNullOrWhiteSpace(expectedProjectId) &&
                     !string.Equals(projectId, expectedProjectId.Trim(), StringComparison.Ordinal))
            {
                report.AddError("PLIST_PROJECT_MISMATCH",
                    $"GoogleService-Info.plist PROJECT_ID '{projectId}' does not match expected '{expectedProjectId}'.");
            }

            if (string.IsNullOrWhiteSpace(bundleId))
            {
                report.AddError("PLIST_MISSING_BUNDLE_ID", "GoogleService-Info.plist is missing BUNDLE_ID.");
            }
            else if (!string.IsNullOrWhiteSpace(expectedBundleId) &&
                     !string.Equals(bundleId, expectedBundleId.Trim(), StringComparison.Ordinal))
            {
                report.AddError("PLIST_BUNDLE_MISMATCH",
                    $"GoogleService-Info.plist BUNDLE_ID '{bundleId}' does not match expected '{expectedBundleId}'.");
            }

            if (string.IsNullOrWhiteSpace(googleAppId) || !googleAppId.Contains(":ios:"))
            {
                report.AddError("PLIST_INVALID_APP_ID",
                    $"GoogleService-Info.plist has an invalid iOS GOOGLE_APP_ID '{googleAppId}'.");
            }
            else if (!string.IsNullOrWhiteSpace(expectedIosAppId) &&
                     !string.Equals(googleAppId, expectedIosAppId.Trim(), StringComparison.Ordinal))
            {
                report.AddError("PLIST_APP_ID_MISMATCH",
                    $"GoogleService-Info.plist GOOGLE_APP_ID '{googleAppId}' does not match expected '{expectedIosAppId}'.");
            }

            if (report.IsValid)
            {
                report.AddInfo("PLIST_VERIFIED",
                    $"Verified GoogleService-Info.plist ({bundleId} -> {googleAppId} in {projectId}).");
            }

            return report;
        }

        public static ESSValidationReport ValidateIosProjectSetup(
            ESSNotificationSettings settings,
            string projectRootPath,
            string unityIosBundleId,
            bool isReleaseBuild = false)
        {
            var report = new ESSValidationReport();

            if (ReferenceEquals(settings, null))
            {
                report.AddError("SETTINGS_MISSING", "ESSNotificationSettings asset is null.");
                return report;
            }

            if (!settings.ValidateBasicFieldsForPlatform(RuntimePlatform.IPhonePlayer, out string basicErr))
            {
                report.AddError("IOS_SETTINGS_INVALID", basicErr);
            }

            string expectedBundle = settings.GetExpectedPackageIdForPlatform(RuntimePlatform.IPhonePlayer);
            CheckNoPlaceholderOrSecret(report, "ExpectedIosBundleId", expectedBundle);
            CheckNoPlaceholderOrSecret(report, "ExpectedIosFirebaseAppId", settings.ExpectedIosFirebaseAppId);
            CheckNoPlaceholderOrSecret(report, "BackendBaseUrl", settings.BackendBaseUrl);

            if (!string.IsNullOrWhiteSpace(unityIosBundleId) &&
                !string.Equals(expectedBundle, unityIosBundleId.Trim(), StringComparison.Ordinal))
            {
                report.AddError("IOS_BUNDLE_MISMATCH",
                    $"Expected iOS Bundle ID ('{expectedBundle}') does not match Unity iOS applicationIdentifier ('{unityIosBundleId}').");
            }

            if (string.IsNullOrWhiteSpace(settings.BackendBaseUrl))
            {
                report.AddError("BACKEND_URL_MISSING", "BackendBaseUrl must be configured.");
            }
            else if (!Uri.TryCreate(settings.BackendBaseUrl.Trim(), UriKind.Absolute, out Uri uri))
            {
                report.AddError("BACKEND_URL_INVALID", $"BackendBaseUrl '{settings.BackendBaseUrl}' is not a valid URL.");
            }
            else if (string.Equals(uri.Scheme, "http", StringComparison.OrdinalIgnoreCase) &&
                     (isReleaseBuild || !settings.AllowCleartextHttpInDevBuilds))
            {
                report.AddError("BACKEND_URL_INSECURE",
                    "BackendBaseUrl uses cleartext HTTP. HTTPS is mandatory for iOS App Transport Security and release builds.");
            }

            if (string.IsNullOrWhiteSpace(projectRootPath))
            {
                return report;
            }

            string assetsDir = Path.Combine(projectRootPath, "Assets");
            report.Merge(ScanDirectoryForForbiddenSecrets(assetsDir));

            string plistPath = Path.Combine(assetsDir, "Plugins", "iOS", "GoogleService-Info.plist");
            if (!File.Exists(plistPath))
            {
                report.AddError("PLIST_FILE_MISSING",
                    $"Missing game-specific GoogleService-Info.plist at '{plistPath}'. Copy ONLY this game's verified iOS config from the ESS vault.");
            }
            else
            {
                report.Merge(ValidateGoogleServiceInfoPlist(
                    File.ReadAllText(plistPath),
                    expectedBundle,
                    settings.ExpectedFirebaseProjectId,
                    settings.ExpectedIosFirebaseAppId));
            }

            return report;
        }

        [MenuItem("Tools/ESS Notifications/Validate Push Setup")]
        public static void RunMenuValidation()
        {
            ESSNotificationSettings settings = Resources.Load<ESSNotificationSettings>("ESSNotificationSettings");
            string projectRoot = Path.GetFullPath(Path.Combine(Application.dataPath, ".."));
            string androidPkg = PlayerSettings.GetApplicationIdentifier(NamedBuildTarget.Android);

            ESSValidationReport report = ValidateProjectSetup(settings, projectRoot, androidPkg, !EditorUserBuildSettings.development);
            foreach (ESSValidationIssue issue in report.Issues)
            {
                string line = $"[ESS.Notifications Validator] [{issue.Code}] {issue.Message}";
                switch (issue.Severity)
                {
                    case ESSValidationSeverity.Error:
                        Debug.LogError(line);
                        break;
                    case ESSValidationSeverity.Warning:
                        Debug.LogWarning(line);
                        break;
                    default:
                        Debug.Log(line);
                        break;
                }
            }

            if (report.IsValid)
            {
                Debug.Log("[ESS.Notifications Validator] PASS: All required checks passed.");
            }
        }

        private static Dictionary<string, object> FindClientByPackageOrFirst(List<object> clients, string expectedPackageName)
        {
            Dictionary<string, object> first = clients[0] as Dictionary<string, object>;
            if (string.IsNullOrWhiteSpace(expectedPackageName))
            {
                return first;
            }

            foreach (object entry in clients)
            {
                var clientObj = entry as Dictionary<string, object>;
                var clientInfo = ESSJsonCodec.GetObject(clientObj, "client_info");
                var androidInfo = ESSJsonCodec.GetObject(clientInfo, "android_client_info");
                string pkg = ESSJsonCodec.GetString(androidInfo, "package_name");
                if (string.Equals(pkg, expectedPackageName.Trim(), StringComparison.Ordinal))
                {
                    return clientObj;
                }
            }

            return first;
        }

        private static void CheckNoPlaceholderOrSecret(ESSValidationReport report, string fieldName, string value)
        {
            if (string.IsNullOrWhiteSpace(value))
            {
                return;
            }

            if (value.IndexOf("BEGIN PRIVATE KEY", StringComparison.OrdinalIgnoreCase) >= 0 ||
                value.IndexOf("firebase-adminsdk", StringComparison.OrdinalIgnoreCase) >= 0)
            {
                report.AddError("SECRET_IN_SETTINGS",
                    $"SECURITY VIOLATION: '{fieldName}' must never contain private keys or service-account identifiers.");
                return;
            }

            for (int i = 0; i < PlaceholderMarkers.Length; i++)
            {
                if (value.IndexOf(PlaceholderMarkers[i], StringComparison.OrdinalIgnoreCase) >= 0)
                {
                    report.AddError("PLACEHOLDER_VALUE",
                        $"Field '{fieldName}' still contains placeholder text ('{PlaceholderMarkers[i]}'). Replace with the verified game value.");
                    return;
                }
            }
        }
    }

    /// <summary>
    /// Android build-time safety guard that prevents shipping an APK with a mismatched
    /// google-services.json or an accidentally copied Firebase service-account JSON.
    /// Runs ONLY when `Assets/Resources/ESSNotificationSettings.asset` exists in the project.
    /// </summary>
    public sealed class ESSAndroidPushPreprocessValidator : IPreprocessBuildWithReport
    {
        public int callbackOrder => 10;

        public void OnPreprocessBuild(BuildReport report)
        {
            if (report == null || report.summary.platform != BuildTarget.Android)
            {
                return;
            }

            ESSNotificationSettings settings = Resources.Load<ESSNotificationSettings>("ESSNotificationSettings");
            if (settings == null || !settings.EnableNotifications)
            {
                return;
            }

            string projectRoot = Path.GetFullPath(Path.Combine(Application.dataPath, ".."));
            string androidPkg = PlayerSettings.GetApplicationIdentifier(NamedBuildTarget.Android);
            bool isRelease = (report.summary.options & BuildOptions.Development) == 0;

            ESSValidationReport validation = ESSNotificationValidator.ValidateProjectSetup(
                settings,
                projectRoot,
                androidPkg,
                isRelease);

            if (validation.HasErrors)
            {
                string summary = string.Join("\n - ", validation.Issues
                    .Where(i => i.Severity == ESSValidationSeverity.Error)
                    .Select(i => $"[{i.Code}] {i.Message}"));

                throw new BuildFailedException(
                    "ESS.MultiGameNotifications Android pre-build validation failed:\n - " + summary);
            }
        }
    }

    /// <summary>
    /// iOS build-time safety guard ensuring GoogleService-Info.plist matches the game's
    /// Bundle ID &amp; Firebase iOS App ID and that zero .p8 or service-account secrets exist in Assets/.
    /// </summary>
    public sealed class ESSIosPushPreprocessValidator : IPreprocessBuildWithReport
    {
        public int callbackOrder => 11;

        public void OnPreprocessBuild(BuildReport report)
        {
            if (report == null || report.summary.platform != BuildTarget.iOS)
            {
                return;
            }

            ESSNotificationSettings settings = Resources.Load<ESSNotificationSettings>("ESSNotificationSettings");
            if (settings == null || !settings.EnableNotifications)
            {
                return;
            }

            string projectRoot = Path.GetFullPath(Path.Combine(Application.dataPath, ".."));
            string iosBundleId = PlayerSettings.GetApplicationIdentifier(NamedBuildTarget.iOS);
            bool isRelease = (report.summary.options & BuildOptions.Development) == 0;

            ESSValidationReport validation = ESSNotificationValidator.ValidateIosProjectSetup(
                settings,
                projectRoot,
                iosBundleId,
                isRelease);

            if (validation.HasErrors)
            {
                string summary = string.Join("\n - ", validation.Issues
                    .Where(i => i.Severity == ESSValidationSeverity.Error)
                    .Select(i => $"[{i.Code}] {i.Message}"));

                throw new BuildFailedException(
                    "ESS.MultiGameNotifications iOS pre-build validation failed:\n - " + summary);
            }
        }
    }

#if UNITY_ANDROID
    /// <summary>
    /// Copies the game's validated `Assets/Plugins/Android/google-services.json` into the generated
    /// Gradle `:launcher` module so `com.google.gms.google-services` processes Firebase resources cleanly.
    /// Runs at callbackOrder = 20 (strictly preserving game-specific postprocessors such as InkClash at 50).
    /// </summary>
    public sealed class ESSAndroidGradlePostprocessor : IPostGenerateGradleAndroidProject
    {
        public int callbackOrder => 20;

        public void OnPostGenerateGradleAndroidProject(string unityLibraryPath)
        {
            ESSNotificationSettings settings = Resources.Load<ESSNotificationSettings>("ESSNotificationSettings");
            if (settings == null || !settings.EnableNotifications)
            {
                return;
            }

            string sourceGs = Path.GetFullPath(Path.Combine(Application.dataPath, "Plugins", "Android", "google-services.json"));
            if (!File.Exists(sourceGs))
            {
                return;
            }

            string launcherDir = Path.GetFullPath(Path.Combine(unityLibraryPath, "..", "launcher"));
            if (!Directory.Exists(launcherDir))
            {
                return;
            }

            string destGs = Path.Combine(launcherDir, "google-services.json");
            File.Copy(sourceGs, destGs, overwrite: true);
            Debug.Log($"[ESS.Notifications] Copied verified google-services.json -> {destGs}");
        }
    }
#endif
}
