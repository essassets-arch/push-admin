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
    /// 3. Adds Push Notifications + Background Modes entitlements and `-ObjC` linker flag.
    /// 4. Idempotently ensures `Firebase/Messaging` and `Firebase/AppCheck` pods are declared in `Podfile`.
    /// Preserves all existing AdMob, Analytics, IAP, and game Xcode customizations cleanly.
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

            // 1. Link UserNotifications.framework & ensure -ObjC for Firebase categories
            proj.AddFrameworkToProject(frameworkTargetGuid, "UserNotifications.framework", false);
            proj.AddBuildProperty(mainTargetGuid, "OTHER_LDFLAGS", "-ObjC");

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

            // 4. Add Push Notifications & Background Modes capabilities to entitlements
            try
            {
                string entitlementsRelPath = "Unity-iPhone/Unity-iPhone.entitlements";
                var capManager = new ProjectCapabilityManager(pbxPath, entitlementsRelPath, targetGuid: mainTargetGuid);
                capManager.AddPushNotifications(EditorUserBuildSettings.development);
                capManager.AddBackgroundModes(BackgroundModesOptions.RemoteNotifications);
                capManager.WriteToFile();
                Debug.Log("[ESS.Notifications.iOS] Enabled Push Notifications & Remote Notifications capabilities.");
            }
            catch (Exception ex)
            {
                Debug.LogWarning($"[ESS.Notifications.iOS] Capability manager note (enable Push Notifications in Xcode Signing & Capabilities if needed): {ex.Message}");
            }

            // 5. Idempotently declare Firebase/Messaging & Firebase/AppCheck in Podfile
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
                sb.AppendLine("platform :ios, '13.0'");
                sb.AppendLine("use_frameworks! :linkage => :static");
                sb.AppendLine();
                sb.AppendLine("target 'UnityFramework' do");
                sb.AppendLine("  pod 'Firebase/Messaging'");
                if (includeAppCheck)
                {
                    sb.AppendLine("  pod 'Firebase/AppCheck'");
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
                additions.AppendLine("  pod 'Firebase/Messaging'");
                modified = true;
            }

            if (includeAppCheck &&
                existing.IndexOf("Firebase/AppCheck", StringComparison.OrdinalIgnoreCase) < 0 &&
                existing.IndexOf("FirebaseAppCheck", StringComparison.OrdinalIgnoreCase) < 0)
            {
                additions.AppendLine("  pod 'Firebase/AppCheck'");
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
                    Debug.Log("[ESS.Notifications.iOS] Injected Firebase pods into existing UnityFramework target in Podfile.");
                    return;
                }
            }

            // Fallback: append clean UnityFramework block without touching existing targets
            string appended = existing.TrimEnd() + "\n\ntarget 'UnityFramework' do\n" + additions + "end\n";
            File.WriteAllText(podfilePath, appended);
            Debug.Log("[ESS.Notifications.iOS] Appended Firebase pods to Podfile.");
        }
    }
}
#endif
