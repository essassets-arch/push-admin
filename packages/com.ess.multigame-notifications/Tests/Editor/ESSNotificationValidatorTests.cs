using System;
using System.IO;
using System.Linq;
using System.Runtime.Serialization;
using ESS.MultiGameNotifications.Core;
using ESS.MultiGameNotifications.Editor;
using ESS.MultiGameNotifications.Utilities;
using NUnit.Framework;
using UnityEngine;

namespace ESS.MultiGameNotifications.Tests.Editor
{
    public sealed class ESSNotificationValidatorTests
    {
        private const string ValidBlockGridJson = @"{
  ""project_info"": {
    ""project_number"": ""403886749307"",
    ""project_id"": ""ess-multigame-notifications"",
    ""storage_bucket"": ""ess-multigame-notifications.firebasestorage.app""
  },
  ""client"": [
    {
      ""client_info"": {
        ""mobilesdk_app_id"": ""1:403886749307:android:84e86a26eebf5b0a96d4de"",
        ""android_client_info"": {
          ""package_name"": ""com.emperorsmartsolutions.block_grid_zen_offline""
        }
      },
      ""api_key"": [
        { ""current_key"": ""AIzaSySyntheticUnitTestPlaceholderOnly000"" }
      ]
    }
  ],
  ""configuration_version"": ""1""
}";

        [Test]
        public void ValidateGoogleServicesJson_ValidSingleClient_Passes()
        {
            ESSValidationReport report = ESSNotificationValidator.ValidateGoogleServicesJson(
                ValidBlockGridJson,
                "com.emperorsmartsolutions.block_grid_zen_offline",
                "ess-multigame-notifications",
                "1:403886749307:android:84e86a26eebf5b0a96d4de");

            Assert.IsTrue(report.IsValid, "Expected valid single-client google-services.json to pass.");
            Assert.AreEqual(1, report.ClientCount);
            Assert.AreEqual("ess-multigame-notifications", report.DetectedProjectId);
            Assert.AreEqual("com.emperorsmartsolutions.block_grid_zen_offline", report.DetectedPackageName);
            Assert.AreEqual("1:403886749307:android:84e86a26eebf5b0a96d4de", report.DetectedFirebaseAppId);
        }

        [Test]
        public void ValidateGoogleServicesJson_WrongPackageName_FailsWithPackageMismatch()
        {
            ESSValidationReport report = ESSNotificationValidator.ValidateGoogleServicesJson(
                ValidBlockGridJson,
                "com.emperorsmartsolutions.carromclash",
                "ess-multigame-notifications",
                "1:403886749307:android:84e86a26eebf5b0a96d4de");

            Assert.IsFalse(report.IsValid);
            Assert.IsTrue(report.Issues.Any(i => i.Code == "GS_PACKAGE_MISMATCH"));
        }

        [Test]
        public void ValidateGoogleServicesJson_WrongProjectId_FailsWithProjectMismatch()
        {
            ESSValidationReport report = ESSNotificationValidator.ValidateGoogleServicesJson(
                ValidBlockGridJson,
                "com.emperorsmartsolutions.block_grid_zen_offline",
                "carrom-clash-c3efc",
                "1:403886749307:android:84e86a26eebf5b0a96d4de");

            Assert.IsFalse(report.IsValid);
            Assert.IsTrue(report.Issues.Any(i => i.Code == "GS_PROJECT_MISMATCH"));
        }

        [Test]
        public void ValidateGoogleServicesJson_WrongFirebaseAppId_FailsWithAppIdMismatch()
        {
            ESSValidationReport report = ESSNotificationValidator.ValidateGoogleServicesJson(
                ValidBlockGridJson,
                "com.emperorsmartsolutions.block_grid_zen_offline",
                "ess-multigame-notifications",
                "1:403886749307:android:0000000000000000000000");

            Assert.IsFalse(report.IsValid);
            Assert.IsTrue(report.Issues.Any(i => i.Code == "GS_APP_ID_MISMATCH"));
        }

