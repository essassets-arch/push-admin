#if UNITY_IOS
using System;
using System.IO;
using System.Text;
using ESS.MultiGameNotifications.Core;
using UnityEditor;
using UnityEditor.Callbacks;
using UnityEditor.iOS.Xcode;
using UnityEngine;

namespace ESS.MultiGameNotifications.Editor
{
    /// <summary>
    /// Automatically configures exported Xcode projects for ESS Multi-Game Push Notifications on iOS:
    /// 1. Embeds the game's verified `Assets/Plugins/iOS/GoogleService-Info.plist` into the Unity-iPhone app target.
    /// 2. Adds `UIBackgroundModes -> remote-notification` to `Info.plist`.
    /// 3. Safely MERGES `aps-environment` (Push Notifications) and `com.apple.developer.devicecheck.appattest-environment`
    ///    into any EXISTING `CODE_SIGN_ENTITLEMENTS` file (e.g. `Unity-iPhone/CarromClash.entitlements`) without
    ///    disturbing existing Sign in with Apple or Associated Domains entitlements.
    /// 4. Links `UserNotifications.framework` &amp; `DeviceCheck.framework` and adds `-ObjC`.
    /// 5. Idempotently injects `pod 'FirebaseMessaging'` and `pod 'FirebaseAppCheck'` into `Podfile`
    ///    while preserving existing AdMob / UMP / Unity Ads pods.
    /// </summary>
    public static class ESSiOSPostProcessBuild
    {
        [PostProcessBuild(60)]
        public static void OnPostProcessBuild(BuildTarget target, string pathToBuiltProject)
        {
            if (target != BuildTarget.iOS || string.IsNullOrWhiteSpace(pathToBuiltProject))
            {
                return;
            }

            ESSNotificationSettings settings = Resources.Load<ESSNotificationSettings>("ESSNotificationSettings");
            if (settings == null || !settings.EnableNotifications)
            {
                return;
            }

            string pbxPath = PBXProject.GetPBXProjectPath(pathToBuiltProject);
            if (!File.Exists(pbxPath))
            {
                return;
            }

            var proj = new PBXProject();
            proj.ReadFromFile(pbxPath);

            string mainTargetGuid = proj.GetUnityMainTargetGuid();
            string frameworkTargetGuid = proj.GetUnityFrameworkTargetGuid();

            // 1. Link UserNotifications & DeviceCheck frameworks + ensure -ObjC for Firebase Obj-C categories
            proj.AddFrameworkToProject(frameworkTargetGuid, "UserNotifications.framework", false);
            proj.AddFrameworkToProject(mainTargetGuid, "UserNotifications.framework", false);
            proj.AddFrameworkToProject(frameworkTargetGuid, "DeviceCheck.framework", false);
            proj.AddFrameworkToProject(mainTargetGuid, "DeviceCheck.framework", false);
            proj.AddBuildProperty(mainTargetGuid, "OTHER_LDFLAGS", "-ObjC");
            proj.AddBuildProperty(frameworkTargetGuid, "OTHER_LDFLAGS", "-ObjC");

            if (!string.IsNullOrWhiteSpace(settings.AppleTeamId))
            {
                proj.SetTeamId(mainTargetGuid, settings.AppleTeamId.Trim());
            }

            // 2. Copy verified per-game GoogleService-Info.plist into Xcode app bundle
            string sourcePlist = Path.GetFullPath(Path.Combine(Application.dataPath, "Plugins", "iOS", "GoogleService-Info.plist"));
            if (File.Exists(sourcePlist))
            {
                string destPlist = Path.Combine(pathToBuiltProject, "GoogleService-Info.plist");
                File.Copy(sourcePlist, destPlist, overwrite: true);
                string fileGuid = proj.FindFileGuidByProjectPath("GoogleService-Info.plist");
                if (string.IsNullOrEmpty(fileGuid))
                {
                    fileGuid = proj.AddFile("GoogleService-Info.plist", "GoogleService-Info.plist", PBXSourceTree.Source);
                }
                proj.AddFileToBuild(mainTargetGuid, fileGuid);
                Debug.Log($"[ESS.Notifications.iOS] Embedded GoogleService-Info.plist -> {destPlist}");
            }
            else
            {
                Debug.LogWarning("[ESS.Notifications.iOS] Assets/Plugins/iOS/GoogleService-Info.plist not found. Add the game's Firebase iOS config before archiving.");
            }

            // Detect existing CODE_SIGN_ENTITLEMENTS BEFORE writing so we never overwrite game-specific entitlements
            string existingEntitlementsRel = proj.GetBuildPropertyForAnyConfig(mainTargetGuid, "CODE_SIGN_ENTITLEMENTS");
            if (!string.IsNullOrWhiteSpace(existingEntitlementsRel))
            {
                existingEntitlementsRel = existingEntitlementsRel.Trim().Trim('"');
            }

            proj.WriteToFile(pbxPath);

            // 3. Ensure Info.plist declares UIBackgroundModes -> remote-notification
            string infoPlistPath = Path.Combine(pathToBuiltProject, "Info.plist");
            if (File.Exists(infoPlistPath))
            {
                var plist = new PlistDocument();
                plist.ReadFromFile(infoPlistPath);
                PlistElementDict rootDict = plist.root;

                PlistElementArray bgModes = rootDict["UIBackgroundModes"] != null
                    ? rootDict["UIBackgroundModes"].AsArray()
                    : rootDict.CreateArray("UIBackgroundModes");

                bool hasRemoteNotif = false;
                foreach (PlistElement el in bgModes.values)
                {
                    if (string.Equals(el.AsString(), "remote-notification", StringComparison.Ordinal))
                    {
                        hasRemoteNotif = true;
                        break;
                    }
                }
                if (!hasRemoteNotif)
                {
                    bgModes.AddString("remote-notification");
                }

                plist.WriteToFile(infoPlistPath);
            }

            // 4. Safely merge Push Notifications & App Attest entitlements into existing or new .entitlements file
            string apsEnv = EditorUserBuildSettings.development ? "development" : "production";
            try
            {
                if (!string.IsNullOrWhiteSpace(existingEntitlementsRel))
                {
                    string entFullPath = Path.Combine(pathToBuiltProject, existingEntitlementsRel.Replace('/', Path.DirectorySeparatorChar));
                    var entDoc = new PlistDocument();
                    if (File.Exists(entFullPath))
                    {
                        entDoc.ReadFromFile(entFullPath);
                    }
                    else
                    {
                        Directory.CreateDirectory(Path.GetDirectoryName(entFullPath));
                    }

                    entDoc.root.SetString("aps-environment", apsEnv);
                    if (settings.EnableAppleAppCheck)
                    {
                        entDoc.root.SetString("com.apple.developer.devicecheck.appattest-environment", apsEnv);
                    }
                    entDoc.WriteToFile(entFullPath);
                    Debug.Log($"[ESS.Notifications.iOS] Merged aps-environment ({apsEnv}) & App Attest into existing entitlements: {existingEntitlementsRel}");
                }
                else
                {
                    string defaultEntRel = "Unity-iPhone/Unity-iPhone.entitlements";
                    var capManager = new ProjectCapabilityManager(pbxPath, defaultEntRel, targetGuid: mainTargetGuid);
                    capManager.AddPushNotifications(EditorUserBuildSettings.development);
                    capManager.AddBackgroundModes(BackgroundModesOptions.RemoteNotifications);
                    capManager.WriteToFile();

                    string entFullPath = Path.Combine(pathToBuiltProject, defaultEntRel.Replace('/', Path.DirectorySeparatorChar));
                    if (settings.EnableAppleAppCheck && File.Exists(entFullPath))
                    {
                        var entDoc = new PlistDocument();
                        entDoc.ReadFromFile(entFullPath);
                        entDoc.root.SetString("com.apple.developer.devicecheck.appattest-environment", apsEnv);
                        entDoc.WriteToFile(entFullPath);
                    }
                    Debug.Log($"[ESS.Notifications.iOS] Created entitlements with Push Notifications & App Attest ({apsEnv}).");
                }
            }
            catch (Exception ex)
            {
                Debug.LogWarning($"[ESS.Notifications.iOS] Entitlements merge warning: {ex.Message}");
            }

            // 5. Idempotently declare FirebaseMessaging & FirebaseAppCheck in Podfile
            if (settings.AutoGenerateIosPodfile)
            {
                EnsurePodfileEntries(pathToBuiltProject, settings.EnableAppleAppCheck);
            }
        }