        [Test]
        public void ValidateGoogleServicesJson_MultiClientFile_FailsIsolationCheck()
        {
            string multiClientJson = @"{
  ""project_info"": { ""project_number"": ""403886749307"", ""project_id"": ""ess-multigame-notifications"" },
  ""client"": [
    { ""client_info"": { ""mobilesdk_app_id"": ""1:403886749307:android:84e86a26eebf5b0a96d4de"", ""android_client_info"": { ""package_name"": ""com.emperorsmartsolutions.block_grid_zen_offline"" } } },
    { ""client_info"": { ""mobilesdk_app_id"": ""1:403886749307:android:1111111111111111111111"", ""android_client_info"": { ""package_name"": ""com.obsidrop.game"" } } }
  ]
}";
            ESSValidationReport report = ESSNotificationValidator.ValidateGoogleServicesJson(
                multiClientJson,
                "com.emperorsmartsolutions.block_grid_zen_offline",
                "ess-multigame-notifications",
                "1:403886749307:android:84e86a26eebf5b0a96d4de");

            Assert.IsFalse(report.IsValid);
            Assert.IsTrue(report.Issues.Any(i => i.Code == "GS_MULTI_CLIENT_VIOLATION"));
        }

        [Test]
        public void ValidateGoogleServicesJson_ServiceAccountLeak_FailsCritically()
        {
            string leakedServiceAccount = "{\"type\":\"service_account\",\"private_key\":\"-----BEGIN PRIVATE KEY-----\\nFAKE\"}";
            ESSValidationReport report = ESSNotificationValidator.ValidateGoogleServicesJson(
                leakedServiceAccount,
                "com.emperorsmartsolutions.block_grid_zen_offline",
                "ess-multigame-notifications",
                "1:403886749307:android:84e86a26eebf5b0a96d4de");

            Assert.IsFalse(report.IsValid);
            Assert.IsTrue(report.Issues.Any(i => i.Code == "SECRET_LEAK_IN_GS"));
        }

        [Test]
        public void ValidateSettingsAsset_CleartextHttpInRelease_Fails()
        {
            ESSNotificationSettings settings = CreateSettings(
                "http://127.0.0.1:4400",
                allowCleartextInDev: true);

            ESSValidationReport releaseReport = ESSNotificationValidator.ValidateSettingsAsset(
                settings,
                "com.emperorsmartsolutions.block_grid_zen_offline",
                isReleaseBuild: true);

            Assert.IsFalse(releaseReport.IsValid);
            Assert.IsTrue(releaseReport.Issues.Any(i => i.Code == "BACKEND_URL_INSECURE"));

            ESSValidationReport devReport = ESSNotificationValidator.ValidateSettingsAsset(
                settings,
                "com.emperorsmartsolutions.block_grid_zen_offline",
                isReleaseBuild: false);

            Assert.IsTrue(devReport.IsValid);
            Assert.IsTrue(devReport.Issues.Any(i => i.Code == "BACKEND_URL_DEV_HTTP"));
        }

        [Test]
        public void ValidateSettingsAsset_PlaceholderAppId_Rejected()
        {
            ESSNotificationSettings settings = CreateSettings("https://push.emperorsmartsolutions.com", false);
            settings.ExpectedFirebaseAppId = "1:403886749307:android:ACTUAL_FIREBASE_APP_ID";

            ESSValidationReport report = ESSNotificationValidator.ValidateSettingsAsset(
                settings,
                "com.emperorsmartsolutions.block_grid_zen_offline",
                isReleaseBuild: true);

            Assert.IsFalse(report.IsValid);
            Assert.IsTrue(report.Issues.Any(i => i.Code == "PLACEHOLDER_VALUE"));
        }

        [Test]
        public void ScanDirectoryForForbiddenSecrets_DetectsLeakedServiceAccountJson()
        {
            string tempDir = Path.Combine(Path.GetTempPath(), "ess_notif_secret_test_" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(tempDir);
            try
            {
                File.WriteAllText(Path.Combine(tempDir, "firebase-service-account.json"), "{\"type\":\"service_account\"}");
                File.WriteAllText(Path.Combine(tempDir, "disguised.json"), "{\"note\":\"-----BEGIN PRIVATE KEY-----\"}");

                ESSValidationReport report = ESSNotificationValidator.ScanDirectoryForForbiddenSecrets(tempDir);
                Assert.IsFalse(report.IsValid);
                Assert.IsTrue(report.Issues.Any(i => i.Code == "FORBIDDEN_SERVICE_ACCOUNT_FILE"));
                Assert.IsTrue(report.Issues.Any(i => i.Code == "FORBIDDEN_PRIVATE_KEY_CONTENT"));
            }
            finally
            {
                if (Directory.Exists(tempDir))
                {
                    Directory.Delete(tempDir, true);
                }
            }
        }

        [Test]
        public void ValidateAndroidManifestContent_ChecksFidFlagPermissionAndService()
        {
            const string completeManifest = @"<manifest>
  <uses-permission android:name=""android.permission.POST_NOTIFICATIONS"" />
  <application>
    <meta-data android:name=""firebase_messaging_installation_id_enabled"" android:value=""true"" />
    <service android:name=""com.ess.notifications.ESSFirebaseMessagingService"" android:exported=""false"">
      <intent-filter><action android:name=""com.google.firebase.MESSAGING_EVENT"" /></intent-filter>
    </service>
  </application>
</manifest>";

            ESSValidationReport ok = ESSNotificationValidator.ValidateAndroidManifestContent(completeManifest);
            Assert.IsTrue(ok.IsValid);
            Assert.IsFalse(ok.HasWarnings);
            Assert.IsTrue(ok.Issues.Any(i => i.Code == "MANIFEST_FID_DECLARED"));

            ESSValidationReport incomplete = ESSNotificationValidator.ValidateAndroidManifestContent("<manifest><application /></manifest>");
            Assert.IsTrue(incomplete.Issues.Any(i => i.Code == "MANIFEST_MISSING_POST_NOTIF"));
            Assert.IsTrue(incomplete.Issues.Any(i => i.Code == "MANIFEST_MISSING_SERVICE"));
            Assert.IsTrue(incomplete.Issues.Any(i => i.Code == "MANIFEST_FID_NOT_DECLARED"));
        }

        [Test]
        public void ValidateAndroidManifestContent_VerifiesDefaultNotificationChannelMetadata()
        {
            const string withChannel = @"<manifest>
  <uses-permission android:name=""android.permission.POST_NOTIFICATIONS"" />
  <application>
    <meta-data android:name=""firebase_messaging_installation_id_enabled"" android:value=""true"" />
    <meta-data android:name=""com.google.firebase.messaging.default_notification_channel_id"" android:value=""ess_block_grid_alerts"" />
    <service android:name=""com.ess.notifications.ESSFirebaseMessagingService"" android:exported=""false"">
      <intent-filter><action android:name=""com.google.firebase.MESSAGING_EVENT"" /></intent-filter>
    </service>
  </application>
</manifest>";

            ESSValidationReport ok = ESSNotificationValidator.ValidateAndroidManifestContent(withChannel, "ess_block_grid_alerts");
            Assert.IsTrue(ok.IsValid);
            Assert.IsFalse(ok.HasWarnings);
            Assert.IsTrue(ok.Issues.Any(i => i.Code == "MANIFEST_DEFAULT_CHANNEL_VERIFIED"));

            ESSValidationReport mismatch = ESSNotificationValidator.ValidateAndroidManifestContent(withChannel, "emperor_duel_alerts");
            Assert.IsTrue(mismatch.Issues.Any(i => i.Code == "MANIFEST_DEFAULT_CHANNEL_MISMATCH"));

            ESSValidationReport missing = ESSNotificationValidator.ValidateAndroidManifestContent("<manifest><application /></manifest>", "ess_block_grid_alerts");
            Assert.IsTrue(missing.Issues.Any(i => i.Code == "MANIFEST_MISSING_DEFAULT_CHANNEL"));
        }

        [Test]
        public void ValidateMainGradleContent_ChecksFirebaseMessagingAndAppCheckPlayIntegrity()
        {
            const string fullGradle = @"dependencies {
    implementation platform('com.google.firebase:firebase-bom:35.3.0')
    implementation 'com.google.firebase:firebase-messaging'
    implementation 'com.google.firebase:firebase-appcheck-playintegrity'
}";
            ESSValidationReport ok = ESSNotificationValidator.ValidateMainGradleContent(fullGradle, true, isReleaseBuild: true);
            Assert.IsTrue(ok.IsValid);
            Assert.IsFalse(ok.HasWarnings);
            Assert.IsTrue(ok.Issues.Any(i => i.Code == "GRADLE_FCM_DECLARED"));
            Assert.IsTrue(ok.Issues.Any(i => i.Code == "GRADLE_APP_CHECK_DECLARED"));

            const string noAppCheckGradle = @"dependencies {
    implementation platform('com.google.firebase:firebase-bom:35.3.0')
    implementation 'com.google.firebase:firebase-messaging'
}";
            ESSValidationReport releaseFail = ESSNotificationValidator.ValidateMainGradleContent(noAppCheckGradle, true, isReleaseBuild: true);
            Assert.IsFalse(releaseFail.IsValid);
            Assert.IsTrue(releaseFail.Issues.Any(i => i.Code == "GRADLE_APP_CHECK_MISSING"));

            ESSValidationReport devWarn = ESSNotificationValidator.ValidateMainGradleContent(noAppCheckGradle, true, isReleaseBuild: false);
            Assert.IsTrue(devWarn.IsValid);
            Assert.IsTrue(devWarn.HasWarnings);
        }

        [Test]
        public void Logger_MaskIdentifier_RedactsFullSensitiveValues()
        {
            const string sampleFid = "fK9xP2mQ8rT5vW1zA4bC7dE0";
            string masked = ESSNotificationLogger.MaskIdentifier(sampleFid);

            Assert.IsFalse(masked.Contains(sampleFid), "Full identifier must never appear in masked output.");
            Assert.IsTrue(masked.StartsWith("fK9x..."));
            Assert.AreEqual("****", ESSNotificationLogger.MaskIdentifier("shortId"));
            Assert.AreEqual("<empty>", ESSNotificationLogger.MaskIdentifier(""));
        }

        [Test]
        public void ValidateGoogleServiceInfoPlist_ValidAndMismatchCases()
        {
            const string validPlist = @"<?xml version=""1.0"" encoding=""UTF-8""?>
<!DOCTYPE plist PUBLIC ""-//Apple//DTD PLIST 1.0//EN"" ""http://www.apple.com/DTDs/PropertyList-1.0.dtd"">
<plist version=""1.0"">
<dict>
  <key>CLIENT_ID</key>
  <string>403886749307-test.apps.googleusercontent.com</string>
  <key>GCM_SENDER_ID</key>
  <string>403886749307</string>
  <key>PLIST_VERSION</key>
  <string>1</string>
  <key>BUNDLE_ID</key>
  <string>com.emperorsmartsolutions.block_grid_zen_offline</string>
  <key>PROJECT_ID</key>
  <string>ess-multigame-notifications</string>
  <key>GOOGLE_APP_ID</key>
  <string>1:403886749307:ios:aabbccddeeff0011223344</string>
</dict>
</plist>";

            ESSValidationReport ok = ESSNotificationValidator.ValidateGoogleServiceInfoPlist(
                validPlist,
                "com.emperorsmartsolutions.block_grid_zen_offline",
                "ess-multigame-notifications",
                "1:403886749307:ios:aabbccddeeff0011223344");
            Assert.IsTrue(ok.IsValid);
            Assert.AreEqual("com.emperorsmartsolutions.block_grid_zen_offline", ok.DetectedPackageName);
            Assert.AreEqual("1:403886749307:ios:aabbccddeeff0011223344", ok.DetectedFirebaseAppId);

            ESSValidationReport wrongBundle = ESSNotificationValidator.ValidateGoogleServiceInfoPlist(
                validPlist,
                "com.emperorsmartsolutions.nonogramduelstudio",
                "ess-multigame-notifications",
                "1:403886749307:ios:aabbccddeeff0011223344");
            Assert.IsFalse(wrongBundle.IsValid);
            Assert.IsTrue(wrongBundle.Issues.Any(i => i.Code == "PLIST_BUNDLE_MISMATCH"));

            ESSValidationReport wrongAppId = ESSNotificationValidator.ValidateGoogleServiceInfoPlist(
                validPlist,
                "com.emperorsmartsolutions.block_grid_zen_offline",
                "ess-multigame-notifications",
                "1:403886749307:ios:9999999999999999999999");
            Assert.IsFalse(wrongAppId.IsValid);
            Assert.IsTrue(wrongAppId.Issues.Any(i => i.Code == "PLIST_APP_ID_MISMATCH"));
        }

        [Test]
        public void ScanDirectoryForForbiddenSecrets_DetectsLeakedAppleP8Key()
        {
            string tempDir = Path.Combine(Path.GetTempPath(), "ess_notif_p8_test_" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(tempDir);
            try
            {
                File.WriteAllText(Path.Combine(tempDir, "AuthKey_ABC1234567.p8"), "-----BEGIN PRIVATE KEY-----\nTEST");
                ESSValidationReport report = ESSNotificationValidator.ScanDirectoryForForbiddenSecrets(tempDir);
                Assert.IsFalse(report.IsValid);
                Assert.IsTrue(report.Issues.Any(i => i.Code == "FORBIDDEN_APNS_P8_KEY"));
            }
            finally
            {
                if (Directory.Exists(tempDir))
                {
                    Directory.Delete(tempDir, true);
                }
            }
        }

        private static ESSNotificationSettings CreateSettings(string backendUrl, bool allowCleartextInDev)
        {
            ESSNotificationSettings s;
            try
            {
                s = ScriptableObject.CreateInstance<ESSNotificationSettings>();
            }
            catch
            {
                s = (ESSNotificationSettings)FormatterServices.GetUninitializedObject(typeof(ESSNotificationSettings));
            }

            s.GameDisplayName = "Block Grid Zen";
            s.ExpectedPackageName = "com.emperorsmartsolutions.block_grid_zen_offline";
            s.ExpectedFirebaseProjectId = "ess-multigame-notifications";
            s.ExpectedFirebaseAppId = "1:403886749307:android:84e86a26eebf5b0a96d4de";
            s.BackendBaseUrl = backendUrl;
            s.RegistrationEndpointPath = "/api/v1/installations/register";
            s.RevocationEndpointPath = "/api/v1/installations/revoke";
            s.TelemetryEndpointPath = "/api/v1/events/ingest";
            s.AllowCleartextHttpInDevBuilds = allowCleartextInDev;
            s.RequestTimeoutSeconds = 15;
            s.EnableNotifications = true;
            s.EnableBackendRegistration = true;
            s.EnableTelemetryReporting = true;
            s.DefaultChannelId = "ess_general_alerts";
            s.DefaultChannelName = "Game Alerts";
            s.DefaultChannelDescription = "Alerts";
            s.AllowedDeepLinkSchemes = new[] { "essgame", "https" };
            s.ReservedNonPushDeepLinkPrefixes = new[] { "carromclash://oauth" };
            s.MaxRetryAttempts = 3;
            s.InitialRetryDelaySeconds = 2f;
            s.MaxRetryDelaySeconds = 30f;
            return s;
        }
    }
}