        private static void EnsurePodfileEntries(string xcodeProjectRoot, bool includeAppCheck)
        {
            string podfilePath = Path.Combine(xcodeProjectRoot, "Podfile");
            string existing = File.Exists(podfilePath) ? File.ReadAllText(podfilePath) : string.Empty;

            if (string.IsNullOrWhiteSpace(existing))
            {
                var sb = new StringBuilder();
                sb.AppendLine("source 'https://cdn.cocoapods.org/'");
                sb.AppendLine("platform :ios, '15.0'");
                sb.AppendLine("use_frameworks! :linkage => :static");
                sb.AppendLine();
                sb.AppendLine("target 'UnityFramework' do");
                sb.AppendLine("  pod 'FirebaseMessaging'");
                if (includeAppCheck)
                {
                    sb.AppendLine("  pod 'FirebaseAppCheck'");
                }
                sb.AppendLine("end");
                sb.AppendLine();
                sb.AppendLine("target 'Unity-iPhone' do");
                sb.AppendLine("end");
                File.WriteAllText(podfilePath, sb.ToString());
                Debug.Log($"[ESS.Notifications.iOS] Created Podfile with Firebase pods -> {podfilePath}");
                return;
            }

            bool modified = false;
            var additions = new StringBuilder();
            if (existing.IndexOf("Firebase/Messaging", StringComparison.OrdinalIgnoreCase) < 0 &&
                existing.IndexOf("FirebaseMessaging", StringComparison.OrdinalIgnoreCase) < 0)
            {
                additions.AppendLine("  pod 'FirebaseMessaging'");
                modified = true;
            }

            if (includeAppCheck &&
                existing.IndexOf("Firebase/AppCheck", StringComparison.OrdinalIgnoreCase) < 0 &&
                existing.IndexOf("FirebaseAppCheck", StringComparison.OrdinalIgnoreCase) < 0)
            {
                additions.AppendLine("  pod 'FirebaseAppCheck'");
                modified = true;
            }

            if (!modified)
            {
                return;
            }

            int unityFrameworkIdx = existing.IndexOf("target 'UnityFramework' do", StringComparison.Ordinal);
            if (unityFrameworkIdx >= 0)
            {
                int insertPos = existing.IndexOf('\n', unityFrameworkIdx);
                if (insertPos >= 0)
                {
                    string updated = existing.Insert(insertPos + 1, additions.ToString());
                    File.WriteAllText(podfilePath, updated);
                    Debug.Log("[ESS.Notifications.iOS] Injected FirebaseMessaging & FirebaseAppCheck into existing UnityFramework target in Podfile.");
                    return;
                }
            }

            string appended = existing.TrimEnd() + "\n\ntarget 'UnityFramework' do\n" + additions + "end\n";
            File.WriteAllText(podfilePath, appended);
            Debug.Log("[ESS.Notifications.iOS] Appended Firebase pods to Podfile.");
        }
    }
}
#endif
